---
phase: 01-grid-sandbox-core
plan: 03
subsystem: sim-core
tags: [typescript, vitest, combat-resolver, economy, ck3-army-funding, tdd]

# Dependency graph
requires:
  - phase: 01-grid-sandbox-core (plan 02)
    provides: TerrainType union (GameState.ts), tilesReachable() (squareGrid.ts) — read-only references, not imported into either new module
provides:
  - "resolveCombat.ts: pure CombatResolver — troops x shared-border-length x terrain modifier, exports resolveCombat/CombatInput/CombatOutcome/TERRAIN_MODIFIERS"
  - "economyModule.ts: isolated economy module — gold/population/army deltas per tick, exports tickEconomy/EconomyInputs/EconomyDelta + 8 named tuning constants"
affects: ["01-04", "01-05", "01-06", "01-07", "01-08"]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Both new sim/ modules take only plain data in, return only plain data out — zero imports from sim/state, verified by acceptance-criteria grep (no 'GameState' substring anywhere in either file)"
    - "TerrainType redeclared locally in resolveCombat.ts (structurally identical literal union to GameState.ts's own) instead of importing it, to keep the module genuinely standalone per EXP-02's 'reusable by a future tactical sub-map' requirement"
    - "Named-constants-as-single-tuning-surface pattern: all 8 economy constants and both terrain-modifier table entries are exported, not inlined magic numbers — matches 01-RESEARCH.md Pitfall 5's guidance applied one plan early"
    - "D-06's CK3-style army funding split into three independent per-tick steps inside tickEconomy(): free levy regen (steps while below cap, zero cost), one-time paid-raise cost (only attempted right at/above cap), and continuous upkeep (applied every tick to troops already held above cap, regardless of whether the raise step fires) — the three are computed independently so upkeep never gets silently skipped when a raise is blocked"

key-files:
  created:
    - src/sim/combat/resolveCombat.ts
    - tests/sim/resolveCombat.test.ts
    - src/sim/economy/economyModule.ts
    - tests/sim/economyModule.test.ts
  modified: []

key-decisions:
  - "Resolved a direct conflict between the plan's <interfaces> section (which suggests importing TerrainType from GameState.ts) and its own acceptance criteria (grep for 'import.*GameState' must return zero matches) by redeclaring TerrainType locally in resolveCombat.ts as a structurally-identical string-literal union, rather than importing it. The <action> text's explicit 'Do not import GameState or any sim/state module here' and the fact TerrainType isn't in the plan's required-exports list for this file both support standalone-zero-dependency as the intended outcome over the <interfaces> section's import suggestion."

patterns-established:
  - "Pure rule-module pattern (established by this plan, to be reused by future isolated modules): plain input interface in, plain delta/outcome interface out, all tunable magic numbers exported as named constants, zero imports from sim/state — makes a module provably swappable (Phase 4's logistics swap, Phase 6's tactical sub-map reuse) without touching call sites"

requirements-completed: [EXP-02, EXP-03, ECON-01, ECON-02, ECON-03, ECON-04]

# Metrics
duration: ~15min active work
completed: 2026-11-29
---

# Phase 1 Plan 3: Combat Resolver & Economy Module Summary

**Two pure, stateless rule modules — `resolveCombat()` (troop count x shared-border-length x terrain modifier) and `tickEconomy()` (territory/trade gold income, population cap/growth, and D-06's CK3-style free-levy-plus-continuous-upkeep army funding) — both fully unit-tested with exact-value assertions and verified free of any GameState coupling.**

## Performance

- **Duration:** ~15 min active execution (2 tasks, both TDD RED/GREEN pairs)
- **Started:** 2026-11-29 (session start)
- **Completed:** 2026-11-29T01:57Z
- **Tasks:** 2/2
- **Files modified:** 4 new files (2 source, 2 test)

## Accomplishments

- `resolveCombat()` implements the exact EXP-02/EXP-03 formula — `attackPower = attackerTroops * sharedBorderLength * terrainMod.attackSpeed`, `defensePower = defenderTroops * terrainMod.defenseBonus`, strict `>` comparison (ties favor defender) — verified against all 4 documented scenarios (plains attacker-win, forest defender-win, hills exact-tie, neutral-tile zero-defender) as exact-value Vitest assertions
- `tickEconomy()` implements ECON-01..04's gold/population/city-bonus formulas plus D-06's full CK3-style army funding: free levy regen up to a territory-based cap (zero gold cost), a one-time paid-raise cost when growing beyond the cap, and — the specific revision this plan closes — continuous per-tick upkeep gold drain for every paid troop already held above the cap, independent of whether a new raise is attempted, succeeds, or is blocked that same tick
- Both modules are verified standalone: `grep -n "import.*GameState"` returns zero matches in either file, confirmed by running the grep directly against the written source (not just trusting the acceptance criteria description)
- Full project test suite (27 tests across 6 files) passes with no regressions after both modules landed

## Task Commits

Each task was committed atomically (TDD RED then GREEN):

1. **Task 1: CombatResolver with terrain modifiers (EXP-02, EXP-03)** - `0f263de` (test, RED) → `6f1211a` (feat, GREEN)
2. **Task 2: Economy module — gold, population, city bonus, army funding (ECON-01..04, D-06)** - `49615c8` (test, RED) → `c823afa` (feat, GREEN)

## Files Created/Modified

- `src/sim/combat/resolveCombat.ts` - `resolveCombat()`, `CombatInput`, `CombatOutcome`, `TERRAIN_MODIFIERS` (plains/forest/hills exact values); locally-declared `TerrainType` to stay import-free of `sim/state`
- `tests/sim/resolveCombat.test.ts` - 4 exact-value behavior cases (plains win, forest loss, hills exact tie, neutral tile)
- `src/sim/economy/economyModule.ts` - `tickEconomy()`, `EconomyInputs`, `EconomyDelta`, and 8 exported tuning constants (`GOLD_PER_TILE_PER_TICK`, `TRADE_BONUS_PER_CONNECTED_PAIR`, `BASE_POP_CAP_PER_TILE`, `POP_CAP_BONUS_PER_CITY`, `LEVY_PER_TILE`, `FREE_LEVY_REGEN_PER_TICK`, `PAID_TROOP_RAISE_COST_GOLD`, `PAID_TROOP_UPKEEP_GOLD_PER_TICK`)
- `tests/sim/economyModule.test.ts` - 8 exact-value behavior cases covering gold/population/city-bonus plus all 5 army-funding scenarios (free regen, affordable paid growth, blocked paid growth, upkeep-only drain, upkeep exceeding income)

## Decisions Made

- **Redeclared `TerrainType` locally in `resolveCombat.ts` instead of importing it from `GameState.ts`.** The plan's `<interfaces>` section lists `TerrainType` as available via "read-only import" from `GameState.ts`, but the plan's own acceptance criteria requires `grep -n "import.*GameState" src/sim/combat/resolveCombat.ts` to return no matches — any import statement referencing the literal filename `GameState` (even a type-only import of just `TerrainType`) trips that grep regardless of what's being imported. The `<action>` text itself is explicit: "Do not import GameState or any sim/state module here... kept standalone so Phase 6's tactical sub-map can call it at finer granularity without pulling in map-wide state." The plan's required-exports list for this file (`resolveCombat`, `CombatInput`, `CombatOutcome`, `TERRAIN_MODIFIERS`) also does not include `TerrainType`, meaning nothing external strictly needs this file's `TerrainType` to be type-identical (not just structurally identical) to `GameState.ts`'s. Resolution: declared `type TerrainType = "plains" | "forest" | "hills"` locally — a string-literal union structurally identical to `GameState.ts`'s own, so any `Tile.terrain` value type-checks against `CombatInput.terrain` with zero friction, while the module has zero runtime or compile-time dependency on `sim/state`. This is the more conservative reading when the plan's own instructions conflict with its own verification gate — same category of resolution 01-02's SUMMARY documented for its own grep-vs-prose conflict.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug/plan-internal conflict] Resolved `<interfaces>` section vs. acceptance-criteria conflict over `TerrainType`'s origin**
- **Found during:** Task 1 (CombatResolver)
- **Issue:** The plan's `<interfaces>` section suggested importing `TerrainType` from `src/sim/state/GameState.ts`, but the plan's acceptance criteria requires zero matches for `grep -n "import.*GameState"` in the same file — these two instructions are mutually exclusive for any import statement that names the `GameState` module, including a type-only import of an unrelated type it happens to also export.
- **Fix:** Declared a local, structurally-identical `TerrainType` literal union in `resolveCombat.ts` instead of importing it. No behavior change — `Tile.terrain` values from `GameState.ts` still type-check against `CombatInput.terrain` since TypeScript's string-literal unions are compared structurally.
- **Files modified:** `src/sim/combat/resolveCombat.ts`
- **Verification:** `grep -n "import.*GameState" src/sim/combat/resolveCombat.ts` returns no matches (confirmed, exit code 1); `npx tsc --noEmit` exits 0; all 4 behavior tests pass.
- **Committed in:** `6f1211a` (Task 1 GREEN commit)

---

**Total deviations:** 1 auto-fixed (plan-internal instruction conflict, resolved in favor of the more specific/operational acceptance criteria and the explicit action-text constraint).
**Impact on plan:** No scope creep. Both modules match every other instruction in the plan exactly (formulas, constant names/values, exported symbols, file paths).

## Issues Encountered

None beyond the documented deviation above. `node_modules` was already present from the prior plan's setup; no environment issues this plan.

## Known Stubs

None. Both modules are complete, fully-typed implementations with no placeholder logic — `resolveCombat()` and `tickEconomy()` compute real values from their inputs with no hardcoded/mocked return paths. (The *systems* that call these modules with real `GameState`-derived inputs — `combatSystem.ts`, `economySystem.ts` — are out of scope for this plan and land in 01-06 per the roadmap; this plan's objective was explicitly the two pure rule-modules only.)

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- `src/sim/combat/resolveCombat.ts` and `src/sim/economy/economyModule.ts` are ready for `combatSystem.ts` and `economySystem.ts` (01-06) to import directly — no shape renegotiation expected; both export exactly the symbols their respective plan sections named.
- Flag for 01-06's planner/executor: `economyModule.ts`'s `EconomyInputs.connectedCityPairs` is documented (in both the plan and this module's own doc comment) as a value the caller must compute via `tilesReachable()` BFS over owned+city tiles — not via realm-id equality (01-RESEARCH.md Pitfall 4). This module does not and cannot enforce that at its own boundary; it's a correctness obligation on whichever system calls `tickEconomy()`.
- Flag carried forward: neither module reads or writes `GameState` directly (verified via grep + manual review), so the Phase 4 logistics swap (which replaces `economyModule.ts` wholesale per STATE.md) remains a clean one-file replacement with no call-site changes needed elsewhere, as intended.

## Self-Check: PASSED

All created files confirmed present on disk; both commit hash pairs confirmed present in `git log` (`0f263de`, `6f1211a`, `49615c8`, `c823afa`).

---
*Phase: 01-grid-sandbox-core*
*Completed: 2026-11-29*
