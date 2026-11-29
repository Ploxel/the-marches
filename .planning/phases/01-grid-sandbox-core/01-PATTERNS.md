# Phase 1: Grid Sandbox Core - Pattern Map

**Mapped:** 2026-11-29
**Files analyzed:** 24 (new; 0 modified — greenfield phase)
**Analogs found:** 0 / 24 in this repository

## Codebase Analog Search — Result: None Exist

This repository (`C:\Users\felix\Documents\The Marches`) contains **no TypeScript/JavaScript source code whatsoever**. Confirmed by direct search:

- No `package.json` anywhere in the repo (outside `target/` which is Rust build output, unrelated).
- No `.ts`, `.tsx`, `.js`, or `.jsx` files anywhere in the repo.
- The only JSON files in the tree are either Rust Cargo build fingerprints (`target/debug/.fingerprint/**`, not source) or an unrelated data file (`server-sim/src/names/corpora/meta.json`).

The repository root holds the **paused v1.0 Rust/Godot codebase** (`server-sim/` — Rust server, `client-gdext/` and `client/` — Godot client) for a different milestone, a different language, a different rendering engine, and a different architecture (ECS/flecs, QUIC lockstep, Voronoi R-Tree spatial index — all explicitly banned for v2.0 per CLAUDE.md's override section). None of that Rust/GDScript/Godot code is a usable pattern source for browser PixiJS/TypeScript files: no shared syntax, no shared idioms (e.g. Rust's ownership/borrow patterns and Godot's node/scene-tree lifecycle have no TypeScript/PixiJS equivalent worth "copying from"), and CLAUDE.md explicitly forbids reintroducing that architecture's machinery into v2.0. It is noted here only for completeness, per the task's instruction, and excluded from every per-file pattern assignment below.

**Conclusion: every file in Phase 1's build list has no existing-codebase analog.** This is expected and correct for the very first phase of a brand-new stack — it is not a gap in the search. Per the task instructions, this is stated plainly below rather than inventing an analog. The planner should treat **RESEARCH.md's Code Examples / Architecture Patterns sections** (quoted below per file, with exact section references) as the pattern source instead of a codebase analog, since RESEARCH.md's code shapes are themselves already verified against official PixiJS 8 docs and the project's own CLAUDE.md constraints.

## File Classification

All files below are **new** (no modified files — nothing exists yet to modify). "Analog" column is uniformly "none (greenfield)"; "Reference" column points to the exact RESEARCH.md section to use instead.

| New File | Role | Data Flow | Codebase Analog | Reference (RESEARCH.md) |
|----------|------|-----------|------------------|--------------------------|
| `src/sim/state/GameState.ts` | model | CRUD (in-memory root state) | none (greenfield) | Pattern 4; Code Examples §State Shapes |
| `src/sim/state/EntityId.ts` | utility | transform | none (greenfield) | Pattern 4 (Registry-based stable EntityIds) |
| `src/sim/state/components/Realm.ts` | model | CRUD | none (greenfield) | Code Examples §State Shapes (Realm interface) |
| `src/sim/state/components/Ruler.ts` | model | CRUD | none (greenfield) | Code Examples §State Shapes (Ruler stub) |
| `src/sim/state/components/InfluenceSource.ts` | model | CRUD | none (greenfield) | Pattern 5 (InfluenceSource interface) |
| `src/sim/intents/Intent.ts` | model | event-driven | none (greenfield) | Pattern 1 (discriminated union) |
| `src/sim/intents/schemas.ts` | utility | transform/validation | none (greenfield) | Pattern 1 (validation shape implied by CommandProcessor) |
| `src/sim/commands/CommandProcessor.ts` | service | event-driven / request-response | none (greenfield) | Pattern 1 (resolve() switch); Security V5 (validation seam) |
| `src/sim/systems/economySystem.ts` | service | batch (per-tick) | none (greenfield) | Code Examples §Economy Module; tickEconomy() caller |
| `src/sim/systems/territorySystem.ts` | service | batch (per-tick) | none (greenfield) | Pattern 5 (recomputeOwnership); Pitfall 1, Pitfall 2 |
| `src/sim/systems/combatSystem.ts` | service | event-driven | none (greenfield) | Pattern 5 step 3; Code Examples §CombatResolver caller |
| `src/sim/systems/endConditionSystem.ts` | service | batch (per-tick) | none (greenfield) | Code Examples §End Condition Check |
| `src/sim/combat/resolveCombat.ts` | utility | transform (pure function) | none (greenfield) | Code Examples §CombatResolver Module |
| `src/sim/economy/economyModule.ts` | service | transform (pure function) | none (greenfield) | Code Examples §Economy Module |
| `src/sim/ai/aiTuning.ts` | config | — | none (greenfield) | Code Examples §AI Driver (AI_TUNING const) |
| `src/sim/ai/realmDriver.ts` | service | event-driven (emits Intents) | none (greenfield) | Code Examples §AI Driver (decideAiIntents, updateAttitude) |
| `src/sim/rng.ts` | utility | transform | none (greenfield) | Don't Hand-Roll table (mulberry32/xoshiro128**) |
| `src/sim/events.ts` | utility | pub-sub | none (greenfield) | Pattern 3 (Event bus) |
| `src/sim/tick.ts` | service | event-driven (fixed-step loop) | none (greenfield) | Pattern 2 (createTickDriver accumulator) |
| `src/grid/squareGrid.ts` | utility | transform | none (greenfield) | Don't Hand-Roll table; Pattern 5 (squareGridDistance) |
| `src/render/layers/TileLayer.ts` | component | streaming (per-frame sync) | none (greenfield) | Pattern 6 Option A (Sprite+tint) |
| `src/render/layers/TokenLayer.ts` | component | streaming (per-frame sync) | none (greenfield) | Pattern 6 (same recolor/size approach, D-10 sizing) |
| `src/render/input/attackInput.ts` | controller | event-driven (pointer events) | none (greenfield) | Pattern 7 (hit-testing tap/drag) |
| `src/render/renderLoop.ts` | controller | event-driven (ticker-driven) | none (greenfield) | Pattern 2 (app.ticker.add adapter) |
| `src/ui/hud.ts` | component | request-response (DOM read/write) | none (greenfield) | Don't Hand-Roll (native `<input type="range">`); Security (textContent not innerHTML) |
| `src/data/realmColors.ts` | config | — | none (greenfield) | Code Examples (D-10 flat per-realm palette, Claude's Discretion) |
| `src/main.ts` | config | event-driven (wiring/bootstrap) | none (greenfield) | Pattern 2 (wires tick driver + ticker) |
| `tests/importBoundary.test.ts` | test | transform (static grep check) | none (greenfield) | Import-Boundary Enforcement §Option A (full code given) |
| `tests/sim/*.test.ts` (economy, territory, combat, endCondition) | test | request-response (pure function assertions) | none (greenfield) | Pitfall 2 (scripted-attack Vitest example); Code Examples throughout |
| `tsconfig.json` | config | — | none (greenfield) | Code Examples §Vite/TS/Vitest Config |
| `vitest.config.ts` | config | — | none (greenfield) | Code Examples §Vite/TS/Vitest Config |

## Pattern Assignments

Since no codebase analog exists, each assignment below quotes the exact RESEARCH.md excerpt to copy from, verbatim, with its section name so the planner can cite it directly in PLAN.md actions.

### `src/sim/intents/Intent.ts` + `src/sim/commands/CommandProcessor.ts` (model + service, event-driven)

**Reference:** RESEARCH.md Pattern 1 ("Intent → Command → Execution (Phase-1-concrete intent set)")

**Core pattern to copy:**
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
  }
}
```
**Rule to enforce (no analog to check against, so state explicitly):** no direct `state.realm.gold += x` mutation anywhere — not in `CommandProcessor`, not in the AI driver, not in HUD handlers. All mutation flows through this resolve→Execution seam.

---

### `src/sim/tick.ts` + `src/render/renderLoop.ts` (service + controller, event-driven fixed-step)

**Reference:** RESEARCH.md Pattern 2 ("Fixed-tick accumulator decoupled from PixiJS's render loop")

**Core pattern to copy:**
```typescript
// sim/tick.ts
const FIXED_STEP_MS = 200; // 5 ticks/sec
const MAX_STEPS_PER_FRAME = 5; // "doom spiral" guard

export function createTickDriver(state: GameState, intentQueue: IntentQueue) {
  let accumulatorMs = 0;
  return function onFrame(elapsedMS: number) {
    accumulatorMs += elapsedMS; // use Ticker.elapsedMS (unscaled), NOT deltaTime — Pitfall 3
    let steps = 0;
    while (accumulatorMs >= FIXED_STEP_MS && steps < MAX_STEPS_PER_FRAME) {
      advanceTick(state, intentQueue.flush());
      accumulatorMs -= FIXED_STEP_MS;
      steps++;
    }
    publishSnapshot(state);
  };
}

// render/renderLoop.ts — the ONLY place sim/tick.ts touches anything Pixi-flavored
const driveTick = createTickDriver(gameState, intentQueue);
app.ticker.add((ticker) => driveTick(ticker.elapsedMS));
```
**Error-handling/robustness note:** `MAX_STEPS_PER_FRAME` guard is the error-handling equivalent here (prevents a hitch-triggered death spiral) — there is no try/catch pattern to copy since this is a pure-sim accumulator, not I/O.

---

### `src/sim/systems/territorySystem.ts` (service, batch per-tick)

**Reference:** RESEARCH.md Pattern 5 ("Ownership as a computed field over influence sources") + Pitfall 1 + Pitfall 2

**Core pattern to copy:**
```typescript
// sim/state/components/InfluenceSource.ts
interface InfluenceSource { realmId: EntityId; tile: TileCoord; strength: number; radius: number }

// sim/systems/territorySystem.ts
function recomputeOwnership(state: GameState) {
  for (const tile of state.tiles) {
    const totals = new Map<EntityId, number>();
    for (const source of state.influenceSources) {
      const d = squareGridDistance(source.tile, tile.coord); // grid/squareGrid.ts, Chebyshev
      if (d <= source.radius) {
        totals.set(source.realmId, (totals.get(source.realmId) ?? 0) + source.strength);
      }
    }
    tile.owner = argmaxWithStableTiebreak(totals, tile.owner, state.realmCreationOrder);
  }
}
```
**Critical invariant (enforce, no analog exists so must be hand-verified):** `tile.owner` is written **only** here. Per Pitfall 2, verify with `grep -rn "\.owner\s*=" src/sim/` returning hits only in this file. A Vitest test should assert `tile.owner` changes only after this system runs, not immediately after `combatSystem`'s Execution.
**Flag for planner:** RESEARCH.md itself marks this pattern MEDIUM confidence and "the single most load-bearing synthesized decision" (Assumptions Log A2) — the planner should treat confirming this model as a plan-check item, not just an implementation detail.

---

### `src/sim/combat/resolveCombat.ts` + `src/sim/systems/combatSystem.ts` (utility + service)

**Reference:** RESEARCH.md Code Examples §CombatResolver Module (EXP-02, EXP-03)

**Core pattern to copy (full, already concrete in RESEARCH.md):**
```typescript
export interface CombatInput {
  attackerTroops: number;
  defenderTroops: number;
  sharedBorderLength: number;
  terrain: TerrainType;
}
export interface CombatOutcome { attackerWins: boolean; attackerLosses: number; defenderLosses: number }

const TERRAIN_MODIFIERS: Record<TerrainType, { attackSpeed: number; defenseBonus: number }> = {
  plains: { attackSpeed: 1.0, defenseBonus: 1.0 },
  forest: { attackSpeed: 0.85, defenseBonus: 1.15 },
  hills:  { attackSpeed: 0.75, defenseBonus: 1.3 },
};

export function resolveCombat(input: CombatInput): CombatOutcome {
  const mod = TERRAIN_MODIFIERS[input.terrain];
  const attackPower = input.attackerTroops * input.sharedBorderLength * mod.attackSpeed;
  const defensePower = input.defenderTroops * mod.defenseBonus;
  const attackerWins = attackPower > defensePower;
  return {
    attackerWins,
    attackerLosses: Math.round(defensePower * 0.3),
    defenderLosses: attackerWins ? input.defenderTroops : Math.round(attackPower * 0.3),
  };
}
```
**Design note to carry forward:** this is deliberately standalone/stateless/pure-data so a future tactical sub-map (Phase 6) can call the same function at finer granularity — do not let `combatSystem.ts` fold GameState access into `resolveCombat.ts` itself.

---

### `src/sim/economy/economyModule.ts` + `src/sim/systems/economySystem.ts` (service, batch per-tick)

**Reference:** RESEARCH.md Code Examples §Economy Module (ECON-01..04)

**Core pattern to copy (full):**
```typescript
export interface EconomyInputs {
  territoryTileCount: number;
  cityCount: number;
  connectedCityPairs: number; // Pitfall 4 — must be real BFS connectivity, not realm-id equality
  currentGold: number;
  currentPopulation: number;
}
export interface EconomyDelta { goldDelta: number; populationDelta: number; populationCap: number }

const GOLD_PER_TILE_PER_TICK = 0.5;
const TRADE_BONUS_PER_CONNECTED_PAIR = 0.3;
const BASE_POP_CAP_PER_TILE = 1;
const POP_CAP_BONUS_PER_CITY = 10;

export function tickEconomy(inputs: EconomyInputs): EconomyDelta {
  const goldDelta = inputs.territoryTileCount * GOLD_PER_TILE_PER_TICK
    + inputs.connectedCityPairs * TRADE_BONUS_PER_CONNECTED_PAIR;
  const populationCap = inputs.territoryTileCount * BASE_POP_CAP_PER_TILE
    + inputs.cityCount * POP_CAP_BONUS_PER_CITY;
  const populationDelta = inputs.currentPopulation < populationCap
    ? Math.min(1, populationCap - inputs.currentPopulation)
    : 0;
  return { goldDelta, populationDelta, populationCap };
}
```
**Pitfall to avoid (Pitfall 4):** `connectedCityPairs` must come from a real BFS/flood-fill over owned tiles (reuse `grid/squareGrid.ts`), never from "same realm id" equality — this silently breaks once territory becomes non-contiguous after a war.

---

### `src/sim/ai/aiTuning.ts` + `src/sim/ai/realmDriver.ts` (config + service, event-driven)

**Reference:** RESEARCH.md Code Examples §AI Driver (AI-01, AI-02) + Pitfall 5

**Core pattern to copy (full):**
```typescript
// sim/ai/aiTuning.ts
export const AI_TUNING = {
  declareWeightThreshold: 0.55,
  weights: { militaryAdvantage: 0.3, hostility: 0.3, expansionism: 0.25, ambition: 0.15 },
  attitude: {
    atWarPenalty: -500,
    sustainedPeacePerTurnBonus: 1,
    attackResetsToHostile: -500,
  },
};

// sim/ai/realmDriver.ts
export function decideAiIntents(realm: Realm, state: GameState, tuning = AI_TUNING): Intent[] {
  const intents: Intent[] = [];
  for (const target of candidateBorderTiles(state, realm.id)) {
    const militaryAdvantage = estimateMilitaryAdvantage(state, realm, target);
    const hostility = clamp01(-getAttitude(state, realm.id, target.ownerId) / 1000);
    const expansionism = estimateExpansionValue(state, realm, target);
    const ambition = realm.personality?.ambition ?? 0.5;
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

export function updateAttitude(current: number, event: "attacked" | "turnPassedPeaceful", tuning = AI_TUNING): number {
  if (event === "attacked") return tuning.attitude.attackResetsToHostile;
  return current + tuning.attitude.sustainedPeacePerTurnBonus;
}
```
**Critical property:** both functions emit plain `Intent` objects pushed into the **same `IntentQueue`** the human player's UI pushes into — AI and human must share one pipeline (no separate "AI mutation path"). Keep every magic number inside `aiTuning.ts` (Pitfall 5) so retuning during playtest is a one-file edit, not a hunt through `realmDriver.ts`.

---

### `src/render/layers/TileLayer.ts` + `src/render/layers/TokenLayer.ts` (component, streaming/per-frame sync)

**Reference:** RESEARCH.md Pattern 6 ("PixiJS 8 tile rendering with per-tile recolor"), Option A recommended

**Core pattern to copy (full):**
```typescript
import { Sprite, Texture, Container } from "pixi.js";

const whiteTexture = Texture.WHITE; // MEDIUM confidence — verify presence in installed 8.23.0 typings;
                                      // fallback: Graphics().rect(0,0,1,1).fill(0xffffff).getTexture()

function buildTileLayer(tiles: Tile[], tileSizePx: number): { container: Container; sprites: Map<TileCoord, Sprite> } {
  const container = new Container();
  const sprites = new Map<TileCoord, Sprite>();
  for (const tile of tiles) {
    const sprite = new Sprite(whiteTexture);
    sprite.width = sprite.height = tileSizePx;
    sprite.position.set(tile.coord.x * tileSizePx, tile.coord.y * tileSizePx);
    sprite.eventMode = "static"; // required for pointer events, see attackInput.ts pattern below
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
**TokenLayer specifics (D-10):** reuse the same Sprite+tint approach; `tint` = per-realm color from `data/realmColors.ts`, and token **size** scales with population/army strength (grows/shrinks visibly, per D-10) — same shape for player vs. AI tokens (no distinct border, per CONTEXT.md D-10's explicit "not selected" note).
**Anti-pattern to avoid:** do not store sim data (owner, population) on the `DisplayObject` itself — read from the published `GameState` snapshot every sync call (carried-over anti-pattern from ARCHITECTURE.md, binding per RESEARCH.md's Anti-Patterns section).

---

### `src/render/input/attackInput.ts` (controller, event-driven pointer handling)

**Reference:** RESEARCH.md Pattern 7 ("Hit-testing for the two attack modes")

**Core pattern to copy (full — both modes):**
```typescript
// Broad Attack (tap) — D-03
tileSprite.on("pointertap", () => {
  const pct = hud.getCommitSliderValue(); // D-04 — plain DOM <input type="range">
  intentQueue.push({ kind: "BroadAttack", realmId: playerRealmId, targetTile: tile.coord, commitPct: pct });
});

// Directed Offensive (drag) — D-03
let dragFrom: TileCoord | null = null;
borderTileSprite.on("pointerdown", (e) => { dragFrom = tile.coord; });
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
**Validation pattern:** note the pointer-handler itself does the `isAdjacent` pre-check before queueing — but `CommandProcessor.resolve()` re-validates adjacency authoritatively (defense-in-depth per ASVS V5, RESEARCH.md Security Domain). Never treat the UI-side check as sufficient on its own.
**Gotcha carried from RESEARCH.md State of the Art table:** use `eventMode = "static"` (v8 API), never the deprecated v7 `interactive = true`; use `globalpointermove` for drag-tracking outside the hovered tile, not plain `pointermove` (v8 behavior change from v7).

---

### `src/ui/hud.ts` (component, request-response DOM read/write)

**Reference:** RESEARCH.md Don't Hand-Roll table (commit slider) + Security Domain (XSS note)

**Core pattern to copy:**
```typescript
// Native range input, read directly at Intent-construction time — no reactive binding library
// <input type="range" min="0" max="100"> in index.html
export function getCommitSliderValue(): number {
  return Number((document.getElementById("commitSlider") as HTMLInputElement).value);
}
// Writing sim-derived values to DOM — use textContent, never innerHTML
goldLabel.textContent = String(realm.gold);
```
**Why no analog exists / no alternative needed:** CLAUDE.md explicitly bans state-management and UI frameworks at this HUD complexity (Redux/Zustand/MobX/Pinia/Recoil, React/Vue/Svelte/Solid) — plain DOM query + direct update is the locked approach, not a gap to fill with a library.

---

### `tests/importBoundary.test.ts` (test, transform/static-check)

**Reference:** RESEARCH.md §Import-Boundary Enforcement, Option A (full code already given — copy verbatim, it is already a complete file)

```typescript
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

---

### `tests/sim/*.test.ts` (test, request-response pure-function assertions)

**Reference:** RESEARCH.md Pitfall 2's described test shape (no literal code given, pattern description only)

**Pattern to build from (no analog, describe-don't-invent):** a Vitest test that runs a scripted attack scenario (seed a `GameState` with two adjacent realms, push a `BroadAttack` Intent, run one `advanceTick`) and asserts `tile.owner` only changes after `territorySystem.recomputeOwnership()` runs, not immediately inside `combatSystem`'s Execution step. Since `rng.ts` must be seeded (never `Math.random()`, per Don't Hand-Roll table), these tests should be fully deterministic and assert exact outcomes, not ranges.

---

### `tsconfig.json` / `vitest.config.ts` (config)

**Reference:** RESEARCH.md Code Examples §Vite/TS/Vitest Config (both given in full — copy verbatim)
```jsonc
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "skipLibCheck": true,
    "isolatedModules": true
  }
}
```
```typescript
import { defineConfig } from "vitest/config";
export default defineConfig({
  test: { environment: "node", include: ["tests/**/*.test.ts"] },
});
```

## Shared Patterns

### Intent-only mutation (SIM-02)
**Source:** RESEARCH.md Pattern 1, no codebase analog.
**Apply to:** `realmDriver.ts` (AI), `attackInput.ts`/`hud.ts` (human UI) — both are Intent *producers* only, never direct `GameState` mutators. `CommandProcessor.resolve()` is the single seam that turns a validated Intent into an Execution.

### `tile.owner` single-writer rule (GRID-02)
**Source:** RESEARCH.md Pattern 5 + Pitfall 2, no codebase analog.
**Apply to:** `territorySystem.ts` is the only file permitted to assign `tile.owner`. Enforce via the Pitfall-2-style grep/test; `combatSystem.ts` must only add/remove `InfluenceSource` entries.

### `elapsedMS` not `deltaTime` for the sim clock (SIM-01)
**Source:** RESEARCH.md Pattern 2 + Pitfall 3, no codebase analog.
**Apply to:** `tick.ts`'s accumulator exclusively — any future "fast-forward" feature must not silently change sim tick rate.

### sim/ → render/, sim/ → ui/ import ban (architecture boundary)
**Source:** RESEARCH.md §Import-Boundary Enforcement, no codebase analog.
**Apply to:** every file under `src/sim/**` — enforced by `tests/importBoundary.test.ts`.

### Seeded PRNG only (determinism)
**Source:** RESEARCH.md Don't Hand-Roll table, no codebase analog.
**Apply to:** any file needing randomness (`realmDriver.ts`'s AI decisions, any future combat-roll jitter) — route through `sim/rng.ts`'s seeded generator (mulberry32/xoshiro128**), never `Math.random()` directly.

### Config-surface tuning constants (AI-01/AI-02)
**Source:** RESEARCH.md Pitfall 5, no codebase analog.
**Apply to:** `aiTuning.ts` only — never inline magic numbers for AI weights/thresholds inside `realmDriver.ts` itself.

### textContent-not-innerHTML for sim-derived DOM writes
**Source:** RESEARCH.md Security Domain, no codebase analog.
**Apply to:** `ui/hud.ts` — any place a realm/gold/population value is written into the DOM.

## No Analog Found

Every single file in this phase's build list has no existing-codebase analog. Listed in full (not abbreviated) because this is the complete, expected state for a greenfield first phase:

| File | Role | Data Flow | Reason |
|------|------|-----------|--------|
| `src/sim/state/GameState.ts` | model | CRUD | No TS/JS code exists in this repo at all |
| `src/sim/state/EntityId.ts` | utility | transform | No TS/JS code exists in this repo at all |
| `src/sim/state/components/Realm.ts` | model | CRUD | No TS/JS code exists in this repo at all |
| `src/sim/state/components/Ruler.ts` | model | CRUD | No TS/JS code exists in this repo at all |
| `src/sim/state/components/InfluenceSource.ts` | model | CRUD | No TS/JS code exists in this repo at all |
| `src/sim/intents/Intent.ts` | model | event-driven | No TS/JS code exists in this repo at all |
| `src/sim/intents/schemas.ts` | utility | transform | No TS/JS code exists in this repo at all |
| `src/sim/commands/CommandProcessor.ts` | service | event-driven | No TS/JS code exists in this repo at all |
| `src/sim/systems/economySystem.ts` | service | batch | No TS/JS code exists in this repo at all |
| `src/sim/systems/territorySystem.ts` | service | batch | No TS/JS code exists in this repo at all |
| `src/sim/systems/combatSystem.ts` | service | event-driven | No TS/JS code exists in this repo at all |
| `src/sim/systems/endConditionSystem.ts` | service | batch | No TS/JS code exists in this repo at all |
| `src/sim/combat/resolveCombat.ts` | utility | transform | No TS/JS code exists in this repo at all |
| `src/sim/economy/economyModule.ts` | service | transform | No TS/JS code exists in this repo at all |
| `src/sim/ai/aiTuning.ts` | config | — | No TS/JS code exists in this repo at all |
| `src/sim/ai/realmDriver.ts` | service | event-driven | No TS/JS code exists in this repo at all |
| `src/sim/rng.ts` | utility | transform | No TS/JS code exists in this repo at all |
| `src/sim/events.ts` | utility | pub-sub | No TS/JS code exists in this repo at all |
| `src/sim/tick.ts` | service | event-driven | No TS/JS code exists in this repo at all |
| `src/grid/squareGrid.ts` | utility | transform | No TS/JS code exists in this repo at all |
| `src/render/layers/TileLayer.ts` | component | streaming | No TS/JS code exists in this repo at all |
| `src/render/layers/TokenLayer.ts` | component | streaming | No TS/JS code exists in this repo at all |
| `src/render/input/attackInput.ts` | controller | event-driven | No TS/JS code exists in this repo at all |
| `src/render/renderLoop.ts` | controller | event-driven | No TS/JS code exists in this repo at all |
| `src/ui/hud.ts` | component | request-response | No TS/JS code exists in this repo at all |
| `src/data/realmColors.ts` | config | — | No TS/JS code exists in this repo at all |
| `src/main.ts` | config | event-driven | No TS/JS code exists in this repo at all |
| `tests/importBoundary.test.ts` | test | transform | No TS/JS code exists in this repo at all |
| `tests/sim/*.test.ts` | test | request-response | No TS/JS code exists in this repo at all |
| `tsconfig.json` | config | — | No TS/JS code exists in this repo at all |
| `vitest.config.ts` | config | — | No TS/JS code exists in this repo at all |

**Also considered and excluded as a source:** `server-sim/` (Rust), `client-gdext/` and `client/` (Godot/GDScript) — the paused v1.0 codebase. Different language, different engine, different architecture explicitly superseded by CLAUDE.md's v2.0 override (no ECS/flecs, no QUIC lockstep, no R-Tree/Voronoi spatial index in v2.0). No patterns from these directories are usable or cited above.

## Metadata

**Analog search scope:** entire repository root (`C:\Users\felix\Documents\The Marches`), via `Glob("**/*.{ts,tsx,js,jsx,json}")` and direct `find`/`ls` checks for `package.json` and `.ts` files at shallow depth.
**Files scanned:** 0 relevant TS/JS source files found (2423 JSON matches were all Rust `target/` build fingerprints or one unrelated data file).
**Pattern extraction date:** 2026-11-29
**Fallback reference used for all 30 files:** `.planning/phases/01-grid-sandbox-core/01-RESEARCH.md` (Architecture Patterns 1-7, Code Examples, Pitfalls, Don't Hand-Roll, Security Domain sections) — all excerpts above are quoted directly from that document with their exact source section named, per the task's instruction not to invent analogs where none exist.

---
*Patterns for: Phase 1 - Grid Sandbox Core*
*Mapped: 2026-11-29*
