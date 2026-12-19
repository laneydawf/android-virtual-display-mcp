import { AdbClient } from "./client.js";

/**
 * Escape a text payload so it stays literal inside a POSIX shell double-quoted
 * string that is itself passed to `adb shell` (i.e. a second layer of shell).
 *
 * The remote shell re-parses the string, so `$`, backtick, backslash and the
 * double quote must be escaped to prevent command/parameter expansion. A space
 * is emitted as `%s`, the only portable placeholder for `input text`.
 */
export function escapeInputText(text: string): string {
  return escapeDoubleQuoted(text.replace(/ /g, "%s"));
}

/** Escape a literal shell argument without changing clipboard spaces. */
export function escapeDoubleQuoted(text: string): string {
  return text.replace(/[\\"$`]/g, "\\$&");
}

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
    await this.adb.rootShell(cmd);
    return `Tapped at (${x}, ${y}) on display ${displayId}`;
  }

  /**
   * Double tap on a specific coordinate.
   */
  public async doubleTap(displayId: number, x: number, y: number): Promise<string> {
    await this.tap(displayId, x, y);
    await new Promise((r) => setTimeout(r, 120));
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
    await this.adb.rootShell(cmd);
    return `Swiped from (${x1}, ${y1}) to (${x2}, ${y2}) [${durationMs}ms] on display ${displayId}`;
  }

  /**
   * Type text into focused input field on the specified display.
   */
  public async inputText(displayId: number, text: string): Promise<string> {
    await this.adb.ensureDevice();

    const isPureAscii = /^[\x20-\x7E]*$/.test(text);

    if (isPureAscii) {
      const formatted = escapeInputText(text);
      const cmd = `input -d ${displayId} text "${formatted}"`;
      await this.adb.rootShell(cmd);
      return `Typed text "${text}" into display ${displayId}`;
    } else {
      try {
        const safeText = escapeDoubleQuoted(text);
        await this.adb.rootShell(`cmd clipboard set "${safeText}"`);
        await new Promise((r) => setTimeout(r, 100));
        await this.pressKey(displayId, 279);
        return `Pasted UTF-8 text "${text}" via clipboard on display ${displayId}`;
      } catch {
        const formatted = escapeInputText(text);
        await this.adb.rootShell(`input -d ${displayId} text "${formatted}"`);
        return `Sent text "${text}" to display ${displayId}`;
      }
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
    await this.adb.rootShell(cmd);
    return `Sent keycode ${keyCode} to display ${displayId}`;
  }
}
