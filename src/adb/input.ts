import { AdbClient } from "./client.js";

export const KEYCODE_MAP: Record<string, number> = {
  HOME: 3,
  BACK: 4,
  VOLUME_UP: 24,
  VOLUME_DOWN: 25,
  POWER: 26,
  CAMERA: 27,
  CLEAR: 28,
  A: 29,
  ENTER: 66,
  DEL: 67,
  BACKSPACE: 67,
  TAB: 61,
  SPACE: 62,
  NOTIFICATION: 83,
  ESCAPE: 111,
  FORWARD_DEL: 112,
  MOVE_HOME: 122,
  MOVE_END: 123,
  PAGE_UP: 92,
  PAGE_DOWN: 93,
  APP_SWITCH: 187, // Recents
  PASTE: 279,
  COPY: 278,
  CUT: 277,
};

export class InputManager {
  private adb: AdbClient;

  constructor(adb: AdbClient) {
    this.adb = adb;
  }

  /**
   * Tap on a specific coordinate on the specified display.
   */
  public async tap(displayId: number, x: number, y: number): Promise<string> {
    await this.adb.ensureDevice();
    const cmd = `input -d ${displayId} tap ${Math.round(x)} ${Math.round(y)}`;
    await this.adb.fastInput(cmd);
    return `Tapped at (${x}, ${y}) on display ${displayId}`;
  }

  /**
   * Double tap on a specific coordinate.
   */
  public async doubleTap(displayId: number, x: number, y: number): Promise<string> {
    await this.tap(displayId, x, y);
    await new Promise((r) => setTimeout(r, 100));
    await this.tap(displayId, x, y);
    return `Double tapped at (${x}, ${y}) on display ${displayId}`;
  }

  /**
   * Swipe from (x1, y1) to (x2, y2) on the specified display.
   */
  public async swipe(
    displayId: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    durationMs = 300
  ): Promise<string> {
    await this.adb.ensureDevice();
    const cmd = `input -d ${displayId} swipe ${Math.round(x1)} ${Math.round(y1)} ${Math.round(x2)} ${Math.round(y2)} ${durationMs}`;
    await this.adb.fastInput(cmd);
    return `Swiped from (${x1}, ${y1}) to (${x2}, ${y2}) [${durationMs}ms] on display ${displayId}`;
  }

  /**
   * Escape text safely for double-quoted POSIX shell arguments.
   */
  private escapeDoubleQuoted(value: string): string {
    return value.replace(/[\\"$`]/g, "\\$&");
  }

  /**
   * Type text into focused input field on the specified display.
   * Routes via clipboard paste to completely prevent soft keyboard (IME) composition popups.
   */
  public async inputText(displayId: number, text: string): Promise<string> {
    await this.adb.ensureDevice();

    try {
      const safeText = this.escapeDoubleQuoted(text);
      await this.adb.rootShell(`cmd clipboard set "${safeText}"`);
      await new Promise((r) => setTimeout(r, 80));
      await this.pressKey(displayId, 279); // PASTE keycode
      return `Pasted text "${text}" via clipboard on display ${displayId}`;
    } catch {
      const formatted = this.escapeDoubleQuoted(text.replace(/ /g, "%s"));
      await this.adb.fastInput(`input -d ${displayId} text "${formatted}"`);
      return `Sent text "${text}" to display ${displayId}`;
    }
  }

  /**
   * Send a key event to the specified display.
   */
  public async pressKey(displayId: number, key: string | number): Promise<string> {
    await this.adb.ensureDevice();

    let keyCode: number;
    if (typeof key === "number") {
      keyCode = key;
    } else {
      const upper = key.toUpperCase();
      keyCode = KEYCODE_MAP[upper] ?? parseInt(key, 10);
      if (isNaN(keyCode)) {
        throw new Error(`Unknown key event: "${key}". Available keys: ${Object.keys(KEYCODE_MAP).join(", ")}`);
      }
    }

    const cmd = `input -d ${displayId} keyevent ${keyCode}`;
    await this.adb.fastInput(cmd);
    return `Sent keycode ${keyCode} to display ${displayId}`;
  }
}
