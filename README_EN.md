# Android Virtual Display MCP Server

English | [中文说明](README.md) · [New-device setup and usage](#new-device-guide)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![MCP](https://img.shields.io/badge/MCP-Protocol-orange.svg)](https://modelcontextprotocol.io/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.x-blue.svg)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-brightgreen.svg)](https://nodejs.org/)

**Keep your main screen yours while AI inspects apps and runs tests on your phone.**

A **Model Context Protocol (MCP)** server for **AI agents** that creates and drives a **dedicated off-screen `VirtualDisplay`** on Android over ADB + [scrcpy](https://github.com/Genymobile/scrcpy), and reads PNG frames directly from **SurfaceFlinger memory** (no `ffmpeg` required), reducing disruption to the physical main screen.

**Bring your own:** **`adb`**, **`scrcpy` (3.x+)**, and a matching **`scrcpy-server`** (not bundled with this project; `ffmpeg` is not required).

> This repository is a public, curated release. It **has not been broadly validated across devices and OS versions**, and is neither a security-isolation boundary nor a universal no-disruption guarantee. Read [Actual requirements](#requirements), [Privacy and security](#security-and-privacy), and [Known limitations](#known-limitations) first.

---

## ✨ Features

- **Off-screen virtual display (`VirtualDisplay`)**: launches an independent display via `scrcpy --new-display` with `--no-playback --no-audio --keyboard=disabled` and no overlay window on the main screen.
- **SurfaceFlinger in-memory capture**: uses `adb exec-out screencap -d <sfId> -p` to read PNG bytes directly without `ffmpeg` or writing PNGs to disk (validates the PNG header and retries once after refreshing the SurfaceFlinger ID).
- **Targeted input with persistent shell**: `tap` / `swipe` / `input_text` / `press_key` route via `input -d <display_id>` over a persistent interactive `adb shell` (`fastInput`) to cut repeated process-launch latency.
- **Partial main-screen guard**: omitting `display_id` while no virtual display is running **refuses to run** instead of implicitly falling back to `Display 0`; however, an **explicit `display_id: 0` is still honored**.
- **Clipboard-first UTF-8 / CJK input**: prefers `cmd clipboard set` + `KEYCODE_PASTE (279)` to avoid soft-keyboard popups, falling back to `input -d <id> text` (spaces converted to `%s`) if clipboard injection fails.
- **Notifications read & interact**: bundles active `dumpsys notification --noredact` results on capture, and adds `interact_notification` to click (`click`) or dismiss (`dismiss`) a notification by key.
- **Headless diagnostics (with thermals)**: `get_system_health` reads per-core CPU frequencies, top processes, battery status, and up to 10 `thermal_zone` entries from `sysfs` / `dumpsys`, typically working even while the screen is off or locked.

---

<a id="requirements"></a>

## 🧰 Actual requirements

| Item | Requirement |
| :--- | :--- |
| OS | Windows / macOS / Linux (CI covers Windows / Linux) |
| Node.js | **>= 22** (matches `package.json` `engines` and the CI matrix: Node 22 / 24) |
| ADB | `adb` from Android SDK Platform-Tools, found via `ADB_PATH`, the repo `bin/`, or `PATH` |
| scrcpy | **3.x or newer** (requires `--new-display`), found via `SCRCPY_PATH`, the repo `bin/`, or `PATH` (**`ffmpeg` is no longer required**) |
| scrcpy-server | A `scrcpy-server` matching your `scrcpy` version (set via `SCRCPY_SERVER_PATH`, or auto-used from `bin/`) |
| Device | Developer Options + USB debugging enabled and this host authorized; some vendor ROMs (e.g. HyperOS) also require *USB debugging (Security settings)* for input injection |
| OS capability | Device must support `screencap -d <sfId>` and `scrcpy --new-display`; behavior varies by ROM/OS version and is **not uniformly guaranteed** |
| Root (optional) | **Not required.** The server probes `su`; on rooted devices some commands run via `su -c`, which widens the impact of operations |

> The `bin/` directory (if present) holds **third-party runtimes placed locally by the user**. They are **not distributed with this repository** and are git-ignored. Install `adb` and `scrcpy` from official sources; do not commit third-party binaries.

### Permissions and device-state changes

The server invokes local `adb` and `scrcpy` processes with the same power as running those commands in a terminal. The following operations **change device state or have side effects**, and some are not reverted automatically:

- **IME setting is not restored**: `start_headless_app` runs `settings put secure show_ime_with_hard_keyboard 0` before launching to suppress soft-keyboard fallback, and **does not revert it** on stop. Record the original value first if you need to restore it.
- **Temp recording file & concurrent-instance contention**: to keep the `scrcpy` headless pipeline alive, startup passes `--record=<system-temp>/scrcpy_headless_stream.mkv` (`--record-format=mkv`). So: (a) even though capture is in-memory, **disk I/O still occurs** while running; (b) the **fixed path** causes multiple concurrent instances on one host to contend/overwrite — do not run concurrent instances. The file is removed on stop/exit on a best-effort basis.
- **`input_text` overwrites the clipboard**: clipboard-first input writes to the device clipboard and sends a paste key, replacing existing clipboard contents.
- **`stop_app` force-stops the app**: runs `am force-stop`; unsaved app state may be lost.
- **Unredacted notification reads**: capture and notification queries use `dumpsys notification --noredact`, exposing titles, text, and action buttons that may normally be redacted/collapsed, and returning them to the MCP client/model.
- **May use root**: on rooted devices some commands execute via `su -c`.

---

<a id="security-and-privacy"></a>

## 🔒 Privacy and security

- **Main-screen protection is partial, not absolute**: omitting `display_id` with no virtual display running throws an error and refuses to act. However, an **explicit `display_id: 0`** (or any explicit ID) is honored and routed straight to that display. Do not pass arbitrary `display_id` values.
- **Only selected fields are escaped**: pasted text (`input_text`) and notification keys (`interact_notification`) escape `\`, `"`, `$`, and `` ` `` inside double-quoted shell strings; other fields (such as `stop_app`'s `package_name`) are not audited against adversarial inputs. This server is not a security sandbox — trust every MCP caller and argument.
- **Screen and notification data leave the device**: Base64 PNG frames from `get_headless_screen` and unredacted notifications are returned to your MCP client and may be sent to a model provider. Run only on a **trusted host**, and prefer a **dedicated test/spare device**.
- Do not enable wireless debugging on untrusted networks.
- See [SECURITY.md](SECURITY.md) for the threat model and vulnerability reporting.

---

## 🚀 Quick start

```bash
# 1. Clone the repository
git clone https://github.com/laneydawf/android-virtual-display-mcp.git
cd android-virtual-display-mcp

# 2. Install locked dependencies (CI passes --ignore-scripts)
npm ci --ignore-scripts

# 3. Compile TypeScript into dist/
npm run build

# 4. Optional: device-free self-check (requires build first)
npm test
```

Wire it into a Stdio-capable MCP client (replace with your actual absolute paths):

```json
{
  "mcpServers": {
    "android-virtual-display": {
      "command": "node",
      "args": ["<absolute-path>/android-virtual-display-mcp/dist/index.js"],
      "env": {
        "ADB_PATH": "adb",
        "SCRCPY_PATH": "scrcpy"
      },
      "timeout": 60000
    }
  }
}
```

If `adb` / `scrcpy` are already on `PATH` or in `./bin/`, you may omit them from `env`. For development, run the source directly:

```bash
npm run dev     # equivalent to tsx src/index.ts
```

### Environment variables (optional)

| Variable | Resolution order | Description |
| :--- | :--- | :--- |
| `ADB_PATH` | `ADB_PATH` → `./bin/adb(.exe)` → `adb` | Path to the `adb` executable |
| `SCRCPY_PATH` | `SCRCPY_PATH` → `./bin/scrcpy(.exe)` → `scrcpy` | Path to the `scrcpy` executable |
| `SCRCPY_SERVER_PATH` | `SCRCPY_SERVER_PATH` → `./bin/scrcpy-server` | Custom `scrcpy-server` path (auto-injected into `scrcpy` env when `bin/scrcpy-server` exists) |
| `ADB_DEVICE` / `ANDROID_SERIAL` / `ADB_DEVICE_SERIAL` | — | **Only when no authorized device is attached**, the first non-empty value is passed to `adb connect` as a candidate (e.g. `192.168.1.100:5555`). This is **not** a default-device binding; if an authorized device exists, the first `device` entry is used directly. |

> **Note on changes**: `FFMPEG_PATH` has been removed, and `ADB_DEVICE_SERIAL` only triggers `adb connect` when no authorized device is attached. With multiple devices, use `list_devices` + `select_device`.

---

<a id="new-device-guide"></a>

## 📱 New-device setup and usage

The MCP server runs on the **computer**, not as an APK on the phone. **Root is not required by default.** Examples below use Windows PowerShell; the same ADB/npm commands work on macOS/Linux.

### 1. Enable debugging and authorize the computer

1. Enable Developer Options and USB debugging on the phone.
2. Connect with a data-capable USB cable, unlock the phone, and accept the USB debugging authorization prompt.
3. Some vendor ROMs (e.g. HyperOS) also require **USB debugging (Security settings)** for simulated input.
4. Install Android SDK Platform-Tools and `scrcpy` (3.x+ with matching `scrcpy-server`) on `PATH` or in `./bin/`, then verify:

```powershell
adb version
adb devices -l
scrcpy --version
```

| State | Meaning / action |
| :--- | :--- |
| `device` | Connected and authorized; continue |
| `unauthorized` | Unlock the phone and accept authorization; re-authorize if needed |
| `offline` | Check the cable/port and reconnect |
| No device listed | Check the data cable and connection; Windows may need the manufacturer's USB driver |

**Get `adb devices -l` showing `device` before configuring MCP.** Prefer USB for initial setup; use wireless debugging only on trusted networks.

### 2. Install dependencies and build

Install Node.js **>= 22**. In the project directory, run:

```powershell
node --version
npm --version
npm ci --ignore-scripts
npm run typecheck
npm run build
npm test
```

The device-free `npm test` suite checks the in-memory MCP handshake, the real stdio CLI fixture (server name, version, and **13-tool** count), and notification-key escaping. It does **not** run `typecheck` or `build` automatically, and **passing does not validate a phone's virtual display support**. Restart the terminal and MCP client after changing `PATH`.

### 3. Connect an MCP client and verify the version

Replace `<absolute-path-to-repo>` with the absolute project path. Windows JSON strings can use `/` or escaped `\\`.

```json
{
  "mcpServers": {
    "android-virtual-display": {
      "command": "node",
      "args": ["<absolute-path-to-repo>/dist/index.js"],
      "env": {
        "ADB_PATH": "adb",
        "SCRCPY_PATH": "scrcpy"
      },
      "timeout": 60000
    }
  }
}
```

- If the client cannot find `node`, `adb`, or `scrcpy`, set absolute paths (or place binaries in `./bin/`).
- **Verify tool count & entry point**: **13 tools** are registered (adds `interact_notification`; removes `list_displays`, `launch_app`, `dump_ui_hierarchy`, etc.); run `npm run smoke:stdio` to verify the actual CLI identity, version, and tool list.
- With multiple devices, call `list_devices` then `select_device`.
- Do not run multiple instances concurrently on the same host (they contend for the same temp file `scrcpy_headless_stream.mkv`).

### 4. Start an off-screen virtual display

The following are **MCP tool-call examples, not shell commands**:

```text
list_devices({})
select_device({"serial": "ACTUAL_DEVICE_SERIAL"})
start_headless_app({"package_name": "com.android.settings", "width": 720, "height": 1280, "dpi": 240})
get_headless_screen({})
get_app_notifications({})
```

Capture runs via **scrcpy virtual display (temp MKV sink keeps the pipeline alive) → `adb exec-out screencap -d <sfId> -p` → SurfaceFlinger in-memory PNG**. Confirm nonzero **Logical ID** and **SurfaceFlinger ID** values plus an actual captured image before sending input; if an ID is `auto` or capture fails, inspect `scrcpy` output and device support for `screencap -d`.

### 5. Cleanup and changing devices

```text
stop_headless_display({})
```

- Stopping sends `SIGTERM` to the tracked `scrcpy` process and attempts to remove the temp recording file. It **does not force-stop the app, restore clipboard contents, or revert `show_ime_with_hard_keyboard`**.
- Stop the display while the **old phone is still connected and selected**, then restart the MCP server before switching phones (`select_device` resets root cache and closes the persistent shell, but does not clear the headless display manager state).

### 6. Troubleshooting

| Problem | Check |
| :--- | :--- |
| Tools work in terminal but not in MCP client | Restart the client, set absolute `ADB_PATH` / `SCRCPY_PATH`, or place binaries in `./bin/` |
| `scrcpy-server` mismatch or launch failure | Ensure `scrcpy-server` matches your `scrcpy` version; set `SCRCPY_SERVER_PATH` if needed |
| Display creation or input denied | Check authorization, vendor debugging-security settings, and multi-display support; do not root blindly |
| `scrcpy` reports `Unknown option` or exits early | Verify `scrcpy` 3.x+ supports `--new-display`, `--no-playback`, `--no-audio`, `--keyboard=disabled`, and `--record` |
| `Could not resolve SurfaceFlinger 64-bit display ID` | The ROM's `dumpsys SurfaceFlinger --display-id` format may differ, or the display is still initializing |
| `tap` / `swipe` refused | Implicit main-screen input is rejected without a running display; call `start_headless_app` first |
| Errors with multiple instances running | Contention on fixed temp file `<system-temp>/scrcpy_headless_stream.mkv`; keep a single instance |
| Soft-keyboard behavior changed after stop | `show_ime_with_hard_keyboard` was set to `0` and is not reverted automatically; restore it manually (typically `1`) |
| Text input falls back to `input text` | The ROM may lack `cmd clipboard set`; `input_text` automatically falls back |

---

## 🛠️ MCP tools (13)

Input tools resolve the target display ID via `requireTargetDisplayId`:

1. **Explicit `display_id`** (including `0`) → used as-is (**operates the main screen when `0`**).
2. **`display_id` omitted and a virtual display is running** → resolves and returns the virtual display's logical ID (throws if unresolved).
3. **`display_id` omitted and no virtual display is running** → **throws and refuses to run** (no implicit fallback to `Display 0`).

| Category | Tool | Parameters | Description |
| :--- | :--- | :--- | :--- |
| Display lifecycle | `start_headless_app` | `package_name`, `width?`, `height?`, `dpi?` | Launch an app on the off-screen display (default `1080x1920`, `320 DPI`) |
| | `get_headless_screen` | none | Capture PNG directly from SurfaceFlinger memory, bundling active app notifications |
| | `stop_headless_display` | none | Stop the tracked `scrcpy` process and attempt to remove the temp recording file |
| Notifications | `get_app_notifications` | `package_name?` | Query active notifications for the current or given package (`dumpsys notification --noredact`) |
| | `interact_notification` | `key`, `action?` | Click (`click`, default) or dismiss (`dismiss`) a notification by key (shell-escaped) |
| Input | `tap` | `x`, `y`, `display_id?` | Tap coordinates (routed via persistent shell `fastInput`) |
| | `swipe` | `x1`, `y1`, `x2`, `y2`, `duration_ms?`, `display_id?` | Swipe gesture (default `duration_ms: 300`) |
| | `input_text` | `text`, `display_id?` | Clipboard-paste input (UTF-8 / CJK supported); falls back to `input text` |
| | `press_key` | `key`, `display_id?` | Send a key name or numeric keycode (see below) |
| Device & health | `list_devices` | none | List connected ADB devices and states (`adb devices -l`) |
| | `select_device` | `serial` | Select target device serial (resets root cache and persistent shell) |
| | `stop_app` | `package_name` | Force-stop an app (`am force-stop`) |
| | `get_system_health` | none | Headless read of CPU frequencies, top processes, battery, and thermals (up to 10 zones) |

`press_key` accepts 24 key names: `HOME`, `BACK`, `VOLUME_UP`, `VOLUME_DOWN`, `POWER`, `CAMERA`, `CLEAR`, `A`, `ENTER`, `DEL`, `BACKSPACE`, `TAB`, `SPACE`, `NOTIFICATION`, `ESCAPE`, `FORWARD_DEL`, `MOVE_HOME`, `MOVE_END`, `PAGE_UP`, `PAGE_DOWN`, `APP_SWITCH`, `PASTE`, `COPY`, `CUT` (`DEL` and `BACKSPACE` both map to `67`), or a numeric keycode.

### What changed

- **Capture pipeline**: removed `ffmpeg` / `FFMPEG_PATH`; captures PNGs directly via `adb exec-out screencap -d <sfId> -p` (a temp MKV recording sink still keeps the `scrcpy` pipeline alive).
- **Tool surface (19 → 13)**:
  - Removed `src/adb/display.ts`, `src/adb/ui.ts`, and 7 tools: `list_displays`, `set_active_display`, `launch_app`, `get_screen_view`, `dump_ui_hierarchy`, `get_foreground_app`, `double_tap`.
  - Added `interact_notification` with shell-escaping regression tests.
- **Behavior & performance**: dropped implicit `Display 0` fallback; switched `input_text` to clipboard-first; added persistent interactive shell (`fastInput`); populated `thermal` in `get_system_health`; added `./bin/` and `SCRCPY_SERVER_PATH` discovery; added graceful `SIGINT` / `SIGTERM` cleanup and retained the `android-virtual-display-mcp` bin alias.
- **Env var semantics**: `ADB_DEVICE` / `ANDROID_SERIAL` / `ADB_DEVICE_SERIAL` only trigger `adb connect` when no authorized device is present.
- **Test scripts**: replaced `scripts/smoke-mcp.mjs` and `scripts/escape-check.mjs` with `scripts/clean.mjs`, `scripts/smoke-test.mjs`, and `tests/notification-escape.test.mjs`; run `npm run build` before `npm test`.

---

<a id="known-limitations"></a>

## ⚠️ Known limitations

Confirmed behaviors and risks in this version:

1. **Main-screen protection is partial**: explicit `display_id: 0` (or any explicit ID) is honored and operates that display.
2. **IME setting is not restored**: `start_headless_app` sets `show_ime_with_hard_keyboard 0` and does not revert it on stop.
3. **Fixed temp recording sink**: `<system-temp>/scrcpy_headless_stream.mkv` still causes disk I/O and concurrent-instance contention on one host.
4. **No `--no-power-on` flag**: spawning `scrcpy` while the screen is off may wake the main screen.
5. **OS-version-dependent parsing**: SurfaceFlinger display ID, logical display ID, notification, and CPU/thermal collection rely on `dumpsys` text / sysfs layouts and may fail or omit fields on some ROMs (`thermal` returns at most 10 zones).
6. **Partial parameter hardening**: only pasted text and notification keys are double-quote escaped; other shell interpolations (e.g. `stop_app`, `start_headless_app`) are not audited for adversarial inputs.
7. **Limited device validation & no bundled binaries**: not tested across many devices/ROMs; `adb` / `scrcpy` / `scrcpy-server` are not bundled, and automated CI has no real-device tests.

Use a dedicated test device if strict non-disruption matters, and verify a nonzero display ID before acting.

---

## 🗂️ Project layout

```text
src/
  index.ts            # stdio entry, MCP transport, and SIGINT/SIGTERM cleanup
  tools.ts            # registers all 13 tools and requireTargetDisplayId guard
  adb/
    client.ts         # adb wrapper (exec / execBinary / shell / rootShell / fastInput / device selection)
    headless.ts       # scrcpy headless display lifecycle, SurfaceFlinger ID lookup, in-memory capture
    input.ts          # tap, swipe, clipboard-first text input, key events, double-quote escaping
    notification.ts   # notification reading (--noredact) and escaped click/dismiss
    diag.ts           # CPU frequency, top processes, battery, and thermal diagnostics
scripts/
  clean.mjs           # cross-platform removal of dist/
  smoke-test.mjs      # in-memory MCP handshake + 13-tool smoke test
  smoke-stdio.mjs     # real stdio CLI entry, server identity/version + 13-tool smoke test
tests/
  notification-escape.test.mjs  # notification-key shell escaping regression (6 mock assertions)
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for design details and [MAINTAINING.md](MAINTAINING.md) for maintenance notes.

---

## 🧪 Testing

```bash
npm run typecheck     # type check only (tsc --noEmit)
npm run build         # compile to dist/
npm run smoke         # in-memory MCP handshake + 13-tool list (no device; build first)
npm run smoke:stdio   # real stdio CLI identity/version + 13-tool fixture (no device; build first)
npm test              # runs smoke + smoke:stdio + notification-escape (no device; build first)
npm run clean         # remove dist/
```

`npm test` does **not** run `typecheck` or `build`; rebuild with `npm run typecheck && npm run build` after source changes. GitHub Actions runs `npm ci --ignore-scripts` → `npm run typecheck` → `npm run build` → `npm test` on Windows / Linux × Node 22 / 24 with **no Android device**.

---

## 📄 License & docs

- Architecture: [ARCHITECTURE.md](ARCHITECTURE.md)
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md)
- Security policy: [SECURITY.md](SECURITY.md)
- Changelog: [CHANGELOG.md](CHANGELOG.md)
- Maintaining: [MAINTAINING.md](MAINTAINING.md)
- License: [MIT License](LICENSE). Third-party components (`adb`, `scrcpy`, etc.) are governed by their own licenses.
