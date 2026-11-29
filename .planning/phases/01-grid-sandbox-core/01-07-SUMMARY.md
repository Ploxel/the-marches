---
phase: 01-grid-sandbox-core
plan: 07
subsystem: render
tags: [typescript, pixijs, pixi-v8, render-loop, world-bootstrap]

# Dependency graph
requires:
  - phase: 01-grid-sandbox-core (plan 02)
    provides: "squareGrid.ts's toPixel(); Realm/Ruler component shapes; createRealmWithRuler()"
  - phase: 01-grid-sandbox-core (plan 06)
    provides: "createTickDriver(state, intentQueue) fixed-tick accumulator; GameState.playerRealmId/matchResult"
provides:
  - "src/data/realmColors.ts: REALM_COLORS (Okabe-Ito palette, index 0 = player) and NEUTRAL_COLOR"
  - "src/render/layers/TileLayer.ts: buildTileLayer()/syncTileColors() — Sprite+tint per-tile ownership recolor keyed by \"x,y\" string, plus a non-hue terrain-overlay child sprite"
  - "src/render/layers/TokenLayer.ts: buildTokenLayer()/syncTokens() — one tweened, population-sized circular chit per realm, positioned at its capital via influenceSources lookup"
  - "src/render/renderLoop.ts: startRenderLoop() — app.ticker.add adapter driving sim/tick.ts's accumulator via ticker.elapsedMS, then syncing both render layers"
  - "src/main.ts: real 24x24 world bootstrap — 4 realms, 6 city tiles, seeded terrain, mounted PixiJS canvas"
affects: ["01-08"]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Tile-coordinate Map keys as \"x,y\" strings — TileCoord objects aren't valid Map keys (reference equality), so both TileLayer's sprite/overlay maps and territorySystem-style lookups use a coordKey() string helper"
    - "Render layers read GameState only through sync*() functions called every frame from renderLoop.ts — never store owner/terrain/population on the DisplayObject itself (continues 01-RESEARCH.md's anti-pattern guidance, now applied to the render layer for the first time)"
    - "Per-Graphics WeakMap for ephemeral visual tween state (TokenLayer.ts's `tweens`) — animation-only bookkeeping that must never leak into GameState/sim data, scoped to exactly the lifetime of the Graphics instance it animates"
    - "Capital-tile lookup via influenceSources.find(realmId) rather than storing a capital field on Realm — reuses the one existing structure that already names each realm's capital (the InfluenceSource seeded at bootstrap), avoiding a second source of truth"

key-files:
  created:
    - src/data/realmColors.ts
    - src/render/layers/TileLayer.ts
    - src/render/layers/TokenLayer.ts
    - src/render/renderLoop.ts
  modified:
    - src/main.ts

key-decisions:
  - "TokenLayer.syncTokens(layer, state) takes no tileSizePx parameter (matching the plan's literal signature) — a local TILE_SIZE_PX=32 module constant mirrors the value TileLayer.ts/main.ts use, rather than threading it through as an argument."
  - "Tokens are centered within their capital tile's pixel footprint (toPixel(coord) + half tile size), not anchored at the tile's top-left corner — a circular chit reads more naturally centered, and 01-UI-SPEC.md's token-placement row doesn't specify corner vs. center, only 'anchored at the capital tile'."
  - "main.ts calls territorySystem.recomputeOwnership() once synchronously during bootstrap (before the first tick ever fires) so the very first render shows each realm's starting territory immediately, rather than an all-neutral grid for one 200ms accumulator step. This doesn't violate the single-writer invariant (only recomputeOwnership() itself writes tile.owner, and bootstrap only calls that sanctioned function, never writes tile.owner directly)."
  - "Token resize animation reads wall-clock time (Date.now()) rather than the sim's fixed-tick clock — this is a purely cosmetic tween with no gameplay/determinism stake (the actual population value driving the tween's target is still 100% sim-state-derived), so using real elapsed time keeps the animation visually smooth regardless of tick rate."

requirements-completed: [GRID-01]

# Metrics
duration: ~30min active work
completed: 2026-11-29
---

# Phase 1 Plan 7: PixiJS Render Layer & World Bootstrap Summary

**The 24x24 tile grid, 4 realm/AI tokens, and the running sim tick loop are now actually visible in the browser for the first time — Sprite+tint ownership recoloring, a non-hue terrain overlay, and population-tweened circular chits, all driven live from `createTickDriver()`'s snapshot via `app.ticker.add`.**

## Performance

- **Duration:** ~30 min active execution (2 tasks, both plain `type="auto"`, no TDD)
- **Started:** 2026-11-29 (sequential-mode on main, continuing from 01-06)
- **Completed:** 2026-11-29
- **Tasks:** 2/2
- **Files modified:** 5 (4 new, 1 rewritten)

## Accomplishments

- `src/data/realmColors.ts` locks the exact Okabe-Ito palette from 01-UI-SPEC.md: `REALM_COLORS[0]=0x0072B2` (player, blue) through `REALM_COLORS[4]=0xE69F00` (unused this phase), plus `NEUTRAL_COLOR=0xB0B0B0`.
- `src/render/layers/TileLayer.ts`'s `buildTileLayer()` creates one white-texture `Sprite` per tile (`eventMode="static"`, ready for 01-08's hit-testing) plus one corner-square overlay `Sprite` per tile, both keyed by a `"x,y"` string since `TileCoord` objects aren't valid `Map` keys. `syncTileColors()` recolors tile tint from `tile.owner`/`state.realms` and sizes the terrain overlay (0px/invisible for plains, 8px for forest, 14px for hills) — tile tint stays reserved exclusively for ownership color, terrain never recolors the tile itself (D-10/EXP-03).
- `src/render/layers/TokenLayer.ts`'s `buildTokenLayer()` creates one `Graphics` circle chit per realm; `syncTokens()` positions each at its capital tile (found via `state.influenceSources`), computes a target diameter linearly interpolated between 16px floor and 48px cap from `realm.population` normalized against the tick's population leader, and tweens toward it over 300ms ease-out using a per-token `WeakMap`-scoped tween state (no hard snap, per D-10).
- `src/render/renderLoop.ts`'s `startRenderLoop()` wires `createTickDriver()` into `app.ticker.add((ticker) => { driveTick(ticker.elapsedMS); syncTileColors(...); syncTokens(...); })` — `elapsedMS` only, never the scaled sibling field (Pitfall 3, same rule 01-06 established for `tick.ts` itself).
- `src/main.ts` now bootstraps the actual first playable world: a seeded (seed `42`) 24x24 terrain grid (~60% plains / 25% forest / 15% hills via `mulberry32`), 4 realms created via `createRealmWithRuler()` with capitals at `(2,2)`/`(21,2)`/`(2,21)`/`(21,21)`, each seeded to `gold=50, population=10, army=0`, one `InfluenceSource` per realm, `attitudes` seeded to `0` for the 3 AI realms, `playerRealmId` set, 6 city tiles (4 capitals + `(8,8)`/`(15,15)`), an initial `recomputeOwnership()` sweep so first paint shows real territory, and the PixiJS canvas mounted in place of the "Loading The Marches…" placeholder.
- `npx tsc --noEmit` and `npm run build` both exit 0; full existing test suite (64/64 across 13 files) passes unaffected; a brief `vite` dev-server smoke check confirmed `index.html`/`main.ts`/pixi.js all resolve and transform cleanly with no import or module errors.

## Task Commits

Each task was committed atomically:

1. **Task 1: Realm color palette and TileLayer (ownership color + terrain overlay)** - `5241ab0`
2. **Task 2: TokenLayer, renderLoop, and world bootstrap in main.ts** - `7cf2cdc`

**Plan metadata:** this SUMMARY.md commit (sequential-mode execution on main, per orchestrator instruction)

## Files Created/Modified

- `src/data/realmColors.ts` - `REALM_COLORS`, `NEUTRAL_COLOR`
- `src/render/layers/TileLayer.ts` - `buildTileLayer()`, `syncTileColors()`, `TileLayer` interface
- `src/render/layers/TokenLayer.ts` - `buildTokenLayer()`, `syncTokens()`, `TokenLayer` interface
- `src/render/renderLoop.ts` - `startRenderLoop()`
- `src/main.ts` - rewritten: `buildTiles()`, `createRealm()`, `buildGameState()`, `bootstrap()`

## Decisions Made

See `key-decisions` in frontmatter for full detail on: (1) `syncTokens`'s tile-size constant being local rather than threaded through as a parameter (matching the plan's literal signature), (2) centering tokens within their tile rather than corner-anchoring, (3) calling `recomputeOwnership()` once synchronously during bootstrap for an immediate first paint, and (4) the token tween using wall-clock time since it's purely cosmetic.

## Deviations from Plan

None beyond the four decisions documented above and in `key-decisions` — all were implementation-detail choices within gaps the plan's action text left to discretion (tile-size threading, token anchor point, initial-paint timing, tween clock source), not corrections to broken or missing plan content. No Rule 1-4 deviations were needed this plan.

## Issues Encountered

- `index.html` already contained the `<div id="app">` / `<script type="module" src="/src/main.ts">` scaffold from 01-01, so Task 2's "append if not already present" instruction required zero changes to that file — noted here since it's listed in the plan's `files_modified` frontmatter but has no diff in this plan's commits.
- A brief local `vite --port 5193` smoke check (serve + curl, immediately stopped afterward) confirmed the dev server transforms `main.ts` and resolves `pixi.js` without error; full visual confirmation of grid colors/token rendering (the plan's `<human-check>` step) was not done in a real browser this session — flagged below for the user, consistent with this plan having no `checkpoint:human-verify` task (Pattern A, fully autonomous) and the project's standing preference that the user verify visually rather than an extensive automated/emulated check.

## Known Stubs

None. All rendered data (tile ownership/terrain, token position/size/color) is sourced live from `GameState` each frame; no hardcoded/placeholder values flow to the render layer.

## User Setup Required

- **Manual visual verification recommended:** run `npm run dev`, open the printed localhost URL, and confirm: a 24x24 tile grid renders with the player's blue capital region, 3 differently-colored AI capital regions, and gray neutral tiles elsewhere; 4 circular tokens are visible, roughly equal in size at match start; no errors appear in the browser console. This is the plan's own `<human-check>` step (Task 2) — not blocking (no `checkpoint:human-verify` task exists in this plan), but worth a quick look before starting 01-08.

## Next Phase Readiness

- `src/render/renderLoop.ts`'s `startRenderLoop()` is the first real consumer of `tick.ts`'s `publishSnapshot()` — 01-08 (attack input) can now read live render-layer state (e.g. for click/drag hit-testing against `TileLayer`'s `sprites` map, already `eventMode="static"`) rather than wiring a tick loop from scratch.
- `TileLayer`'s `sprites`/`overlays` maps are keyed by `"x,y"` strings, not `TileCoord` objects — 01-08's input layer should reuse the same `coordKey()`-style string-keying convention (currently private to `TileLayer.ts`) rather than reintroducing object-keyed maps, which silently fail to look up due to reference inequality.
- `TokenLayer`'s capital-tile lookup via `state.influenceSources.find(realmId)` assumes exactly one `InfluenceSource` per realm is the realm's "capital" marker — this holds for Phase 1's bootstrap (one source per realm) but will need revisiting if/when a later phase adds additional per-realm influence sources (e.g. captured castles) that aren't the capital.
- Flag carried forward from 01-06: the economy-reads-ownership-before-territory-recomputes-it one-tick lag on newly captured tiles is still present and unaffected by this plan's render-only changes.

## Self-Check: PASSED

All created files confirmed present on disk; both commit hashes confirmed present in `git log`.

---
*Phase: 01-grid-sandbox-core*
*Completed: 2026-11-29*
