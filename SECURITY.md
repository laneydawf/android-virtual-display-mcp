# Security Policy

## Scope and threat model

This project executes ADB commands against a **real Android device** and can start apps, inject
input, change device settings, read notifications (unredacted), read the clipboard, and capture the
screen. Treat it as a privileged local tool.

Key security-relevant properties (see also the "Security & Privacy" section of the README):

- **Main-screen protection is partial.** Input tools refuse **implicit** routing to `Display 0`, but
  an **explicit** `display_id` (including `0`) is honored. Do not pass arbitrary `display_id`s.
- **Only selected command fields are hardened.** Pasted text and notification keys are escaped
  before interpolation; other command-building paths are not audited for adversarial arguments.
  This server is not a security sandbox or privilege boundary: trust every MCP caller and all
  arguments. New shell commands embedding external data must validate and escape it.
- **Capture and notification data leave the device** (Base64 to your MCP client, potentially to a
  model provider). Use only in trusted environments and on devices you are authorized to operate.
- **Root, when present, increases impact**: some commands run via `su -c`.

## Supported versions

Only the latest `v2.x` on `main` is supported with security fixes.

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Instead, contact the maintainers
privately (for example, via the repository's private security-advisory channel or a private message
to the maintainer). Include:

- a description of the issue and its impact,
- steps to reproduce (redacting device serials, personal paths, and notification content),
- affected version/commit and environment (OS, Node, adb/scrcpy versions).

Repository owners should enable GitHub private vulnerability reporting and provide a private
contact route after repository creation. This template does not promise a response-time SLA.

## Out of scope

- Issues that require physical access to an already-unlocked, rooted device with ADB authorized.
- Vulnerabilities in third-party components (adb, scrcpy, Android platform) — report those upstream.
- The known, documented limitations (e.g. explicit `display_id: 0` operating the main screen, the
  IME setting not being restored, temp mkv contention). These are documented behavior, not
  vulnerabilities, unless they lead to an unintended privilege or data boundary crossing.
