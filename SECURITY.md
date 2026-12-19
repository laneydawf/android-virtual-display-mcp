# Security Policy

`android-virtual-display-mcp` controls a physical Android device through ADB. It
is a power tool: anything this server can do, a misconfigured or malicious MCP
client using it can also do. Please read this page before exposing the server to
an AI agent.

## Threat model in one paragraph

The server spawns local `adb`, `scrcpy`, and `ffmpeg` processes using the
credentials and authorization of the account that launched it. There is no dedicated
package-install tool, but the process is not a security sandbox. It can read screens,
dump UI trees, inject taps/text, start and stop apps, read notifications and battery/CPU
state. Treat MCP clients and command arguments
as trusted; this cleanup does not harden every shell-command construction path. If a device is rooted, many operations are executed as `root`. Treat
the MCP server process as having the same power over the phone as an interactive
`adb shell` on that host.

## What the server changes on the device

Be aware that some tool calls change device state and are not fully reverted:

- `input_text` may place text on the system clipboard when non-ASCII input is
  used, so clipboard contents can be observed by other apps until overwritten.
- `stop_app` force-stops other applications, which can discard their unsaved
  state.
- Notification reads use `dumpsys notification --noredact`; this can expose
  notification text that is normally redacted from the UI.

## Known v1 display-routing limitations that carry privacy/UX risk

These are documented behavior, not bugs to be exploited silently:

- Any input or capture tool called **before** a virtual display exists (or
  selected) falls back to physical display `0`, i.e. the user's primary screen.
  This means taps, text input, screenshots, and UI dumps can affect or read the
  main screen.
- `launch_app` normally starts the app and then moves the task to the target
  display; the app can therefore appear briefly on the main display.
- `get_screen_view` / screenshot has a file-based fallback that, if the
  display-targeted capture fails, can fall back to capturing the default display.
- `dump_ui_hierarchy` may ignore the display argument on some ROMs and dump the
  default display.

See the README "Known limitations" section for the user-facing description.

## Reporting a vulnerability

Please **do not** open a public issue for a security problem. Instead, report it
privately through the repository's security advisory feature (GitHub "Report a
vulnerability") or by contacting the maintainers listed in the repository
metadata. Include:

- affected version,
- device / Android version / ROM if relevant,
- a minimal reproduction,
- the impact you believe it has.

Repository owners should enable private vulnerability reporting after creating the GitHub
repository and provide a private contact route. No response-time SLA is implied by this template.

## Hardening recommendations for users

- Run the MCP server only on a host you trust; do not expose stdio to untrusted
  clients.
- Prefer a spare or dedicated device for AI automation rather than your primary
  phone.
- Use wireless debugging only on trusted networks.
- Understand that a rooted device raises the impact of every operation.
- Start a headless virtual display or select a display ID explicitly before issuing input or capture
  tools, so operations do not fall back to the main screen.
