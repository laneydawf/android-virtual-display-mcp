#!/usr/bin/env node
// Verify the exact commands from the real compiled manager; no device.
import assert from "node:assert/strict";
import { NotificationManager } from "../dist/adb/notification.js";

class FakeAdb {
  commands = [];
  async ensureDevice() { return "mock-device"; }
  async rootShell(command) { this.commands.push(command); return ""; }
}

const fixtures = [
  ["0|com.example.app|42|null|10123", "0|com.example.app|42|null|10123"],
  ['key$`id`$(reboot)"\\path', 'key\\$\\`id\\`\\$(reboot)\\"\\\\path'],
  ["通知 标题 $HOME", "通知 标题 \\$HOME"],
];
for (const [key, expected] of fixtures) {
  const adb = new FakeAdb();
  const manager = new NotificationManager(adb);
  await manager.interactNotification(key, "dismiss");
  await manager.interactNotification(key, "click");
  assert.deepEqual(adb.commands, [
    `cmd notification dismiss "${expected}"`,
    `cmd statusbar click-notification "${expected}"`,
  ]);
}
console.log(`notification-escape: ${fixtures.length * 2} exact mock-command checks PASS.`);
