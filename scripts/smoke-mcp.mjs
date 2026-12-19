#!/usr/bin/env node
// Device-free MCP protocol smoke test.
//
// Drives the real MCP server over an in-memory transport and performs a full
// initialize handshake plus a tools/list query. It never touches ADB, a device,
// scrcpy, or ffmpeg: no tool handler is invoked, so ADB path resolution is
// irrelevant here. It fails if the protocol handshake breaks or if the tool
// surface drifts from the expected names.
//
// Requires `npm run build` first (CI runs build before this). Set
// MCP_SMOKE_DIST_DIR to import a build from a non-default directory.

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import path from "node:path";
import { pathToFileURL } from "node:url";

const distDir = process.env.MCP_SMOKE_DIST_DIR;
const toolsModule = distDir
  ? await import(pathToFileURL(path.resolve(distDir, "tools.js")).href)
  : await import("../dist/tools.js");
const { createServer } = toolsModule;

const EXPECTED_TOOLS = [
  "list_devices",
  "select_device",
  "list_displays",
  "set_active_display",
  "launch_app",
  "get_screen_view",
  "dump_ui_hierarchy",
  "get_foreground_app",
  "start_headless_app",
  "get_headless_screen",
  "stop_headless_display",
  "get_app_notifications",
  "tap",
  "double_tap",
  "swipe",
  "input_text",
  "press_key",
  "stop_app",
  "get_system_health",
];

const failures = [];
function check(cond, msg) {
  if (cond) {
    console.log(`  ok  - ${msg}`);
  } else {
    console.error(`  FAIL - ${msg}`);
    failures.push(msg);
  }
}

async function main() {
  const server = createServer();
  const client = new Client({ name: "smoke", version: "1.0.0" });

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);

  console.log("initialize:");
  const serverInfo = client.getServerVersion();
  check(
    serverInfo && serverInfo.name === "android-virtual-display-mcp",
    `server name is android-virtual-display-mcp (got ${serverInfo && serverInfo.name})`
  );
  check(
    serverInfo && serverInfo.version === "1.2.0",
    `server version is 1.2.0 (got ${serverInfo && serverInfo.version})`
  );

  console.log("tools/list:");
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  check(
    tools.length === EXPECTED_TOOLS.length,
    `tool count is ${EXPECTED_TOOLS.length} (got ${tools.length})`
  );
  for (const expected of EXPECTED_TOOLS) {
    check(names.includes(expected), `tool present: ${expected}`);
  }
  for (const tool of tools) {
    check(
      tool.inputSchema && typeof tool.inputSchema === "object",
      `tool has an input schema: ${tool.name}`
    );
  }

  await client.close();
  await server.close();

  if (failures.length > 0) {
    console.error(`\nsmoke-mcp: ${failures.length} check(s) failed.`);
    process.exit(1);
  }
  console.log(`\nsmoke-mcp: handshake OK, ${tools.length} tools listed.`);
}

main().catch((err) => {
  console.error("smoke-mcp: fatal error", err);
  process.exit(1);
});
