# Android Virtual Display MCP Server（AI 专属副屏）

[English](README_EN.md) | 中文说明 · [新设备接入与使用流程](#new-device-guide)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![MCP](https://img.shields.io/badge/MCP-Protocol-orange.svg)](https://modelcontextprotocol.io/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.x-blue.svg)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-brightgreen.svg)](https://nodejs.org/)

**AI 在手机上查软件、跑测试时，主屏还是你的。**

这是一个面向 **AI Agent** 的 **Model Context Protocol (MCP)** 服务：通过 ADB + [scrcpy](https://github.com/Genymobile/scrcpy) 在 Android 设备上创建并操控**独立的离屏虚拟副屏**（`VirtualDisplay`），并直接从 **SurfaceFlinger 内存**读取 PNG 帧（不再依赖 `ffmpeg`），尽量减少 Agent 启动和操作应用时对物理主屏的干扰。

**使用前需自备：** **`adb`**、**`scrcpy`（3.x+）**、匹配的 **`scrcpy-server`**（本项目不内置，无需 `ffmpeg`）

> 本项目为公开整理版本，**尚未在大量机型与系统版本上做过兼容性验证**，也不是安全隔离边界或所有设备上的零干扰保证。动手前请先阅读下方的[实际运行条件](#requirements)、[隐私与安全提示](#security-and-privacy)与[已知限制](#known-limitations)。

---

## ✨ 功能概览

- **纯离屏虚拟副屏（Headless VirtualDisplay）**：通过 `scrcpy --new-display` 创建独立离屏显示，不在主屏弹出叠加窗口（同时传入 `--no-playback --no-audio --keyboard=disabled`）。
- **SurfaceFlinger 内存直读截屏**：使用 `adb exec-out screencap -d <sfId> -p` 直接读取 PNG 字节流，绕过 `ffmpeg` 且不落盘 PNG（校验 PNG 文件头，失败时刷新 SurfaceFlinger ID 重试一次）。
- **定向输入与持久 shell 加速**：`tap` / `swipe` / `input_text` / `press_key` 通过 `input -d <display_id>` 定向派发，并经持久交互式 `adb shell`（`fastInput`）降低连续操作开销。
- **有限的主屏防误触保护**：未传 `display_id` 且无运行中的副屏时**拒绝执行**，不再隐式回退到物理主屏 `0`；但**显式传入 `display_id: 0` 时仍会操作主屏**。
- **剪贴板优先的 UTF-8 / 中文输入**：优先使用 `cmd clipboard set` + `KEYCODE_PASTE (279)` 粘贴输入以抑制软键盘弹出；失败时回退 `input -d <id> text`（空格转 `%s`）。
- **通知读取与交互**：截屏时自动聚合 `dumpsys notification --noredact` 活跃通知，并新增 `interact_notification` 支持按 key 点击（`click`）或消除（`dismiss`）通知。
- **无屏硬件体检（含温控）**：`get_system_health` 直读 `sysfs` / `dumpsys` 获取各核 CPU 频率、Top 进程、电池信息及最多 10 个 `thermal_zone` 温控数据，息屏或锁屏下通常也能返回。

---

<a id="requirements"></a>

## 🧰 实际运行条件

| 项目 | 要求 |
| :--- | :--- |
| 操作系统 | Windows / macOS / Linux（CI 覆盖 Windows / Linux） |
| Node.js | **>= 22**（与 `package.json` 的 `engines` 及 CI 矩阵 Node 22 / 24 一致） |
| ADB | Android SDK Platform-Tools 中的 `adb`，可从 `ADB_PATH`、仓库 `bin/` 或系统 `PATH` 找到 |
| scrcpy | **3.x 及以上**（需支持 `--new-display`），可从 `SCRCPY_PATH`、仓库 `bin/` 或系统 `PATH` 找到（**不再需要 `ffmpeg`**） |
| scrcpy-server | 与 `scrcpy` 版本匹配的 `scrcpy-server`（可通过 `SCRCPY_SERVER_PATH` 指定；放入仓库 `bin/` 时自动注入） |
| 手机端 | 已开启「开发者选项」与「USB 调试」并授权当前电脑；部分厂商 ROM（如小米 / HyperOS）需额外开启「USB 调试（安全设置）」才允许注入点击事件 |
| 系统能力 | 设备需支持 `screencap -d <sfId>` 与 `scrcpy --new-display`；不同 ROM / 系统版本差异较大，**未做统一保证** |
| Root（可选） | **非必需**。服务会探测 `su`；设备已 Root 时部分命令会经 `su -c` 执行，这会明显放大操作影响面 |

> 仓库的 `bin/` 目录（如存在）仅用于**用户本地放置第三方运行时**，**不随仓库分发**，也已被 `.gitignore` 忽略。请自行从官方渠道安装 `adb` 与 `scrcpy`，不要将第三方二进制提交进仓库。

### 权限与设备状态变化

服务直接调用本机 `adb` 与 `scrcpy`，权限与你在终端手动执行这些命令相同。以下操作会**修改设备状态或产生副作用**，且部分不会自动还原：

- **IME 系统设置不自动恢复**：`start_headless_app` 启动前会执行 `settings put secure show_ime_with_hard_keyboard 0` 以抑制软键盘回弹，**停止副屏时不会改回原值**。如需还原，请先自行记录原值。
- **临时录屏文件落盘与并发冲突**：为维持 `scrcpy` 离屏渲染管线，启动时会传入 `--record=<系统临时目录>/scrcpy_headless_stream.mkv`（`--record-format=mkv`）。因此：(a) 截屏虽为内存读取，但副屏运行期间**仍会产生磁盘写入**；(b) **固定路径**导致同一主机并发运行多个实例会互相争用/覆盖，请勿并发多实例。停止或进程退出时会尝试删除该文件。
- **`input_text` 覆写剪贴板**：默认优先写入系统剪贴板并发送粘贴键，会覆盖用户原有剪贴板内容。
- **`stop_app` 强停应用**：执行 `am force-stop`，未保存的应用数据可能丢失。
- **通知未脱敏读取**：截屏与查询通知使用 `dumpsys notification --noredact`，会读取原本折叠或脱敏的通知标题、正文与操作按钮，并返回给 MCP 客户端/模型。
- **可能使用 Root**：若设备已 Root，部分命令经 `su -c` 执行。

---

<a id="security-and-privacy"></a>

## 🔒 隐私与安全提示

- **主屏防误触是“有限保护”，不是绝对隔离**：省略 `display_id` 且副屏未运行时，输入类工具会抛出错误拒绝执行；但**显式传入 `display_id: 0`**（或任意显式 ID）会被直接采纳并发送到对应显示，请勿随意传递 `display_id`。
- **仅部分命令字段做了转义**：粘贴文本（`input_text`）与通知 key（`interact_notification`）在双引号上下文中转义了 `\`、`"`、`$`、`` ` ``；其他参数（如 `stop_app` 的 `package_name`）未做全面对抗性审计。本服务不是安全沙箱，请只信任可信的 MCP 客户端和调用参数。
- **截图与通知数据外发**：`get_headless_screen` 返回的 Base64 PNG 以及未脱敏通知内容会被送回 MCP 客户端，进而可能发送到模型提供方。请在可信环境中使用，**优先使用备用机 / 测试机**。
- 切勿在公共或不可信网络下开启无线调试。
- 完整威胁模型与漏洞上报流程见 [SECURITY.md](SECURITY.md)。

---

## 🚀 快速开始

```bash
# 1. 克隆仓库
git clone https://github.com/laneydawf/android-virtual-display-mcp.git
cd android-virtual-display-mcp

# 2. 按 lockfile 安装依赖（CI 使用 --ignore-scripts 跳过安装期脚本）
npm ci --ignore-scripts

# 3. 编译 TypeScript 到 dist/
npm run build

# 4. 可选：无设备自检（需先执行 npm run build）
npm test
```

在支持 Stdio MCP 的客户端配置中加入服务（将路径替换为实际绝对路径）：

```json
{
  "mcpServers": {
    "android-virtual-display": {
      "command": "node",
      "args": ["<绝对路径>/android-virtual-display-mcp/dist/index.js"],
      "env": {
        "ADB_PATH": "adb",
        "SCRCPY_PATH": "scrcpy"
      },
      "timeout": 60000
    }
  }
}
```

若 `adb` / `scrcpy` 已在系统 `PATH` 或仓库 `bin/` 中，可省略 `env` 中的对应项。开发调试也可直接运行源码：

```bash
npm run dev     # 等价于 tsx src/index.ts
```

### 环境变量（可选）

| 变量 | 解析顺序 | 说明 |
| :--- | :--- | :--- |
| `ADB_PATH` | `ADB_PATH` → `./bin/adb(.exe)` → `adb` | `adb` 可执行文件路径 |
| `SCRCPY_PATH` | `SCRCPY_PATH` → `./bin/scrcpy(.exe)` → `scrcpy` | `scrcpy` 可执行文件路径 |
| `SCRCPY_SERVER_PATH` | `SCRCPY_SERVER_PATH` → `./bin/scrcpy-server` | 自定义 `scrcpy-server` 路径（未设置且 `bin/scrcpy-server` 存在时自动传给 `scrcpy`） |
| `ADB_DEVICE` / `ANDROID_SERIAL` / `ADB_DEVICE_SERIAL` | — | **仅在没有任何已授权设备时**，依次取首个非空值作为 `adb connect` 的候选目标（如 `192.168.1.100:5555`）。它**不是**默认设备绑定；若已有已授权设备，会直接选取第一台状态为 `device` 的设备。 |

> **变更提示**：已移除 `FFMPEG_PATH`；`ADB_DEVICE_SERIAL` 仅在无已授权设备时用于 `adb connect`，不再绑定已连接的某台设备，多设备时请调用 `list_devices` + `select_device`。

---

<a id="new-device-guide"></a>

## 📱 新设备接入与使用流程

本服务运行在**电脑端**，通过 ADB 与 `scrcpy` 控制手机——不需要往手机装 APK，也不默认要求 Root。以下示例使用 Windows PowerShell，macOS / Linux 命令相同。

### 1. 手机开启调试并授权电脑

1. 在手机上打开「开发者选项」和「USB 调试」。
2. 用支持数据传输的 USB 线连接电脑，解锁手机并确认「允许 USB 调试」弹窗。
3. 部分厂商（如小米 / HyperOS）还需开启「USB 调试（安全设置）」，否则模拟点击可能被拒。
4. 电脑安装 Android SDK Platform-Tools 与 `scrcpy`（3.x+，含匹配的 `scrcpy-server`），加入 `PATH` 或放入仓库 `bin/` 目录后验证：

```powershell
adb version
adb devices -l
scrcpy --version
```

| 状态 | 含义与处理 |
| :--- | :--- |
| `device` | 已连接且已授权，可继续 |
| `unauthorized` | 解锁手机确认授权弹窗，必要时重新插拔或撤销授权后重授 |
| `offline` | 连接异常，更换数据线 / 接口重连 |
| 无设备输出 | 确认数据线支持传输；Windows 可能需要补装厂商 USB 驱动 |

> 先确保 `adb devices -l` 显示 `device`，再接入 MCP。首次测试优先用 USB，无线调试仅在可信网络中使用。

### 2. 安装依赖并构建

确认 Node.js **>= 22**，在项目根目录执行：

```powershell
node --version
npm --version
npm ci --ignore-scripts
npm run typecheck
npm run build
npm test
```

`npm test` 会在**不连手机**的前提下验证内存 MCP 握手、真实 stdio CLI 入口（服务名、版本与 **13 个工具**清单）以及通知 key 的 shell 转义回归；它**不自动执行** `typecheck` 或 `build`，且通过测试不代表新手机的离屏显示能力已完成真机验证。修改过 `PATH` 后请重开终端和 MCP 客户端。

### 3. 接入 MCP 客户端并核对版本

将 `<absolute-path-to-repo>` 替换为项目目录的绝对路径（Windows 下 JSON 可直接用 `/`，若用 `\` 需写成 `\\`）：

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

- 客户端找不到 `node`、`adb` 或 `scrcpy` 时，将对应值替换为可执行文件的绝对路径（或放入仓库 `bin/`）。
- **核对工具数量与入口**：共注册 **13 个工具**（包含 `interact_notification`，不含已移除的 `list_displays`、`launch_app`、`dump_ui_hierarchy` 等）；运行 `npm run smoke:stdio` 可校验实际 CLI 的服务标识、版本与工具清单。
- 多台设备并存时，先调用 `list_devices` 再用 `select_device` 指定目标。
- 不要在同一主机上并发运行多个实例（它们会争用同一个临时录屏文件 `scrcpy_headless_stream.mkv`）。

### 4. 启动离屏虚拟副屏并验收

让 AI 按以下顺序调用 **MCP 工具**（非终端命令）：

```text
list_devices({})
select_device({"serial": "实际设备序列号"})
start_headless_app({"package_name": "com.android.settings", "width": 720, "height": 1280, "dpi": 240})
get_headless_screen({})
get_app_notifications({})
```

离屏截图链路为：**scrcpy 虚拟显示（临时 MKV 仅用于维持管线）→ `adb exec-out screencap -d <sfId> -p` → SurfaceFlinger 内存直读 PNG**。务必确认启动返回了明确的**非 0 `Logical ID` 和 `SurfaceFlinger ID`**，且 `get_headless_screen` 拿到了实际画面后，再发送点击、滑动或输入；若返回中 ID 为 `auto` 或截屏失败，请先排查 `scrcpy` 输出与设备对 `screencap -d` 的支持。

### 5. 清理与切换设备

使用结束后关闭离屏副屏：

```text
stop_headless_display({})
```

- 停止副屏会向受管 `scrcpy` 进程发送 `SIGTERM` 并尝试删除临时录屏文件，但**不会强停 App，不会清空或还原剪贴板，也不会将 `show_ime_with_hard_keyboard` 改回原值**。
- 切换设备前，请在**旧手机仍在线且仍为当前目标**时执行 `stop_headless_display`，再重启 MCP 服务接入新手机（`select_device` 会重置 root 缓存并关闭旧持久 shell，但不会清空副屏管理器的运行状态）。

### 6. 常见问题排查

| 现象 | 排查方向 |
| :--- | :--- |
| 终端能跑 `adb` / `scrcpy`，MCP 客户端找不到 | 重启客户端，把 `ADB_PATH` / `SCRCPY_PATH` 改成绝对路径，或放入仓库 `bin/` |
| `scrcpy-server` 版本不匹配或启动失败 | 确认 `scrcpy-server` 与 `scrcpy` 版本严格对应，必要时显式设置 `SCRCPY_SERVER_PATH` |
| 创建副屏或模拟输入被拒 | 检查调试授权、厂商「USB 调试（安全设置）」及系统多屏支持，勿盲目 Root |
| `scrcpy` 报 `Unknown option` 或立即退出 | 确认 `scrcpy` 3.x+ 支持 `--new-display`、`--no-playback`、`--no-audio`、`--keyboard=disabled`、`--record` |
| `Could not resolve SurfaceFlinger 64-bit display ID` | 该 ROM 的 `dumpsys SurfaceFlinger --display-id` 输出格式可能不同，或副屏尚未注册完成 |
| 调用 `tap` / `swipe` 等被拒绝 | 默认拒绝无副屏时的隐式主屏操作；请先调用 `start_headless_app` 成功启动副屏 |
| 多实例启动后录屏或截屏异常 | 固定临时文件 `<系统临时目录>/scrcpy_headless_stream.mkv` 发生争用，保留单个实例 |
| 停止副屏后手机软键盘行为改变 | `show_ime_with_hard_keyboard` 被设为 `0` 且未自动还原，需手动改回原值（通常为 `1`） |
| 输入中文异常或回退成 `input text` | 该 ROM 可能不支持 `cmd clipboard set`，已自动回退直传路径 |

---

## 🛠️ MCP 工具清单（13 个）

输入类工具按以下规则解析目标显示 ID（`requireTargetDisplayId`）：

1. **显式传入 `display_id`**（包括 `0`）→ 直接使用该 ID（**仍会操作主屏 `0`**）。
2. **未传 `display_id` 且副屏正在运行** → 解析并返回副屏逻辑 ID（解析失败则报错）。
3. **未传 `display_id` 且副屏未运行** → **抛出错误并拒绝执行**（不再隐式回退到主屏 `0`）。

| 分类 | 工具 | 参数 | 说明 |
| :--- | :--- | :--- | :--- |
| 副屏生命周期 | `start_headless_app` | `package_name`, `width?`, `height?`, `dpi?` | 在离屏副屏启动应用（默认 `1080x1920`, `320 DPI`） |
| | `get_headless_screen` | 无 | 从 SurfaceFlinger 内存直读 PNG，并附带副屏应用的活跃通知 |
| | `stop_headless_display` | 无 | 停止受管 `scrcpy` 副屏进程并尝试删除临时录屏文件 |
| 通知 | `get_app_notifications` | `package_name?` | 查询当前副屏应用或指定包名的活跃通知（`dumpsys notification --noredact`） |
| | `interact_notification` | `key`, `action?` | 点击（`click`，默认）或消除（`dismiss`）指定 key 的通知（key 会先转义） |
| 触控与输入 | `tap` | `x`, `y`, `display_id?` | 点击坐标（经持久 shell `fastInput` 派发） |
| | `swipe` | `x1`, `y1`, `x2`, `y2`, `duration_ms?`, `display_id?` | 滑动（默认 `duration_ms: 300`） |
| | `input_text` | `text`, `display_id?` | 优先通过剪贴板粘贴输入（支持中文 / UTF-8）；失败时回退 `input text` |
| | `press_key` | `key`, `display_id?` | 发送按键名或数字 keycode（详见下文） |
| 设备与诊断 | `list_devices` | 无 | 列出已连接 ADB 设备及状态（`adb devices -l`） |
| | `select_device` | `serial` | 选定后续命令操作的目标设备序列号（同时重置 root 缓存与持久 shell） |
| | `stop_app` | `package_name` | 强制停止应用（`am force-stop`） |
| | `get_system_health` | 无 | 无屏读取各核 CPU 频率、Top 进程、电池与温控（`thermal` 最多返回 10 项） |

`press_key` 支持的 24 个键名：`HOME`, `BACK`, `VOLUME_UP`, `VOLUME_DOWN`, `POWER`, `CAMERA`, `CLEAR`, `A`, `ENTER`, `DEL`, `BACKSPACE`, `TAB`, `SPACE`, `NOTIFICATION`, `ESCAPE`, `FORWARD_DEL`, `MOVE_HOME`, `MOVE_END`, `PAGE_UP`, `PAGE_DOWN`, `APP_SWITCH`, `PASTE`, `COPY`, `CUT`（其中 `DEL` 与 `BACKSPACE` 均为 keycode `67`）；也可直接传数字 keycode。

### 本次更新内容

- **截图管线重构**：移除 `ffmpeg` 与 `FFMPEG_PATH` 依赖，改为 `adb exec-out screencap -d <sfId> -p` 内存直读 PNG（副屏运行仍用 `--record=<tmp>/scrcpy_headless_stream.mkv` 维持管线）。
- **工具面精简与调整（19 → 13）**：
  - 移除模块 `src/adb/display.ts`、`src/adb/ui.ts` 及 7 个工具：`list_displays`、`set_active_display`、`launch_app`、`get_screen_view`、`dump_ui_hierarchy`、`get_foreground_app`、`double_tap`。
  - 新增工具：`interact_notification`（含双引号 shell 转义回归测试）。
- **行为与性能改进**：取消无副屏时的隐式 `Display 0` 回退；`input_text` 改为剪贴板粘贴优先；新增持久交互式 `adb shell`（`fastInput`）；`get_system_health` 新增 `thermal` 采集；支持 `./bin/` 本地二进制与 `SCRCPY_SERVER_PATH` 自动解析；新增 `SIGINT` / `SIGTERM` 优雅退出清理，保留 `android-virtual-display-mcp` bin 别名。
- **环境变量语义调整**：`ADB_DEVICE` / `ANDROID_SERIAL` / `ADB_DEVICE_SERIAL` 仅在无已授权设备时触发 `adb connect`，不再绑定已连接设备。
- **测试脚本调整**：以 `scripts/clean.mjs`、`scripts/smoke-test.mjs`、`tests/notification-escape.test.mjs` 替代旧的 `scripts/smoke-mcp.mjs` 与 `scripts/escape-check.mjs`，`npm test` 需在 `npm run build` 后执行。

---

<a id="known-limitations"></a>

## ⚠️ 已知限制

以下为当前版本已确认的行为边界与风险：

1. **主屏保护非绝对**：显式传入 `display_id: 0`（或任意 ID）仍会被直接放行并操作主屏。
2. **IME 设置不自动恢复**：`start_headless_app` 设置 `show_ime_with_hard_keyboard 0` 后，停止副屏不会还原。
3. **固定临时录屏文件**：`scrcpy` 使用固定路径 `<系统临时目录>/scrcpy_headless_stream.mkv`，仍有磁盘写入，且同一主机多实例并发会争用同一文件。
4. **未传 `--no-power-on`**：息屏状态下启动 `scrcpy` 可能唤醒主屏。
5. **`dumpsys` / `sysfs` 解析依赖系统版本**：SurfaceFlinger Display ID、逻辑 display ID、通知及温控/CPU 信息均依赖文本或 sysfs 路径格式，不同 Android 版本 / ROM 可能解析失败或缺项（`thermal` 最多截取前 10 项）。
6. **未对全部参数做沙箱审计**：除粘贴文本和通知 key 外，其他命令拼接路径（如 `stop_app`、`start_headless_app`）未针对恶意输入加固。
7. **机型验证有限且不内置二进制**：未在大量机型/ROM 上完成兼容性验证；仓库不含 `adb` / `scrcpy` / `scrcpy-server` 二进制，也没有真机自动化测试。

如要求严格不打扰主屏，请使用备用机测试，并在发指令前确认副屏已成功启动且 ID 非 0。

---

## 🗂️ 项目结构

```text
src/
  index.ts            # stdio 入口，连接 MCP 传输与 SIGINT/SIGTERM 清理
  tools.ts            # 注册全部 13 个工具与 requireTargetDisplayId 路由守卫
  adb/
    client.ts         # adb 封装（exec / execBinary / shell / rootShell / fastInput / 设备选择）
    headless.ts       # scrcpy 离屏副屏生命周期、SurfaceFlinger ID 解析与内存截屏
    input.ts          # 点击、滑动、剪贴板优先文本输入、按键与双引号转义
    notification.ts   # 通知读取（--noredact）及带转义的点击/消除
    diag.ts           # CPU 频率、Top 进程、电池与温控诊断
scripts/
  clean.mjs           # 跨平台删除 dist/
  smoke-test.mjs      # 内存传输 MCP 握手与 13 工具清单冒烟测试
  smoke-stdio.mjs     # 真实 stdio CLI 入口、服务名/版本与 13 工具冒烟测试
tests/
  notification-escape.test.mjs  # 通知 key shell 转义回归测试（6 项 mock 断言）
```

底层原理与设计细节见 [ARCHITECTURE.md](ARCHITECTURE.md)。维护约定见 [MAINTAINING.md](MAINTAINING.md)。

---

## 🧪 测试

```bash
npm run typecheck     # 仅类型检查（tsc --noEmit）
npm run build         # 编译到 dist/
npm run smoke         # 内存传输 MCP 握手与 13 工具清单（无设备，需先 build）
npm run smoke:stdio   # 真实 stdio CLI 入口、服务名/版本与 13 工具校验（无设备，需先 build）
npm test              # 串联 smoke + smoke:stdio + notification-escape 回归（无设备，需先 build）
npm run clean         # 删除 dist/ 构建产物
```

`npm test` **不会**自动运行 `typecheck` 或 `build`，修改源码后请先执行 `npm run typecheck && npm run build`。GitHub Actions 在 Windows / Linux × Node 22 / 24 上执行 `npm ci --ignore-scripts` → `npm run typecheck` → `npm run build` → `npm test`，全程**无需连接 Android 设备**。

---

## 📄 许可与相关文档

- 架构说明：[ARCHITECTURE.md](ARCHITECTURE.md)
- 参与贡献：[CONTRIBUTING.md](CONTRIBUTING.md)
- 安全政策：[SECURITY.md](SECURITY.md)
- 变更记录：[CHANGELOG.md](CHANGELOG.md)
- 维护说明：[MAINTAINING.md](MAINTAINING.md)
- 开源许可：[MIT License](LICENSE)。使用第三方组件（`adb`、`scrcpy` 等）须遵守其各自许可证。
