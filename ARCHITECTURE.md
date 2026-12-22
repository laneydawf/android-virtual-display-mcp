# Architecture & Design (v2)

## Overview

`adb-ai-virtual-display-mcp-v2` exposes an isolated Android `VirtualDisplay` to AI agents over MCP
Stdio transport. It is intended to keep the physical main display (`Display 0`) as undisturbed as
possible, but it is **not** a hard isolation boundary (see "Display routing & the guard" below).

```mermaid
flowchart TD
    Agent["AI Agent (MCP Client)"] <-->|Stdio JSON-RPC| Server["MCP Server\nsrc/index.ts & src/tools.ts"]

    Server --> Headless["ScrcpyHeadlessManager\nsrc/adb/headless.ts"]
    Server --> Input["InputManager\nsrc/adb/input.ts"]
    Server --> Notif["NotificationManager\nsrc/adb/notification.ts"]
    Server --> Diag["DiagnosticsManager\nsrc/adb/diag.ts"]

    Headless -->|"scrcpy --new-display --no-playback --no-audio\n--keyboard=disabled --record=<tmp>/scrcpy_headless_stream.mkv"| VD["Android VirtualDisplay (off-screen)"]
    Headless -->|"adb exec-out screencap -d <sfId> -p"| SF["SurfaceFlinger"]
    Input -->|"persistent adb shell: input -d <logicalId> ..."| VD
    Input -->|"cmd clipboard set + KEYCODE_PASTE"| VD
    Notif -->|"dumpsys notification --noredact"| NMS["NotificationManagerService"]
    Diag -->|"sysfs cpufreq / thermal / dumpsys battery / top"| Kernel["Android Kernel & Services"]
```

## Module map

| File | Responsibility |
| :--- | :--- |
| `src/index.ts` | `McpServer` + `StdioServerTransport` entry; graceful shutdown on `SIGINT`/`SIGTERM`; stops the headless display and closes the persistent shell. |
| `src/tools.ts` | Registers the 13 MCP tools and the shared display-routing guard (`requireTargetDisplayId`). |
| `src/adb/client.ts` | ADB invocation base (`exec`, `execBinary`, `shell`, `rootShell`), persistent interactive shell (`fastInput`), `su` root detection, device discovery/selection and optional `adb connect`. |
| `src/adb/headless.ts` | Starts/stops `scrcpy` headless virtual display, resolves SurfaceFlinger 64-bit display ID, captures PNG frames from SurfaceFlinger memory, cleans up the temp recording sink. |
| `src/adb/input.ts` | Touch/gesture/key injection on a target display; clipboard-paste text input with shell escaping. |
| `src/adb/notification.ts` | Parses `dumpsys notification --noredact`; click/dismiss a notification (keys are shell-escaped). |
| `src/adb/diag.ts` | Headless CPU frequency, top processes, battery and thermal collection. |

## Key design decisions

### 1. Off-screen VirtualDisplay and SurfaceFlinger capture

- `ScrcpyHeadlessManager.startHeadlessDisplay` spawns `scrcpy` with:
  `--new-display=<w>x<h>/<dpi>`, `--start-app=<pkg>`, `--no-playback`, `--no-audio`,
  `--keyboard=disabled`, and `--record=<system-temp>/scrcpy_headless_stream.mkv`
  (`--record-format=mkv`) to keep the headless pipeline alive.
  - The recording sink is a **fixed path in the system temp directory**, so **multiple concurrent
    instances on one host contend for the same file**. It is **still a real disk write**, even
    though screen capture itself is in-memory. The sink is removed on stop/exit on a best-effort basis.
- Frames are captured via `adb exec-out screencap -d <surfaceFlingerDisplayId> -p` (in-memory PNG,
  no FFmpeg, no PNG written to disk). Capture validates the PNG signature and retries once after
  refreshing the display ID.
- The SurfaceFlinger display ID is parsed from `dumpsys SurfaceFlinger --display-id` by matching
  `Display <id> (Virtual display): displayName="scrcpy"`. The logical display ID is parsed from
  `dumpsys display`. **Both parsers depend on the text format of a given OS version.**

### 2. Display routing and the guard

- `requireTargetDisplayId(explicitId?)` in `src/tools.ts`:
  - If `explicitId` is provided (**including `0`**), it is returned as-is — the request is sent to
    that display. The guard does **not** reject explicit `Display 0`.
  - If `explicitId` is omitted and no virtual display is running, it **throws**, refusing to fall
    back to `Display 0`.
  - If a virtual display is running, it resolves and returns the display's ID.
- Net effect: the guard prevents **implicit** main-screen fallback, but an **explicit** `display_id`
  (including `0`) is always honored. Main-screen protection is therefore partial, not absolute.

### 3. IME / soft-keyboard suppression

- `startHeadlessDisplay` runs `settings put secure show_ime_with_hard_keyboard 0` before launching,
  to reduce soft-keyboard fallback onto the physical display, and `--keyboard=disabled` is passed to
  scrcpy.
- **This setting is not restored** when the display stops; callers should capture the original value
  and restore it if this matters.
- Text input prefers clipboard paste (`cmd clipboard set` + `KEYCODE_PASTE (279)`) to avoid IME
  composition popups; a direct `input text` path is used as a fallback.

### 4. Persistent shell fast-path

- `AdbClient.fastInput` keeps a persistent interactive `adb shell` process to avoid per-gesture
  process startup latency; it recreates the shell if it closes or errors, and falls back to a one-off
  `rootShell` call if the stdin pipe is not writable.

### 5. Root / non-root

- `AdbClient.checkRoot` probes `su`; if root is available, some shell commands are wrapped in
  `su -c '...'`. Behavior therefore differs between rooted and non-rooted devices.

## Testing model (no device)

Because CI runs without a phone, tests exercise only the **protocol surface** and **pure logic**:

- `scripts/smoke-test.mjs` builds the real tool registry into an `McpServer`, links it to an MCP
  `Client` over `InMemoryTransport`, performs `initialize` + `tools/list`, and asserts all 13 tools
  are present with descriptions and input schemas. It never constructs a device connection and never
  spawns a process.
- `scripts/smoke-stdio.mjs` starts the actual CLI with finite regular-file stdio fixtures and
  checks its initialize response, server identity/version and 13-tool count without device calls.
- `tests/notification-escape.test.mjs` injects a fake ADB client and asserts that notification keys
  (which commonly contain `|`, `$`, backticks, and quotes) are shell-escaped before being placed into
  `cmd notification dismiss "..."` / `cmd statusbar click-notification "..."`.

Anything that actually drives adb/scrcpy/input requires a real, authorized device and is **not**
covered by automated CI.
