# Android Virtual Display MCP Server（AI 专属副屏）

[English](README_EN.md) | 中文说明 · [新设备接入与使用流程](#new-device-guide)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![MCP](https://img.shields.io/badge/MCP-Protocol-orange.svg)](https://modelcontextprotocol.io/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.x-blue.svg)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-brightgreen.svg)](https://nodejs.org/)

**AI 在手机上查软件、跑测试时，主屏还是你的。**

这是一个面向 **AI Agent** 的 **Model Context Protocol (MCP)** 服务：通过 ADB 配合 **scrcpy + ffmpeg** 在 Android 设备上创建并操控**独立的离屏虚拟副屏**，主屏不弹悬浮窗，让你和 AI 各用各的、尽量互不打扰。

**使用前需自备：** **`adb`**、**`scrcpy`（3.x+）**、**`ffmpeg`**（本项目不内置）

> 不同机型和 ROM 的表现存在差异，并非开箱即用；部分操作仍可能短暂或间接影响主屏。动手前请先看下方的[实际运行条件](#-实际运行条件)与[已知限制](#-已知限制v1)。

---

## ✨ 功能概览

- **纯离屏虚拟副屏（Truly Headless）**：借助 `scrcpy --new-display` 在离屏 Surface 中运行 App，再通过 `ffmpeg` 抽帧回传 PNG 画面，不在主屏弹出叠加窗口。
- **定向触控与按键**：通过 `input -d <display_id>` 将点击、双击、滑动与系统按键派发到目标副屏。
- **双路径文本输入**：纯 ASCII 经 `input text` 直接输入；包含中文等非 ASCII 字符时自动走剪贴板粘贴回退。
- **多模态感知与通知聚合**：回传副屏画面 PNG，并自动附带目标 App 当前的活动通知。
- **应用与显示管理**：支持枚举/选择连接设备、查看当前显示列表、按显示 ID 启动应用、截屏、导出 UI 层级 XML 及查看前台包名。
- **无屏硬件体检**：直读 `sysfs` / `dumpsys` 获取各核 CPU 频率、Top 进程与电池信息，息屏或锁屏下通常也能返回。

---

## 🧰 实际运行条件

| 项目 | 要求 |
| :--- | :--- |
| 操作系统 | Windows / macOS / Linux |
| Node.js | **>= 22**（与 `package.json` 的 `engines` 及 CI 矩阵一致） |
| ADB | 已安装 Android SDK Platform-Tools，且 `adb devices` 能列出设备 |
| scrcpy + ffmpeg | **必需**。`scrcpy` 需支持 `--new-display`（3.x 起）；两者需在 `PATH` 中，或通过环境变量指定路径 |
| 手机端 | 已开启「开发者选项」和「USB 调试」，并已授权当前电脑 |
| Root（可选） | **非必需**。HyperOS 等 ROM 若未开启「USB 调试（安全设置）」，创建副屏和模拟输入会被拦截，此时可用 Root 绕过，但会明显放大操作影响面 |

> 本项目**不内置也不分发** `adb`、`scrcpy`、`ffmpeg` 等第三方二进制，请自行从官方渠道安装。

### 权限与设备状态变化

服务直接调用本机 `adb`、`scrcpy` 和 `ffmpeg`，权限与你在终端手动执行这些命令相同。以下操作会修改设备状态，且部分不会自动还原：

- **`input_text`**：输入非 ASCII 文本时会覆盖系统剪贴板。
- **`stop_app`**：会强制结束目标 App，未保存的数据可能丢失。
- **通知读取**：使用 `dumpsys notification --noredact`，可能暴露通知栏原本折叠或脱敏的文本。

---

## 🔒 隐私与安全提示

- 服务可读取屏幕画面、UI 布局树、通知和硬件状态，并能注入触控与文本。请仅在**可信主机**上运行，不要把 stdio 接口暴露给不可信的 MCP 客户端。
- 优先使用**备用机 / 测试机**，避免在存有支付、工作或私密通知的主力机上直接跑。
- 切勿在公共网络下开启无线调试。
- 威胁模型与漏洞上报流程见 [SECURITY.md](SECURITY.md)。

---

## 🚀 快速开始

```bash
# 1. 克隆仓库
git clone https://github.com/laneydawf/android-virtual-display-mcp.git
cd android-virtual-display-mcp

# 2. 按 lockfile 安装依赖（跳过安装期脚本）
npm ci --ignore-scripts

# 3. 编译
npm run build

# 4. 可选：无设备自检（类型检查、构建、转义回归与协议冒烟）
npm test
```

在 MCP 客户端配置中加入服务（以支持 `mcpServers` 的客户端为例，如 Claude Desktop 的 `claude_desktop_config.json`）：

```json
{
  "mcpServers": {
    "android-virtual-display-v1": {
      "command": "node",
      "args": ["<绝对路径>/android-virtual-display-mcp/dist/index.js"],
      "env": {
        "ADB_PATH": "adb"
      }
    }
  }
}
```

开发调试也可以直接跑源码：

```bash
npm run dev     # 等价于 tsx src/index.ts
```

### 环境变量（可选）

| 变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `ADB_PATH` | `adb` | `adb` 可执行文件路径 |
| `ADB_DEVICE_SERIAL` | 无 | 默认绑定的设备序列号（多设备时建议配置） |
| `SCRCPY_PATH` | `scrcpy` | `scrcpy` 可执行文件路径 |
| `FFMPEG_PATH` | `ffmpeg` | `ffmpeg` 可执行文件路径（抽帧用） |

---

<a id="new-device-guide"></a>

## 📱 新设备接入与使用流程

本服务运行在**电脑端**，通过 ADB 与 `scrcpy` 控制手机——不需要往手机装 APK，也不默认要求 Root。以下示例使用 Windows PowerShell，macOS / Linux 命令相同。

### 1. 手机开启调试并授权电脑

1. 在手机上打开「开发者选项」和「USB 调试」。
2. 用支持数据传输的 USB 线连接电脑，解锁手机并确认「允许 USB 调试」弹窗。
3. 部分厂商（如小米 / HyperOS）还需开启「USB 调试（安全设置）」，否则模拟点击可能被拒。
4. 电脑安装 Android SDK Platform-Tools、`scrcpy`（3.x+）和 `ffmpeg` 并加入 `PATH`，逐一验证：

```powershell
adb version
adb devices -l
scrcpy --version
ffmpeg -version
```

| 状态 | 含义与处理 |
| :--- | :--- |
| `device` | 已连接且已授权，可继续 |
| `unauthorized` | 解锁手机确认授权弹窗，必要时重新插拔或撤销后重授 |
| `offline` | 连接异常，更换数据线 / 接口重连 |
| 无设备输出 | 确认数据线支持传输；Windows 可能需要补装厂商 USB 驱动 |

> 先确保 `adb devices -l` 显示 `device`，再接入 MCP。首次测试优先用 USB，无线调试仅在可信网络中使用。

### 2. 安装依赖并构建

确认 Node.js **>= 22**，在项目根目录执行：

```powershell
node --version
npm --version
npm ci --ignore-scripts
npm run build
npm test
```

`npm test` 会在**不连手机**的前提下验证类型、编译、MCP 握手、19 个工具清单与转义逻辑；它通过并不代表新手机的离屏显示能力已经完成真机验证。修改过 `PATH` 后请重开终端和 MCP 客户端。

### 3. 接入 MCP 客户端并核对版本

将 `<absolute-path-to-v1>` 替换为项目目录的绝对路径（Windows 下 JSON 可直接用 `/`，若用 `\` 需写成 `\\`）：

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

- 客户端找不到 `node`、`adb`、`scrcpy` 或 `ffmpeg` 时，将对应值替换为可执行文件的绝对路径（`SCRCPY_PATH`、`FFMPEG_PATH`）。
- **核对工具数量**：当前版本应注册 **19 个工具**（包含 `start_headless_app`、`get_headless_screen`、`stop_headless_display`）。
- 多台设备并存时，先调用 `list_devices` 再用 `select_device` 指定目标，或在 `env` 中固定 `ADB_DEVICE_SERIAL`。
- 不要让多个 MCP 实例同时控制同一台手机；换手机前先停止旧副屏并重启服务。

### 4. 启动离屏虚拟副屏并验收

让 AI 按以下顺序调用 **MCP 工具**（非终端命令）：

```text
list_devices({})
select_device({"serial": "实际设备序列号"})
start_headless_app({"package_name": "com.android.settings", "width": 720, "height": 1280, "dpi": 240})
get_headless_screen({})
list_displays({})
```

v1 离屏截图链路为 **scrcpy 虚拟显示 → 临时 MKV 录屏 → ffmpeg 抽帧 → 返回 PNG**（不同于 v2 的 SurfaceFlinger 直读）。务必确认拿到了实际画面和明确的非 0 显示屏 ID 后再发送点击、滑动或输入；若启动返回中 ID 为 `auto` 或截图失败，请先排查 `scrcpy` 日志、参数兼容性与设备支持。

### 5. 清理与切换设备

使用结束后关闭离屏副屏：

```text
stop_headless_display({})
```

- 停止副屏会终止后台 `scrcpy` 进程并删除临时录屏文件，但不会强停 App，也不会清空或还原剪贴板。
- 切换设备前，请在**旧手机仍在线且仍为当前目标**时执行 `stop_headless_display`，再重启 MCP 服务接入新手机（单独 `select_device` 不会重置所有管理器内部缓存的旧屏状态）。

### 6. 常见问题排查

| 现象 | 排查方向 |
| :--- | :--- |
| 终端能跑 `adb` / `scrcpy` / `ffmpeg`，MCP 客户端找不到 | 重启客户端，或把 `ADB_PATH` / `SCRCPY_PATH` / `FFMPEG_PATH` 改成绝对路径 |
| 创建副屏或模拟输入被拒 | 检查调试授权、厂商「USB 调试（安全设置）」及系统多屏支持，勿盲目 Root |
| `scrcpy` 报 `Unknown option` | 当前版本不支持源码所用参数，核对参数兼容而非仅看主版本号 |
| 离屏截图失败 | 检查 `ffmpeg` 路径、临时 MKV 是否生成、`scrcpy` 进程是否存活 |
| 返回 ID 为 `auto` | 先用 `list_displays` 确认存在非 0 虚拟屏 ID，确认前勿发输入 |
| App 短暂闪现在主屏 | `launch_app` 通用路径会先常规启动再迁移任务栈，属 ROM 兼容现象 |

---

## 🛠️ MCP 工具清单（19 个）

作用于副屏的工具按以下优先级解析目标屏：
**显式 `display_id` → 运行中的 Headless 副屏 → `set_active_display` 指定的显示 → 物理主屏 `0`**。
最后一级会落回主屏，操作前务必确认离屏副屏已就绪（见[已知限制](#-已知限制v1)）。

### 设备与显示管理

| 工具 | 参数 | 说明 |
| :--- | :--- | :--- |
| `list_devices` | 无 | 列出已连接的 USB / 无线设备与状态 |
| `select_device` | `serial` | 选定后续命令操作的目标设备序列号 |
| `list_displays` | 无 | 列出当前所有显示（ID、分辨率、DPI、SurfaceFlinger ID、状态） |
| `set_active_display` | `display_id` | 手动指定后续默认路由的显示 ID |

### 离屏虚拟副屏（scrcpy + ffmpeg）

| 工具 | 参数 | 说明 |
| :--- | :--- | :--- |
| `start_headless_app` | `package_name`, `width?`, `height?`, `dpi?` | 在离屏虚拟屏中启动应用 |
| `get_headless_screen` | 无 | 从离屏流抽帧返回 PNG，并附带目标 App 活动通知 |
| `stop_headless_display` | 无 | 停止离屏副屏，清理后台进程与临时录屏文件 |
| `get_app_notifications` | `package_name?` | 查询指定包（默认当前离屏 App）的活动通知 |

### 通用显示与应用 UI 操作

| 工具 | 参数 | 说明 |
| :--- | :--- | :--- |
| `launch_app` | `package_name`, `activity_name?`, `display_id?` | 在目标屏启动应用（必要时通过 `move-stack` 迁移任务栈） |
| `get_screen_view` | `display_id?` | 通过 `screencap -d` 截取目标屏画面并以 PNG 返回 |
| `dump_ui_hierarchy` | `display_id?` | 导出目标屏 Accessibility UI 布局 XML |
| `get_foreground_app` | `display_id?` | 查询目标屏当前前台包名与 Activity |

### 触控交互与应用控制

| 工具 | 参数 | 说明 |
| :--- | :--- | :--- |
| `tap` | `x`, `y`, `display_id?` | 点击指定坐标 |
| `double_tap` | `x`, `y`, `display_id?` | 双击指定坐标 |
| `swipe` | `x1`, `y1`, `x2`, `y2`, `duration_ms?`, `display_id?` | 滑动 |
| `input_text` | `text`, `display_id?` | 向焦点输入框输入文本（非 ASCII 走剪贴板粘贴回退） |
| `press_key` | `key`, `display_id?` | 发送按键（`BACK`、`HOME`、`ENTER`、`APP_SWITCH` 等或数字 keycode） |
| `stop_app` | `package_name` | 强制停止指定应用 |

### 系统健康诊断

| 工具 | 参数 | 说明 |
| :--- | :--- | :--- |
| `get_system_health` | 无 | 读取各核 CPU 频率、Top 进程与电池状态（v1 中 `thermal` 字段恒为空） |

---

## ⚠️ 已知限制（v1）

以下为当前版本已确认的行为边界与风险：

1. **主屏回退**：未启动离屏副屏且未指定显示 ID 时，所有副屏相关工具（`tap`、`double_tap`、`swipe`、`input_text`、`press_key`、`get_screen_view`、`dump_ui_hierarchy`、`get_foreground_app`、`launch_app`）都会回退到**物理主屏 `0`**。操作前请先 `start_headless_app` 或 `set_active_display`。
2. **启动瞬时上主屏**：`launch_app` 通用路径会先常规启动应用，再通过 `move-stack` 迁入目标屏，App 可能短暂出现在主屏。
3. **截图回退**：`get_screen_view` 定向截屏失败时会改走文件回退，个别情况下可能截到默认屏。
4. **UI dump 忽略显示 ID**：部分 ROM 会忽略 `uiautomator dump --display`，转而导出默认屏布局。
5. **scrcpy 自动亮屏**：v1 启动 `scrcpy` 未传 `--no-power-on`，息屏启动时可能唤醒主屏。
6. **ROM 能力差异**：`input -d`、`uiautomator dump --display`、`cmd clipboard set` 与 `--new-display` 并非在所有 Android 版本 / ROM 上均可用。

如要求严格不打扰主屏，请使用备用机测试，并在发指令前显式确认副屏 ID。

---

## 🗂️ 项目结构

```text
src/
  index.ts            # stdio 入口，连接 MCP 传输
  tools.ts            # 注册全部 19 个工具；导出 createServer() 供测试复用
  adb/
    client.ts         # adb 封装（exec / shell / rootShell / binary 输出）
    display.ts        # 显示列表枚举与活跃显示 ID 管理
    input.ts          # 点击、滑动、文本、按键与 shell 转义
    ui.ts             # 截图、UI dump、应用启停与前台检测
    headless.ts       # scrcpy 离屏模式与 ffmpeg 抽帧
    diag.ts           # CPU、进程与电池诊断
    notification.ts   # 活动通知读取
scripts/
  smoke-mcp.mjs       # 内存传输 MCP 协议冒烟测试
  smoke-stdio.mjs     # 真实 stdio CLI 入口冒烟测试
  escape-check.mjs    # shell 转义回归测试
```

底层原理与路由细节见 [ARCHITECTURE.md](ARCHITECTURE.md)。

---

## 🧪 测试

```bash
npm run typecheck     # 类型检查
npm run build         # 编译到 dist/
npm run check:escape  # 输入转义回归（无设备）
npm run smoke         # 内存传输 MCP 握手与 tools/list（无设备）
npm run smoke:stdio   # 真实 CLI 入口、版本与工具清单（无设备）
npm test              # 串联以上全部无设备检查
```

转义回归直接加载编译产物，覆盖 ASCII、中文剪贴板空格与回退路径。GitHub Actions 在 Windows / Linux × Node 22 / 24 上执行 `npm ci --ignore-scripts`、类型检查、构建与全部测试，全程**无需连接 Android 设备**。

---

## 📄 许可

本项目基于 [MIT License](LICENSE) 开源。
