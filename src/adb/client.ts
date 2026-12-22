import { execFile, spawn, ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { Buffer } from "node:buffer";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUNDLED_ADB = path.resolve(
  __dirname,
  process.platform === "win32" ? "../../bin/adb.exe" : "../../bin/adb"
);

export const DEFAULT_ADB_PATH =
  process.env.ADB_PATH || (fs.existsSync(BUNDLED_ADB) ? BUNDLED_ADB : "adb");

export interface DeviceInfo {
  serial: string;
  state: string;
  model?: string;
  product?: string;
  device?: string;
}

export class AdbClient {
  private adbPath: string;
  private currentSerial?: string;
  private hasRoot: boolean | null = null;
  private persistentShell?: ChildProcess;

  constructor(adbPath = DEFAULT_ADB_PATH, serial?: string) {
    this.adbPath = adbPath;
    this.currentSerial = serial;
  }

  public setSerial(serial?: string) {
    this.currentSerial = serial;
    this.hasRoot = null;
    this.closePersistentShell();
  }

  public getSerial(): string | undefined {
    return this.currentSerial;
  }

  public getAdbPath(): string {
    return this.adbPath;
  }

  private buildArgs(args: string[]): string[] {
    if (this.currentSerial) {
      return ["-s", this.currentSerial, ...args];
    }
    return args;
  }

  /**
   * Standard text command execution.
   */
  public async exec(args: string[]): Promise<string> {
    const fullArgs = this.buildArgs(args);
    try {
      const { stdout } = await execFileAsync(this.adbPath, fullArgs, {
        encoding: "utf-8",
        maxBuffer: 30 * 1024 * 1024,
      });
      return stdout.trim();
    } catch (err: any) {
      const stderr = err.stderr ? err.stderr.trim() : "";
      throw new Error(`ADB command failed: adb ${fullArgs.join(" ")}\n${stderr || err.message}`);
    }
  }

  /**
   * Binary command execution (used for streaming screencap bytes).
   */
  public async execBinary(args: string[]): Promise<Buffer> {
    const fullArgs = this.buildArgs(args);
    try {
      const { stdout } = await execFileAsync(this.adbPath, fullArgs, {
        encoding: "buffer",
        maxBuffer: 50 * 1024 * 1024,
      });
      return stdout as Buffer;
    } catch (err: any) {
      const stderr = err.stderr ? err.stderr.toString("utf-8").trim() : "";
      throw new Error(`ADB binary command failed: adb ${fullArgs.join(" ")}\n${stderr || err.message}`);
    }
  }

  public async shell(command: string): Promise<string> {
    return this.exec(["shell", command]);
  }

  /**
   * Fast root or normal shell execution.
   */
  public async rootShell(command: string): Promise<string> {
    const isRoot = await this.checkRoot();
    if (isRoot) {
      const escaped = command.replace(/'/g, "'\\''");
      return this.shell(`su -c '${escaped}'`);
    }
    return this.shell(command);
  }

  /**
   * Fast-path injection for touch/input via interactive persistent shell.
   * Avoids the ~200ms process startup latency on repeated taps.
   */
  public async fastInput(command: string): Promise<void> {
    const isRoot = await this.checkRoot();
    const cmdToRun = isRoot ? `su -c '${command.replace(/'/g, "'\\''")}'` : command;

    if (!this.persistentShell || this.persistentShell.killed || this.persistentShell.exitCode !== null) {
      await this.ensureDevice();
      const args = this.buildArgs(["shell"]);
      this.persistentShell = spawn(this.adbPath, args);
      this.persistentShell.on("error", () => {
        this.persistentShell = undefined;
      });
      this.persistentShell.on("close", () => {
        this.persistentShell = undefined;
      });
    }

    if (this.persistentShell.stdin?.writable) {
      this.persistentShell.stdin.write(`${cmdToRun}\n`);
    } else {
      await this.rootShell(command);
    }
  }

  public closePersistentShell() {
    if (this.persistentShell) {
      try {
        this.persistentShell.stdin?.write("exit\n");
        this.persistentShell.kill();
      } catch {
        // ignore
      }
      this.persistentShell = undefined;
    }
  }

  public async checkRoot(): Promise<boolean> {
    if (this.hasRoot !== null) {
      return this.hasRoot;
    }
    try {
      const res = await this.shell("su -c id || su 0 id");
      this.hasRoot = res.includes("uid=0");
    } catch {
      this.hasRoot = false;
    }
    return this.hasRoot;
  }

  public async getConnectedDevices(): Promise<DeviceInfo[]> {
    const output = await this.exec(["devices", "-l"]);
    const lines = output.split(/\r?\n/).slice(1);
    const devices: DeviceInfo[] = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const parts = trimmed.split(/\s+/);
      if (parts.length >= 2) {
        const serial = parts[0];
        const state = parts[1];
        const info: DeviceInfo = { serial, state };

        for (let i = 2; i < parts.length; i++) {
          const [key, val] = parts[i].split(":");
          if (key === "model") info.model = val;
          if (key === "product") info.product = val;
          if (key === "device") info.device = val;
        }

        devices.push(info);
      }
    }

    return devices;
  }

  public async ensureDevice(): Promise<string> {
    if (this.currentSerial) {
      return this.currentSerial;
    }
    let devices = await this.getConnectedDevices();
    let authorized = devices.filter((d) => d.state === "device");

    if (authorized.length === 0) {
      const targetToConnect =
        process.env.ADB_DEVICE ||
        process.env.ANDROID_SERIAL ||
        process.env.ADB_DEVICE_SERIAL;
      if (targetToConnect) {
        try {
          await this.exec(["connect", targetToConnect]);
          devices = await this.getConnectedDevices();
          authorized = devices.filter((d) => d.state === "device");
        } catch {
          // ignore
        }
      }
    }

    if (authorized.length === 0) {
      throw new Error("No authorized Android devices found via ADB. Please connect a device via USB or Wireless Debugging.");
    }

    this.currentSerial = authorized[0].serial;
    return this.currentSerial;
  }
}
