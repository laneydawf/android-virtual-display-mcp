# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Removed
- Removed the `overlay_display_devices` mode (`create_ai_display`, `destroy_ai_display`,
  `createOverlayDisplay`, `destroyOverlayDisplay`, and `resolveTargetDisplay`) because system
  overlay displays draw a floating window on the physical main screen, conflicting with the
  off-screen design goal.
- Removed `Overlay` / `叠加视图` matching from `UiManager.resolveSfDisplayId()`.
- The MCP tool surface is now 19 tools focused on off-screen `scrcpy` + `ffmpeg` virtual displays.

### Added
- Device-free MCP protocol smoke test (`scripts/smoke-mcp.mjs`) and a shell
  escaping regression check (`scripts/escape-check.mjs`), wired into `npm test`.
- GitHub Actions CI: `npm ci`, typecheck, build, escaping check, and smoke test.
- `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`, `.gitattributes`,
  `.editorconfig`.

### Changed
- `src/tools.ts` now exposes a `createServer()` factory so the smoke test can
  drive the exact same MCP tool surface over an in-memory transport.
- Package metadata and lockfile identity match the project; unsupported placeholder
  repository URLs and empty author metadata are omitted until a real remote is known.
- Both CI platforms use Node 22/24 and locked dependencies without install-time scripts.
- Added a real stdio entry-point fixture and regressions that import the actual compiled
  input manager; clipboard spaces remain literal rather than becoming `%s`.

### Fixed
- `input_text` shell escaping now neutralizes `$`, backticks, and backslashes (in
  addition to spaces and double quotes) before sending text through `adb shell`,
  preventing unintended shell expansion on ordinary ASCII input.

### Documented
- README/SECURITY/ARCHITECTURE now describe real runtime prerequisites,
  permission/root behavior, device-side state changes, privacy risks, and the v1
  display-routing limitations (main-display fallback, transient main-display
  appearance on `launch_app`, screenshot/UI-dump fallbacks).

## [1.2.0]

Baseline release used as the starting point for the public repository cleanup.
Provides both display modes (Native Overlay and Truly Headless) with 21 MCP tools.
