import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { AdbClient } from "./adb/client.js";
import { DisplayManager } from "./adb/display.js";
import { InputManager, KEYCODE_MAP } from "./adb/input.js";
import { UiManager } from "./adb/ui.js";
import { ScrcpyHeadlessManager } from "./adb/headless.js";
import { DiagnosticsManager } from "./adb/diag.js";
import { NotificationManager } from "./adb/notification.js";

/**
 * Build an MCP server with every Android virtual-display tool registered.
 *
 * The server is created here (rather than inline in index.ts) so that the
 * non-device MCP protocol smoke test can drive the exact same tool surface
 * over an in-memory transport without launching the stdio entry point.
 */
export function createServer(): McpServer {
  const server = new McpServer({
    name: "android-virtual-display-mcp",
    version: "1.2.0",
  });

  const adb = new AdbClient();
  const displayMgr = new DisplayManager(adb);
  const inputMgr = new InputManager(adb);
  const uiMgr = new UiManager(adb);
  const headlessMgr = new ScrcpyHeadlessManager(adb);
  const diagMgr = new DiagnosticsManager(adb);
  const notifMgr = new NotificationManager(adb);

  registerTools(server, adb, displayMgr, inputMgr, uiMgr, headlessMgr, diagMgr, notifMgr);

  return server;
}

export function registerTools(
  server: McpServer,
  adb: AdbClient,
  displayMgr: DisplayManager,
  inputMgr: InputManager,
  uiMgr: UiManager,
  headlessMgr: ScrcpyHeadlessManager,
  diagMgr: DiagnosticsManager,
  notifMgr: NotificationManager
) {
  /**
   * Resolve which display an operation should target.
   *
   * Precedence: an explicit `display_id`, then the running headless display,
   * then a display ID selected manually via `set_active_display`, and
   * finally physical display 0 (the user's main screen). The final fallback to
   * 0 means callers that never created or selected a display WILL act on the
   * primary screen; this is a known v1 limitation documented in the README.
   */
  const resolveDisplayId = (explicitId?: number): number => {
    if (explicitId !== undefined) return explicitId;
    if (headlessMgr.getIsRunning() && headlessMgr.getDisplayId() !== undefined) {
      return headlessMgr.getDisplayId()!;
    }
    if (displayMgr.getAiDisplayId() !== undefined) {
      return displayMgr.getAiDisplayId()!;
    }
    return 0;
  };

  // ==========================================
  // 1. Device Management Tools
  // ==========================================

  server.tool(
    "list_devices",
    "List all connected Android devices with their serial numbers, connection states, and model info.",
    {},
    async () => {
      const devices = await adb.getConnectedDevices();
      return {
        content: [{ type: "text", text: JSON.stringify(devices, null, 2) }],
      };
    }
  );

  server.tool(
    "select_device",
    "Select an Android device by its serial number to be used for all subsequent ADB commands.",
    {
      serial: z.string().describe("Target device serial number from list_devices"),
    },
    async ({ serial }) => {
      adb.setSerial(serial);
      return {
        content: [{ type: "text", text: `Selected target device: ${serial}` }],
      };
    }
  );

  // ==========================================
  // 2. Display Inspection & App UI Tools
  // ==========================================

  server.tool(
    "list_displays",
    "List all active physical and virtual displays on the device along with their IDs, resolution, DPI, SurfaceFlinger ID and states.",
    {},
    async () => {
      const displays = await displayMgr.listDisplays();
      return {
        content: [{ type: "text", text: JSON.stringify(displays, null, 2) }],
      };
    }
  );

  server.tool(
    "set_active_display",
    "Manually specify the active virtual display ID to route operations to.",
    {
      display_id: z.number().describe("Display ID to set as active target"),
    },
    async ({ display_id }) => {
      displayMgr.setAiDisplayId(display_id);
      return {
        content: [{ type: "text", text: `Active AI display set to Display ID: ${display_id}` }],
      };
    }
  );

  server.tool(
    "launch_app",
    "Launch an application package/activity on a specific display (or the active virtual display).",
    {
      package_name: z.string().describe("Package name (e.g. com.sankuai.meituan)"),
      activity_name: z.string().optional().describe("Optional specific activity name"),
      display_id: z.number().optional().describe("Optional explicit display ID. Defaults to active virtual display."),
    },
    async ({ package_name, activity_name, display_id }) => {
      const targetId = resolveDisplayId(display_id);
      const res = await uiMgr.launchApp(targetId, package_name, activity_name);
      return {
        content: [{ type: "text", text: res }],
      };
    }
  );

  server.tool(
    "get_screen_view",
    "Capture screenshot of the specified display (or active virtual display) using ADB screencap and return it as an image.",
    {
      display_id: z.number().optional().describe("Optional explicit display ID. Defaults to active virtual display."),
    },
    async ({ display_id }) => {
      const targetId = resolveDisplayId(display_id);
      const { base64, mimeType, byteSize } = await uiMgr.takeScreenshot(targetId);
      return {
        content: [
          { type: "text", text: `Screenshot captured from Display ${targetId} (${byteSize} bytes).` },
          { type: "image", data: base64, mimeType },
        ],
      };
    }
  );

  server.tool(
    "dump_ui_hierarchy",
    "Dump UI accessibility layout hierarchy (XML) for the specified display (or active virtual display).",
    {
      display_id: z.number().optional().describe("Optional explicit display ID. Defaults to active virtual display."),
    },
    async ({ display_id }) => {
      const targetId = resolveDisplayId(display_id);
      const xml = await uiMgr.dumpUiHierarchy(targetId);
      return {
        content: [{ type: "text", text: xml }],
      };
    }
  );

  server.tool(
    "get_foreground_app",
    "Get the package name and activity currently in the foreground of the specified display.",
    {
      display_id: z.number().optional().describe("Optional explicit display ID. Defaults to active virtual display."),
    },
    async ({ display_id }) => {
      const targetId = resolveDisplayId(display_id);
      const info = await uiMgr.getForegroundApp(targetId);
      return {
        content: [{ type: "text", text: JSON.stringify(info, null, 2) }],
      };
    }
  );

  // ==========================================
  // 3. Truly Headless Virtual Display Tools (Scrcpy + FFmpeg Mode)
  // ==========================================

  server.tool(
    "start_headless_app",
    "Launch an application into an off-screen virtual display (via scrcpy headless mode). Requires the external scrcpy and ffmpeg binaries.",
    {
      package_name: z.string().describe("Package name to run headlessly (e.g. com.omarea.vtools, com.sankuai.meituan)"),
      width: z.number().optional().default(1080).describe("Virtual display width (default: 1080)"),
      height: z.number().optional().default(1920).describe("Virtual display height (default: 1920)"),
      dpi: z.number().optional().default(320).describe("Virtual display DPI (default: 320)"),
    },
    async ({ package_name, width, height, dpi }) => {
      const res = await headlessMgr.startHeadlessDisplay(package_name, width, height, dpi);
      return {
        content: [{ type: "text", text: res.message }],
      };
    }
  );

  server.tool(
    "get_headless_screen",
    "Capture a frame from the running headless off-screen virtual display, and automatically bundle active system notifications emitted by this background app.",
    {},
    async () => {
      const { base64, mimeType } = await headlessMgr.captureFrame();
      const currentPkg = headlessMgr.getCurrentPackage();
      const notifs = await notifMgr.getAppNotifications(currentPkg);

      let notifDesc = "";
      if (notifs.length > 0) {
        notifDesc =
          `\n\n📢 【副屏 App 当前关联的实时通知】:\n` +
          notifs
            .map(
              (n) =>
                `- 标 题: ${n.title || "（无标题）"}\n  内 容: ${n.text || "（无详细文本）"}\n  通 道: ${n.channel || "default"}`
            )
            .join("\n");
      } else {
        notifDesc = "\n\n(副屏 App 当前未触发系统通知或气泡)";
      }

      return {
        content: [
          {
            type: "text",
            text: `Captured headless off-screen virtual display frame.${notifDesc}`,
          },
          { type: "image", data: base64, mimeType },
        ],
      };
    }
  );

  server.tool(
    "stop_headless_display",
    "Stop the headless off-screen virtual display and clean up background processes.",
    {},
    async () => {
      const res = await headlessMgr.stopHeadlessDisplay();
      return {
        content: [{ type: "text", text: res.message }],
      };
    }
  );

  server.tool(
    "get_app_notifications",
    "Query active notifications posted by the app currently running on the headless display (or any specified package). Note: --noredact may expose sensitive notification content.",
    {
      package_name: z
        .string()
        .optional()
        .describe("Optional package name. Defaults to current headless app."),
    },
    async ({ package_name }) => {
      const targetPkg = package_name || headlessMgr.getCurrentPackage();
      const notifs = await notifMgr.getAppNotifications(targetPkg);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                targetPackage: targetPkg || "ALL",
                count: notifs.length,
                notifications: notifs,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  // ==========================================
  // 4. Input & Gesture Automation Tools
  // ==========================================

  server.tool(
    "tap",
    "Tap on screen coordinates (x, y). Routes to the active headless display or virtual display; if none is active it falls back to the physical main display (0), so select or create a display first.",
    {
      x: z.number().describe("X coordinate in pixels"),
      y: z.number().describe("Y coordinate in pixels"),
      display_id: z.number().optional().describe("Optional explicit display ID"),
    },
    async ({ x, y, display_id }) => {
      const targetId = resolveDisplayId(display_id);
      const res = await inputMgr.tap(targetId, x, y);
      return { content: [{ type: "text", text: res }] };
    }
  );

  server.tool(
    "double_tap",
    "Double tap on screen coordinates (x, y). Routes to the active headless display or virtual display (falling back to display 0 when none is active).",
    {
      x: z.number().describe("X coordinate in pixels"),
      y: z.number().describe("Y coordinate in pixels"),
      display_id: z.number().optional().describe("Optional explicit display ID"),
    },
    async ({ x, y, display_id }) => {
      const targetId = resolveDisplayId(display_id);
      const res = await inputMgr.doubleTap(targetId, x, y);
      return { content: [{ type: "text", text: res }] };
    }
  );

  server.tool(
    "swipe",
    "Swipe from (x1, y1) to (x2, y2). Routes to the active headless display or virtual display (falling back to display 0 when none is active).",
    {
      x1: z.number().describe("Start X coordinate"),
      y1: z.number().describe("Start Y coordinate"),
      x2: z.number().describe("End X coordinate"),
      y2: z.number().describe("End Y coordinate"),
      duration_ms: z.number().optional().default(300).describe("Swipe duration in ms"),
      display_id: z.number().optional().describe("Optional explicit display ID"),
    },
    async ({ x1, y1, x2, y2, duration_ms, display_id }) => {
      const targetId = resolveDisplayId(display_id);
      const res = await inputMgr.swipe(targetId, x1, y1, x2, y2, duration_ms);
      return { content: [{ type: "text", text: res }] };
    }
  );

  server.tool(
    "input_text",
    "Input text into the focused element on the target display. Supports ASCII and non-ASCII text; non-ASCII uses a clipboard-paste fallback.",
    {
      text: z.string().describe("Text string to input"),
      display_id: z.number().optional().describe("Optional explicit display ID"),
    },
    async ({ text, display_id }) => {
      const targetId = resolveDisplayId(display_id);
      const res = await inputMgr.inputText(targetId, text);
      return {
        content: [{ type: "text", text: res }],
      };
    }
  );

  server.tool(
    "press_key",
    `Press a key on the target display (BACK, HOME, ENTER, APP_SWITCH, etc.). Supported keys: ${Object.keys(KEYCODE_MAP).join(", ")}.`,
    {
      key: z.string().describe("Key name (e.g. BACK, HOME, ENTER) or numeric Android keycode"),
      display_id: z.number().optional().describe("Optional explicit display ID"),
    },
    async ({ key, display_id }) => {
      const targetId = resolveDisplayId(display_id);
      const res = await inputMgr.pressKey(targetId, key);
      return {
        content: [{ type: "text", text: res }],
      };
    }
  );

  server.tool(
    "stop_app",
    "Force-stop an application package via ADB am force-stop.",
    {
      package_name: z.string().describe("Package name to force-stop"),
    },
    async ({ package_name }) => {
      const res = await uiMgr.stopApp(package_name);
      return {
        content: [{ type: "text", text: res }],
      };
    }
  );

  // ==========================================
  // 5. System Health & Hardware Diagnostics
  // ==========================================

  server.tool(
    "get_system_health",
    "Inspect phone CPU frequencies (per-core, read from sysfs), top running processes, and battery stats. Works even if the phone screen is locked or turned off.",
    {},
    async () => {
      const report = await diagMgr.getSystemHealth();
      return {
        content: [{ type: "text", text: JSON.stringify(report, null, 2) }],
      };
    }
  );
}
