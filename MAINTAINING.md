# Maintaining this project

Public, generic maintenance notes. (Personal/machine-specific handover notes are intentionally **not**
included in the public repository.)

## Layout

| Path | Purpose | In Git? |
| :--- | :--- | :--- |
| `src/` | TypeScript source | yes |
| `scripts/` | Build/test helper scripts (`clean`, `smoke-test`) | yes |
| `tests/` | No-device regression tests | yes |
| `.github/workflows/` | CI | yes |
| `dist/` | Build output (`npm run build`) | no (ignored) |
| `node_modules/` | Dependencies | no (ignored) |
| `bin/` | Local third-party runtimes (adb/scrcpy) | no (ignored) |

## Routine maintenance

```bash
npm ci                 # install exact deps from package-lock.json
npm run typecheck      # fast type check
npm run build          # emit dist/
npm test               # no-device MCP smoke test + escape regression
```

### Updating dependencies

1. Update versions in `package.json` (respect the Node `>= 22` engine floor; check each dependency's
   `engines`).
2. Refresh the lockfile with `npm install` (without `-g`), then commit `package-lock.json` together
   with `package.json`. The lockfile root `name`/`version`/`license` must match `package.json`.
3. CI uses `npm ci`, which requires the lockfile to be in sync with `package.json`.
4. Update [CHANGELOG.md](CHANGELOG.md) and badges/requirements in READMEs if needed.

### Adding or changing an MCP tool

- Register it in `src/tools.ts`; keep the handler thin and delegate to a manager in `src/adb/`.
- Give it a clear description and a `zod` input schema.
- Update the tool table in `README.md` and `README_EN.md`, and the expected-tool list in
  `scripts/smoke-test.mjs` (CI asserts the exact count/names).
- **Escape any external string** interpolated into a shell command.

### Refreshing `dist/`

`dist/` is a local build cache and is git-ignored. Never commit it. Rebuild with `npm run build`.

## CI

`.github/workflows/ci.yml` is configured for Windows/Linux × Node 22/24 on push/PR/manual runs:
`npm ci --ignore-scripts` → `npm run typecheck` → `npm run build` → `npm test`.
It needs **no device**, installs **no** Android tooling, and skips dependency install-time scripts.

## Releasing

1. Ensure `main` is green.
2. Update `version` in `package.json` (and the lockfile root), `CHANGELOG.md`, and the `McpServer`
   version string in `src/index.ts` if you bump the advertised server version.
3. `npm pack --dry-run` to sanity-check the published file list (`files` in `package.json`).
4. Tag and publish as appropriate.

## Do / Don't

- **Do** keep changes minimal and well-scoped.
- **Do** keep the test suite device-free so CI stays hermetic.
- **Don't** commit third-party binaries, `node_modules/`, `dist/`, or personal configuration.
- **Don't** hardcode machine-specific paths or author identities into the repo.
