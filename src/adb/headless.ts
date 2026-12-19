import { spawn, ChildProcess } from "node:child_process";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { AdbClient } from "./client.js";

const execFileAsync = promisify(execFile);

export class ScrcpyHeadlessManager {
  private scrcpyPath: string;
  private ffmpegPath: string;
  private adb: AdbClient;
  private currentProcess?: ChildProcess;
  private streamFilePath: string;
  private isRunning = false;
  private currentDisplayId?: number;
  private currentPackageName?: string;

  constructor(
    adb: AdbClient,
    scrcpyPath = process.env.SCRCPY_PATH || "scrcpy",
    ffmpegPath = process.env.FFMPEG_PATH || "ffmpeg"
  ) {
    this.adb = adb;
    this.scrcpyPath = scrcpyPath;
    this.ffmpegPath = ffmpegPath;
    this.streamFilePath = path.join(os.tmpdir(), `headless_display_${process.pid}.mkv`);

    // Clean up temporary recording on process exit
    const cleanup = () => {
      if (this.currentProcess) {
        try {
          this.currentProcess.kill("SIGKILL");
        } catch {
          // ignore
        }
      }
      if (fs.existsSync(this.streamFilePath)) {
        try {
          fs.unlinkSync(this.streamFilePath);
        } catch {
          // ignore
        }
      }
    };
    process.once("exit", cleanup);
    process.once("SIGINT", cleanup);
    process.once("SIGTERM", cleanup);
  }

  public getDisplayId(): number | undefined {
    return this.currentDisplayId;
  }

  public getCurrentPackage(): string | undefined {
    return this.currentPackageName;
  }

  /**
   * Start a truly headless Virtual Display without any floating window on the phone.
   */
  public async startHeadlessDisplay(
    packageName: string,
    width = 1080,
    height = 1920,
    dpi = 320
  ): Promise<{ message: string; displayId?: number }> {
    await this.adb.ensureDevice();
    const serial = this.adb.getSerial();

    await this.stopHeadlessDisplay();
    this.currentPackageName = packageName;

    if (fs.existsSync(this.streamFilePath)) {
      try {
        fs.unlinkSync(this.streamFilePath);
      } catch {
        // ignore
      }
    }

    const args: string[] = [];
    if (serial) {
      args.push("-s", serial);
    }
    args.push(
      `--new-display=${width}x${height}/${dpi}`,
      `--start-app=${packageName}`,
      "--no-playback",
      "--no-audio",
      `--record=${this.streamFilePath}`,
      "--no-downmix"
    );

    return new Promise((resolve, reject) => {
      const proc = spawn(this.scrcpyPath, args, {
        windowsHide: true,
      });

      this.currentProcess = proc;
      let initialized = false;

      const checkData = (data: Buffer) => {
        const text = data.toString("utf-8");
        const idMatch = text.match(/id=(\d+)/);
        if (idMatch) {
          this.currentDisplayId = parseInt(idMatch[1], 10);
        }

        if (text.includes("New display:") || text.includes("Starting app")) {
          if (!initialized) {
            initialized = true;
            this.isRunning = true;
            resolve({
              message: `Headless virtual display started successfully (Display ID: ${this.currentDisplayId || "auto"}). App ${packageName} is running off-screen.`,
              displayId: this.currentDisplayId,
            });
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

      setTimeout(() => {
        if (!initialized) {
          initialized = true;
          this.isRunning = true;
          resolve({
            message: `Headless virtual display initialized (Display ID: ${this.currentDisplayId || "auto"}). App ${packageName} is running off-screen.`,
            displayId: this.currentDisplayId,
          });
        }
      }, 3000);
    });
  }

  /**
   * Tap on the headless virtual display.
   */
  public async tap(x: number, y: number): Promise<string> {
    await this.adb.ensureDevice();
    const targetId = this.currentDisplayId ?? 0;
    const cmd = `input -d ${targetId} tap ${Math.round(x)} ${Math.round(y)}`;
    await this.adb.rootShell(cmd);
    return `Tapped at (${x}, ${y}) on headless virtual display ${targetId}`;
  }

  /**
   * Swipe on the headless virtual display.
   */
  public async swipe(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    durationMs = 300
  ): Promise<string> {
    await this.adb.ensureDevice();
    const targetId = this.currentDisplayId ?? 0;
    const cmd = `input -d ${targetId} swipe ${Math.round(x1)} ${Math.round(y1)} ${Math.round(x2)} ${Math.round(y2)} ${durationMs}`;
    await this.adb.rootShell(cmd);
    return `Swiped from (${x1}, ${y1}) to (${x2}, ${y2}) on headless virtual display ${targetId}`;
  }

  /**
   * Capture the latest rendered frame from the headless virtual display.
   */
  public async captureFrame(): Promise<{ base64: string; mimeType: string }> {
    if (!fs.existsSync(this.streamFilePath)) {
      throw new Error("No headless stream recorded yet. Make sure startHeadlessDisplay is running.");
    }

    const outFrame = path.join(
      os.tmpdir(),
      `headless_frame_${Date.now()}_${Math.random().toString(36).slice(2)}.png`
    );

    try {
      await execFileAsync(this.ffmpegPath, [
        "-sseof",
        "-1",
        "-i",
        this.streamFilePath,
        "-vframes",
        "1",
        outFrame,
        "-y",
      ]);
    } catch {
      await execFileAsync(this.ffmpegPath, [
        "-i",
        this.streamFilePath,
        "-vframes",
        "1",
        outFrame,
        "-y",
      ]);
    }

    if (!fs.existsSync(outFrame)) {
      throw new Error("Failed to extract frame from headless stream.");
    }

    const buffer = fs.readFileSync(outFrame);
    try {
      fs.unlinkSync(outFrame);
    } catch {
      // ignore
    }

    return {
      base64: buffer.toString("base64"),
      mimeType: "image/png",
    };
  }

  /**
   * Stop the headless virtual display and release resources.
   */
  public async stopHeadlessDisplay(): Promise<{ message: string }> {
    if (this.currentProcess) {
      try {
        this.currentProcess.kill("SIGTERM");
      } catch {
        // ignore
      }
      this.currentProcess = undefined;
    }
    this.isRunning = false;
    this.currentDisplayId = undefined;
    this.currentPackageName = undefined;

    if (fs.existsSync(this.streamFilePath)) {
      try {
        fs.unlinkSync(this.streamFilePath);
      } catch {
        // ignore
      }
    }

    return { message: "Headless virtual display stopped." };
  }

  public getIsRunning(): boolean {
    return this.isRunning;
  }
}
