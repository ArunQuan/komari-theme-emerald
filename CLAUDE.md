# Development Notes (Komari Meridian)

## Brand & Metadata

- Theme Name: **Komari Meridian**
- Short Name: `KomariMeridian` (must stay synchronized across `komari-theme.json`, `src/utils/init.ts`, and `build/localSnapshotApi.ts`)
- Package / Archive Prefix: `komari-theme-meridian` (`komari-theme-meridian-build-<sha>.zip`)
- Author: `ArunQuan` (inspired by `Tokinx/komari-theme-emerald`, credited in `README.md` and `LICENSE`)

## Release Workflow

1. Bump `version` identically in `package.json` and `komari-theme.json` (semver).
2. Run `bun install --frozen-lockfile` and `bun run check` (`eslint .` + `vue-tsc --build` + `vite build` + ZIP packaging).
3. Commit and push to `origin master` (do **not** manually create git tags; `.github/workflows/release-on-version-bump.yml` validates version bump, builds, tags `vX.Y.Z`, and publishes the GitHub Release automatically).

## Commands

```bash
bun install --frozen-lockfile
bun run dev       # Local dev server with snapshot/demo API
bun run preview   # Production preview server with snapshot/demo API (no devtools badge)
bun run check     # Read-only lint + type-check + build + zip
bun run lint      # Auto-fix formatting and lint rules
```
