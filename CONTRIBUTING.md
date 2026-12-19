# Contributing

Thanks for taking the time to improve `android-virtual-display-mcp`. This guide
covers the local workflow and the checks CI runs, so contributions land cleanly.

## Ground rules

- Open an issue before starting a large change so the approach can be agreed.
- Keep changes focused. This server deliberately implements its features with
  standard `adb`, `scrcpy`, and `ffmpeg` binaries.
  Do not add heavyweight runtime dependencies or vendor third-party binaries
  into the repository.
- This server uses off-screen virtual displays (`scrcpy --new-display`) rather
  than `overlay_display_devices` windows on the physical main screen. Preserve
  existing tool names and parameter shapes: MCP clients bind to them.
- Never commit secrets, device dumps, recorded streams, screenshots, or files
  that came from a real phone.

## Requirements

- Node.js `>= 22` (matches `engines` in `package.json` and CI).
- npm (the repository ships a `package-lock.json`; CI uses `npm ci`).

## Local workflow

```bash
npm ci            # install exactly the locked dependency tree
npm run typecheck # tsc --noEmit
npm run build     # tsc -> dist/
npm run check:escape
npm run smoke     # device-free MCP protocol handshake + tools/list
```

`npm test` runs typechecking, compilation, real-implementation escaping regressions,
the in-memory MCP handshake, and the actual stdio CLI fixture. Neither protocol test
invokes a device tool. The tests assert the 19-tool surface and server identity/version.
Update the expected lists and CLI fixture if you intentionally change the tool surface.
CI uses `npm ci --ignore-scripts` on Windows/Linux with Node 22 and 24.

## Code style

- TypeScript, ES modules, `strict` mode.
- Keep `src/adb/*` focused on the ADB/scrcpy boundary; keep tool registration in
  `src/tools.ts`.
- Prefer small, well-named helpers over inlining logic in tool handlers.

## Manual testing against a device

Device testing is expected for behavior changes but is not part of CI (CI has no
Android device). Describe in your pull request which device, Android version,
and ROM you tested on, and which mode(s) you exercised. Attach logs with secrets
removed.

## Pull requests

- Reference the issue you are fixing.
- Describe the behavior change and any user-visible impact (especially anything
  that can affect the physical main display — see the limitations in the README).
- Make sure `npm test` passes and that `dist/` is not committed.

## License

By contributing you agree that your contributions are licensed under the
project's [MIT License](LICENSE).
