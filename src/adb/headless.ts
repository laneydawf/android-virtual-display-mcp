import { spawn, ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { AdbClient } from "./client.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUNDLED_SCRCPY = path.resolve(
  __dirname,
  process.platform === "win32" ? "../../bin/scrcpy.exe" : "../../bin/scrcpy"
);
const BUNDLED_SERVER = path.resolve(__dirname, "../../bin/scrcpy-server");

export const DEFAULT_SCRCPY_PATH =
  process.env.SCRCPY_PATH || (fs.existsSync(BUNDLED_SCRCPY) ? BUNDLED_SCRCPY : "scrcpy");

export interface HeadlessDisplayState {
  isRunning: boolean;
  logicalDisplayId?: number;
  surfaceFlingerDisplayId?: string;
  packageName?: string;
  width: number;
  height: number;
  dpi: number;
}

export class ScrcpyHeadlessManager {
  private adb: AdbClient;
  private scrcpyPath: string;
  private currentProcess?: ChildProcess;
  private activeStreamFile?: string;
  private isRunning = false;
  private logicalDisplayId?: number;
  private surfaceFlingerDisplayId?: string;
  private currentPackageName?: string;
  private width = 1080;
  private height = 1920;
  private dpi = 320;

  constructor(adb: AdbClient, scrcpyPath = DEFAULT_SCRCPY_PATH) {
    this.adb = adb;
    this.scrcpyPath = scrcpyPath;

    // Graceful process exit cleanup
    const cleanup = () => {
      this.stopHeadlessDisplay().catch(() => {});
    };
    process.once("exit", cleanup);
  }

  public getDisplayId(): number | undefined {
    return this.logicalDisplayId;
  }

  public getSurfaceFlingerId(): string | undefined {
    return this.surfaceFlingerDisplayId;
  }

  public getCurrentPackage(): string | undefined {
    return this.currentPackageName;
  }

  public getIsRunning(): boolean {
    return this.isRunning;
  }

  public getState(): HeadlessDisplayState {
    return {
      isRunning: this.isRunning,
      logicalDisplayId: this.logicalDisplayId,
      surfaceFlingerDisplayId: this.surfaceFlingerDisplayId,
      packageName: this.currentPackageName,
      width: this.width,
      height: this.height,
      dpi: this.dpi,
    };
  }

  /**
   * Resolve SurfaceFlinger 64-bit display ID for the virtual display created by scrcpy.
   */
  public async resolveSurfaceFlingerDisplayId(): Promise<string | undefined> {
    try {
      const dump = await this.adb.shell("dumpsys SurfaceFlinger --display-id");
      const lines = dump.split(/\r?\n/);
      for (const line of lines) {
        // e.g.: Display 11529215049047796435 (Virtual display): displayName="scrcpy"
        const m = line.match(/Display\s+(\d+)\s+\(Virtual display\):\s+displayName="scrcpy"/);
        if (m) {
          this.surfaceFlingerDisplayId = m[1];
          break;
        }
      }

      // Also resolve logical display ID if not parsed from stdout
      if (this.logicalDisplayId === undefined) {
        const displayDump = await this.adb.shell("dumpsys display");
        const dm = displayDump.match(/Display\s+(\d+)\s+com\.android\.server\.display\.VirtualDisplayAdapter/);
        if (dm) {
          this.logicalDisplayId = parseInt(dm[1], 10);
        }
      }
      return this.surfaceFlingerDisplayId;
    } catch {
      // ignore
    }
    return undefined;
  }

  /**
   * Start a truly headless Virtual Display without any floating window on the phone.
   * Uses a temporary MKV sink to keep scrcpy's headless display pipeline alive while capturing frames directly from SurfaceFlinger memory.
   */
  public async startHeadlessDisplay(
    packageName: string,
    width = 1080,
    height = 1920,
    dpi = 320
  ): Promise<{ message: string; displayId?: number; sfDisplayId?: string }> {
    await this.adb.ensureDevice();
    const serial = this.adb.getSerial();

    // Auto-cleanup any existing instance to prevent orphaned virtual displays
    await this.stopHeadlessDisplay();

    // Prevent device from showing soft keyboard on main screen when virtual display acts
    try {
      await this.adb.rootShell("settings put secure show_ime_with_hard_keyboard 0");
    } catch {
      // ignore
    }

    this.currentPackageName = packageName;
    this.width = width;
    this.height = height;
    this.dpi = dpi;

    const streamFile = path.join(os.tmpdir(), "scrcpy_headless_stream.mkv");
    this.removeStreamFile(streamFile);
    this.activeStreamFile = streamFile;

    const targetSerial = serial || (await this.adb.ensureDevice());

    const args = [
      "-s",
      targetSerial,
      `--new-display=${width}x${height}/${dpi}`,
      `--start-app=${packageName}`,
      "--no-playback",
      "--no-audio",
      "--keyboard=disabled",
      `--record=${this.activeStreamFile}`,
      "--record-format=mkv",
    ];

    const env: Record<string, string | undefined> = {
      ...process.env,
      ADB: this.adb.getAdbPath(),
    };
    if (!env.SCRCPY_SERVER_PATH && fs.existsSync(BUNDLED_SERVER)) {
      env.SCRCPY_SERVER_PATH = BUNDLED_SERVER;
    }

    return new Promise((resolve, reject) => {
      const proc = spawn(this.scrcpyPath, args, {
        windowsHide: true,
        env,
      });

      this.currentProcess = proc;
      let initialized = false;

      const checkData = (data: Buffer) => {
        const text = data.toString("utf-8");

        // Parse logical display ID (e.g. id=13)
        const idMatch = text.match(/id=(\d+)/);
        if (idMatch) {
          this.logicalDisplayId = parseInt(idMatch[1], 10);
        }

        if (text.includes("New display:") || text.includes("Starting app")) {
          if (!initialized) {
            initialized = true;
            this.isRunning = true;
            // Delay slightly to let SurfaceFlinger register display
            setTimeout(async () => {
              await this.resolveSurfaceFlingerDisplayId();
              resolve({
                message: `Headless virtual display started successfully (Logical ID: ${
                  this.logicalDisplayId ?? "auto"
                }, SurfaceFlinger ID: ${this.surfaceFlingerDisplayId ?? "auto"}). App ${packageName} is running off-screen.`,
                displayId: this.logicalDisplayId,
                sfDisplayId: this.surfaceFlingerDisplayId,
              });
            }, 600);
          }
        }
      };

      proc.stdout?.on("data", checkData);
      proc.stderr?.on("data", checkData);

      proc.on("error", (err) => {
        if (!initialized) {
          reject(new Error(`Failed to launch scrcpy headless display: ${err.message}`));
        }
      });

      proc.on("close", (code) => {
        if (this.currentProcess === proc) {
          this.currentProcess = undefined;
          this.isRunning = false;
          this.logicalDisplayId = undefined;
          this.surfaceFlingerDisplayId = undefined;
          this.removeStreamFile(this.activeStreamFile);
          this.activeStreamFile = undefined;
        }
        if (!initialized) {
          reject(new Error(`scrcpy exited prematurely with code ${code}`));
        }
      });

      // Timeout fallback
      setTimeout(async () => {
        if (!initialized) {
          initialized = true;
          this.isRunning = true;
          await this.resolveSurfaceFlingerDisplayId();
          resolve({
            message: `Headless virtual display initialized (Logical ID: ${
              this.logicalDisplayId ?? "auto"
            }, SurfaceFlinger ID: ${this.surfaceFlingerDisplayId ?? "auto"}). App ${packageName} is running off-screen.`,
            displayId: this.logicalDisplayId,
            sfDisplayId: this.surfaceFlingerDisplayId,
          });
        }
      }, 4000);
    });
  }

  /**
   * Capture a pixel-perfect PNG frame directly from SurfaceFlinger in memory.
   * Completely bypasses ffmpeg and disk writes (~350ms latency).
   */
  public async captureFrame(): Promise<{ base64: string; mimeType: string }> {
    if (!this.isRunning) {
      throw new Error("No headless virtual display is currently running. Please call start_headless_app first.");
    }

    await this.adb.ensureDevice();

    // Ensure we have the SurfaceFlinger 64-bit ID
    if (!this.surfaceFlingerDisplayId) {
      await this.resolveSurfaceFlingerDisplayId();
    }

    if (!this.surfaceFlingerDisplayId) {
      throw new Error(
        "Could not resolve SurfaceFlinger 64-bit display ID for scrcpy virtual display. App might still be initializing."
      );
    }

    // Direct memory capture via adb exec-out screencap -d <sfId> -p
    const buffer = await this.adb.execBinary([
      "exec-out",
      "screencap",
      "-d",
      this.surfaceFlingerDisplayId,
      "-p",
    ]);

    const isPng =
      buffer.length > 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47;

    if (!isPng) {
      // Retry once after refreshing SurfaceFlinger ID
      await this.resolveSurfaceFlingerDisplayId();
      if (this.surfaceFlingerDisplayId) {
        const retryBuf = await this.adb.execBinary([
          "exec-out",
          "screencap",
          "-d",
          this.surfaceFlingerDisplayId,
          "-p",
        ]);
        if (retryBuf.length > 8 && retryBuf[0] === 0x89 && retryBuf[1] === 0x50) {
          return {
            base64: retryBuf.toString("base64"),
            mimeType: "image/png",
          };
        }
      }
      throw new Error("Failed to capture valid PNG from SurfaceFlinger virtual display.");
    }

    return {
      base64: buffer.toString("base64"),
      mimeType: "image/png",
    };
  }

  /**
   * Fast tap on the headless virtual display.
   */
  public async tap(x: number, y: number): Promise<string> {
    await this.adb.ensureDevice();
    const targetId = this.logicalDisplayId;
    if (targetId === undefined) {
      throw new Error("Cannot tap: Headless virtual display is not running or display ID is not yet resolved.");
    }
    const cmd = `input -d ${targetId} tap ${Math.round(x)} ${Math.round(y)}`;
    await this.adb.fastInput(cmd);
    return `Tapped at (${x}, ${y}) on headless virtual display (ID: ${targetId})`;
  }

  /**
   * Fast swipe on the headless virtual display.
   */
  public async swipe(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    durationMs = 300
  ): Promise<string> {
    await this.adb.ensureDevice();
    const targetId = this.logicalDisplayId;
    if (targetId === undefined) {
      throw new Error("Cannot swipe: Headless virtual display is not running or display ID is not yet resolved.");
    }
    const cmd = `input -d ${targetId} swipe ${Math.round(x1)} ${Math.round(y1)} ${Math.round(x2)} ${Math.round(y2)} ${durationMs}`;
    await this.adb.fastInput(cmd);
    return `Swiped from (${x1}, ${y1}) to (${x2}, ${y2}) on headless virtual display (ID: ${targetId})`;
  }

  private removeStreamFile(filePath?: string) {
    if (!filePath) return;
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch {
      // ignore (file may still be held briefly by exiting scrcpy process)
    }
  }

  /**
   * Stop the headless virtual display and release resources.
   */
  public async stopHeadlessDisplay(): Promise<{ message: string }> {
    const proc = this.currentProcess;
    if (proc) {
      try {
        proc.kill("SIGTERM");
      } catch {
        // ignore
      }
      this.currentProcess = undefined;
    }

    const streamFile = this.activeStreamFile;
    this.activeStreamFile = undefined;
    this.removeStreamFile(streamFile);

    this.isRunning = false;
    this.logicalDisplayId = undefined;
    this.surfaceFlingerDisplayId = undefined;
    const prevPkg = this.currentPackageName;
    this.currentPackageName = undefined;

    return {
      message: `Headless virtual display stopped cleanly. Background resources released (previous app: ${prevPkg || "none"}).`,
    };
  }
}
