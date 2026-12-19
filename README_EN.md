# Android Virtual Display MCP Server

English | [中文说明](README.md) · [New-device setup and usage](#new-device-guide)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![MCP](https://img.shields.io/badge/MCP-Protocol-orange.svg)](https://modelcontextprotocol.io/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.x-blue.svg)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-brightgreen.svg)](https://nodejs.org/)

**Keep your main screen yours while AI inspects apps and runs tests on your phone.**

A **Model Context Protocol (MCP)** server for **AI agents** that creates and drives a **dedicated off-screen virtual display** on Android over ADB with **scrcpy + ffmpeg** — no overlay window on the main screen, so you and the AI stay out of each other's way as much as possible.

**Bring your own:** **`adb`**, **`scrcpy` (3.x+)**, **`ffmpeg`** (not bundled with this project).

> Behavior varies by device and ROM and is not out-of-the-box everywhere; some operations may still transiently or indirectly affect the main screen. Read [Actual requirements](#-actual-requirements) and [Known limitations](#-known-limitations-v1) first.

---

## ✨ Features

- **Truly Headless virtual display (scrcpy + ffmpeg)**: launches the app on an off-screen Surface
  via `scrcpy --new-display` and extracts PNG frames with `ffmpeg`, with no overlay window on the
  main screen.
- **Routed input**: taps, double-taps, swipes and key events are directed to the chosen display
  via `input -d <display_id>`.
- **Text input**: ASCII goes through `input text`; non-ASCII (e.g. Chinese) uses a clipboard-paste
  fallback.
- **Multimodal perception**: capture the virtual display as a PNG and bundle the target app's
  active notifications.
- **Display & app utilities**: list/select devices, enumerate displays, launch apps, capture
  screenshots, dump UI XML and query the foreground app.
- **Hardware diagnostics**: read per-core CPU frequency, top processes and battery data from
  `sysfs` / `dumpsys`; usually works even with the screen off or locked.

---

## 🧰 Actual requirements

| Item | Requirement |
| :--- | :--- |
| OS | Windows / macOS / Linux |
| Node.js | **>= 22** (matches `package.json` `engines` and the CI matrix) |
| ADB | Android SDK Platform-Tools installed; `adb devices` lists your device |
| scrcpy + ffmpeg | **Required**; `scrcpy` must support `--new-display` (3.x+) and both must be on `PATH` or configured via env vars |
| Device | Developer options + USB debugging enabled and this host authorized |
| Root (optional) | **Not required.** On some ROMs (e.g. HyperOS) without "USB debugging (Security settings)", creating a display or injecting input is blocked; root can bypass this, but it greatly increases the impact of every operation |

> This project **does not bundle or distribute** `adb`, `scrcpy`, or `ffmpeg`. Install them from
> their official sources.

### Permissions and device-state changes

- The server works by spawning local `adb`, `scrcpy`, and `ffmpeg` processes and has the same
  power as running those commands in a terminal on that host.
- These operations **change device state**, and not all of it is reverted automatically:
  - `input_text` puts text on the system clipboard when non-ASCII input is used.
  - `stop_app` force-stops an app and may discard unsaved state.
  - Notification reads use `dumpsys notification --noredact` and may expose text that is normally
    redacted/collapsed in the notification shade.

---

## 🔒 Privacy and security

- The server can read screens, UI trees, notifications and hardware state, and can inject
  taps/text. Run it only on a **trusted host** and do not expose stdio to untrusted MCP clients.
- Prefer a **dedicated test/spare device** rather than your primary phone.
- Do not enable wireless debugging on untrusted networks.
- See [SECURITY.md](SECURITY.md) for the threat model and how to report issues.

---

## 🚀 Quick start

```bash
# 1. Clone the repository
git clone https://github.com/laneydawf/android-virtual-display-mcp.git
cd android-virtual-display-mcp

# 2. Install exactly the locked dependency tree
npm ci --ignore-scripts

# 3. Build
npm run build

# 4. Optional: device-free self-check (handshake + tool list + escaping)
npm test
```

Wire it into an MCP client (Claude Desktop example — edit `claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "android-virtual-display-v1": {
      "command": "node",
      "args": ["<absolute-path>/android-virtual-display-mcp/dist/index.js"],
      "env": {
        "ADB_PATH": "adb"
      }
    }
  }
}
```

For development you can run the source directly:

```bash
npm run dev     # equivalent to tsx src/index.ts
```

### Environment variables (optional)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `ADB_PATH` | `adb` | Path to the `adb` executable |
| `ADB_DEVICE_SERIAL` | none | Default device serial to bind (recommended with multiple devices) |
| `SCRCPY_PATH` | `scrcpy` | Path to `scrcpy` |
| `FFMPEG_PATH` | `ffmpeg` | Path to `ffmpeg` for frame extraction |

---

<a id="new-device-guide"></a>

## 📱 New-device setup and usage

The MCP server runs on the **computer**, not as an APK installed on the phone. **Root is not
required by default.** The terminal examples below work in Windows PowerShell; the same ADB/npm
commands can be run on macOS/Linux.

### 1. Enable debugging and authorize the computer

1. Enable Developer Options and USB debugging on the phone.
2. Connect with a data-capable USB cable, unlock the phone, and accept the USB debugging authorization prompt.
3. Some vendor ROMs (e.g. HyperOS) also require **USB debugging (Security settings)** for simulated input.
4. Install Android SDK Platform-Tools, `scrcpy` (3.x+), and `ffmpeg` on the host, add them to `PATH`, and check:

```powershell
adb version
adb devices -l
scrcpy --version
ffmpeg -version
```

| State | Meaning / action |
| :--- | :--- |
| `device` | Connected and authorized; continue |
| `unauthorized` | Unlock the phone and accept authorization; re-authorize if needed |
| `offline` | Check the cable/port and reconnect |
| No device listed | Check the data cable and connection; Windows may need the manufacturer's USB driver |

**Get `adb devices -l` working before configuring MCP.** Use wireless debugging only on trusted networks;
USB is recommended for the initial setup.

### 2. Install dependencies and build

Install Node.js **>= 22**. In the project directory, run:

```powershell
node --version
npm --version
npm ci --ignore-scripts
npm run build
npm test
```

The device-free test suite checks types, compilation, protocol, the 19-tool list and escaping
logic; **passing tests does not validate the new phone's virtual display support**. Restart the
terminal and MCP client after changing `PATH`.

### 3. Connect an MCP client and verify the version

Replace `<absolute-path-to-v1>` with the actual absolute project path. Windows paths may use `/`;
backslashes must be escaped as `\\` inside JSON strings.

```json
{
  "mcpServers": {
    "android-virtual-display-v1": {
      "command": "node",
      "args": ["<absolute-path-to-v1>/dist/index.js"],
      "env": {
        "ADB_PATH": "adb"
      }
    }
  }
}
```

- If the client cannot locate `node`, `adb`, `scrcpy`, or `ffmpeg`, set their absolute executable paths (`SCRCPY_PATH`, `FFMPEG_PATH`).
- This server exposes **19 tools**, including `start_headless_app`, `get_headless_screen` and `stop_headless_display`.
- With multiple devices, call `list_devices` then `select_device`; `ADB_DEVICE_SERIAL` can also set a default serial.
- Do not let multiple clients control the same device concurrently. Stop the display and restart the service when switching phones.

### 4. Start an off-screen virtual display

The following are **MCP tool-call examples, not PowerShell commands**. Ask your agent to run them in order:

```text
list_devices({})
select_device({"serial": "ACTUAL_DEVICE_SERIAL"})
start_headless_app({"package_name": "com.android.settings", "width": 720, "height": 1280, "dpi": 240})
get_headless_screen({})
list_displays({})
```

v1 captures through **scrcpy virtual display → temporary MKV recording → FFmpeg frame extraction → PNG**,
not v2's direct SurfaceFlinger capture. Confirm the captured image and a nonzero display ID before
sending input; if the ID is `auto` or capture fails, stop input and inspect `scrcpy` logs, supported
options and device capabilities.

### 5. Cleanup and changing devices

```text
stop_headless_display({})
```

- Stopping the display terminates the `scrcpy` process and removes the temp recording file. Clipboard contents and running app state are not automatically restored or force-stopped.
- Stop the display while the **old phone is still connected and selected**, then restart MCP and select the new phone. `select_device` alone does not clear all display state held by the managers.

### 6. Troubleshooting

| Problem | Check |
| :--- | :--- |
| Tools work in the terminal but not in the MCP client | Restart the client or set absolute `ADB_PATH` / `SCRCPY_PATH` / `FFMPEG_PATH` |
| Display creation or input is denied | Check authorization, vendor debugging-security settings and multi-display support; do not root blindly |
| `scrcpy` reports `Unknown option` | The installed version must support the actual launch options; its major version alone is insufficient |
| Headless capture fails | Check FFmpeg, recording-file creation, the `scrcpy` process and device support |
| Display ID reported as `auto` | Confirm a nonzero display exists via `list_displays` before sending input |
| An app briefly appears on the main screen | `launch_app` may launch normally before moving the task; not every ROM can avoid this |

---

## 🛠️ MCP tools (19)

When a tool acts on "the virtual display", the target is resolved as:
**explicit `display_id` → running Headless display → ID selected via `set_active_display` → physical display 0**.
The final fallback is the main screen (see [Known limitations](#-known-limitations-v1)).

### Device & display management

| Tool | Parameters | Description |
| :--- | :--- | :--- |
| `list_devices` | none | List connected devices (USB / Wi-Fi) and their states |
| `select_device` | `serial` | Select the target device serial for subsequent commands |
| `list_displays` | none | List active displays (ID, resolution, DPI, SurfaceFlinger ID, state) |
| `set_active_display` | `display_id` | Set the active display ID used for routing |

### Off-screen virtual display (scrcpy + ffmpeg)

| Tool | Parameters | Description |
| :--- | :--- | :--- |
| `start_headless_app` | `package_name`, `width?`, `height?`, `dpi?` | Launch an app into an off-screen display |
| `get_headless_screen` | none | Extract a frame from the headless stream and bundle the app's notifications |
| `stop_headless_display` | none | Stop the headless display and clean up processes/temp files |
| `get_app_notifications` | `package_name?` | Query the target package's active notifications |

### General display & app UI utilities

| Tool | Parameters | Description |
| :--- | :--- | :--- |
| `launch_app` | `package_name`, `activity_name?`, `display_id?` | Launch an app on the target display (moves the task stack if needed) |
| `get_screen_view` | `display_id?` | Capture the target display as a PNG via `screencap -d` |
| `dump_ui_hierarchy` | `display_id?` | Dump the Accessibility XML layout tree of the target display |
| `get_foreground_app` | `display_id?` | Query the foreground package/activity on the target display |

### Input & app control (auto-routed)

| Tool | Parameters | Description |
| :--- | :--- | :--- |
| `tap` | `x`, `y`, `display_id?` | Tap at coordinates |
| `double_tap` | `x`, `y`, `display_id?` | Double-tap |
| `swipe` | `x1`, `y1`, `x2`, `y2`, `duration_ms?`, `display_id?` | Swipe |
| `input_text` | `text`, `display_id?` | Type text into the focused field (non-ASCII uses clipboard fallback) |
| `press_key` | `key`, `display_id?` | Dispatch a key (`BACK`, `HOME`, `ENTER`, `APP_SWITCH`, etc. or a numeric keycode) |
| `stop_app` | `package_name` | Force-stop an app |

### Diagnostics

| Tool | Parameters | Description |
| :--- | :--- | :--- |
| `get_system_health` | none | Read per-core CPU frequencies, top processes and battery (`thermal` is always empty in v1) |

---

## ⚠️ Known limitations (v1)

These are **confirmed behaviors and risks** in this version:

1. **Main-display fallback**: with no virtual display running or selected, every routed tool
   (`tap`, `double_tap`, `swipe`, `input_text`, `press_key`, `get_screen_view`,
   `dump_ui_hierarchy`, `get_foreground_app`, `launch_app`) falls back to **physical display 0**.
   Start the headless display or call `set_active_display` first.
2. **Transient main-display appearance**: `launch_app`'s general path starts the app then
   `move-stack`s it to the target display, so the app may **briefly appear on the main screen**.
3. **Screenshot file fallback**: `get_screen_view` falls back to a file-based capture on failure,
   which can degrade to capturing the default display on some setups.
4. **UI dump may ignore display**: on some ROMs `uiautomator dump --display` is ignored and the
   default display is dumped instead.
5. **No `--no-power-on` flag**: v1 spawns `scrcpy` without `--no-power-on`, so starting a display
   while the screen is off may wake the main screen.
6. **Device-dependent**: `input -d`, `uiautomator dump --display`, `cmd clipboard set`, and
   `--new-display` vary by ROM/Android version and are not available everywhere.

Use a dedicated test device to keep your primary phone out of scope, and always confirm a nonzero
display ID before acting.

---

## 🗂️ Project layout

```text
src/
  index.ts            # stdio entry, connects the MCP transport
  tools.ts            # registers all 19 MCP tools; exports createServer() for tests
  adb/
    client.ts         # adb process wrapper (exec / shell / rootShell / binary output)
    display.ts        # display enumeration and active display ID tracking
    input.ts          # tap/swipe/text/key + safe shell escaping
    ui.ts             # screenshot, UI dump, launch/stop app, foreground app
    headless.ts       # scrcpy headless mode + ffmpeg frame extraction
    diag.ts           # CPU/process/battery diagnostics
    notification.ts   # notification reading
scripts/
  smoke-mcp.mjs       # device-free MCP protocol smoke test
  smoke-stdio.mjs     # real stdio CLI entry smoke test
  escape-check.mjs    # shell-escaping regression test
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the architecture and routing details.

---

## 🧪 Testing

```bash
npm run typecheck     # type check
npm run build         # compile to dist/
npm run check:escape  # input escaping regression (no device)
npm run smoke         # In-memory MCP handshake + tools/list (no device)
npm run smoke:stdio   # Actual CLI identity/version and tool-list fixture (no device)
npm test              # Typecheck, build, and the complete device-free suite
```

Escaping regressions import the real compiled module and cover ASCII, literal CJK clipboard
spaces, and clipboard failure fallback. CI is configured for Windows/Linux × Node 22/24;
it runs `npm ci --ignore-scripts`, typecheck, build and tests with no Android device or
dependency install-time scripts.

---

## 📄 License

Licensed under the [MIT License](LICENSE).
