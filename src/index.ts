#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { AdbClient } from "./adb/client.js";
import { InputManager } from "./adb/input.js";
import { ScrcpyHeadlessManager } from "./adb/headless.js";
import { DiagnosticsManager } from "./adb/diag.js";
import { NotificationManager } from "./adb/notification.js";
import { registerTools } from "./tools.js";

async function main() {
  const server = new McpServer({
    name: "adb-ai-virtual-display-v2",
    version: "2.0.0",
  });

  const adb = new AdbClient();
  const inputMgr = new InputManager(adb);
  const headlessMgr = new ScrcpyHeadlessManager(adb);
  const diagMgr = new DiagnosticsManager(adb);
  const notifMgr = new NotificationManager(adb);

  registerTools(server, adb, inputMgr, headlessMgr, diagMgr, notifMgr);

  const transport = new StdioServerTransport();
  await server.connect(transport);

  const shutdown = async () => {
    await headlessMgr.stopHeadlessDisplay().catch(() => {});
    adb.closePersistentShell();
    process.exit(0);
  };
  process.once("SIGINT", () => {
    void shutdown();
  });
  process.once("SIGTERM", () => {
    void shutdown();
  });

  console.error("ADB AI Pure Headless Virtual Display MCP Server v2.0.0 running on stdio");
}

main().catch((err) => {
  console.error("Fatal error starting MCP Server:", err);
  process.exit(1);
});
