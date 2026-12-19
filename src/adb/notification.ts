import { AdbClient } from "./client.js";

export interface AppNotification {
  pkg: string;
  key: string;
  channel?: string;
  title?: string;
  text?: string;
  tickerText?: string;
  category?: string;
  isOngoing?: boolean;
}

export class NotificationManager {
  private adb: AdbClient;

  constructor(adb: AdbClient) {
    this.adb = adb;
  }

  /**
   * Extract all active notifications specifically posted by a package.
   */
  public async getAppNotifications(packageName?: string): Promise<AppNotification[]> {
    await this.adb.ensureDevice();
    const dump = await this.adb.shell("dumpsys notification --noredact");

    const records: AppNotification[] = [];
    const blocks = dump.split(/NotificationRecord\(/g).slice(1);

    for (const block of blocks) {
      const pkgMatch = block.match(/pkg=([^\s]+)/);
      const keyMatch = block.match(/key=([^\s\)]+)/);
      const channelMatch = block.match(/channel=([^\s]+)/);
      const titleMatch = block.match(/android\.title=String\s*\((.*?)\)/);
      const textMatch = block.match(/android\.text=String\s*\((.*?)\)/);
      const flagsMatch = block.match(/flags=([^\s]+)/);

      const pkg = pkgMatch ? pkgMatch[1] : "";
      const key = keyMatch ? keyMatch[1] : "";

      if (packageName && pkg !== packageName) {
        continue;
      }

      if (pkg) {
        records.push({
          pkg,
          key,
          channel: channelMatch ? channelMatch[1] : undefined,
          title: titleMatch ? titleMatch[1] : undefined,
          text: textMatch ? textMatch[1] : undefined,
          isOngoing: flagsMatch ? flagsMatch[1].includes("ONGOING_EVENT") : false,
        });
      }
    }

    return records;
  }
}
