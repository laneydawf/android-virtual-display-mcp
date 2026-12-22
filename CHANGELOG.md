# Changelog

All notable changes to this project are documented here.
This project adheres to [Semantic Versioning](https://semver.org/).

## [2.0.0]

Public, curated release of the v2 off-screen virtual display MCP server.

### Added
- MCP server (`adb-ai-virtual-display-mcp-v2`) with 13 tools: `start_headless_app`,
  `get_headless_screen`, `get_app_notifications`, `interact_notification`, `tap`, `swipe`,
  `input_text`, `press_key`, `stop_headless_display`, `get_system_health`, `list_devices`,
  `select_device`, `stop_app`.
- Off-screen `VirtualDisplay` via `scrcpy --new-display`, with in-memory SurfaceFlinger capture
  (`screencap -d <sfId> -p`).
- Clipboard-paste UTF-8/CJK text input (`cmd clipboard set` + `KEYCODE_PASTE`).
- Notification aggregation and click/dismiss.
- Headless CPU / process / battery / thermal diagnostics.
- No-device tests: in-memory MCP handshake, actual stdio CLI initialize/tool-list fixture,
  and six exact mock-command checks for notification-key escaping.
- GitHub Actions CI: Windows/Linux × Node 22/24; `npm ci --ignore-scripts`, typecheck, build and tests.
- Project docs: `README.md`, `README_EN.md`, `ARCHITECTURE.md`, `CONTRIBUTING.md`, `SECURITY.md`,
  `MAINTAINING.md`, `LICENSE` (MIT), `.gitignore`, `.gitattributes`, `.editorconfig`.

### Security
- Notification keys are shell-escaped before being interpolated into `cmd notification dismiss` and
  `cmd statusbar click-notification`.

### Known limitations (documented, not fixed in this release)
- Main-screen protection is partial: an explicit `display_id` (including `0`) is honored.
- `start_headless_app` sets `show_ime_with_hard_keyboard 0` and does not restore it.
- The scrcpy recording sink uses a fixed temp path, causing concurrent-instance contention and disk
  writes; screen capture itself is in-memory.
- `dumpsys`-based parsing of SurfaceFlinger/logical display IDs and notifications is OS-version
  dependent.
- No automated tests exercise real adb/scrcpy/device input paths.
