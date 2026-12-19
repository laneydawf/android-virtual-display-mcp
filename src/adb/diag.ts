import { AdbClient } from "./client.js";

export interface CpuFreqInfo {
  core: string;
  mhz: number;
}

export interface SystemHealthReport {
  cpuUsagePercentage?: number;
  cpuFrequencies: CpuFreqInfo[];
  topProcesses: { pid: string; name: string; cpu: string; mem: string }[];
  battery: {
    level?: string;
    temperature?: string;
    voltage?: string;
    currentNow?: string;
  };
  /** Always empty in v1: thermal-zone sampling is not implemented. */
  thermal: { zone: string; tempC: number }[];
}

export class DiagnosticsManager {
  private adb: AdbClient;

  constructor(adb: AdbClient) {
    this.adb = adb;
  }

  /**
   * Get comprehensive CPU, thermal and battery statistics completely headless (works with screen off).
   */
  public async getSystemHealth(): Promise<SystemHealthReport> {
    await this.adb.ensureDevice();

    // Query CPU frequencies from sysfs
    const freqCmd = `
for f in /sys/devices/system/cpu/cpu[0-9]*/cpufreq/scaling_cur_freq; do
  freq=$(cat $f 2>/dev/null)
  cpu=$(echo $f | cut -d/ -f6)
  if [ -n "$freq" ]; then
    echo "$cpu:$((freq / 1000))"
  fi
done
`;
    const freqOutput = await this.adb.rootShell(freqCmd);
    const cpuFrequencies: CpuFreqInfo[] = [];
    for (const line of freqOutput.split(/\r?\n/)) {
      const parts = line.split(":");
      if (parts.length === 2) {
        cpuFrequencies.push({
          core: parts[0],
          mhz: parseInt(parts[1], 10),
        });
      }
    }

    // Top processes
    const topOutput = await this.adb.shell("top -b -n 1 | head -n 12");
    const topProcesses: { pid: string; name: string; cpu: string; mem: string }[] = [];
    for (const line of topOutput.split(/\r?\n/).slice(4)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 9) {
        topProcesses.push({
          pid: parts[0],
          name: parts[parts.length - 1],
          cpu: parts[parts.length - 4] + "%",
          mem: parts[parts.length - 3] + "%",
        });
      }
    }

    // Battery & Thermal
    const batteryDump = await this.adb.shell("dumpsys battery");
    const levelMatch = batteryDump.match(/level:\s*(\d+)/);
    const tempMatch = batteryDump.match(/temperature:\s*(\d+)/);
    const voltMatch = batteryDump.match(/voltage:\s*(\d+)/);

    const battery = {
      level: levelMatch ? `${levelMatch[1]}%` : undefined,
      temperature: tempMatch ? `${(parseInt(tempMatch[1], 10) / 10).toFixed(1)}°C` : undefined,
      voltage: voltMatch ? `${(parseInt(voltMatch[1], 10) / 1000).toFixed(2)}V` : undefined,
    };

    return {
      cpuFrequencies,
      topProcesses,
      battery,
      thermal: [],
    };
  }
}
