# Architecture

`android-virtual-display-mcp` (v1.2.0) is a Model Context Protocol server that runs over stdio
and exposes Android off-screen virtual display, input, perception, and diagnostics capabilities as
MCP tools. It talks to the device only by invoking local `adb`, `scrcpy`, and `ffmpeg`
executables. It does not embed a direct ADB protocol client, and it does not bundle those tools.

## Component overview

```mermaid
flowchart TD
    subgraph Client["AI agent / MCP client"]
        MCP["MCP client"]
    end

    subgraph Server["android-virtual-display-mcp (Node.js + TypeScript)"]
        ENTRY["index.ts<br/>stdio transport"]
        FACTORY["tools.ts<br/>createServer() / registerTools()"]
        ROUTE["resolveDisplayId()<br/>explicit → headless → active → display 0"]
        DISPLAY["DisplayManager"]
        INPUT["InputManager"]
        UI["UiManager"]
        HEADLESS["ScrcpyHeadlessManager"]
        NOTIF["NotificationManager"]
        DIAG["DiagnosticsManager"]
    end

    subgraph Phone["Android device"]
        MAIN["Physical display 0 (user's main screen)"]
        HEADLESSSURF["Off-screen virtual display (scrcpy)"]
        SYS["dumpsys / sysfs / NMS"]
    end

    MCP <-->|JSON-RPC over stdio| ENTRY
    ENTRY --> FACTORY
    FACTORY --> ROUTE
    FACTORY --> DISPLAY
    FACTORY --> INPUT
    FACTORY --> UI
    FACTORY --> HEADLESS
    FACTORY --> NOTIF
    FACTORY --> DIAG

    DISPLAY -->|dumpsys display / SurfaceFlinger| SYS
    HEADLESS -->|scrcpy --new-display + ffmpeg| HEADLESSSURF
    INPUT -->|input -d <id>| HEADLESSSURF
    UI -->|screencap -d / uiautomator dump| HEADLESSSURF
    NOTIF -->|dumpsys notification| SYS
    DIAG -->|cpufreq / dumpsys battery| SYS
```

### Why `createServer()` lives in `tools.ts`

`index.ts` is a thin stdio entry point. All tool registration is done by `createServer()` /
`registerTools()` in `tools.ts`, which build their own managers around a shared `AdbClient`. This
lets the device-free smoke test (`scripts/smoke-mcp.mjs`) construct the exact same server and drive
it over an in-memory MCP transport, without launching the stdio entry point or touching a device.

## Display routing

`resolveDisplayId()` is the single source of truth for which display a tool targets:

1. an explicit `display_id` argument, else
2. the running headless display (`start_headless_app`), else
3. a display ID selected manually via `set_active_display`, else
4. physical display `0` (the user's main screen).

Step 4 is a deliberate but risky default: callers that never started or selected a display will
act on the main screen. This is documented as a v1 limitation rather than silently changing the
routing semantics.

## Off-screen virtual display (scrcpy + ffmpeg)

- `scrcpy --new-display=<w>x<h>/<dpi> --start-app=<pkg> --no-playback --no-audio --record=<mkv>`
  runs the app on an off-screen virtual display with no overlay window on the main screen and
  records the stream to a temp file.
- `get_headless_screen` extracts a frame from the stream with `ffmpeg` and returns it as PNG.
- Lifecycle is managed by `ScrcpyHeadlessManager`, which kills the `scrcpy` process and removes the
  temp stream/frame files on stop and on process exit.
- `DisplayManager` handles display enumeration (`dumpsys display` and
  `dumpsys SurfaceFlinger --display-id`) and tracking a manually selected display ID. It does not
  modify `overlay_display_devices` or developer flags.

## Input text escaping

`adb shell` passes the command to a second (remote) shell. `escapeDoubleQuoted()` neutralizes
`\`, `$`, backticks and `"` without changing spaces. `escapeInputText()` additionally encodes
spaces as `%s` for Android's `input text` syntax. Clipboard input deliberately uses only
`escapeDoubleQuoted()`, preserving actual spaces in CJK/UTF-8 text before `KEYCODE_PASTE`.

## Testing strategy

- `typecheck` / `build`: TypeScript compiler.
- `scripts/escape-check.mjs`: imports the real compiled input manager and helper, checks exact
  mock ADB commands, and covers ASCII, CJK clipboard spaces and clipboard failure fallback.
- `scripts/smoke-stdio.mjs`: checks the actual CLI entry using finite JSON-RPC stdio fixtures,
  including server identity/version and the 19-tool count, without invoking device tools.
- `scripts/smoke-mcp.mjs`: starts `createServer()` over `InMemoryTransport`, performs the MCP
  `initialize` handshake, and asserts the 19-tool surface and that each tool has an input schema.
  It never invokes a tool handler, so no ADB/device is needed.

## Known architectural limitations (v1)

- No direct ADB protocol implementation: everything shells out to external `adb`, `scrcpy`, and
  `ffmpeg` binaries.
- Display enumeration relies on parsing human-readable `dumpsys` output, which varies by Android
  version and ROM.
- `get_system_health` returns an always-empty `thermal` array (thermal-zone sampling is not
  implemented in v1).
- `scrcpy` is launched without `--no-power-on`, so starting a display while the screen is off may
  wake the physical display.
- Notification parsing is heuristic and reads unredacted, potentially sensitive dumps.
