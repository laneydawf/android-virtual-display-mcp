import { AdbClient } from "./client.js";

export interface NotificationAction {
  title: string;
  index: number;
}

export interface AppNotification {
  pkg: string;
  key: string;
  id?: string;
  channel?: string;
  title?: string;
  text?: string;
  tickerText?: string;
  category?: string;
  isOngoing?: boolean;
  actions?: NotificationAction[];
  postTime?: string;
}

export class NotificationManager {
  private adb: AdbClient;

  constructor(adb: AdbClient) {
    this.adb = adb;
  }

  /**
   * Extract all active notifications specifically posted by a package (or all packages if unspecified).
   */
  public async getAppNotifications(packageName?: string): Promise<AppNotification[]> {
    await this.adb.ensureDevice();
    const dump = await this.adb.shell("dumpsys notification --noredact");

    const records: AppNotification[] = [];
    const blocks = dump.split(/NotificationRecord\(/g).slice(1);

    for (const block of blocks) {
      const pkgMatch = block.match(/pkg=([^\s]+)/);
      const keyMatch = block.match(/key=([^\s\)]+)/);
      const idMatch = block.match(/id=(-?\d+)/);
      const channelMatch = block.match(/channel=([^\s]+)/);
      const titleMatch = block.match(/android\.title=String\s*\((.*?)\)/);
      const textMatch = block.match(/android\.text=String\s*\((.*?)\)/);
      const tickerMatch = block.match(/tickerText=(.*?)(?:\n|$)/);
      const flagsMatch = block.match(/flags=([^\s]+)/);
      const categoryMatch = block.match(/category=([^\s]+)/);
      const postTimeMatch = block.match(/postTime=([^\s]+)/);

      const pkg = pkgMatch ? pkgMatch[1] : "";
      const key = keyMatch ? keyMatch[1] : "";

      if (packageName && pkg !== packageName) {
        continue;
      }

      if (pkg) {
        // Parse notification actions: e.g. actions={ [0] "允许" -> PendingIntent... }
        const actions: NotificationAction[] = [];
        const actionMatches = block.matchAll(/\[(\d+)\]\s*"([^"]+)"/g);
        for (const am of actionMatches) {
          actions.push({
            index: parseInt(am[1], 10),
            title: am[2],
          });
        }

        records.push({
          pkg,
          key,
          id: idMatch ? idMatch[1] : undefined,
          channel: channelMatch ? channelMatch[1] : undefined,
          title: titleMatch ? titleMatch[1] : undefined,
          text: textMatch ? textMatch[1] : undefined,
          tickerText: tickerMatch ? tickerMatch[1].trim() : undefined,
          category: categoryMatch ? categoryMatch[1] : undefined,
          isOngoing: flagsMatch ? flagsMatch[1].includes("ONGOING_EVENT") : false,
          actions: actions.length > 0 ? actions : undefined,
          postTime: postTimeMatch ? postTimeMatch[1] : undefined,
        });
      }
    }

    return records;
  }

  /**
   * Escape a value for safe interpolation inside a double-quoted POSIX shell
   * argument. Notification keys commonly contain characters such as `|`, `$`,
   * backticks, and quotes, so they must not be interpolated verbatim.
   */
  private escapeDoubleQuoted(value: string): string {
    return value.replace(/[\\"$`]/g, "\\$&");
  }

  /**
   * Attempt to click or dismiss a notification by key.
   */
  public async interactNotification(key: string, action: "click" | "dismiss" = "click"): Promise<string> {
    await this.adb.ensureDevice();
    const safeKey = this.escapeDoubleQuoted(key);
    try {
      if (action === "dismiss") {
        await this.adb.rootShell(`cmd notification dismiss "${safeKey}"`);
        return `Notification ${key} dismissed.`;
      } else {
        await this.adb.rootShell(`cmd statusbar click-notification "${safeKey}"`);
        return `Notification ${key} clicked.`;
      }
    } catch (err: any) {
      throw new Error(`Failed to ${action} notification ${key}: ${err.message}`);
    }
  }
}
