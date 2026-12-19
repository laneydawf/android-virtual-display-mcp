import { AdbClient } from "./client.js";

export interface DisplayDetails {
  id: number;
  name: string;
  width: number;
  height: number;
  dpi: number;
  isDefault: boolean;
  surfaceFlingerId?: string;
  state?: string;
}

export class DisplayManager {
  private adb: AdbClient;
  private currentAiDisplayId?: number;

  constructor(adb: AdbClient) {
    this.adb = adb;
  }

  public getAiDisplayId(): number | undefined {
    return this.currentAiDisplayId;
  }

  public setAiDisplayId(id: number) {
    this.currentAiDisplayId = id;
  }

  /**
   * Get mapping of display names to 64-bit SurfaceFlinger display IDs.
   */
  public async getSurfaceFlingerDisplayIds(): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    try {
      const output = await this.adb.shell("dumpsys SurfaceFlinger --display-id");
      const lines = output.split(/\r?\n/);
      for (const line of lines) {
        // e.g.: Display 11529215048695081468 (Virtual display): displayName="scrcpy"
        const m = line.match(/Display\s+(\d+)\s+.*?:.*?displayName="([^"]*)"/);
        if (m) {
          const sfId = m[1];
          const name = m[2] || (line.includes("HWC display 0") ? "default" : "virtual");
          map.set(name, sfId);
          if (line.includes("HWC display 0")) {
            map.set("0", sfId);
          }
        }
      }
    } catch {
      // ignore
    }
    return map;
  }

  /**
   * List all current displays (physical and virtual).
   */
  public async listDisplays(): Promise<DisplayDetails[]> {
    await this.adb.ensureDevice();
    const dumpsysOutput = await this.adb.shell("dumpsys display");
    const sfMap = await this.getSurfaceFlingerDisplayIds();

    const displays: DisplayDetails[] = [];

    // Parse DisplayDeviceInfo or DisplayInfo
    const infoRegex = /DisplayInfo\{"([^"]+)".*?displayId (\d+).*?real (\d+) x (\d+).*?density (\d+).*?(?:state (ON|OFF|DOZE))?/gs;
    let match: RegExpExecArray | null;

    while ((match = infoRegex.exec(dumpsysOutput)) !== null) {
      const name = match[1];
      const id = parseInt(match[2], 10);
      const width = parseInt(match[3], 10);
      const height = parseInt(match[4], 10);
      const dpi = parseInt(match[5], 10);
      const state = match[6] || "UNKNOWN";

      if (!displays.some((d) => d.id === id)) {
        displays.push({
          id,
          name,
          width,
          height,
          dpi,
          isDefault: id === 0,
          surfaceFlingerId: sfMap.get(name) || (id === 0 ? sfMap.get("0") : undefined),
          state,
        });
      }
    }

    if (displays.length === 0) {
      const deviceInfoRegex = /DisplayDeviceInfo\{"([^"]+)":.*?(\d+) x (\d+).*?density (\d+).*?(?:state (ON|OFF|DOZE))?/g;
      let devMatch: RegExpExecArray | null;
      let fallbackId = 0;

      while ((devMatch = deviceInfoRegex.exec(dumpsysOutput)) !== null) {
        const name = devMatch[1];
        const width = parseInt(devMatch[2], 10);
        const height = parseInt(devMatch[3], 10);
        const dpi = parseInt(devMatch[4], 10);
        const state = devMatch[5] || "ON";

        displays.push({
          id: fallbackId,
          name,
          width,
          height,
          dpi,
          isDefault: fallbackId === 0,
          surfaceFlingerId: sfMap.get(name) || (fallbackId === 0 ? sfMap.get("0") : undefined),
          state,
        });
        fallbackId++;
      }
    }

    // Default fallback
    if (displays.length === 0) {
      displays.push({
        id: 0,
        name: "Default Screen",
        width: 1080,
        height: 1920,
        dpi: 420,
        isDefault: true,
      });
    }

    return displays;
  }
}
