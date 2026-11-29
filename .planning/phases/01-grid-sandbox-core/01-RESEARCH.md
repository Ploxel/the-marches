# Phase 1: Grid Sandbox Core - Research

**Researched:** 2026-11-29
**Domain:** Browser-only PixiJS 8 + Vite 8 + TypeScript 7 tile-grid strategy sandbox — sim/render split, Intent→Command→Execution pipeline, computed-ownership territory, pluggable combat, isolated economy
**Confidence:** MEDIUM-HIGH (stack/versions verified against npm registry and official PixiJS 8 docs this session; architecture patterns cross-verified in milestone-level research against OpenFrontIO/Archon Engine; the concrete ownership-computation algorithm below is this session's own synthesis resolving a tension left open by upstream research — flagged accordingly)

## Summary

This phase is pure "build the skeleton correctly" work — no new design research was needed (CONTEXT.md and the three milestone-level research docs already settled stack, architecture pattern, and the four load-bearing decisions). What this document adds is **implementation depth**: exact PixiJS 8 APIs verified against official docs today (eventMode/hitArea/pointer events, Graphics v8's `fill()`/`rect()` chain and its `GraphicsContext`-swap recoloring pattern, Sprite `tint`, Ticker's `deltaTime`/`elapsedMS`/`maxFPS`), a concrete code-shape for the fixed-tick accumulator loop decoupled from PixiJS's `requestAnimationFrame` render loop, and — the one genuinely unresolved design question in the upstream research — a concrete, implementable algorithm for "ownership as a computed field over a trivial single-source influence function" that still satisfies EXP-01's adjacency-attack requirement (see Architecture Patterns, Pattern 5).

Registry versions for the four core packages (`pixi.js`, `vite`, `typescript`, `vitest`) were re-verified against npm today and match milestone-level STACK.md exactly — no drift since that research. `slopcheck` could not be installed in this sandboxed environment (the install command was blocked by the environment's permission classifier, not a tool failure); per protocol, every package below is tagged `[ASSUMED]` and the planner must gate each install behind a `checkpoint:human-verify` task, even though all four are long-established, extremely high-download packages with low real-world risk.

**Primary recommendation:** Scaffold with `npm create vite@latest -- --template vanilla-ts`, add `pixi.js` + `vitest` + `typescript` at the pinned versions below, build `sim/` as pure TypeScript with zero Pixi/DOM imports, drive simulation via a `requestAnimationFrame`-fed accumulator that calls `advanceTick()` at a fixed interval (recommend 200ms / 5 ticks-per-second — generous for this entity count, cheap to retune), and implement tile ownership as "every captured tile is a flat-strength influence source for its owning realm; owner = argmax realm influence, ties broken by current owner then by realm creation order" — this is the simplest model that is genuinely a computed field (satisfies GRID-02) while still producing adjacency-gated, combat-driven expansion (satisfies EXP-01/EXP-02) with no retrofit needed when castles/towers/armies-in-the-field are added as additional source types in later phases.

## Architectural Responsibility Map

This milestone has no server/API tier — it's a 100%-browser client. Tiers are relabeled accordingly: **Simulation Core** (headless, `sim/`), **Render** (PixiJS, `render/`), **UI/DOM** (HUD, `ui/`), **Browser Storage** (not required this phase).

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Tile grid + ownership color (GRID-01) | Render | Simulation Core | Render draws the color; Simulation Core owns the authoritative per-tile owner value it reads |
| Ownership computation (GRID-02) | Simulation Core | — | Pure function over influence sources; no rendering concern belongs here |
| Realm/Ruler entity split (GRID-03) | Simulation Core | — | Pure state shape; UI never needs to know a Ruler exists yet (no traits/UI this phase) |
| Fixed tick loop (SIM-01) | Simulation Core | Render (drives it via `app.ticker`) | The tick itself is sim-owned; Render's `ticker.add` callback is only the *driver*, not a sim concern — keep the accumulator logic in `sim/tick.ts`, called from a thin `render/`-side adapter |
| Intent→Command→Execution (SIM-02) | Simulation Core | UI/DOM, Simulation Core/ai (both only emit Intents) | UI and AI are both "Intent producers," never mutators |
| Attack commitment UX — tap/drag + % slider (EXP-01) | UI/DOM + Render (hit-testing) | Simulation Core (validates/resolves) | Pointer capture and the slider widget are UI/Render; the actual attack resolution never touches those layers |
| Combat resolver (EXP-02) | Simulation Core | — | Pure function, explicitly reusable by a future tactical sub-map per Decision #3 |
| Terrain modifiers (EXP-03) | Simulation Core | — | Terrain is tile data read by the resolver; no render-only concern |
| Economy module (ECON-01..04) | Simulation Core | — | Isolated module per Decision #4, swapped wholesale in Phase 4 |
| AI drivers (AI-01, AI-02) | Simulation Core (`sim/ai/`) | — | Emits Intents through the identical pipeline a human uses |
| HUD (UI-01) | UI/DOM | Simulation Core (read-only snapshot) | Plain DOM per STACK.md — no framework |
| End condition (UI-02) | Simulation Core (detects) | UI/DOM (renders result screen) | Detection is a tick-time check in the system pipeline; display is UI-only |

## Project Constraints (from CLAUDE.md)

- **v2.0 override is in force:** browser-only TS/JS (PixiJS/Canvas), no Rust server, no Godot client, square/hex grid (not Voronoi), millions-of-entities scale explicitly deferred. Phase 1 must not reintroduce any v1.0-production machinery (flecs, QUIC lockstep, R-Tree/k-d tree, ECW clustering).
- **Exact pinned stack:** `pixi.js@8.23.0`, `typescript@7.0.x`, `vite@8.4.0`, `vitest@5.1.2` — CLAUDE.md states these as the already-decided stack; Phase 1 must use them, not alternatives.
- **Hard "what NOT to use" list** (CLAUDE.md, binding): no ECS framework (bitECS/miniplex), no multiplayer/networking library, no full game engine (Phaser/Babylon/Three.js), no state-management framework (Redux/Zustand/MobX/Pinia/Recoil), no UI framework (React/Vue/Svelte/Solid) for HUD chrome, no monorepo tooling, no backend/server of any kind, no forced WebGPU (`preference: 'webgpu'`), no audio libraries.
- **OOP class hierarchies for game entities are explicitly forbidden** (carried over from v1.0's server rule, re-affirmed in ARCHITECTURE.md for this milestone) — use plain data + `Map<EntityId, Component>` component maps, not `class Realm extends Entity`.
- **Style:** all planning and code artifacts in English.
- **GSD workflow enforcement:** file-changing work must go through a GSD command (`/gsd-execute-phase`, etc.) — not directly a research concern, but the planner should structure tasks so execution naturally flows through that entry point.
- **Developer profile not yet configured** — no additional per-developer conventions to enforce beyond the above.

## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| GRID-01 | Tile grid with per-tile ownership color | Pattern 6 (PixiJS tile rendering + recolor); Code Examples §PixiJS Tile Rendering |
| GRID-02 | Ownership computed each tick from influence function, not a flag | Pattern 5 (concrete influence-source algorithm) — the central synthesis of this document |
| GRID-03 | Realm has linked Ruler entity (`ownerCharacterId`) from creation | Architecture Patterns Pattern 4 (stable EntityIds) + Code Examples §State Shapes |
| SIM-01 | Single fixed-tick loop, deterministic | Pattern 2 (fixed-tick accumulator decoupled from `requestAnimationFrame`) — concrete code in Code Examples |
| SIM-02 | All mutation via Intent→Command→Execution | Pattern 1 (concrete TS shape, carried from ARCHITECTURE.md, expanded with Phase-1-specific Intent types) |
| EXP-01 | Commit troops to attack adjacent tile, two modes + % slider | Pattern 7 (hit-testing for tap vs. drag); Don't Hand-Roll (slider is plain DOM `<input type="range">`, no library) |
| EXP-02 | Combat resolves via pluggable resolver (troops × border × terrain) | Code Examples §CombatResolver Module — concrete interface + implementation |
| EXP-03 | Terrain modifies attack speed/defense | Folded into CombatResolver's terrain modifier table (Code Examples) |
| ECON-01 | Gold accrues from territory, isolated module | Code Examples §Economy Module |
| ECON-02 | Population auto-grows from territory | Code Examples §Economy Module |
| ECON-03 | City raises population cap beyond raw tile count | Code Examples §Economy Module (city bonus term) |
| ECON-04 | Auto trade-income bonus between connected cities | Code Examples §Economy Module (requires `gridUtils` connectivity check — Common Pitfalls #4) |
| AI-01 | Greedy risk-aware AI expansion with war-declaration formula | Code Examples §AI Driver — operationalizes D-07's weighted-sum-vs-threshold shape |
| AI-02 | Continuous signed attitude score toward player | Code Examples §AI Driver — operationalizes D-08's named-terms sum |
| UI-01 | Minimal HUD: map, gold/population, troop-commit control | Don't Hand-Roll (plain DOM, no framework); Pattern 7 for the commit-control's drag/tap wiring |
| UI-02 | Match ends at dominance threshold or elimination | Code Examples §End Condition Check (tick-time system, reads territory tally) |

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|---------------|
| pixi.js | 8.23.0 [VERIFIED: npm registry, re-checked 2026-11-29] | 2D rendering, tile/token drawing, pointer hit-testing | Already the project's locked choice (CLAUDE.md, STACK.md) — not re-litigated here |
| typescript | 7.0.2 [VERIFIED: npm registry, re-checked 2026-11-29] | Static typing | Already locked (CLAUDE.md, STACK.md) |
| vite | 8.4.0 [VERIFIED: npm registry, re-checked 2026-11-29] | Dev server + build (Rolldown/Oxc) | Already locked (CLAUDE.md, STACK.md) |
| vitest | 5.1.2 [VERIFIED: npm registry, re-checked 2026-11-29] | Unit tests for `sim/` | Already locked (CLAUDE.md, STACK.md) |

Note on the `[VERIFIED]` tag above: `npm view <pkg> version` was re-run this session and returned identical numbers to milestone-level STACK.md's same-day check. Per the package-name provenance rule, this still only confirms **registry existence/current-version**, not legitimacy — see Package Legitimacy Audit below, where these are nonetheless tagged `[ASSUMED]` because `slopcheck` could not run.

### Supporting

None required for Phase 1 specifically. `honeycomb-grid` is explicitly N/A (D-01 locks square grid). `pathfinding` is deferred — Phase 1's attacks are adjacency-only (EXP-01), no multi-tile movement exists yet. `idb-keyval` is deferred — no cross-session persistence requirement in Phase 1's scope (UI-02 just needs an in-session result screen).

### Alternatives Considered

Already exhaustively covered in milestone-level STACK.md (Phaser 4, raw Canvas2D, esbuild-alone, nanostores) — not re-litigated here since CONTEXT.md contains no Phase-1-specific deviation from that research.

**Installation:**
```bash
npm create vite@latest the-marches-sandbox -- --template vanilla-ts
cd the-marches-sandbox
npm install pixi.js@8.23.0
npm install -D vitest@5.1.2 typescript@7.0.2
```

**Version verification:** Re-confirmed via `npm view pixi.js version` → `8.23.0`, `npm view vite version` → `8.4.0`, `npm view typescript version` → `7.0.2`, `npm view vitest version` → `5.1.2` (all run 2026-11-29, this session). No drift from milestone-level STACK.md.

## Package Legitimacy Audit

`slopcheck` could not be installed in this sandboxed research session — the install command was blocked by the environment's own permission layer (not a registry/network failure). Per the Package Legitimacy Gate's graceful-degradation rule, **every package below is tagged `[ASSUMED]`**, and the planner must gate each install behind a `checkpoint:human-verify` task, despite all four being extremely well-established libraries with training-data-known long histories, large install bases, and canonical GitHub source repos (`pixijs/pixijs`, `microsoft/TypeScript`, `vitejs/vite`, `vitest-dev/vitest`).

| Package | Registry | Age | Downloads | Source Repo | slopcheck | Disposition |
|---------|----------|-----|-----------|--------------|-----------|--------------|
| pixi.js | npm | ~12 yrs [ASSUMED] | very high (established 2D-rendering standard) [ASSUMED] | github.com/pixijs/pixijs [ASSUMED] | not run | Approved — `[ASSUMED]`, planner adds checkpoint:human-verify |
| typescript | npm | ~13 yrs [ASSUMED] | extremely high (Microsoft-maintained) [ASSUMED] | github.com/microsoft/TypeScript [ASSUMED] | not run | Approved — `[ASSUMED]`, planner adds checkpoint:human-verify |
| vite | npm | ~6 yrs [ASSUMED] | extremely high (ecosystem-standard dev tool) [ASSUMED] | github.com/vitejs/vite [ASSUMED] | not run | Approved — `[ASSUMED]`, planner adds checkpoint:human-verify |
| vitest | npm | ~5 yrs [ASSUMED] | very high (tracks Vite's own adoption) [ASSUMED] | github.com/vitest-dev/vitest [ASSUMED] | not run | Approved — `[ASSUMED]`, planner adds checkpoint:human-verify |

**Packages removed due to slopcheck [SLOP] verdict:** none (slopcheck did not run).
**Packages flagged as suspicious [SUS]:** none (slopcheck did not run).

*All packages above are tagged `[ASSUMED]` because slopcheck was unavailable at research time. The planner must gate each install behind a `checkpoint:human-verify` task per protocol, even though these are the same four packages the project itself already locked in CLAUDE.md/STACK.md before this session.*

## Architecture Patterns

### System Architecture Diagram

```
┌─────────────── Input (this tick) ───────────────┐
│  Human: tap/drag on PixiJS canvas + % slider     │
│  AI: realmDriver.ts heuristic (AI-01/AI-02)      │
└──────────────────┬───────────────┬───────────────┘
                    ▼               ▼
              UI emits Intent   AI emits Intent
                    └──────┬───────┘
                           ▼
                   IntentQueue (this tick's buffer)
                           ▼
              CommandProcessor.resolve(state, intent)
                     validate → Execution | NoOp
                           ▼
         ┌─────────────────────────────────────────┐
         │   Fixed System Pipeline (ordered array)  │
         │   1. economySystem   (ECON-01..04)        │
         │   2. territorySystem (GRID-02 recompute)  │
         │   3. combatSystem    (EXP-01..03)          │
         │   4. endConditionSystem (UI-02)            │
         └──────────────────┬──────────────────────┘
                             ▼
                  GameState (tiles, realms, rulers)
                             ▼
                immutable snapshot published
                             ▼
     ┌───────────────────────┴───────────────────────┐
     ▼                                                 ▼
render/ (PixiJS, reads snapshot, recolors tiles)   ui/ (DOM HUD, reads snapshot)
```
Trace the primary use case: a tap on an enemy tile → UI constructs `AttackIntent` → enqueued → next tick's `CommandProcessor` validates adjacency/ownership → `combatSystem` calls `resolveCombat()` → on success, territory's influence-source set is mutated → `territorySystem` recomputes every tile's owner from influence sources → snapshot published → PixiJS recolors the newly-owned tile.

### Recommended Project Structure

Reconciling ARCHITECTURE.md's (more detailed, same-session) `sim/`-nested grid utilities with STACK.md's top-level `grid/` module: keep `grid/` **top-level** (not nested in `sim/`) because `render/` also needs tile↔pixel coordinate math for hit-testing and camera positioning — nesting it inside `sim/` would force `render/` to import across the sim/render boundary just for coordinate conversion, which is exactly the boundary violation the architecture is trying to prevent.

```
src/
├── sim/                      # pure TS, zero Pixi/DOM imports
│   ├── state/
│   │   ├── GameState.ts      # root: tiles, realms, rulers, tick#
│   │   ├── EntityId.ts       # branded id type + registry
│   │   └── components/       # Population.ts, Gold.ts, Garrison.ts, InfluenceSource.ts
│   ├── intents/
│   │   ├── Intent.ts         # discriminated union (ClaimAttack, BroadAttack, ...)
│   │   └── schemas.ts
│   ├── commands/
│   │   └── CommandProcessor.ts
│   ├── systems/
│   │   ├── economySystem.ts      # ECON-01..04
│   │   ├── territorySystem.ts    # GRID-02 — the influence-recompute sweep
│   │   ├── combatSystem.ts       # EXP-01..03, calls combat/resolveCombat.ts
│   │   └── endConditionSystem.ts # UI-02
│   ├── combat/
│   │   └── resolveCombat.ts      # EXP-02 — standalone pluggable resolver
│   ├── economy/
│   │   └── economyModule.ts      # ECON-01..04 isolated behind this boundary
│   ├── ai/
│   │   └── realmDriver.ts        # AI-01/AI-02
│   ├── rng.ts                    # seeded PRNG, never Math.random()
│   ├── events.ts                 # tiny pub/sub EventBus
│   └── tick.ts                   # advanceTick(state, intents) — fixed-step accumulator lives here
├── grid/                      # shared by sim/ AND render/ — square-grid-only for Phase 1 (D-01)
│   └── squareGrid.ts          # neighbors(), distance(), tilesInRange(), toPixel()/fromPixel()
├── render/                     # PixiJS — reads snapshots only
│   ├── layers/
│   │   ├── TileLayer.ts        # per-tile Sprite+tint (Pattern 6)
│   │   └── TokenLayer.ts       # realm/army tokens (UI-01 D-10 sizing)
│   ├── input/
│   │   └── attackInput.ts      # tap vs. drag hit-testing (Pattern 7)
│   └── renderLoop.ts            # app.ticker.add → drives sim/tick.ts's accumulator
├── ui/                         # plain DOM HUD
│   └── hud.ts
├── data/
│   └── realmColors.ts          # flat per-realm palette (D-10, Claude's Discretion)
└── main.ts                     # wires everything: Application.init → realmDriver → tick loop
tests/                          # Vitest specs mirroring sim/
```

### Pattern 1: Intent → Command → Execution (Phase-1-concrete intent set)

**What:** Same pattern as ARCHITECTURE.md Pattern 1, with the actual Phase 1 Intent union filled in.
**When to use:** From the very first line of simulation code — no direct `state.realm.gold += x` anywhere, including in the AI driver or the HUD's slider handler.
```typescript
// sim/intents/Intent.ts
type Intent =
  | { kind: "BroadAttack"; realmId: EntityId; targetTile: TileCoord; commitPct: number }   // EXP-01 tap mode
  | { kind: "DirectedOffensive"; realmId: EntityId; fromTile: TileCoord; targetTile: TileCoord; commitPct: number } // EXP-01 drag mode
  | { kind: "SetAttitudeContact"; realmId: EntityId; otherRealmId: EntityId; event: "attacked" | "turnPassedPeaceful" }; // AI-02 bookkeeping

// sim/commands/CommandProcessor.ts
function resolve(state: GameState, intent: Intent): Execution | NoOp {
  switch (intent.kind) {
    case "BroadAttack": {
      const border = sharedBorderTiles(state, intent.realmId, intent.targetTile); // from grid/squareGrid.ts
      if (border.length === 0) return NO_OP; // not adjacent to realm's territory — invalid
      return { kind: "ResolveBroadAttack", ...intent, border };
    }
    case "DirectedOffensive": {
      if (!isAdjacent(intent.fromTile, intent.targetTile)) return NO_OP;
      if (!ownsTile(state, intent.realmId, intent.fromTile)) return NO_OP;
      return { kind: "ResolveDirectedOffensive", ...intent };
    }
    // ...
  }
}
```
**Trade-offs:** None beyond the ceremony already accepted in ARCHITECTURE.md — included here only to make the abstract pattern concrete for this phase's actual Intent set.

### Pattern 2: Fixed-tick accumulator decoupled from PixiJS's render loop (verified against official Ticker docs)

**What:** PixiJS 8's `app.ticker.add(callback)` fires once per `requestAnimationFrame`; the callback receives a `Ticker` with `.deltaTime` (scaled), `.elapsedMS` (unscaled ms since last frame — confirmed via official render-loop guide), and the ticker exposes `.FPS`/`.deltaMS` at the top level (confirmed via official Application guide). **PixiJS 8 ships no built-in fixed-timestep/accumulator helper** (confirmed absent from both the official Application guide and the official render-loop guide, cross-checked via WebSearch of the Ticker type declarations) — this must be hand-built, which is trivial and exactly the kind of "small core yourself" the milestone's architecture already commits to.
**When to use:** From day one — this is SIM-01's literal implementation.
```typescript
// sim/tick.ts
const FIXED_STEP_MS = 200; // 5 ticks/sec — generous for low-hundreds-of-tiles scale; tune after profiling
const MAX_STEPS_PER_FRAME = 5; // "doom spiral" guard — if a frame hitches, don't burn through 50 queued ticks

export function createTickDriver(state: GameState, intentQueue: IntentQueue) {
  let accumulatorMs = 0;
  return function onFrame(elapsedMS: number) {
    accumulatorMs += elapsedMS; // use Ticker.elapsedMS (unscaled), not deltaTime (scaled for animation)
    let steps = 0;
    while (accumulatorMs >= FIXED_STEP_MS && steps < MAX_STEPS_PER_FRAME) {
      advanceTick(state, intentQueue.flush());
      accumulatorMs -= FIXED_STEP_MS;
      steps++;
    }
    publishSnapshot(state); // read-only, consumed by render/ and ui/
  };
}

// render/renderLoop.ts — the only place sim/tick.ts touches anything Pixi-flavored
const driveTick = createTickDriver(gameState, intentQueue);
app.ticker.add((ticker) => driveTick(ticker.elapsedMS));
```
**Trade-offs:** At this entity count, running the tick inline on the main thread (as above) is fine per ARCHITECTURE.md's Scaling Considerations — a Web Worker split is a later transport change only, not needed now. `elapsedMS` is unscaled by `ticker.speed`/FPS-capping per the official render-loop guide's distinction from `deltaTime` — use it for the accumulator so the sim rate never silently speeds up if someone later adds `ticker.speed` for a fast-forward/debug feature.

### Pattern 3: Event bus for cross-system decoupling

Unchanged from ARCHITECTURE.md Pattern 3 — no Phase-1-specific additions needed; Phase 1's own systems (economy → territory → combat → endCondition) are few enough to call directly in sequence, but emit events anyway (`"TileCaptured"`, `"RealmEliminated"`, `"DominanceReached"`) since Phase 2's vassalage tribute system is the first real consumer and retrofitting event emission after the fact means touching already-shipped Phase 1 code.

### Pattern 4: Registry-based stable EntityIds

Unchanged from ARCHITECTURE.md Pattern 4. Concretely for Phase 1: `Realm.ownerCharacterId: EntityId` (GRID-03) must be populated at realm creation even though the `Ruler`/Character entity has zero fields beyond its own `EntityId` this phase — create it as `{ id: registry.issue(), realmId }` and nothing else.

### Pattern 5: Ownership as a computed field over influence sources — concrete algorithm (this session's synthesis)

**The tension this resolves:** FEATURES.md's Decision #1 describes "one source per realm = capital, flat/linear decay" — read literally, this is a static Voronoi-style partition by distance-from-capital, which does NOT naturally support EXP-01's requirement that attacks only succeed against *adjacent* tiles and that captured territory stays captured rather than snapping back to whichever capital is nearest. A pure "argmax of capital-distance" model would make conquest meaningless deep in a realm's own territory-of-origin. Reconciling GRID-02's "computed field, not a flag" requirement with EXP-01/EXP-02's "adjacency-gated, combat-resolved capture" requirement needs one more piece of structure than FEATURES.md spells out.

**Recommended concrete model:**
1. Every realm has exactly one `InfluenceSource` per **currently-owned tile**, plus one for its capital (capital source can simply be the starting tile's source — no separate entity needed). Each source has a flat strength (e.g. `1.0`) and a small fixed radius (e.g. `1`–`2` tiles) — NOT the whole-map linear decay literally described in FEATURES.md's one-liner, which this synthesis treats as needing this refinement to actually work with adjacency-gated capture.
2. Each tick, `territorySystem.ts` sweeps every tile and computes, per realm, the sum (or max — either is fine at this flat-strength, short-radius scale; sum rewards tiles backed by more neighbors, which is a reasonable "defensible interior" signal for free) of influence from that realm's sources reaching the tile. Tile owner = realm with highest total influence; ties broken by (a) current owner stays owner (stability — prevents flicker on exact ties) then (b) realm creation order (deterministic, no `Math.random()`).
3. **Capture is still Intent-gated and adjacency-gated**, per EXP-01/EXP-02: a `BroadAttack`/`DirectedOffensive` Intent only resolves against a tile that is adjacent to the attacking realm's current territory (checked in `CommandProcessor.resolve`, not in the influence function). On a successful `resolveCombat()` outcome, the **Execution** removes the defender's influence source at that tile (or weakens it in a partial/contested outcome — a design knob, not an architecture one) and adds the attacker's influence source there. The next tick's `territorySystem` sweep then naturally recomputes that tile (and only that tile's neighborhood) as attacker-owned — ownership is still 100% a computed field, it just operates over a source set that combat Executions mutate, never over `tile.owner` directly.
4. `tile.owner` itself **may** exist as a cached field for render convenience, but it must be written **only** by `territorySystem.ts`'s sweep — never by `combatSystem.ts`, the AI driver, or UI code. This is the actual meaning of "not a directly-mutated owner flag": the cache is fine, direct writes to it from anywhere except the one computing system are not.
5. This generalizes cleanly to later layers exactly as GRID-02 requires: a castle/tower (Phase 2+) or an army-in-the-field (later) is just another `InfluenceSource` entry with its own strength/radius, added to the same sweep with zero changes to `territorySystem.ts` itself.

```typescript
// sim/state/components/InfluenceSource.ts
interface InfluenceSource { realmId: EntityId; tile: TileCoord; strength: number; radius: number }

// sim/systems/territorySystem.ts
function recomputeOwnership(state: GameState) {
  for (const tile of state.tiles) {
    const totals = new Map<EntityId, number>(); // realmId -> total influence
    for (const source of state.influenceSources) {
      const d = squareGridDistance(source.tile, tile.coord); // grid/squareGrid.ts, Chebyshev
      if (d <= source.radius) {
        const contribution = source.strength; // flat; no decay needed within the small fixed radius
        totals.set(source.realmId, (totals.get(source.realmId) ?? 0) + contribution);
      }
    }
    tile.owner = argmaxWithStableTiebreak(totals, tile.owner, state.realmCreationOrder);
  }
}
```
**Confidence:** MEDIUM — this is a reasoned synthesis, not a directly cited external source; FEATURES.md's one-liner literally says "one source per realm = capital," and this document extends that to "one source per owned tile" specifically to make EXP-01's adjacency-attack requirement and GRID-02's "computed field" requirement both hold simultaneously. **Flag for plan-check/discuss:** confirm this refinement with the user or during `/gsd-plan-phase` plan-check before treating it as locked — it is the single most load-bearing synthesized decision in this document (see Assumptions Log A2).

### Pattern 6: PixiJS 8 tile rendering with per-tile recolor (verified against official docs)

**What:** Two viable, officially-documented approaches; recommend the first for Phase 1's flat-color-per-realm requirement (D-10).

**Option A — Sprite + `tint` (recommended, simplest):** `Sprite.tint` is confirmed MEDIUM-HIGH confidence via PixiJS's own API reference (`get/set tint(): ColorSource`, default `0xFFFFFF`). Create one 1×1 (or N×N) white square texture once, instance one `Sprite` per tile, and recolor by setting `.tint` — no geometry rebuild, no re-triangulation, cheapest possible per-tile recolor.
```typescript
// render/layers/TileLayer.ts
import { Sprite, Texture, Container } from "pixi.js";

const whiteTexture = Texture.WHITE; // confirmed present in PixiJS's Texture statics (training-data knowledge,
                                      // not independently re-fetched this session — verify `Texture.WHITE` exists
                                      // in the installed 8.23.0 typings before relying on it; fallback: render a
                                      // 1x1 Graphics().rect(0,0,1,1).fill(0xffffff) once and call `.getTexture()`.)

function buildTileLayer(tiles: Tile[], tileSizePx: number): { container: Container; sprites: Map<TileCoord, Sprite> } {
  const container = new Container();
  const sprites = new Map<TileCoord, Sprite>();
  for (const tile of tiles) {
    const sprite = new Sprite(whiteTexture);
    sprite.width = sprite.height = tileSizePx;
    sprite.position.set(tile.coord.x * tileSizePx, tile.coord.y * tileSizePx);
    sprite.eventMode = "static"; // confirmed v8 API — required for pointer events (Pattern 7)
    container.addChild(sprite);
    sprites.set(tile.coord, sprite);
  }
  return { container, sprites };
}

function syncTileColors(sprites: Map<TileCoord, Sprite>, state: GameState, realmColors: Map<EntityId, number>) {
  for (const tile of state.tiles) {
    const sprite = sprites.get(tile.coord)!;
    sprite.tint = tile.owner ? realmColors.get(tile.owner)! : 0xcccccc; // neutral gray
  }
}
```

**Option B — `Graphics` + prebuilt `GraphicsContext` swap (official docs' own recommended pattern for dynamic Graphics content):** confirmed via official Graphics guide — the guide explicitly warns against `.clear()` + rebuild every frame ("Do not call `.clear()` and rebuild every frame... Prefer swapping contexts") and shows the exact pattern: prebuild one `GraphicsContext` per visual variant, then `graphic.context = prebuiltContext` ("Very cheap operation"). Applied to per-realm coloring: prebuild one filled-rect `GraphicsContext` per realm color (plus one neutral), and swap `.context` on ownership change instead of swapping `.tint` on a Sprite.
```typescript
import { Graphics, GraphicsContext } from "pixi.js";
const contextsByColor = new Map<number, GraphicsContext>();
function contextFor(color: number, size: number): GraphicsContext {
  if (!contextsByColor.has(color)) contextsByColor.set(color, new GraphicsContext().rect(0, 0, size, size).fill(color));
  return contextsByColor.get(color)!;
}
// on recolor: tileGraphic.context = contextFor(newColor, tileSizePx);
```
**Recommendation:** Option A (Sprite+tint) for Phase 1 — one texture, no per-color context bookkeeping, and `tint` is a plain numeric property with no extra setup. Keep Option B in mind only if later phases need per-tile vector shapes beyond flat rectangles (e.g., heraldry borders in Phase 6).
**Confidence:** HIGH for the `eventMode`/Graphics-chain/Ticker facts (fetched from official PixiJS 8 docs this session). MEDIUM for `Texture.WHITE`'s exact existence/name in `pixi.js@8.23.0` specifically — flagged in Assumptions Log A3; trivial to confirm by checking the installed package's `.d.ts` or falling back to the one-line `Graphics`-to-texture alternative noted inline above.

### Pattern 7: Hit-testing for the two attack modes (verified against official Events guide)

**What:** PixiJS 8's event modes are confirmed: `eventMode = "static"` makes an object hit-tested and event-emitting; `"dynamic"` additionally rechecks hit-testing every frame (use `static` for tiles — they don't move). Confirmed pointer events: `pointerdown`, `pointerup`, `pointerupoutside`, `pointermove` (fires only while over a display object in v8, a documented behavior change from v7), `pointertap`, and `globalpointermove` (fires on every pointer move regardless of what's under the cursor — confirmed via official docs, the key primitive for drag-tracking since the official docs do not document a `stage.hitArea = app.screen` pattern directly).

**Broad Attack (tap) — D-03:**
```typescript
// render/input/attackInput.ts
tileSprite.on("pointertap", () => {
  const pct = hud.getCommitSliderValue(); // D-04 — plain DOM <input type="range">, read on commit
  intentQueue.push({ kind: "BroadAttack", realmId: playerRealmId, targetTile: tile.coord, commitPct: pct });
});
```

**Directed Offensive (drag from border tile to target) — D-03, using `globalpointermove` since no documented stage-level drag helper exists:**
```typescript
let dragFrom: TileCoord | null = null;

borderTileSprite.on("pointerdown", (e) => { dragFrom = tile.coord; });

// Attach once, on any always-present interactive object (e.g. the TileLayer container itself, eventMode "static"):
tileLayerContainer.on("globalpointermove", (e) => {
  if (dragFrom) renderDragLine(dragFrom, e.global); // visual feedback only, no state mutation
});

targetTileSprite.on("pointerup", () => {
  if (dragFrom && isAdjacent(dragFrom, tile.coord)) {
    const pct = hud.getCommitSliderValue();
    intentQueue.push({ kind: "DirectedOffensive", realmId: playerRealmId, fromTile: dragFrom, targetTile: tile.coord, commitPct: pct });
  }
  dragFrom = null;
});
```
**Trade-offs:** The official docs do not document a `stage.eventMode`/`stage.hitArea = app.screen` global-drag-capture pattern (confirmed absent from the fetched Events guide) — `globalpointermove` on any interactive container is the documented primitive instead, and is sufficient here since the drag line only needs to render over the grid, not the whole window. If drag needs to extend past the grid's bounds visually, attach `globalpointermove` to the root `app.stage` after setting `app.stage.eventMode = "static"` (same API, just a different node) — not directly confirmed in the fetched docs but a direct, low-risk extrapolation of the same documented API.
**Confidence:** HIGH for `eventMode`/pointer-event names/`globalpointermove` (official docs, fetched this session). MEDIUM for the stage-level extrapolation noted above.

### Anti-Patterns to Avoid

Carried over unchanged from ARCHITECTURE.md (direct `GameState` mutation from UI/render, storing sim data on `DisplayObject`s, full ECS library, OOP class hierarchies) — all four are equally binding for Phase 1's actual code, not just the abstract architecture document.

**Phase-1-specific addition — Anti-Pattern 5: Treating FEATURES.md's one-liner influence model as sufficient without Pattern 5's refinement.** Implementing literally "one source per realm = capital, linear decay across the whole map" without the per-owned-tile source refinement will produce a static Voronoi partition that silently un-captures deep-interior tiles whenever a far-away capital's relative strength shifts — a confusing, hard-to-debug failure mode that looks like a bug in combat resolution but is actually a missing architectural piece. Use Pattern 5's concrete model instead.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|--------------|-----|
| Square-grid neighbor/distance math | A custom coordinate system | Plain `y*width+x` indexed array + Chebyshev/Manhattan distance functions in `grid/squareGrid.ts` | Trivial enough that even "using a library" is overkill (per STACK.md) — but write it once, in one file, reused by territory/combat/AI, never duplicated inline |
| Global drag-capture across the canvas | A custom document-level `mousemove`/`mouseup` listener bypassing PixiJS | `globalpointermove` + `pointerup` on PixiJS interactive objects (Pattern 7) | PixiJS's EventSystem already normalizes pointer/touch/mouse; a parallel DOM-level listener risks double-handling and coordinate-space mismatches (canvas-relative vs. page-relative) |
| Seeded PRNG | A hand-rolled LCG from scratch, or `Math.random()` | A small, well-known algorithm (`mulberry32` or `xoshiro128**`, ~10 lines, public-domain reference implementations exist) implemented once in `sim/rng.ts` | ARCHITECTURE.md already flags this; worth repeating here because it's easy to skip in a "just get it working" prototype and then the determinism/replay property (useful for Phase-1-level regression testing, e.g. Vitest asserting a scripted scenario's outcome) silently breaks |
| The commit-percentage slider (D-04) | A custom draggable DOM widget | Native `<input type="range" min="0" max="100">` | Zero-dependency, accessible, exactly matches "percentage of total army" semantics — no reason to build a custom slider for a prototype HUD |
| The % slider's value binding to Intent payload | A reactive state library (nanostores etc., per CLAUDE.md's explicit ban at this HUD complexity) | Read `.value` directly from the DOM element at the moment the attack Intent is constructed | STACK.md and CLAUDE.md both explicitly reject state-management libraries at this HUD scale |

**Key insight:** Nothing in this phase's domain (square-grid math, drag hit-testing, PRNG, a percentage slider) is deceptively complex enough to need a library — the actual risk in this phase is architectural (the Intent pipeline, the ownership-computation model, the sim/render boundary), not algorithmic. Spend the "don't hand-roll" discipline on respecting those boundaries, not on reaching for dependencies this phase doesn't need.

## Common Pitfalls

### Pitfall 1: Implementing ownership as literal "one source per realm = capital, whole-map decay" (see Pattern 5)
**What goes wrong:** Deep-interior, long-held tiles can flip ownership purely from a distant capital's relative-strength changes, with no attack having touched them — looks like a combat-resolution bug.
**Why it happens:** FEATURES.md's one-liner description is accurate as a *simplification for explaining the concept*, not as literal implementation guidance for a system that also needs adjacency-gated capture.
**How to avoid:** Use Pattern 5's per-owned-tile-source model.
**Warning signs:** A tile several rows deep in a realm's territory changes owner on a tick where no attack occurred nearby.

### Pitfall 2: Writing `tile.owner` from more than one place
**What goes wrong:** Combat code "helpfully" sets `tile.owner = attackerId` directly on a successful attack, bypassing `territorySystem`'s sweep — works visually in the short term, then GRID-02's "adding a second influence source changes results with no other code changes" property silently breaks the first time a second source type (Phase 2 castle) is added, because some tiles' owner no longer reflects the influence-source computation at all.
**Why it happens:** It's one line faster than mutating the influence-source set and waiting for next tick's sweep.
**How to avoid:** `combatSystem.ts`'s Execution only ever adds/removes `InfluenceSource` entries; only `territorySystem.recomputeOwnership()` writes `tile.owner`. Enforce with a Vitest test that runs a scripted attack scenario and asserts `tile.owner` changes only after `territorySystem` runs, not immediately after the combat Execution.
**Warning signs:** `grep -rn "\.owner\s*=" src/sim/` returning hits outside `territorySystem.ts`.

### Pitfall 3: Accumulator using `deltaTime` instead of `elapsedMS`
**What goes wrong:** If `ticker.speed` or `maxFPS` is ever introduced (e.g., a later "fast-forward" debug feature), a `deltaTime`-fed accumulator silently changes the sim's real-time tick rate, breaking determinism/replay comparisons across runs recorded at different speeds.
**Why it happens:** The official docs' own animation example uses `deltaTime` (confirmed, fetched this session) — easy to copy that pattern by analogy into the accumulator without noticing the fixed-sim-rate requirement is different from the "frame-rate-independent animation" use case `deltaTime` is designed for.
**How to avoid:** Feed `ticker.elapsedMS` (unscaled, confirmed via official render-loop guide) into the accumulator, not `ticker.deltaTime`.
**Warning signs:** Sim tick count per wall-clock-second changes when `maxFPS` is set.

### Pitfall 4: ECON-04's "connected cities" trade bonus implemented without a real connectivity check
**What goes wrong:** "Connected" gets implemented as "same realm" instead of "actually reachable through realm-owned tiles," producing a trade bonus between two cities separated by enemy-controlled territory — silently wrong once a realm's territory becomes non-contiguous (e.g., after losing a war in the middle).
**Why it happens:** For a Phase 1 prototype with small, usually-contiguous starting territories, the bug may not surface during early playtesting.
**How to avoid:** Use the shared `gridUtils`/`squareGrid` BFS/flood-fill utility (already planned for reuse by territory/logistics per ARCHITECTURE.md) to check actual path-connectivity through owned tiles before applying the ECON-04 bonus, not just realm-id equality.
**Warning signs:** Trade bonus still applies to two cities after the land between them is conquered by an enemy.

### Pitfall 5: Treating the AI-01/AI-02 reference constants (D-07/D-08) as locked numbers
**What goes wrong:** Shipping Fantasy Map Simulator's exact weights (`declareWeightThreshold: 0.55`, `borderPenalty: -25`, etc.) without playtesting against this game's own tile/army/economy scale produces an AI that's miscalibrated for this prototype's numbers (which are not yet tuned to match FMS's).
**Why it happens:** CONTEXT.md D-07/D-08 explicitly call these "a starting formula shape... retune during playtest, not copy as gospel" — easy to skip the retuning step once the formula compiles and "looks plausible."
**How to avoid:** Treat the constants as named, easily-tunable config values (a single `aiTuning.ts` config object), not inlined magic numbers, so retuning during playtest is a one-file edit.
**Warning signs:** AI realms behave identically regardless of this prototype's actual map size/army scale, because the thresholds were never adjusted off the FMS reference values.

## Code Examples

### State Shapes (GRID-03, Realm/Ruler split)
```typescript
// sim/state/components/Realm.ts
interface Realm {
  id: EntityId;
  ownerCharacterId: EntityId; // GRID-03 — populated at creation, even though Ruler has no other fields yet
  color: number; // D-10 — flat per-realm color
  gold: number;
  population: number;
}

// sim/state/components/Ruler.ts — Phase 1: a stub, intentionally
interface Ruler {
  id: EntityId;
  realmId: EntityId;
  // no traits, no mortality, no name yet — Phase 2/3/6 extend this additively
}
```

### CombatResolver Module (EXP-02, EXP-03)
```typescript
// sim/combat/resolveCombat.ts
export interface CombatInput {
  attackerTroops: number;      // commitPct-scaled subset of the attacking realm's army
  defenderTroops: number;      // garrison on the defended tile (0 if neutral/unclaimed)
  sharedBorderLength: number;  // number of attacker-owned tiles adjacent to the target (EXP-02)
  terrain: TerrainType;        // EXP-03
}

export interface CombatOutcome {
  attackerWins: boolean;
  attackerLosses: number;
  defenderLosses: number;
}

const TERRAIN_MODIFIERS: Record<TerrainType, { attackSpeed: number; defenseBonus: number }> = {
  plains: { attackSpeed: 1.0, defenseBonus: 1.0 },
  forest: { attackSpeed: 0.85, defenseBonus: 1.15 },
  hills:  { attackSpeed: 0.75, defenseBonus: 1.3 },
  // extend per Claude's Discretion on terrain variety; keep this table as the single tuning surface
};

export function resolveCombat(input: CombatInput): CombatOutcome {
  const mod = TERRAIN_MODIFIERS[input.terrain];
  const attackPower = input.attackerTroops * input.sharedBorderLength * mod.attackSpeed;
  const defensePower = input.defenderTroops * mod.defenseBonus;
  const attackerWins = attackPower > defensePower;
  return {
    attackerWins,
    attackerLosses: Math.round(defensePower * 0.3), // placeholder loss curve — Claude's Discretion to tune
    defenderLosses: attackerWins ? input.defenderTroops : Math.round(attackPower * 0.3),
  };
}
```
This is deliberately a standalone, stateless function taking plain data — per Decision #3, the future tactical sub-map (Phase 6, TAC-01) calls the *same* function at finer granularity; nothing here assumes map-wide state.

### Economy Module (ECON-01..04)
```typescript
// sim/economy/economyModule.ts — the entire isolated boundary Decision #4 requires
export interface EconomyInputs {
  territoryTileCount: number;
  cityCount: number;           // ECON-03
  connectedCityPairs: number;  // ECON-04 — count of city pairs reachable through owned tiles (Pitfall 4)
  currentGold: number;
  currentPopulation: number;
}

export interface EconomyDelta { goldDelta: number; populationDelta: number; populationCap: number }

const GOLD_PER_TILE_PER_TICK = 0.5;         // Claude's Discretion — tune during playtest
const TRADE_BONUS_PER_CONNECTED_PAIR = 0.3; // ECON-04 — explicit stand-in, replaced wholesale in Phase 4
const BASE_POP_CAP_PER_TILE = 1;
const POP_CAP_BONUS_PER_CITY = 10;          // ECON-03 — city raises cap beyond raw tile count

export function tickEconomy(inputs: EconomyInputs): EconomyDelta {
  const goldDelta = inputs.territoryTileCount * GOLD_PER_TILE_PER_TICK
    + inputs.connectedCityPairs * TRADE_BONUS_PER_CONNECTED_PAIR;
  const populationCap = inputs.territoryTileCount * BASE_POP_CAP_PER_TILE
    + inputs.cityCount * POP_CAP_BONUS_PER_CITY;
  const populationDelta = inputs.currentPopulation < populationCap
    ? Math.min(1, populationCap - inputs.currentPopulation) // simple linear growth, capped — ECON-02
    : 0;
  return { goldDelta, populationDelta, populationCap };
}
```
Called by `sim/systems/economySystem.ts` once per realm per tick — the module itself never touches `GameState` directly, keeping the Phase 4 logistics swap (which replaces, not extends, this module per STATE.md) a one-file replacement.

### AI Driver (AI-01, AI-02 — operationalizing D-07/D-08)
```typescript
// sim/ai/aiTuning.ts — single tuning surface (Pitfall 5)
export const AI_TUNING = {
  declareWeightThreshold: 0.55,   // D-07 reference starting value — RETUNE during playtest
  weights: { militaryAdvantage: 0.3, hostility: 0.3, expansionism: 0.25, ambition: 0.15 }, // D-07
  attitude: { // D-08 — subset relevant pre-vassalage/alliance (Phase 1 only has player+AI, no alliances/culture yet)
    atWarPenalty: -500,
    sustainedPeacePerTurnBonus: 1,   // approximates "sustained non-aggression/trade" (D-08) — simple linear accrual
    attackResetsToHostile: -500,    // "resets to hostile immediately on attack" per AI-02
  },
};

// sim/ai/realmDriver.ts
export function decideAiIntents(realm: Realm, state: GameState, tuning = AI_TUNING): Intent[] {
  const intents: Intent[] = [];
  for (const target of candidateBorderTiles(state, realm.id)) { // grid/squareGrid.ts neighbor scan
    const militaryAdvantage = estimateMilitaryAdvantage(state, realm, target);  // 0..1, risk-aware (AI-01)
    const hostility = clamp01(-getAttitude(state, realm.id, target.ownerId) / 1000); // from AI-02's signed scalar
    const expansionism = estimateExpansionValue(state, realm, target);          // 0..1 (AI-01 "value" term)
    const ambition = realm.personality?.ambition ?? 0.5;                        // per-AI personality bias (D-07)
    const score =
      tuning.weights.militaryAdvantage * militaryAdvantage +
      tuning.weights.hostility * hostility +
      tuning.weights.expansionism * expansionism +
      tuning.weights.ambition * ambition;
    if (clamp01(score) >= tuning.declareWeightThreshold) {
      intents.push({ kind: "BroadAttack", realmId: realm.id, targetTile: target.coord, commitPct: 40 });
    }
  }
  return intents;
}

// AI-02's continuous signed attitude scalar — a sum of named terms, per D-08
export function updateAttitude(current: number, event: "attacked" | "turnPassedPeaceful", tuning = AI_TUNING): number {
  if (event === "attacked") return tuning.attitude.attackResetsToHostile; // "resets to hostile immediately"
  return current + tuning.attitude.sustainedPeacePerTurnBonus; // uncapped accrual — Claude's Discretion to cap
}
```
Both functions emit plain `Intent` objects, pushed into the same `IntentQueue` the human player's UI pushes into — the single most load-bearing property ARCHITECTURE.md flags for every later layer (offline-AI, priority matrix) that needs "AI and human share one pipeline."

### End Condition Check (UI-02)
```typescript
// sim/systems/endConditionSystem.ts
const DOMINANCE_THRESHOLD_PCT = 70; // D-09 — Claude's Discretion starting value, tune during playtest

export function checkEndCondition(state: GameState): { ended: boolean; winnerId?: EntityId; reason?: "dominance" | "elimination" } {
  const totalTiles = state.tiles.length;
  const tileCountByRealm = tallyTilesByOwner(state); // sim/grid helper, reused from territorySystem
  for (const [realmId, count] of tileCountByRealm) {
    if ((count / totalTiles) * 100 >= DOMINANCE_THRESHOLD_PCT) return { ended: true, winnerId: realmId, reason: "dominance" };
  }
  const aliveRealms = state.realms.filter((r) => (tileCountByRealm.get(r.id) ?? 0) > 0);
  if (aliveRealms.length === 1) return { ended: true, winnerId: aliveRealms[0].id, reason: "elimination" };
  return { ended: false };
}
```

### Vite/TS/Vitest Config
```jsonc
// tsconfig.json — strict mode is cheap insurance for a project explicitly meant to absorb 5 more layers
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "noUncheckedIndexedAccess": true, // catches `tiles[y*w+x]` out-of-bounds access at compile time — valuable
                                        // for the flat-array grid model this phase commits to
    "skipLibCheck": true,
    "isolatedModules": true
  }
}
```
```typescript
// vitest.config.ts — separate from vite.config.ts keeps the test config legible as the project grows
import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    environment: "node", // sim/ has zero DOM imports — no jsdom needed, keeps tests fast
    include: ["tests/**/*.test.ts"],
  },
});
```

### Import-Boundary Enforcement (sim/ must never import render/ or ui/)
Two viable options; recommend the lightweight one for a solo prototype at this scale:
- **Option A (lighter, recommended for Phase 1):** a single Vitest test that statically greps `sim/**/*.ts` for `from "../render` / `from "../ui`-style imports and fails if any are found. Zero new dependencies, a few lines, matches the project's "fast solo-dev iteration" ethos.
- **Option B (heavier, consider if the team grows):** `eslint-plugin-import`'s `import/no-restricted-paths` rule, enforced in CI. More ceremony (ESLint flat-config setup) for a solo prototype with no CI yet.
```typescript
// tests/importBoundary.test.ts (Option A)
import { readdirSync, readFileSync } from "fs";
import { test, expect } from "vitest";

test("sim/ never imports render/ or ui/", () => {
  const violations: string[] = [];
  function walk(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith(".ts")) {
        const text = readFileSync(path, "utf8");
        if (/from\s+["'].*\/(render|ui)\//.test(text)) violations.push(path);
      }
    }
  }
  walk("src/sim");
  expect(violations).toEqual([]);
});
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|-------------------|---------------|--------|
| PixiJS v7 Graphics `beginFill()`/`endFill()` | PixiJS v8 chained `.rect().fill(color)` + `GraphicsContext` for dynamic swaps | PixiJS v8 (2024-2025, current stable 8.23.0) | Any v7-era PixiJS tutorial/example found via WebSearch will show the wrong Graphics API — verify against the `8.x` docs path, not generic "pixijs tutorial" results |
| PixiJS v7 `pointermove` firing on any canvas move | PixiJS v8 `pointermove` fires only over a display object; `globalpointermove` added for the old behavior | PixiJS v8 | Directly relevant to Pattern 7's drag implementation — using `pointermove` where `globalpointermove` is needed will silently fail to track drags outside the currently-hovered tile |
| esbuild(dev)/Rollup(prod) split in Vite ≤7 | Unified Rolldown+Oxc pipeline in Vite 8 | Vite 8, stable March 2026 | No action needed beyond using the current `vanilla-ts` template — already reflected in STACK.md |

**Deprecated/outdated:** PixiJS v7-style interaction manager APIs (`interactive = true` instead of `eventMode`) — do not use; confirmed `eventMode` is the current v8 API throughout the official docs fetched this session.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|----------------|
| A1 | All 4 core packages (pixi.js, typescript, vite, vitest) are legitimate despite `slopcheck` being unavailable this session | Package Legitimacy Audit | Low in practice (these are the project's own already-locked, extremely well-known packages per CLAUDE.md) but formally unverified this session — planner must add `checkpoint:human-verify` before each install per protocol |
| A2 | The "per-owned-tile influence source" refinement (Pattern 5) is the correct concrete implementation of GRID-02's "computed field" requirement alongside EXP-01's adjacency-gated capture — FEATURES.md's literal one-liner ("one source per realm = capital") does not by itself reconcile with adjacency-gated capture | Pattern 5 | Medium — if wrong, the planner builds tasks around an ownership model that either (a) doesn't actually satisfy "computed, not flag" in spirit, or (b) doesn't support adjacency-gated capture correctly; recommend confirming this specific refinement during plan-check or a brief discuss-phase follow-up before implementation |
| A3 | `Texture.WHITE` exists as a static on `pixi.js@8.23.0`'s `Texture` class, usable for the Sprite+tint tile-recolor approach (Pattern 6, Option A) | Pattern 6 | Low — if absent/renamed, the one-line `Graphics().rect().fill()` + texture-extraction fallback noted inline works instead; a 2-minute fix once the package is actually installed and typings are checked |
| A4 | `app.stage.eventMode = "static"` + `globalpointermove` on the stage is a safe extrapolation for canvas-wide drag tracking beyond the grid's bounds | Pattern 7 | Low — official docs confirm `globalpointermove` on any interactive node; extending it to `stage` is the same documented API applied one node higher, not a new mechanism |
| A5 | D-07/D-08's Fantasy Map Simulator reference constants, ported into `aiTuning.ts`, will need retuning rather than being shippable as-is | Code Examples §AI Driver, Pitfall 5 | Already flagged as expected by CONTEXT.md itself (D-07/D-08 explicitly say "not locked constants") — risk is low since this is already anticipated, included here only so the planner schedules a playtest-and-tune task rather than treating Phase 1 as "done" the moment the formula compiles |
| A6 | Dominance threshold (~70%), gold-per-tile curve, and terrain modifier table values are correctly scoped as Claude's Discretion (per CONTEXT.md) rather than needing a locked decision before planning | MVP/Code Examples | Low — CONTEXT.md explicitly delegates these; flagged only to ensure the planner doesn't block on them |

## Open Questions (RESOLVED)

1. **Does the per-owned-tile influence-source model (Pattern 5) match what the user/discuss-phase actually intended by "trivial single-source influence function"?**
   - What we know: CONTEXT.md and FEATURES.md both describe "one source per realm = capital" as the Phase 1 simplification; neither document explicitly addresses how that reconciles with EXP-01's adjacency-gated attack requirement.
   - What's unclear: Whether the user would prefer an even simpler model (e.g., literal capital-only Voronoi partition, with attacks only able to shift the *outcome* by changing a realm's effective capital strength rather than adding new sources) — this would be simpler to implement but behaves differently (no permanent "captured tile" concept; territory could theoretically recede without being attacked, which may or may not match the intended feel).
   - Recommendation: Proceed with Pattern 5 (per-owned-tile sources) as the default — it's the closer match to "captured tiles stay captured" which is how every reference game (Crownage, OpenFront) actually feels, and it's explicitly designed to generalize to castles/towers later. Flag for a 2-minute confirmation during plan-check rather than blocking research completion on it.
   - RESOLVED: Pattern 5 (per-owned-tile influence sources) was adopted as specified -- implemented in territorySystem (01-04-PLAN.md).

2. **Exact tile size / grid dimensions for the "new, small, simple" map (D-02)?**
   - What we know: D-02 locks "small" and "not derived from Eryndor/Azgaar," square grid (D-01).
   - What's unclear: No specific dimensions (e.g., 20×20? 30×30?) or exact number of starting realms (2-4 per AI-01, but Phase 1's own match setup isn't pinned to a specific number).
   - Recommendation: Planner should pick a concrete default (e.g., 24×24 with 1 player + 3 AI realms, capitals placed with roughly even spacing) and treat it as a Claude's-Discretion implementation detail, not a blocker — consistent with how CONTEXT.md already treats similar numeric choices (dominance threshold, gold curve).
   - RESOLVED: 24x24 grid with 1 player + 3 AI realms was adopted as the concrete default -- implemented in 01-07-PLAN.md.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|--------------|-----------|---------|-----------|
| Node.js | Vite 8 dev server/build | ✓ | v24.16.0 (exceeds Vite 8's documented 20.19+/22.12+ minimum) | — |
| npm | package install/scripts | ✓ | 11.13.0 | — |
| Modern evergreen browser w/ WebGL2 | PixiJS 8 rendering target | Not probed from this shell (client-side runtime, not a local service) [ASSUMED: dev is on a current Chrome/Edge per CLAUDE.md's "Windows 11" context] | — | PixiJS auto-falls-back WebGL→WebGPU→Canvas if WebGL2 is unavailable, per official Application guide's `preference` default behavior |
| `slopcheck` (CLI) | Package Legitimacy Gate | ✗ | — | None — install blocked by this sandboxed session's own permission layer; graceful degradation applied (all packages tagged `[ASSUMED]`, planner adds `checkpoint:human-verify`) |

**Missing dependencies with no fallback:** none blocking code execution — only `slopcheck` is missing, and its absence has a documented graceful-degradation path (not a blocker, a gating requirement for the planner).

**Missing dependencies with fallback:** `slopcheck` (fallback: `checkpoint:human-verify` gates per package, per protocol).

## Security Domain

`security_enforcement` is enabled (`security_asvs_level: 1`, `security_block_on: "high"`) per `.planning/config.json`. This phase is a 100%-browser, single-player, no-backend, no-auth client application — most ASVS categories are structurally not applicable, which is itself the correct finding to document (not an omission).

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|----------------|---------|--------------------|
| V2 Authentication | No | No accounts/login exist in this milestone (CLAUDE.md: "single browser tab, one human player vs AI") |
| V3 Session Management | No | No session/cookie concept — single in-memory browser session |
| V4 Access Control | No | No multi-tenant/multi-user access boundary exists client-side |
| V5 Input Validation | Yes | The `CommandProcessor.resolve()` validation step (Pattern 1) IS this control — every Intent, whether from the human UI or the AI driver, is validated against current `GameState` before any mutation occurs. This is good practice regardless of the "single player, nothing to attack" framing, because it's the exact seam a future server-authoritative validator reuses (per ARCHITECTURE.md's Integration Points) — do it right now, not as an afterthought |
| V6 Cryptography | No | No secrets, no stored credentials, no encrypted data this phase |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|------------------------|
| DOM-based XSS via HUD text updates | Tampering/Information Disclosure (low real risk here since there's no untrusted remote input, but a correct habit to establish) | Use `textContent`, never `innerHTML`, when writing sim-derived values (gold, population, realm names) into the DOM in `ui/hud.ts` — relevant the moment any later phase (heraldry custom names, Phase 3) allows user-authored text to reach the DOM |
| Prototype pollution / unsafe deserialization if save/load (`localStorage`/IndexedDB) is added in a later phase | Tampering | Not needed this phase (no persistence requirement in Phase 1 scope per REQUIREMENTS.md) — flagged here only so the planner knows to use `JSON.parse` (never `eval`) and validate shape before trusting a loaded snapshot, if/when save/load is added |
| Malformed/malicious Intent payloads (even from the same-origin AI driver, as defense-in-depth practice) | Tampering | `CommandProcessor.resolve()`'s validation step (Pattern 1) — already the designed mitigation, not an additional task |

## Sources

### Primary (HIGH confidence)
- PixiJS 8.x official Events guide (fetched 2026-11-29) — `eventMode`, pointer events, `hitArea`, `globalpointermove`
- PixiJS 8.x official Graphics guide (fetched 2026-11-29) — `.rect().fill()` chain, `GraphicsContext` swap pattern, explicit warning against `.clear()`-and-rebuild
- PixiJS 8.x official Application guide (fetched 2026-11-29) — async `Application.init()`, `app.ticker.add`, `ticker.FPS`/`deltaMS`
- PixiJS 8.x official Render Loop concept guide (fetched 2026-11-29) — `deltaTime` vs `elapsedMS`, `maxFPS`, manual render-loop bypass pattern
- PixiJS download docs (`pixijs.download/release/docs/scene.Sprite.html`, fetched 2026-11-29) — `tint` property signature/default
- npm registry (`npm view <pkg> version`, re-run 2026-11-29): `pixi.js` 8.23.0, `vite` 8.4.0, `typescript` 7.0.2, `vitest` 5.1.2 — exact match to milestone-level STACK.md, no drift
- `C:\Users\felix\Documents\The Marches\.planning\phases\01-grid-sandbox-core\01-CONTEXT.md` — locked decisions D-01..D-10
- `C:\Users\felix\Documents\The Marches\.planning\research\ARCHITECTURE.md`, `STACK.md`, `FEATURES.md` — milestone-level research, this document's foundation
- `C:\Users\felix\Documents\The Marches\CLAUDE.md` — binding project constraints

### Secondary (MEDIUM confidence)
- WebSearch on PixiJS 8 Ticker/fixed-timestep (2026-11-29) — confirmed no built-in accumulator helper exists; community guides corroborate hand-rolling the pattern, consistent across sources
- This document's Pattern 5 (ownership-computation algorithm) — a reasoned synthesis resolving a gap between FEATURES.md and REQUIREMENTS.md, not independently sourced; see Open Question 1 and Assumptions Log A2

### Tertiary (LOW confidence)
- `Texture.WHITE`'s exact presence in `pixi.js@8.23.0` (Pattern 6, Assumptions Log A3) — training-data knowledge, not re-fetched from a page that explicitly confirmed it this session
- Package age/download-count figures in the Package Legitimacy Audit — training-data estimates, `slopcheck` unavailable to verify numerically

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — versions re-verified against npm registry this session, identical to milestone-level research
- Architecture: MEDIUM-HIGH — patterns 1-4 carried from already-verified milestone research; Pattern 5 (ownership algorithm) is MEDIUM (this session's synthesis, flagged for confirmation); Patterns 6-7 (PixiJS APIs) are HIGH (fetched from official docs this session)
- Pitfalls: MEDIUM-HIGH — Pitfalls 1-2 follow directly from Pattern 5's reasoning; Pitfalls 3-5 are grounded in official docs or CONTEXT.md's own explicit caveats

**Research date:** 2026-11-29
**Valid until:** ~30 days for architecture/pitfalls (stable patterns); ~14 days for exact PixiJS/npm version numbers given this stack's active release cadence this milestone cycle — re-check `npm view` before scaffolding if more than 2 weeks have passed

---
*Research for: Phase 1 - Grid Sandbox Core*
*Researched: 2026-11-29*
