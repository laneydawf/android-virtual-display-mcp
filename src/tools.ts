import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { AdbClient } from "./adb/client.js";
import { InputManager, KEYCODE_MAP } from "./adb/input.js";
import { ScrcpyHeadlessManager } from "./adb/headless.js";
import { DiagnosticsManager } from "./adb/diag.js";
import { NotificationManager } from "./adb/notification.js";

export function registerTools(
  server: McpServer,
  adb: AdbClient,
  inputMgr: InputManager,
  headlessMgr: ScrcpyHeadlessManager,
  diagMgr: DiagnosticsManager,
  notifMgr: NotificationManager
) {
  const requireTargetDisplayId = async (explicitId?: number): Promise<number> => {
    if (explicitId !== undefined) {
      return explicitId;
    }
    if (headlessMgr.getIsRunning()) {
      if (headlessMgr.getDisplayId() === undefined) {
        await headlessMgr.resolveSurfaceFlingerDisplayId();
      }
      const tid = headlessMgr.getDisplayId();
      if (tid !== undefined) {
        return tid;
      }
      throw new Error(
        "Headless virtual display is running but display ID could not be resolved. Please specify display_id."
      );
    }
    throw new Error(
      "Refusing operation: Headless virtual display is not running, and main display (Display 0) protection is active to prevent interrupting user."
    );
  };

  // 1. Headless App Execution
  server.tool(
    "start_headless_app",
    "Start an application on a scrcpy off-screen virtual display. Device/ROM support is required; startup changes an IME setting and writes a temporary recording.",
    {
      package_name: z
        .string()
        .describe("Package name to run headlessly (e.g. com.omarea.vtools, com.sankuai.meituan)"),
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

  // 2. Headless Screen Capture with Embedded Notification Routing (Pure In-Memory SurfaceFlinger)
  server.tool(
    "get_headless_screen",
    "Capture a PNG from the headless display through SurfaceFlinger without writing a PNG file, and bundle app notifications. The display lifecycle still writes a temporary recording.",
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
            .map((n) => {
              const actionsStr =
                n.actions && n.actions.length > 0
                  ? `\n  可操作按钮: [${n.actions.map((a) => a.title).join(", ")}]`
                  : "";
              return `- 标 题: ${n.title || "（无标题）"}\n  内 容: ${
                n.text || "（无详细文本）"
              }\n  通 道: ${n.channel || "default"}\n  Key: ${n.key}${actionsStr}`;
            })
            .join("\n\n");
      } else {
        notifDesc = "\n\n(副屏 App 当前未触发系统级通知或悬浮气泡)";
      }

      return {
        content: [
          {
            type: "text",
            text: `Captured headless off-screen virtual display frame (SurfaceFlinger in-memory).${notifDesc}`,
          },
          { type: "image", data: base64, mimeType },
        ],
      };
    }
  );

  // 3. Query App Notifications explicitly
  server.tool(
    "get_app_notifications",
    "Query active notifications posted by the app currently running on the headless display (or any specified package).",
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

  // 4. Interact with Notification (Click or Dismiss)
  server.tool(
    "interact_notification",
    "Click or dismiss an active notification using its key.",
    {
      key: z.string().describe("Notification key from get_app_notifications or get_headless_screen"),
      action: z
        .enum(["click", "dismiss"])
        .optional()
        .default("click")
        .describe("Action to perform: 'click' (default) or 'dismiss'"),
    },
    async ({ key, action }) => {
      const res = await notifMgr.interactNotification(key, action);
      return {
        content: [{ type: "text", text: res }],
      };
    }
  );

  // 5. Tap on Display
  server.tool(
    "tap",
    "Tap coordinates on an explicit display or the active headless display. Explicit display_id 0 is honored; omitting the ID without a running headless display is rejected.",
    {
      x: z.number().describe("X coordinate in pixels"),
      y: z.number().describe("Y coordinate in pixels"),
      display_id: z.number().optional().describe("Optional explicit display ID"),
    },
    async ({ x, y, display_id }) => {
      const targetId = await requireTargetDisplayId(display_id);
      const res = await inputMgr.tap(targetId, x, y);
      return { content: [{ type: "text", text: res }] };
    }
  );

  // 6. Swipe
  server.tool(
    "swipe",
    "Swipe from (x1, y1) to (x2, y2). Automatically routes to the headless virtual display if running.",
    {
      x1: z.number().describe("Start X coordinate"),
      y1: z.number().describe("Start Y coordinate"),
      x2: z.number().describe("End X coordinate"),
      y2: z.number().describe("End Y coordinate"),
      duration_ms: z.number().optional().default(300).describe("Swipe duration in ms"),
      display_id: z.number().optional().describe("Optional explicit display ID"),
    },
    async ({ x1, y1, x2, y2, duration_ms, display_id }) => {
      const targetId = await requireTargetDisplayId(display_id);
      const res = await inputMgr.swipe(targetId, x1, y1, x2, y2, duration_ms);
      return { content: [{ type: "text", text: res }] };
    }
  );

  // 7. Input Text
  server.tool(
    "input_text",
    "Input text into the focused element on the target display. Supports both ASCII and Chinese UTF-8.",
    {
      text: z.string().describe("Text string to input"),
      display_id: z.number().optional().describe("Optional explicit display ID"),
    },
    async ({ text, display_id }) => {
      const targetId = await requireTargetDisplayId(display_id);
      const res = await inputMgr.inputText(targetId, text);
      return {
        content: [{ type: "text", text: res }],
      };
    }
  );

  // 8. Press Key
  server.tool(
    "press_key",
    `Press a key on the target display (BACK, HOME, ENTER, APP_SWITCH, etc.). Supported: ${Object.keys(
      KEYCODE_MAP
    ).join(", ")}.`,
    {
      key: z.string().describe("Key name or keycode"),
      display_id: z.number().optional().describe("Optional explicit display ID"),
    },
    async ({ key, display_id }) => {
      const targetId = await requireTargetDisplayId(display_id);
      const res = await inputMgr.pressKey(targetId, key);
      return {
        content: [{ type: "text", text: res }],
      };
    }
  );

  // 9. Stop Headless Display
  server.tool(
    "stop_headless_display",
    "Stop the tracked scrcpy virtual-display process and attempt to remove its temporary recording. Other applications and the changed IME setting are not restored.",
    {},
    async () => {
      const res = await headlessMgr.stopHeadlessDisplay();
      return {
        content: [{ type: "text", text: res.message }],
      };
    }
  );

  // 10. Pure Headless System Health & CPU Diagnostics
  server.tool(
    "get_system_health",
    "Inspect phone CPU frequencies (per-core), top processes, battery, and temperature completely headless. Works even if phone screen is locked or turned off.",
    {},
    async () => {
      const report = await diagMgr.getSystemHealth();
      return {
        content: [{ type: "text", text: JSON.stringify(report, null, 2) }],
      };
    }
  );

  // 11. List connected devices
  server.tool(
    "list_devices",
    "List all connected Android devices with their serial numbers and states.",
    {},
    async () => {
      const devices = await adb.getConnectedDevices();
      return {
        content: [{ type: "text", text: JSON.stringify(devices, null, 2) }],
      };
    }
  );

  // 12. Select active device
  server.tool(
    "select_device",
    "Select an Android device by its serial number to be used for subsequent commands.",
    {
      serial: z.string().describe("Device serial number from list_devices"),
    },
    async ({ serial }) => {
      adb.setSerial(serial);
      return {
        content: [{ type: "text", text: `Selected target device: ${serial}` }],
      };
    }
  );

  // 13. Stop App
  server.tool(
    "stop_app",
    "Force-stop an application package.",
    {
      package_name: z.string().describe("Package name to force-stop"),
    },
    async ({ package_name }) => {
      await adb.rootShell(`am force-stop ${package_name}`);
      return {
        content: [{ type: "text", text: `App ${package_name} force-stopped.` }],
      };
    }
  );
}
