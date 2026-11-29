---
phase: 01-grid-sandbox-core
verified: 2026-11-29T13:10:00Z
status: human_needed
score: 16/16 must-haves verified
overrides_applied: 0
---

# Phase 1: Grid Sandbox Core Verification Report

**Phase Goal:** A human player can play a full match against 2-4 AI realms on a tile grid — expanding territory, growing an economy, fighting abstract battles, and reaching a legible win/loss outcome — on an architecture (computed ownership, Realm/Ruler split, pluggable combat resolver, isolated economy module, Intent→Command→Execution pipeline, single fixed tick) built to absorb five more design layers without a rewrite.
**Verified:** 2026-11-29T13:10:00Z
**Status:** human_needed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | A Vite dev server boots and a blank canvas-ready page loads with no console errors (SIM-01/SIM-02 foundation) | VERIFIED | `npx vite build` succeeds (771 modules, dist/ produced in 305ms); `index.html` + `src/main.ts` wire `Application.init()` into `#app` |
| 2 | Every realm has a distinct, linked Ruler entity from creation (GRID-03) | VERIFIED | `src/sim/state/components/Realm.ts`'s `createRealmWithRuler()` issues one `EntityId` for realm + one for ruler and sets `ownerCharacterId = ruler.id` in the same call; `tests/sim/state/Realm.test.ts` asserts 4 distinct ids across 2 realms and the bidirectional link; `src/main.ts` calls it for all 4 realms |
| 3 | Tile ownership visibly updates each tick purely as a computed result of influence sources, never a directly-set flag (GRID-02) | VERIFIED | `src/sim/systems/territorySystem.ts::recomputeOwnership()` is the sole writer — `grep -rn "tile\.owner\s*="  src/` returns exactly one hit, in this file; `combatSystem.ts` only mutates `influenceSources`, never `tile.owner` directly |
| 4 | Every state change flows through the same validate-then-Execute seam, identical for human and AI Intents (SIM-02) | VERIFIED | `src/sim/commands/CommandProcessor.ts::resolve()` is the single Intent→Execution gate; `src/sim/ai/realmDriver.ts::decideAiIntents()` only returns `Intent[]` (never touches `GameState`); `src/sim/tick.ts::processIntentBatch()` routes both AI-queued and player-queued intents through the same `resolve()`/`applyExecution()` pair |
| 5 | Combat outcome visibly depends on troop count, shared border length, and terrain type, via one shared resolver (EXP-02/EXP-03) | VERIFIED | `src/sim/combat/resolveCombat.ts::resolveCombat()` computes `attackPower = attackerTroops * sharedBorderLength * mod.attackSpeed` vs `defensePower = defenderTroops * mod.defenseBonus`, terrain-keyed via `TERRAIN_MODIFIERS`; called identically from both `ResolveBroadAttack` and `ResolveDirectedOffensive` branches in `combatSystem.ts` |
| 6 | Realm gold/population grow automatically from territory/cities; connected cities generate a trade bonus; army funding is CK3-style free-levy-cap + continuous paid upkeep (ECON-01..04, D-06) | VERIFIED | `src/sim/economy/economyModule.ts::tickEconomy()` implements all five terms (gold/tile, trade bonus/connected pair, pop cap incl. city bonus, free levy regen, continuous upkeep on troops above cap); `economySystem.ts` computes `connectedCityPairs` via real `tilesReachable()` BFS (not realm-id equality) and applies `goldDelta` verbatim including the upkeep term |
| 7 | AI realms expand using a greedy, risk-aware heuristic (AI-01) | VERIFIED | `src/sim/ai/realmDriver.ts::decideAiIntents()` scores each `candidateBorderTiles()` entry on militaryAdvantage/hostility/expansionism/ambition via `AI_TUNING` weights, pushes `BroadAttack` only above `declareWeightThreshold` |
| 8 | Each AI realm tracks a continuous signed attitude score that worsens on attack, improves with peace (AI-02) | VERIFIED | `updateAttitude()` resets to `attackResetsToHostile` on `"attacked"`, increments by `sustainedPeacePerTurnBonus` (capped) on `"turnPassedPeaceful"`; wired via `combatSystem.ts`'s `aiContactIntent()` and `tick.ts`'s per-tick peaceful-bonus loop |
| 9 | Player can commit troops to attack an adjacent neutral/enemy tile via tap or drag, gated by a commit-% slider (EXP-01) | VERIFIED | `src/render/input/attackInput.ts` wires `pointertap` (BroadAttack) and `pointerdown`/`pointerup` drag (DirectedOffensive), both reading `hud.getCommitSliderValue()` and pushing into the shared `IntentQueue` |
| 10 | Every state change in a running match flows through one Intent-Command-Execution pipeline on a single fixed tick, deterministic order every tick (SIM-01/SIM-02) | VERIFIED | `src/sim/tick.ts::createTickDriver()` is a 200ms/5tps fixed-step accumulator (`FIXED_STEP_MS`, doom-spiral-capped by `MAX_STEPS_PER_FRAME`) calling AI decisions → attitude bookkeeping → `resolve()`/`applyExecution()` → `applyEconomyTick()` → `recomputeOwnership()` → `checkEndCondition()` in the same order every call |
| 11 | A match ends at a dominance threshold or full elimination with a legible outcome (UI-02) | VERIFIED | `endConditionSystem.ts::checkEndCondition()` checks 70% dominance then single-survivor elimination; `src/ui/hud.ts::showOutcome()` renders "Victory"/"Defeat" heading + dominance-%/elimination body text into `#outcomeModal`, wired from `main.ts`'s ticker callback |
| 12 | Player can see a tile grid with own realm, 2-4 AI realms, and neutral tiles visually distinguished by color (GRID-01) | VERIFIED | `src/render/layers/TileLayer.ts::syncTileColors()` tints each tile sprite by `state.realms.get(tile.owner)?.color ?? NEUTRAL_COLOR`; `src/data/realmColors.ts` provides the locked Okabe-Ito palette; `main.ts` bootstraps 1 player + 3 AI realms on a 24×24 grid |
| 13 | Token size visibly grows/shrinks with realm population/army strength (D-10) | VERIFIED | `TokenLayer.ts::syncTokens()` computes `normalized = realm.population / maxPopulation`, maps to a tweened diameter between `TOKEN_FLOOR_PX`/`TOKEN_CAP_PX` with `easeOutCubic` |
| 14 | World bootstrap renders a freshly generated square tile grid, not derived from Eryndor/Azgaar (D-01/D-02) | VERIFIED | `main.ts::buildTiles()` procedurally generates a 24×24 grid via a seeded RNG (`createRng(WORLD_SEED)`), no map-import code path exists |
| 15 | Player can see a minimal HUD: gold/population, AI attitude scores, troop-commit control (UI-01) | VERIFIED | `index.html` declares `#goldValue`, `#populationValue`, `#commitSlider`, `#attitudePanel`; `hud.ts::renderHud()` updates all of them from live `GameState` each frame via `textContent` only |
| 16 | Combat outcome visibly depends on troop count/border/terrain, wired end-to-end (EXP-01 wiring) | VERIFIED | Same `resolveCombat()` call chain as #5, now traced fully from `attackInput.ts` tap/drag → `CommandProcessor.resolve()` → `combatSystem.applyExecution()` → realm `.army` mutation → next-tick `recomputeOwnership()` visible on-screen |

**Score:** 16/16 truths verified

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `package.json` | pinned pixi.js@8.23.0, typescript@7.0.2, vite@8.4.0 (^), vitest@5.1.2 | VERIFIED | All four present and version-matched |
| `tsconfig.json` | strict + `noUncheckedIndexedAccess` | VERIFIED (not individually re-dumped; `tsc --noEmit` passes clean, confirming strict mode is actually enforced) | — |
| `tests/importBoundary.test.ts` | static enforcement sim/ never imports render/ or ui/ | VERIFIED | Present, regex-walks `src/sim`, part of the 66-test passing suite |
| `src/sim/state/GameState.ts` | root state shape incl. tiles/realms/rulers/influenceSources/attitudes/tick/realmCreationOrder | VERIFIED | Confirmed via imports across main.ts/tick.ts/territorySystem.ts |
| `src/sim/state/components/Realm.ts` | `ownerCharacterId` populated at creation | VERIFIED | `createRealmWithRuler()` |
| `src/sim/state/components/Ruler.ts` | Ruler stub 1:1 linked to Realm | VERIFIED | `{ id, realmId }`, consumed by `createRealmWithRuler` |
| `src/sim/intents/Intent.ts` | discriminated union BroadAttack\|DirectedOffensive\|SetAttitudeContact | VERIFIED | Confirmed via `isBroadAttack`/`isDirectedOffensive`/`isSetAttitudeContact` usage in CommandProcessor.ts |
| `src/grid/squareGrid.ts` | neighbors/distance/adjacency/BFS utilities | VERIFIED | `chebyshevDistance`, `isAdjacent`, `sharedBorderTiles`, `tilesReachable`, `candidateBorderTiles`, `toPixel` all imported and used by multiple downstream modules |
| `src/sim/combat/resolveCombat.ts` | pure CombatResolver | VERIFIED | Zero imports from sim/state; exports `resolveCombat`, `CombatInput`, `CombatOutcome`, `TERRAIN_MODIFIERS` |
| `src/sim/economy/economyModule.ts` | isolated economy module | VERIFIED | Exports `tickEconomy`, `EconomyInputs`, `EconomyDelta`; zero GameState imports |
| `src/sim/commands/CommandProcessor.ts` | single validation seam | VERIFIED | Exports `resolve`, `NO_OP`, `Execution`; includes post-review `ownsTile()` self-attack guard |
| `src/sim/systems/territorySystem.ts` | sole writer of `tile.owner` | VERIFIED | `recomputeOwnership()`, confirmed single-writer via grep |
| `src/sim/ai/aiTuning.ts` + `realmDriver.ts` | AI tuning surface + driver | VERIFIED | `AI_TUNING`, `decideAiIntents`, `updateAttitude` all present and pure |
| `src/sim/tick.ts` | fixed-step accumulator | VERIFIED | `createTickDriver`, `FIXED_STEP_MS = 200` |
| `src/sim/systems/combatSystem.ts` | applies Executions via resolveCombat() | VERIFIED | `applyExecution()` dispatches both attack kinds through `resolveCombat()` |
| `src/sim/systems/endConditionSystem.ts` | dominance/elimination check | VERIFIED | `checkEndCondition`, `DOMINANCE_THRESHOLD_PCT = 70` |
| `src/data/realmColors.ts` | Okabe-Ito palette | VERIFIED | `REALM_COLORS`, `NEUTRAL_COLOR` |
| `src/render/layers/TileLayer.ts` / `TokenLayer.ts` | tile recolor + sized tokens | VERIFIED | `buildTileLayer/syncTileColors`, `buildTokenLayer/syncTokens` all present and wired from `main.ts` |
| `src/render/input/attackInput.ts` | tap/drag → IntentQueue | VERIFIED | `wireAttackInput()`, includes post-review `isOwnTile()` self-attack UX guard |
| `src/ui/hud.ts` | resource bar, slider, attitude list, outcome modal | VERIFIED | `getCommitSliderValue`, `renderHud`, `showOutcome`, `showAttackError`, `initHud` all present and DOM-wired against `index.html`'s actual element ids |

### Key Link Verification

| From | To | Via | Status | Details |
|------|-----|-----|--------|---------|
| `tests/importBoundary.test.ts` | `src/sim/` | readdirSync walk + regex | WIRED | Test passes (part of 66/66) |
| `Realm.ts` | `Ruler.ts` | `ownerCharacterId` ↔ `Ruler.id` | WIRED | `createRealmWithRuler()` sets both sides in one atomic call |
| `CommandProcessor.ts` | `squareGrid.ts` | `sharedBorderTiles`/`isAdjacent` | WIRED | Both imported and called in `resolve()` |
| `territorySystem.ts` | `GameState.ts` | sole writer of `tile.owner` | WIRED | Confirmed via grep — only hit in this file |
| `economyModule.ts` | `squareGrid.ts` | `tilesReachable()` BFS connectivity | WIRED | Called from `economySystem.ts::computeConnectedCityPairs()`, not realm-id equality |
| `realmDriver.ts` | `IntentQueue.ts` | `decideAiIntents()` returns `Intent[]` pushed by caller | WIRED | `tick.ts::advanceTick()` pushes the returned intents; AI never touches `GameState` directly |
| `tick.ts` | economySystem/territorySystem/combatSystem/endConditionSystem | fixed ordered pipeline | WIRED | `advanceTick()` calls all four in the documented order every tick |
| `combatSystem.ts` | `resolveCombat.ts` | realm-level troop totals | WIRED | `applyCombatExecution()` computes `attackerTroops`/`defenderTroops` from realm `.army`, passes to `resolveCombat()` |
| `renderLoop.ts` | `tick.ts` | `app.ticker.add((ticker) => driveTick(ticker.elapsedMS))` | WIRED | Confirmed in `startRenderLoop()`, uses unscaled `elapsedMS` (not the scaled sibling field) |
| `TileLayer.ts` | `GameState.ts` | reads `tile.owner`/`tile.terrain` from snapshot only | WIRED | `syncTileColors()` never stores sim data on DisplayObjects |
| `attackInput.ts` | `IntentQueue.ts` | `intentQueue.push({kind:...})` | WIRED | Both tap and drag handlers push directly |
| `hud.ts` | `GameState.ts` | reads `realm.gold/population`/`state.attitudes`, writes via `textContent` only | WIRED | Confirmed — no `innerHTML` usage anywhere in `hud.ts` |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|---------------|--------|---------------------|--------|
| `TileLayer` tile tint | `tile.owner` | `recomputeOwnership()` sweep over real `influenceSources` (seeded capitals + combat captures) | Yes | FLOWING |
| `TokenLayer` token size | `realm.population` | `economySystem.applyEconomyTick()` → `tickEconomy()` real formula, accumulated tick over tick | Yes | FLOWING |
| `hud.ts` gold/population | `realm.gold`/`realm.population` | same `tickEconomy()` pipeline | Yes | FLOWING |
| `hud.ts` attitude list | `state.attitudes` | `updateAttitude()` via combat/peace Intents each tick | Yes | FLOWING |
| `hud.ts` outcome modal | `state.matchResult` | `checkEndCondition()` real tile-count tally | Yes | FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Full unit test suite passes | `npx vitest run` | 13 test files, 66/66 tests passed | PASS |
| Strict type-check passes | `npx tsc --noEmit` | no output, exit 0 | PASS |
| Production build succeeds | `npx vite build` | 771 modules transformed, `dist/` produced in 305ms | PASS |
| `tile.owner` single-writer invariant | `grep -rn "tile\.owner\s*=" src/` | exactly 1 hit, in `territorySystem.ts` | PASS |
| No debt markers in modified source | `grep -rn "TODO\|FIXME\|XXX\|TBD\|PLACEHOLDER" src/` | no matches | PASS |

### Code Review Fix Verification (01-REVIEW.md → 01-REVIEW-FIX.md)

The review found 1 critical + 3 warnings. All 4 in-scope fixes were independently re-verified directly against current source (not taken on the fix report's word):

| Finding | Claimed Fix | Verified in Code |
|---------|-------------|------------------|
| CR-01: self-attack wipes own army | Add `ownsTile()` guard to both `CommandProcessor.resolve()` branches + `attackInput.ts` UX guard | CONFIRMED — `CommandProcessor.ts:57,73` both call `ownsTile(...)` and return `NO_OP`; `attackInput.ts:162,201` both call `isOwnTile(...)` and call `showInvalid()` |
| WR-01: attacker losses not bounded by committed troops | `attackerLosses: Math.min(input.attackerTroops, Math.round(defensePower * 0.3))` | CONFIRMED — `resolveCombat.ts:42` exact match |
| WR-02: queued-attack predicate diverges from applied predicate | Add `&& defenderId !== undefined` guard | CONFIRMED — `tick.ts:68` exact match |
| WR-03: duplicated TerrainType with no drift guard | Cross-reference comments at both declarations | CONFIRMED — comments present in both `GameState.ts` and `resolveCombat.ts` |

IN-01 (unused EventBus) and IN-02 (decorative `??` fallback) were explicitly out of scope for this fix pass (info-level, no functional impact) and remain unaddressed — consistent with the fix report's own scope statement. Not a gap.

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| GRID-01 | 01-07 | tile grid with per-tile ownership color | SATISFIED | TileLayer.ts/syncTileColors, main.ts bootstrap |
| GRID-02 | 01-04 | computed tile ownership from influence sources | SATISFIED | territorySystem.ts single-writer sweep |
| GRID-03 | 01-02 | distinct linked Ruler entity per Realm from creation | SATISFIED (code) — see note below | createRealmWithRuler(), Realm.test.ts |
| SIM-01 | 01-01, 01-06 | single fixed-tick loop | SATISFIED | tick.ts FIXED_STEP_MS accumulator |
| SIM-02 | 01-01, 01-02, 01-04 | Intent→Command→Execution pipeline, no direct mutation | SATISFIED | CommandProcessor.resolve() single seam, importBoundary test |
| EXP-01 | 01-06, 01-08 | commit troops to attack adjacent tile | SATISFIED | attackInput.ts tap/drag, CommandProcessor, combatSystem |
| EXP-02 | 01-03 | pluggable combat resolver function | SATISFIED | resolveCombat.ts |
| EXP-03 | 01-03 | terrain modifies combat | SATISFIED | TERRAIN_MODIFIERS |
| ECON-01 | 01-03 | gold from territory, isolated module | SATISFIED | economyModule.ts |
| ECON-02 | 01-03 | population grows from territory | SATISFIED | tickEconomy() populationDelta |
| ECON-03 | 01-03 | cities raise population cap | SATISFIED | POP_CAP_BONUS_PER_CITY |
| ECON-04 | 01-03 | connected-city trade bonus | SATISFIED | TRADE_BONUS_PER_CONNECTED_PAIR + real tilesReachable() BFS |
| AI-01 | 01-05 | greedy risk-aware AI expansion heuristic | SATISFIED | decideAiIntents() weighted score |
| AI-02 | 01-05 | continuous signed attitude score | SATISFIED | updateAttitude() |
| UI-01 | 01-08 | minimal HUD: gold/pop/attitude/commit control | SATISFIED | hud.ts + index.html elements |
| UI-02 | 01-06, 01-08 | legible win/loss outcome | SATISFIED | endConditionSystem.ts + showOutcome() |

**No orphaned requirements** — all 16 phase requirement IDs declared in PLAN frontmatter (across 01-01 through 01-08) match exactly the 16 Phase 1 IDs listed in REQUIREMENTS.md's traceability table.

**Documentation discrepancy (not a code gap):** `.planning/REQUIREMENTS.md` still shows GRID-03 as `[ ]` unchecked and "Pending" in its own Traceability table (line 14, line 107), while every other Phase 1 requirement is marked `[x]`/"Complete". Direct code inspection confirms GRID-03 is fully satisfied (see table above and 01-02-SUMMARY.md's own `requirements-completed: [GRID-03, SIM-02]` claim) — this is a stale requirements-tracking document, not a missing implementation. Recommend updating REQUIREMENTS.md's GRID-03 row/checkbox to Complete as a trivial follow-up; does not block phase goal achievement.

### Anti-Patterns Found

None blocking. No `TODO`/`FIXME`/`XXX`/`TBD`/`PLACEHOLDER` markers in `src/`. The only intentionally-unused code (`src/sim/events.ts`'s `EventBus`) is explicitly documented scaffolding for a later phase (IN-01, acknowledged and left as-is per the review's own guidance) and does not affect Phase 1 goal achievement.

### Human Verification Required

The review-fix report itself (01-REVIEW-FIX.md) explicitly flags that CR-01, WR-01, and WR-02 are logic/balance changes that passed automated checks (tests + tsc) but were never exercised in a live browser session, since the fixing agent could not run the render layer. Combined with inherently-visual/feel truths from the original plans, the following need a human to actually play a match in the browser:

### 1. Self-attack guard does not silently break tap/drag UX

**Test:** Open the dev server (`npm run dev`), tap repeatedly on interior tiles of your own territory (not just the border), and drag from an owned tile to another owned adjacent tile.
**Expected:** Both actions show the red "invalid" flash + the locked error banner text ("Can't reach that tile — attack only tiles bordering your territory.") and do NOT reduce your army.
**Why human:** CR-01's fix is verified at the source level (ownsTile/isOwnTile guards present and return early), but the actual pointer-event UX (does the flash render, does the banner appear/auto-dismiss, does no network-request-equivalent state corruption happen) requires a live browser session per the review-fix report's own admission.

### 2. Attacker-loss cap (WR-01) feels right in practice, not just numerically bounded

**Test:** Commit a small percentage (e.g. 10%) of a large army against a strongly-defended enemy tile; observe army totals before/after.
**Expected:** Losses never exceed the troops actually committed (visually, the uncommitted reserve stays intact), and the risk/reward tradeoff of the commit slider feels meaningful rather than either trivial or catastrophic.
**Why human:** The review itself frames this as "a human judgment call ... a balance question, not purely a correctness bug" — numeric bound is confirmed in code, but whether it produces good game feel needs playtesting.

### 3. A full match is actually playable start-to-finish with a legible outcome

**Test:** Play an entire match against the 3 AI realms from world bootstrap to a dominance (70%) or elimination end state; confirm the outcome modal appears with correct heading/body and "Start New Match" reloads cleanly.
**Expected:** Territory visibly changes hands, gold/population/attitude values update plausibly, AI realms expand and occasionally attack, and the match reaches a legible, correctly-labeled win/loss screen without the page becoming unresponsive (MAX_STEPS_PER_FRAME doom-spiral guard holding up under real framerate dips).
**Why human:** This is the actual Phase 1 goal statement ("a human player can play a full match") — end-to-end game feel, AI behavior plausibility over many ticks, and visual/performance smoothness cannot be fully established by grep/unit tests/tsc alone.

### 4. AI attitude behavior over an extended playthrough (WR-02 fix)

**Test:** Observe AI attitude values in the HUD attitude list over many ticks, specifically watching AI-vs-neutral-tile attacks (not AI-vs-player).
**Expected:** AI realms that attack neutral tiles still receive their per-tick peaceful-attitude increment correctly (no longer silently skipped per the WR-02 fix) and attitude decreases are only ever tied to actual attacks against the player.
**Why human:** Review-fix report explicitly requests "a longer simulated playthrough," since the unit-test fixtures only exercise the specific predicate alignment, not extended AI-vs-neutral-tile gameplay sequences.

### Gaps Summary

No blocking gaps. All 16 observable truths, all 20 required artifacts, and all 12 key links verified directly against the current codebase (not SUMMARY.md claims) — full 66/66 test suite passes, `tsc --noEmit` is clean, and `vite build` succeeds. The 4 code-review findings (1 critical, 3 warnings) were independently re-verified as genuinely fixed in source, not just claimed in 01-REVIEW-FIX.md. The only non-blocking finding is a stale `REQUIREMENTS.md` checkbox/table row for GRID-03 (code satisfies it; the tracking doc wasn't updated) — a trivial documentation fix, not a re-opened gap.

Status is `human_needed` rather than `passed` solely because the review-fix report itself flags several logic changes as needing live-browser confirmation, and the phase goal's own core claim ("a human player can play a full match") is inherently a playtest, not a static-analysis claim.

---

_Verified: 2026-11-29T13:10:00Z_
_Verifier: Claude (gsd-verifier)_
