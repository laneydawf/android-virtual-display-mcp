#!/usr/bin/env node
/**
 * No-device MCP protocol smoke test (runs fully in-process).
 *
 * Builds an McpServer with the real tool registry, links it to an MCP Client
 * over an in-memory transport, and performs the `initialize` handshake plus
 * `tools/list`. It never spawns a process and never calls a tool that would
 * touch adb / scrcpy / a device, so it is safe on CI with no phone attached.
 *
 * Prerequisite: the project must be compiled first (`npm run build`), because
 * this script imports the compiled output under `dist/`.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import path from "node:path";
import { pathToFileURL } from "node:url";

// Build output directory; defaults to ./dist and can be overridden with
// MCP_BUILD_DIR for local verification against a temporary build.
const buildDir = path.resolve(process.env.MCP_BUILD_DIR || "dist");
const load = (rel) => import(pathToFileURL(path.join(buildDir, rel)).href);

const { AdbClient } = await load("adb/client.js");
const { InputManager } = await load("adb/input.js");
const { ScrcpyHeadlessManager } = await load("adb/headless.js");
const { DiagnosticsManager } = await load("adb/diag.js");
const { NotificationManager } = await load("adb/notification.js");
const { registerTools } = await load("tools.js");

const EXPECTED_TOOLS = [
  "start_headless_app",
  "get_headless_screen",
  "get_app_notifications",
  "interact_notification",
  "tap",
  "swipe",
  "input_text",
  "press_key",
  "stop_headless_display",
  "get_system_health",
  "list_devices",
  "select_device",
  "stop_app",
];

async function main() {
  // Constructing these managers does NOT contact a device; only calling their
  // methods would. Construction is therefore safe in a no-device environment.
  const adb = new AdbClient();
  const server = new McpServer({ name: "smoke-test", version: "0.0.0" });
  registerTools(
    server,
    adb,
    new InputManager(adb),
    new ScrcpyHeadlessManager(adb),
    new DiagnosticsManager(adb),
    new NotificationManager(adb)
  );

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "smoke-test-client", version: "1.0.0" });

  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const info = client.getServerVersion?.() ?? null;
  if (info) console.log(`[smoke] connected to server: ${info.name} v${info.version}`);

  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  console.log(`[smoke] discovered ${names.length} tools: ${names.join(", ")}`);

  const missing = EXPECTED_TOOLS.filter((t) => !names.includes(t));
  if (missing.length > 0) throw new Error(`Missing expected tools: ${missing.join(", ")}`);
  if (names.length !== EXPECTED_TOOLS.length) {
    throw new Error(`Expected ${EXPECTED_TOOLS.length} tools, got ${names.length}`);
  }
  for (const tool of tools) {
    if (!tool.name || !tool.inputSchema || typeof tool.inputSchema !== "object") {
      throw new Error(`Tool ${tool.name || "<unnamed>"} missing name/inputSchema`);
    }
    if (!tool.description) {
      throw new Error(`Tool ${tool.name} missing description`);
    }
  }

  await client.close();
  await server.close();

  console.log("[smoke] PASS: MCP handshake + tools/list verified with no device.");
}

main().catch((err) => {
  console.error(`[smoke] FAIL: ${err && err.stack ? err.stack : err}`);
  process.exitCode = 1;
});
