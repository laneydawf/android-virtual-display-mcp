import { AdbClient } from "./client.js";

export interface UiNode {
  text?: string;
  resourceId?: string;
  className?: string;
  contentDesc?: string;
  clickable?: boolean;
  bounds?: string;
}

export class UiManager {
  private adb: AdbClient;

  constructor(adb: AdbClient) {
    this.adb = adb;
  }

  /**
   * Resolve SurfaceFlinger display ID if target is not default display.
   */
  private async resolveSfDisplayId(displayId: number): Promise<string | undefined> {
    if (displayId === 0) return undefined;
    try {
      const output = await this.adb.shell("dumpsys SurfaceFlinger --display-id");
      const lines = output.split(/\r?\n/);
      // Look for Virtual display or matching display
      for (const line of lines) {
        if (line.includes("Virtual display")) {
          const m = line.match(/Display\s+(\d+)/);
          if (m) return m[1];
        }
      }
    } catch {
      // ignore
    }
    return undefined;
  }

  /**
   * Capture a screenshot of the target display.
   */
  public async takeScreenshot(
    displayId: number
  ): Promise<{ base64: string; mimeType: string; byteSize: number }> {
    await this.adb.ensureDevice();

    const sfId = await this.resolveSfDisplayId(displayId);
    const targetArg = sfId ? sfId : displayId.toString();

    try {
      const buffer = await this.adb.execBinary([
        "exec-out",
        "screencap",
        "-d",
        targetArg,
        "-p",
      ]);

      const isPng =
        buffer.length > 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47;

      if (!isPng) {
        return await this.takeScreenshotFileFallback(targetArg);
      }

      return {
        base64: buffer.toString("base64"),
        mimeType: "image/png",
        byteSize: buffer.length,
      };
    } catch {
      return await this.takeScreenshotFileFallback(targetArg);
    }
  }

  /**
   * File-based fallback for screenshot capture.
   */
  private async takeScreenshotFileFallback(
    targetArg: string
  ): Promise<{ base64: string; mimeType: string; byteSize: number }> {
    const remotePath = `/data/local/tmp/screen_${Date.now()}.png`;
    await this.adb.rootShell(`screencap -d ${targetArg} -p ${remotePath} || screencap -p ${remotePath}`);
    const buffer = await this.adb.execBinary(["exec-out", "cat", remotePath]);
    await this.adb.shell(`rm -f ${remotePath}`).catch(() => {});

    return {
      base64: buffer.toString("base64"),
      mimeType: "image/png",
      byteSize: buffer.length,
    };
  }

  /**
   * Find task ID for a given package name.
   */
  private async findTaskIdForPackage(packageName: string): Promise<number | undefined> {
    try {
      const output = await this.adb.shell("cmd activity stack list");
      const lines = output.split(/\r?\n/);
      for (const line of lines) {
        if (line.includes(packageName)) {
          const m = line.match(/taskId=(\d+)/);
          if (m) {
            return parseInt(m[1], 10);
          }
        }
      }
    } catch {
      // ignore
    }
    return undefined;
  }

  /**
   * Launch an app on a specific display with fallback to move-stack.
   */
  public async launchApp(
    displayId: number,
    packageName: string,
    activityName?: string
  ): Promise<string> {
    await this.adb.ensureDevice();

    const component = activityName
      ? activityName.startsWith(".")
        ? `${packageName}/${activityName}`
        : activityName.includes("/")
        ? activityName
        : `${packageName}/${activityName}`
      : undefined;

    // Step 1: Attempt direct start with --display
    if (component) {
      try {
        const out = await this.adb.shell(`am start --display ${displayId} -n ${component}`);
        if (!out.includes("SecurityException") && !out.includes("Error:")) {
          return `Launched ${component} on display ${displayId}.`;
        }
      } catch {
        // Fallback to move-stack below
      }
    }

    // Step 2: Launch normally or bring to front, then move stack to target display
    const startCmd = component
      ? `am start -n ${component}`
      : `am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -p ${packageName}`;

    await this.adb.rootShell(startCmd);
    await new Promise((r) => setTimeout(r, 600));

    // If target is display 0, we are done
    if (displayId === 0) {
      return `Launched ${packageName} on primary display 0.`;
    }

    // Move task to target secondary display
    const taskId = await this.findTaskIdForPackage(packageName);
    if (taskId !== undefined) {
      await this.adb.rootShell(`cmd activity display move-stack ${taskId} ${displayId}`);
      // Send tap to wake/resume focus on that display
      await this.adb.rootShell(`input -d ${displayId} tap 500 500`).catch(() => {});
      return `Launched ${packageName} (taskId=${taskId}) and moved to display ${displayId}.`;
    }

    return `Launched ${packageName}, but could not determine taskId to move to display ${displayId}.`;
  }

  /**
   * Stop an app.
   */
  public async stopApp(packageName: string): Promise<string> {
    await this.adb.ensureDevice();
    await this.adb.rootShell(`am force-stop ${packageName}`);
    return `App ${packageName} stopped.`;
  }

  /**
   * Get the foreground activity and package on the target display.
   */
  public async getForegroundApp(
    displayId: number
  ): Promise<{ packageName?: string; activityName?: string; raw: string }> {
    await this.adb.ensureDevice();
    const output = await this.adb.shell("dumpsys activity activities");

    const displayRegex = new RegExp(
      `Display #(${displayId}):[\\s\\S]*?(?:Display #|mResumedActivity: ActivityRecord\\{[^}]*\\s([^/]+)/([^\\s}]+)|topResumedActivity=ActivityRecord\\{[^}]*\\s([^/]+)/([^\\s}]+))`,
      "g"
    );

    let match = displayRegex.exec(output);
    if (match) {
      const pkg = match[2] || match[4];
      const act = match[3] || match[5];
      if (pkg && act) {
        return { packageName: pkg, activityName: act, raw: `${pkg}/${act}` };
      }
    }

    return { raw: "Could not determine foreground activity" };
  }

  /**
   * Dump UI hierarchy XML for the target display.
   */
  public async dumpUiHierarchy(displayId: number): Promise<string> {
    await this.adb.ensureDevice();
    const tempFile = `/data/local/tmp/dump_${displayId}.xml`;

    try {
      await this.adb.rootShell(`uiautomator dump --display ${displayId} ${tempFile}`);
    } catch {
      await this.adb.rootShell(`uiautomator dump ${tempFile}`);
    }

    const xml = await this.adb.rootShell(`cat ${tempFile}`);
    await this.adb.shell(`rm -f ${tempFile}`).catch(() => {});

    return xml;
  }
}
