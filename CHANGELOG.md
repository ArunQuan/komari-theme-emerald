# Changelog

## v1.0.2 - 2026-12-09

### Performance & UX

- Bundled all 68 used `tabler` and `lucide` icons offline (`src/assets/offline-icons.json`, ~5 KB gzip) and registered them synchronously before mount in `src/utils/iconify.ts`, eliminating external `api.iconify.design` CDN latency so summary card and toolbar icons appear instantaneously at 0ms.
- Added 60-second in-memory range caching and non-blocking inline loading pills to `LoadChart.vue` and `PingChart.vue`: switching between cached time windows is now instant (0ms), and fetching uncached ranges no longer blurs out the entire 6-chart grid with a centered spinner overlay.

## v1.0.1 - 2026-12-09

### Fixed

- Fixed historical load charts failing with `Unexpected token '<', "<!doctype "... is not valid JSON` on Komari 1.4.x: removed unsupported `temperature` key from `public:queryMetrics` (with automatic retry stripping any unknown metric key on future backends) and added missing `|| '/api'` fallback plus JSON content-type guard on the `/records/load` fallback endpoint.

## v1.0.0 - 2026-12-08

Initial standalone release of **Komari Meridian（经纬）** — a full visual, map-engine, and interaction reimagining inspired by [Tokinx/komari-theme-emerald](https://github.com/Tokinx/komari-theme-emerald).

### Brand & Architecture

- Rebranded as an independent theme **Komari Meridian** (`short: KomariMeridian`, package `komari-theme-meridian`, release archive `komari-theme-meridian-build-<sha>.zip`) with isolated cache/storage keys so it can coexist cleanly alongside upstream themes.
- Updated `docs/preview.png`, `README.md`, `LICENSE` attributions, and GitHub Actions automatic release matching.
- Removed legacy `world-atlas` and `topojson-client` runtime dependencies after migrating to the precompiled lossless SVG map asset.

### Visual System & UX

- Built a unified **Apple Liquid Glass** visual system across Dark (deep space titanium, default) and Light (architectural cool gray) modes with hairline specular highlights, subtle hover elevation, tactile control feedback, and aligned `theme-color`.
- Added live global status pill in the header (`online/total`), `/` & `⌘K`/`Ctrl+K` quick node search with `Esc` clear/blur, SVG country flags in group filter tabs, empty-filter reset button, frosted glass offline node badges, composite node metadata pills, gradient progress bars, concentric icon badges on summary cards, unified segmented chart toggles, and one-click IP copy on the floating visitor bar.
- Made the left summary card grid seamlessly auto-fill for any 1–8 card combination (including `3×2` spacious 6-card mode and full-width spanning last card for odd counts) with zero blank gaps against the map.

### Holographic Pacific World Map

- Replaced legacy map geometry with a precompiled lossless Natural Earth 10m China-standard Miller Cylindrical SVG map (Pacific-centered with China on the left, 0 stray islands, official nine-dash line, pure backlit light mode, borderless dark mode, grid-free active region fill).
- Upgraded the 60fps canvas overlay with dual-layer energy comet fly-lines, bidirectional emerald return pulses, landing cross-star impact flares, 3-layer perspective shockwaves, 7-spark particle bursts, rotating hub reticle with soft radar sweep, hovered country border illumination, holographic HUD region pills with side energy bars (0 overlap), and top-corner `LIVE` mesh indicator & label toggle.

## v0.3.14 - 2026-12-05

### Performance & Refactoring

- Replaced the 1,550-line static `regionHelper.ts` table with `Intl.DisplayNames` + flag codepoint conversion + concise display overrides and search aliases (shrinking `nodeSortHelper` chunk by 85%), and pruned unused exports/classes across `api.ts`, `rpc.ts`, `tagHelper.ts`, `osImageHelper.ts`, and `src/utils/rpc.md` (~2,853 net lines removed with zero feature loss).
- Extracted shared WebGL fullscreen runner `useFullscreenShader` for `ShaderBackground` and `ShaderBackgroundLiquid`, eliminating per-frame `clientWidth`/`clientHeight` layout reflows.
- Parallelized the 4-step cold-start waterfall in `init.ts` into a single parallel round-trip while preserving private-site `401` redirects.
- Accelerated hot paths with integer `parseIsoTimeMs`, pre-indexed `(client, task_id)` ping stats + per-snapshot caching in `useNodePingStats.ts`, `O(N)` sliding-window `cutPeakValues` + native timestamps in `recordHelper.ts`, and precomputed 3D Bézier points + projection caching in `NodeEarthGlobe.vue`.

## v0.3.13 - 2026-12-04

### Fixed

- Stopped `NodeEarthGlobe` comet fly-lines from being silently disabled when Windows/OS `prefers-reduced-motion: reduce` is active or when a browser hits `perf-low`; fly-line animation now follows the theme's managed `disablePageAnimation` setting instead.

## v0.3.12 - 2026-11-28

### Fixed

- Replaced stateless `timeSec * speed` fly-line phase calculation in `NodeEarthGlobe` with per-arc delta-time flight integration (`arcFlightStates`), preventing comet fly-lines from jumping, flipping direction mid-flight, or vanishing/flashing when live traffic rates refresh.

## v0.3.11 - 2026-11-28

### Changed

- Slowed down `NodeEarthGlobe` comet fly-line travel speed (base velocity `0.42` → `0.24`, speed multiplier cap `1.6` → `1.25`, log divisor `5.2` → `5.6`) for calmer, more readable traffic flow motion.

## v0.3.10 - 2026-11-28

### Changed

- Upgraded `NodeEarthGlobe` connection arcs to a synchronized 2D canvas overlay matching `cobe` spherical projection and horizon occlusion: renders thin trajectory rails with a single tapered gradient comet fly-line per active arc, star heads, and destination arrival ripples driven by live network traffic.
- Styled Dark Mode online fly-lines in cool ice-blue to pure white (`#e0f2fe` → `#ffffff`) and Light Mode online fly-lines, rails, halos, and ripples in emerald green (`#059669` → `#34d399` → `#ffffff`).
- Added red warning trajectories with breathing pulse for fully offline regions (no fly-line) and red trajectories/fly-lines/ripples for partially offline regions, plus low-perf WebGL arc fallback and a dev-only `?previewPerfTier=` query override in `src/utils/perfTier.ts`.

## v0.3.9 - 2026-11-28

### Added

- Added `pageWidthMode` managed configuration (`wide` / `standard` / `full`, defaulting to `wide` capped at `min(94vw, 1920px)`) and a desktop toolbar quick-toggle button for cycling page width modes.

### Changed

- Replaced the fixed `1280px` container limit across `Header`, `App`, and `Footer` with reactive `containerWidthClass` so 1080p/2K/ultrawide displays add card columns cleanly without stretching individual cards.
- Tuned wide-screen proportions for `NodeGeneralCards` (`7:5` grid split), `NodeEarthGlobe` (`max-w-[460px]`), `InstanceDetail` (`2xl:grid-cols-4` info cards), and `LoadChart` (`xl:h-52`).

## v0.3.8 - 2026-11-28

### Changed

- Consolidated the 3-carrier Ping/loss panels in `NodeCard` into a single container, added expiration warning pill colors, dynamic traffic status bars, unified offline blur, and keyboard focus support.
- Fixed the memory summary card icon (`tabler:cpu-2`), replaced invalid `text-md` with `text-lg` + `tabular-nums`, and teleported the finance/exchange-rate popup with viewport clamping and outside-click/`Escape` dismissal.
- Clamped `PingBars` edge tooltips, added 3-state sort cycling (asc → desc → default), and prevented desktop search expansion from overlapping toolbar buttons while adding a dedicated mobile search bar.
- Added `v4`/`v6` badges to `NodeList`, refined dark-mode `emerald`/`sky` semantic contrast, unified icons to `tabler:*`, raised sticky header contrast, and switched route transitions to a crisp blur-free animation.
- Replaced empty finance cards on free/unpriced nodes in `InstanceDetail` with live CPU/RAM/Disk/Uptime metric cards, enabled `confine: true` and aligned tooltips in `LoadChart` and `PingChart`, and cleared mobile footer/`BackTop`/`VisitorInfoCard` overlap.

### Engineering

- Split local preview and ZIP packaging into build plugins; fail on missing release inputs.
- Preserve Ping results while scanning sorted history once per bucket pass.
- Remove three unused development dependencies and commit a frozen Bun lockfile.
- Pin Bun 1.4.4 and patched build-tool transitive dependencies; add read-only lint and build CI.
- Default the development server to loopback and skip release installs when the version is unchanged.

## v0.3.3 - 2026-09-23

### Changed

- Set all four resource percentages to 11px and the foreground color.

## v0.3.2 - 2026-09-23

### Changed

- Matched the CPU usage percentage text size and weight to the CPU label for comparison.

## v0.3.1 - 2026-09-23

### Changed

- Reduced node-title and CPU, memory, disk, and traffic percentage text sizes for a more balanced card hierarchy.

## v0.3.0 - 2026-09-23

### Changed

- Renamed the theme to `Komari Emerald Compact` and assigned the short identifier `KomariEmeraldCompact`.
- Refined node-card typography, spacing, and compact metric layout.
- Kept long traffic totals and live rates readable with compact formatting and full-value tooltips.
- Added remaining-time and estimated remaining-value details to node cards.
- Matched Telecom, Unicom, and Mobile latency and packet-loss panels to their corresponding provider data.

## v0.2.0 - 2026-09-21

### Changed

- Renamed the theme to `Komari Emerald Custom`.
- Changed the theme short identifier to `KomariEmeraldCustom` to avoid collisions with the original Emerald theme.
- Reset the theme version to `0.2.0`.

## v1.29.2 - 2026-09-21

### Fixed

- Corrected the default RPC endpoint to `/api/rpc2` so packaged themes can load public node data without a local `.env` file.

## v1.29.1 - 2026-09-21

### Added

- Provider-specific Ping display for Telecom, Unicom, and Mobile tasks.
- Historical Ping trend bars for provider latency and packet loss.

### Changed

- Preserved the original compact node-card layout on desktop and mobile.
- Kept Ping and packet-loss indicators as narrow rounded vertical bars.
- Corrected the theme links and release instructions for the ArunQuan repository.

### Release contents

- One `komari-theme-emerald-build-*.zip` package for direct Komari theme import.
- Source code, theme manifest, preview image, and build workflow.

This release does not include probe databases, runtime snapshots, account data, server configuration, tokens, or private keys.
