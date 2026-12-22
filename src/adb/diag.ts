import { AdbClient } from "./client.js";

export interface CpuFreqInfo {
  core: string;
  mhz: number;
}

export interface ThermalZoneInfo {
  type: string;
  tempC: number;
}

export interface SystemHealthReport {
  cpuUsagePercentage?: number;
  cpuFrequencies: CpuFreqInfo[];
  topProcesses: { pid: string; name: string; cpu: string; mem: string }[];
  battery: {
    level?: string;
    temperature?: string;
    voltage?: string;
    status?: string;
  };
  thermal: ThermalZoneInfo[];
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

    // 1. Query CPU frequencies from sysfs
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

    // 2. Top processes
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

    // 3. Battery statistics
    const batteryDump = await this.adb.shell("dumpsys battery");
    const levelMatch = batteryDump.match(/level:\s*(\d+)/);
    const tempMatch = batteryDump.match(/temperature:\s*(\d+)/);
    const voltMatch = batteryDump.match(/voltage:\s*(\d+)/);
    const statusMatch = batteryDump.match(/status:\s*(\d+)/);

    const statusMap: Record<string, string> = {
      "1": "Unknown",
      "2": "Charging",
      "3": "Discharging",
      "4": "Not charging",
      "5": "Full",
    };

    const battery = {
      level: levelMatch ? `${levelMatch[1]}%` : undefined,
      temperature: tempMatch ? `${(parseInt(tempMatch[1], 10) / 10).toFixed(1)}°C` : undefined,
      voltage: voltMatch ? `${(parseInt(voltMatch[1], 10) / 1000).toFixed(2)}V` : undefined,
      status: statusMatch ? statusMap[statusMatch[1]] || "Active" : undefined,
    };

    // 4. Thermal zones
    const thermalCmd = `
for z in /sys/class/thermal/thermal_zone[0-9]*; do
  t=$(cat $z/type 2>/dev/null)
  temp=$(cat $z/temp 2>/dev/null)
  if [ -n "$temp" ] && [ -n "$t" ]; then
    echo "$t:$temp"
  fi
done
`;
    const thermalOutput = await this.adb.rootShell(thermalCmd).catch(() => "");
    const thermal: ThermalZoneInfo[] = [];
    for (const line of thermalOutput.split(/\r?\n/)) {
      const parts = line.split(":");
      if (parts.length === 2) {
        const val = parseInt(parts[1], 10);
        const tempC = val > 1000 ? Math.round(val / 100) / 10 : val;
        thermal.push({
          type: parts[0],
          tempC,
        });
      }
    }

    return {
      cpuFrequencies,
      topProcesses,
      battery,
      thermal: thermal.slice(0, 10),
    };
  }
}
