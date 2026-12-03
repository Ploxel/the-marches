# Prompt — Town editor + baked towns (paste into a new session)

> Paste everything below the line into a new Claude Code session on `ploxel/the-marches`.

---

You are working on **The Marches**, a browser feudal strategy game (TypeScript 7, Vite 8, PixiJS 8, Vitest) in this repo.
Your job: build **baked town designs + multi-cell urban sprawl + an in-browser town editor** so I can hand-shape the
settlements of the 534 scenario map (above all the great capitals), and so the same format can later serve the MMO.
Reply to me in Spanish, short and blunt (truth over comfort). All code, comments and planning files in English.

## 0. Ground rules
- Read first: `CLAUDE.md`, `.planning/TOWN-EDITOR-PLAN.md` (the agreed plan), `.planning/VERSIONS-WEB.md`,
  `.planning/REALM-LIFE-PLAN.md` (latest sim work and the population audit).
- I bypass the GSD workflow for this task: edit directly.
- Commit on the branch this session gives you; push only there; **no PR unless I ask**. Small commits, one per step.
  Never put a model name in commits or code.
- Old saves must still load: every new field on saved state is optional, with a fallback.
- The sim (`src/sim/`) stays pure, deterministic and engine-free: no Pixi, DOM or `window` in `sim/`; random only through
  `state.rng`; never `Math.random`/`Date` in sim. Memo caches are set by the sim, never by the UI.
- `render/` may read sim state; sim never imports from `render/`. If the sim needs a town's geometry, move the pure
  part into `src/sim/` (or a shared pure module) rather than importing render code.
- Town plans follow the watabou "Medieval Fantasy City Generator" **method** (Voronoi wards from a spiral of seeds). It is
  GPL: no code or assets from it, ever. Trade/building rules come from fantasytowngenerator.com (rules only).
- `npx vitest run` must stay green; `npx tsc --noEmit` clean. Before each push also run
  `npx vitest run -c vitest.local.config.ts tests/sim/pop534.local.test.ts --silent=false` once sim balance is touched.

## 1. What exists today (verify in code, don't trust this blindly)
- **World**: `public/world/avantrere/` → `world.json`, `tiles.gzbin`, `kingdoms-534.json` (the 534 scenario, made with
  my own border editor). 1904 × 1064 tiles at 4 km/tile; 33,024 land cells ("counties"), ~265 km² each. In-game text
  calls a map unit a **cell**.
- **Subcell raster**: `src/sim/world/subcells.ts`, `SUB = 32` subcells per tile side.
- **One settlement per cell**: `src/sim/game/actions.ts` → `MAX_HOLDINGS_PER_COUNTY = 1`, `TOWN_SPACING = 2`
  (towns ≥ 2 cells apart). Holdings: castle / city / temple.
- **Town size**: `src/sim/game/towns.ts` → `TIER_POP = [120,350,700,1100,1600,2300,3200,4500,6500]`, `TIER_NAMES`
  (Hamlet … Metropolis), `WALLED_TIER = 6`, `PEOPLE_PER_ROOF = 30`, `TRADES`. Towns are revealed by population.
- **Population cap per cell**: `src/sim/game/counties.ts` → `countyPopCapParts` (town / fields / wild parts).
  Fields: `src/sim/game/fields.ts` (`FIELD_REACH = 2`, `fieldTown`, `fieldsOf`).
- **Town plan generator**: `src/render/townPlan.ts`
  - `WardKind = "market"|"castle"|"cathedral"|"merchant"|"patriciate"|"craft"|"common"|"military"|"slum"|"farm"`,
    `QUARTER_GUILDS`, interfaces `Patch` (flat polygon array), `Building`, `Road`, `TownPlan {x,y,patches,buildings,roads,plaza}`,
    `PlanInput {seed,x,y,roads,isLand,isCrossable?,scale,seat?,rural?}`. Map units are tiles.
  - `planTown(input): TownPlan`, plus geometry helpers `circumference`, `polyArea`, `pointInConvex`, `insetConvex`,
    `splitConvex`, `longestEdge`. Seeded RNG inside (mulberry-style).
- **Rasterizer**: `src/render/townGrid.ts` → `rasterizeTown(plan, isWater): TownRaster`, `polyCells`, `lineCells`,
  `toRuns`, `ROAD_CELL = -2`, `EMPTY_CELL = -1`.
- **Drawing**: `src/render/markers.ts` → `interface Town` (id, county, cell, name, x, y, principal, rural, pop, peak,
  holding?), a `layouts` cache keyed `${t.id}:${seat}`, `planTown` called with
  `{ seed: t.id*31+7, x, y, roads, isLand, isCrossable, scale: S, seat, rural }`; LOD thresholds `LOD1 = 4`,
  `LOD2 = 4 / TOWN_SCALE`; `PLANS_PER_REDRAW = 3`, nearest-first build order, `wantsRedraw`.
  Camera `MAX_SCALE = 96` (`src/render/camera.ts`).
- **Dev hooks**: Settings → "Debug mode" (`settings.debug`, `#debugPanel`); `window.marches()` returns the session
  (state, camera, markers…); `window.marchesEvent(id, data)` in DEV.
- **Build for the playable artifact**: `node scripts/build-tablet.mjs` → `dist-tablet/the-marches.html`.

Plans are generated on the fly, cached for the session, never saved, never editable. Town people and cap live in one cell.

## 2. Goal and phases (deliver in this order; each phase ends with a commit, a test run and a 3-line report to me)

### T1 — `TownDesign`: data, loading, generation from a design
1. Define a versioned, serialisable **`TownDesign`** (pure module, e.g. `src/sim/world/townDesign.ts`):
   ```ts
   interface TownDesign {
     v: 1;
     id: string;                // stable key: scenario settlement id or "cell:<index>"
     cell: number;              // seat cell
     name?: string;
     seed: number;              // generator seed (reroll = new seed)
     centre: [number, number];  // tile coords (float)
     cells: number[];           // all cells the town covers (seat first) → urban sprawl
     size?: number;             // target population / tier override for drawing
     variant?: string;          // layout variant (radial, river, hill, port, grid-ish…)
     wards: WardDesign[];       // polygon (tile coords) + kind + density 0..1 + guild? + locked?
     roads: { pts: number[]; main: boolean; locked?: boolean }[];
     wall?: { pts: number[]; gates: number[]; locked?: boolean };  // closed polyline + gate vertex indices
     landmarks: { kind: "keep"|"cathedral"|"market"|"docks"|"bridge"|"gate"|"custom"; x: number; y: number; label?: string }[];
     locks?: { centre?: boolean; cells?: boolean };
   }
   ```
   Adjust if code shows a better shape, but keep: versioned, plain JSON, tile coordinates, **ward-level** editing
   (buildings and lots are always regenerated from the design, deterministically — never stored per building).
2. **`designToPlan(design, geo): TownPlan`**: build a `TownPlan` from a design, filling unlocked parts with the
   existing generator and keeping locked wards/roads/wall exactly. Same design + same seed → byte-identical plan.
   **`planToDesign(plan, …): TownDesign`**: capture a generated plan as an editable starting design.
3. **Baked file**: `public/world/avantrere/towns-534.json` = `{ v: 1, towns: TownDesign[] }`, loaded with the scenario
   (lazy, like `kingdoms-534.json`). `markers.ts` draws the baked design when one exists for that settlement,
   otherwise generates as today. Missing/invalid file → today's behaviour, with a console warning, never a crash.
   Bake only designed towns (no 33k-entry file).
4. Tests: JSON round-trip; `designToPlan` determinism; locked parts survive a reroll; a design over water is rejected
   or clipped (pick one, document it).

### T2 — Multi-cell sprawl in the sim (balance-sensitive)
1. A town may cover several **urban cells** (`cells`). Rules to implement, then audit:
   - Urban cells belong to the seat cell's settlement: no own holding there, they don't count as fields of another
     town, and `TOWN_SPACING` treats them as occupied.
   - The town's cap/food come from all its cells (urban cells contribute a town-like part, lose most of their field part).
   - Ownership: all cells of a town must share one county owner; if a war splits them, define what happens
     (my default: the seat decides; captured outer cells drop out of the town until reunited — tell me if you see better).
   - Sprawl grows/shrinks with population in the generated case (optional for T2: baked designs are fixed; a design's
     `cells` is the max extent, revealed as population reaches it).
2. Data lives on the scenario/state as optional fields; old saves load.
3. **Audit**: run `tests/sim/pop534.local.test.ts` and `tests/sim/perf534.local.test.ts` before and after; report total
   population (people + levies) over 2 years, top-10 towns, and ms/day. Population must not bleed (it was fixed at
   ~2.98M → ~2.91M flat after year 1); ms/day must not get worse by more than 5 %.

### T3 — The editor (dev tool in the browser)
Entry: `?editor` URL flag **or** Debug mode → "Town editor". Never shipped as a player feature; tree-shake or keep it
behind a dynamic `import()` so the normal bundle doesn't grow.

UX (best editor = fast, safe, forgiving):
- **Pick**: click a settlement (or search by name) → camera flies to it at plan zoom; side panel shows name, cell,
  owner, population, tier, current design status (generated / baked / edited-unsaved).
- **Generate**: seed field + Reroll (keeps locked parts), size/tier slider, density slider, layout variant dropdown,
  "seat" (castle/temple/city), rural toggle.
- **Cells**: paint/erase covered cells with a brush (respect land, owner and spacing; invalid cells shown red with why).
- **Centre**: drag; plaza follows.
- **Wards**: select; move vertices; split along a drawn line; merge two adjacent; change kind (palette with the
  `WardKind` colours); density per ward; lock/unlock. Show each ward's area and building count.
- **Roads & wall**: draw/erase main roads (snap to gates and to roads leaving the cell); draw the wall as a closed
  polyline, add/remove gates; auto-wall button (hull of locked wards + margin).
- **Landmarks**: place/move keep, cathedral, market, docks, bridge, custom label.
- **Layers**: toggles for wards, buildings, roads, wall, cells grid, subcell raster (`rasterizeTown`), water, fields.
- **Preview**: live at every LOD (circle marker → LOD1 → LOD2 → full plan) — one key cycles them.
- **Undo/redo** (Ctrl+Z / Ctrl+Y, at least 100 steps, command pattern on the design, not snapshots of the plan).
- **Validation panel**: wards in water, overlapping towns, cells not owned by the same realm, spacing breaks,
  wall not closed, road off-land without bridge, design version. Errors block export; warnings don't.
- **Save**: export `towns-534.json` (whole file, sorted by id, stable 2-space JSON so git diffs are readable) and
  a single design; import a file; autosave the working copy to `localStorage` (try/catch) so a reload loses nothing.
  Note: in the claude.ai artifact viewer downloads don't work — the editor is for the Vite dev server (`npm run dev`).
- **Keyboard**: tools on number keys, Esc cancels, Del removes selection, Shift snaps, hover tooltips on everything.
- **Performance**: editing rebuilds **only the edited town** (invalidate its `layouts` entry), throttled to one rebuild
  per animation frame; target < 16 ms per rebuild for a 6,500-person town; measure and tell me.

### T4 — 534 first pass
- Script (`scripts/bake-towns.mjs` or a dev command) that drafts designs for the scenario's crowns' capitals and the
  largest towns: sprawl 3–8 cells by population, sensible wall, castle/cathedral landmarks, river/coast-aware variant.
  Output goes into `towns-534.json`; I then fix them by hand in the editor.
- Report: how many towns drafted, a few screenshots (Playwright, see §3), and anything that looked wrong.

### Later (design only now, don't build): MMO
- Same `TownDesign` format server-side; player edits and new settlements stored as designs or deltas on top of a seed;
  the generator fills what nobody shaped. Write a short `.planning/TOWN-DESIGN-MMO.md` with the delta format you would
  use and its open questions. Keep the T1 format compatible with that.

## 3. Verification
- Unit tests (Vitest) for: round-trip, determinism, locks, validation rules, sprawl cap/food sums, spacing with
  urban cells, old-save load (state without the new fields).
- Browser checks: Playwright (Chromium is pre-installed; `require('playwright')`, `chromium.launch()`, no install)
  against `npx vite --port 5173`. Use `window.marches()` to fly the camera to a town. Screenshot: a generated town,
  the same town baked, a 5-cell capital at each LOD, the editor UI with validation errors. Look at the screenshots
  yourself before claiming it works.
- After each phase: build `node scripts/build-tablet.mjs` must succeed (the game must still run without the editor).

## 4. Open questions — ask me before deciding (use one short question each, with your recommendation)
1. Does sprawl change economy/taxes beyond cap/food (e.g. urban cells give more tax, fewer levies)?
2. Can generated (non-baked) towns sprawl too, or only baked ones in T2?
3. What happens to a multi-cell town when its outer cells are conquered (my default above)?
4. Should the editor also edit names and holding kind, or only geometry?

## 5. Definition of done
- I can open `?editor`, pick Rochmont (Vellmar's capital), spread it over 4 cells, reshape wards, draw the wall,
  lock, reroll the rest, export `towns-534.json`, commit it, reload the game and see exactly that town at every zoom
  level, with its population and cap coming from all 4 cells.
- Tests green, typecheck clean, population audit within limits, artifact build works.
- `.planning/TOWN-EDITOR-PLAN.md` updated with what was done, what was cut, and the measured numbers.
