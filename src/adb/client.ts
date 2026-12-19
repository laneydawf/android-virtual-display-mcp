import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { Buffer } from "node:buffer";

const execFileAsync = promisify(execFile);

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

  constructor(
    adbPath = process.env.ADB_PATH || "adb",
    serial = process.env.ADB_DEVICE_SERIAL
  ) {
    this.adbPath = adbPath;
    this.currentSerial = serial;
  }

  public setSerial(serial?: string) {
    this.currentSerial = serial;
    this.hasRoot = null;
  }

  public getSerial(): string | undefined {
    return this.currentSerial;
  }

  private buildArgs(args: string[]): string[] {
    if (this.currentSerial) {
      return ["-s", this.currentSerial, ...args];
    }
    return args;
  }

  /**
   * Execute an adb command and return trimmed stdout string.
   */
  public async exec(args: string[]): Promise<string> {
    const fullArgs = this.buildArgs(args);
    try {
      const { stdout } = await execFileAsync(this.adbPath, fullArgs, {
        encoding: "utf-8",
        maxBuffer: 20 * 1024 * 1024,
      });
      return stdout.trim();
    } catch (err: any) {
      const stderr = err.stderr ? err.stderr.trim() : "";
      throw new Error(`ADB command failed: adb ${fullArgs.join(" ")}\n${stderr || err.message}`);
    }
  }

  /**
   * Execute an adb shell command.
   */
  public async shell(command: string): Promise<string> {
    return this.exec(["shell", command]);
  }

  /**
   * Check if root (su) is available on the device.
   */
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

  /**
   * Execute a command with root privileges if available, else normal shell.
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
   * Execute adb command and return raw Buffer.
   */
  public async execBinary(args: string[]): Promise<Buffer> {
    const fullArgs = this.buildArgs(args);
    return new Promise<Buffer>((resolve, reject) => {
      const proc = spawn(this.adbPath, fullArgs);
      const chunks: Buffer[] = [];
      const errorChunks: Buffer[] = [];

      proc.stdout.on("data", (chunk: Buffer) => {
        chunks.push(chunk);
      });

      proc.stderr.on("data", (chunk: Buffer) => {
        errorChunks.push(chunk);
      });

      proc.on("error", (err: Error) => {
        reject(err);
      });

      proc.on("close", (code: number | null) => {
        if (code === 0) {
          resolve(Buffer.concat(chunks));
        } else {
          const stderr = Buffer.concat(errorChunks).toString("utf-8");
          reject(new Error(`ADB command failed with exit code ${code}: adb ${fullArgs.join(" ")}\n${stderr}`));
        }
      });
    });
  }

  /**
   * List connected devices.
   */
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

  /**
   * Ensure a device is available.
   */
  public async ensureDevice(): Promise<string> {
    if (this.currentSerial) {
      return this.currentSerial;
    }
    const devices = await this.getConnectedDevices();
    const authorized = devices.filter((d) => d.state === "device");

    if (authorized.length === 0) {
      throw new Error("No authorized Android devices found via ADB. Please connect a device with USB/Wireless Debugging enabled.");
    }

    if (authorized.length === 1) {
      this.currentSerial = authorized[0].serial;
      return this.currentSerial;
    }

    throw new Error(
      `Multiple devices detected (${authorized.map((d) => d.serial).join(", ")}). Please select one using select_device.`
    );
  }
}
