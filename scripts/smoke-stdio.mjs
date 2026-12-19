#!/usr/bin/env node
// Exercise the actual CLI entry with a finite, device-free stdio fixture.
// Regular-file descriptors avoid platform-specific pipe behavior.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const isV2 = pkg.name === "adb-ai-virtual-display-mcp-v2";
const expectedName = isV2 ? "adb-ai-virtual-display-v2" : "android-virtual-display-mcp";
const expectedToolCount = isV2 ? 13 : 19;
const temporaryRoot = path.resolve(tmpdir());
const scratch = mkdtempSync(path.join(temporaryRoot, "avd-mcp-stdio-"));
const descriptors = [];
let deadline;

try {
  const inputPath = path.join(scratch, "requests.jsonl");
  const outputPath = path.join(scratch, "responses.jsonl");
  const errorPath = path.join(scratch, "stderr.log");
  const requests = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: {
      protocolVersion: "2024-11-05", capabilities: {},
      clientInfo: { name: "stdio-smoke", version: "1.0.0" },
    } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
  ];
  writeFileSync(inputPath, requests.map((value) => JSON.stringify(value)).join("\n") + "\n");
  descriptors.push(openSync(inputPath, "r"), openSync(outputPath, "w"), openSync(errorPath, "w"));
  const child = spawn(process.execPath, [path.join(root, "dist/index.js")], {
    cwd: root,
    stdio: descriptors,
    windowsHide: true,
    env: { ...process.env, ADB_PATH: "avd-mcp-no-device-fixture", SCRCPY_PATH: "avd-mcp-no-device-fixture" },
  });
  const exit = await new Promise((resolve, reject) => {
    deadline = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("CLI did not finish its finite fixture within 20 seconds"));
    }, 20_000);
    child.once("error", reject);
    child.once("close", (code, signal) => resolve({ code, signal }));
  });
  clearTimeout(deadline);
  assert.equal(exit.code, 0, `CLI exit ${exit.code}/${exit.signal}: ${readFileSync(errorPath, "utf8")}`);
  const responses = readFileSync(outputPath, "utf8").trim().split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
  const initialize = responses.find((response) => response.id === 1);
  const list = responses.find((response) => response.id === 2);
  assert.ok(initialize?.result, "Missing initialize result from real CLI");
  assert.equal(initialize.result.serverInfo.name, expectedName);
  assert.equal(initialize.result.serverInfo.version, pkg.version);
  assert.ok(Array.isArray(list?.result?.tools), "Missing tools/list result from real CLI");
  assert.equal(list.result.tools.length, expectedToolCount);
  assert.equal(new Set(list.result.tools.map((tool) => tool.name)).size, expectedToolCount);
  assert.ok(list.result.tools.every((tool) => tool.inputSchema?.type === "object"));
  console.log(`stdio-smoke: ${expectedName} v${pkg.version}, initialize + ${expectedToolCount} tools PASS.`);
} finally {
  clearTimeout(deadline);
  for (const descriptor of descriptors) closeSync(descriptor);
  // Verify the exact generated absolute target before deleting test-owned files.
  const resolvedScratch = path.resolve(scratch);
  assert.equal(path.dirname(resolvedScratch), temporaryRoot);
  assert.ok(path.basename(resolvedScratch).startsWith("avd-mcp-stdio-"));
  rmSync(resolvedScratch, { recursive: true, force: true });
}
