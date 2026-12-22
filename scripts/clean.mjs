#!/usr/bin/env node
// Remove build output (dist/) in a cross-platform way.
import { rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");

try {
  await rm(dist, { recursive: true, force: true });
  console.log(`Removed ${dist}`);
} catch (err) {
  console.error(`Failed to remove ${dist}: ${err.message}`);
  process.exit(1);
}
