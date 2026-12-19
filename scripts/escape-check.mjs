#!/usr/bin/env node
// Exercise the real compiled implementation with a fake ADB client; no device.
import assert from "node:assert/strict";
import { InputManager, escapeInputText } from "../dist/adb/input.js";

const cases = [
  ["hello world", "hello%sworld"],
  ["a$HOME b", "a\\$HOME%sb"],
  ["x`id`y", "x\\`id\\`y"],
  ['q"z', 'q\\"z'],
  ["back\\slash", "back\\\\slash"],
  ["$(reboot)", "\\$(reboot)"],
  ["it's \"ok\"", "it's%s\\\"ok\\\""],
];

class FakeAdb {
  commands = [];
  failClipboard = false;
  async ensureDevice() { return "mock-device"; }
  async rootShell(command) {
    this.commands.push(command);
    if (this.failClipboard && command.startsWith("cmd clipboard set ")) {
      throw new Error("clipboard unavailable in fixture");
    }
    return "";
  }
}

for (const [input, expected] of cases) {
  assert.equal(escapeInputText(input), expected, `escapeInputText(${JSON.stringify(input)})`);
  const adb = new FakeAdb();
  await new InputManager(adb).inputText(7, input);
  assert.deepEqual(adb.commands, [`input -d 7 text "${expected}"`]);
}

// Clipboard arguments must keep real spaces; %s belongs only to `input text`.
const clipboard = new FakeAdb();
await new InputManager(clipboard).inputText(7, "你好 世界 $HOME");
assert.deepEqual(clipboard.commands, [
  'cmd clipboard set "你好 世界 \\$HOME"',
  "input -d 7 keyevent 279",
]);

const fallback = new FakeAdb();
fallback.failClipboard = true;
await new InputManager(fallback).inputText(7, "你好 世界 $HOME");
assert.deepEqual(fallback.commands, [
  'cmd clipboard set "你好 世界 \\$HOME"',
  'input -d 7 text "你好%s世界%s\\$HOME"',
]);
console.log(`escape-check: ${cases.length} real ASCII cases plus clipboard/fallback regression PASS.`);
