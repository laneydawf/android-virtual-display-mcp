# Contributing

Thanks for your interest in improving **adb-ai-virtual-display-mcp-v2**.

## Ground rules

- **Do not commit third-party binaries** (adb, scrcpy, scrcpy-server, DLLs) or personal
  device/config artifacts. `bin/`, `dist/`, `node_modules/` are ignored on purpose.
- **Do not include personal or machine-specific information** in issues, commits, or docs
  (paths like `C:\Users\<name>\...`, global MCP config contents, device serials, screenshots of
  private data).
- Keep changes **minimal and focused**, especially in `src/`. This project is a curated tool, not a
  general framework.

## Development setup

Requirements: Node.js >= 22, npm, and (for real usage) adb + scrcpy 3.x. You do **not** need a device
to build, type-check, or run the tests.

```bash
npm ci
npm run typecheck      # tsc --noEmit
npm run build          # emit dist/
npm test               # no-device MCP smoke test + notification-escape regression
```

The test suite is intentionally **device-free**: it exercises an in-memory MCP handshake,
the actual stdio CLI entry, and pure logic using a fake ADB client. CI is configured for
Windows/Linux × Node 22/24 and uses `npm ci --ignore-scripts`. Do not require a phone,
adb, or scrcpy for tests.

## Pull request checklist

- [ ] `npm ci && npm run typecheck && npm run build && npm test` all pass locally.
- [ ] No third-party binaries, `node_modules/`, or `dist/` added to Git.
- [ ] No secrets, personal paths, device serials, or config contents added.
- [ ] Docs updated if behavior/requirements changed (README, README_EN, ARCHITECTURE, CHANGELOG).
- [ ] Commit messages are clear and describe the "why".

## Coding style

- TypeScript, ES modules (`"type": "module"`, `NodeNext`).
- Prefer small, well-named functions; keep the tool handlers in `src/tools.ts` thin.
- Shell commands built from external strings (e.g. notification keys, text) **must be escaped**
  before interpolation. See `escapeDoubleQuoted` in `src/adb/input.ts` and `src/adb/notification.ts`.
- All file edits should be made with an editor/agent that preserves UTF-8; line endings are
  normalized by `.gitattributes` and `.editorconfig`.

## Reporting bugs / requesting features

Open an issue with: what you expected, what happened, your OS + Node version, scrcpy/adb versions,
and the **Android model + OS version** if relevant. **Redact** device serials, personal paths, and
any notification content.

For security issues, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.
