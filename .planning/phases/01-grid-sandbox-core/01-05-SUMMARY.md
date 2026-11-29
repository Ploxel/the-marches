---
phase: 01-grid-sandbox-core
plan: 05
subsystem: ai
tags: [typescript, vitest, ai-heuristic, weighted-sum, attitude-scalar, tdd]

# Dependency graph
requires:
  - phase: 01-grid-sandbox-core (plan 02)
    provides: GameState/Realm/Ruler shapes, grid/squareGrid.ts's candidateBorderTiles(), Intent union, IntentQueue
provides:
  - "aiTuning.ts: AI_TUNING single tuning surface (declareWeightThreshold, weights, attitude constants, attitudeMin/attitudeMax)"
  - "realmDriver.ts: decideAiIntents(realm, state, tuning?) — weighted-sum-vs-threshold expansion heuristic, returns BroadAttack Intent[] only"
  - "realmDriver.ts: updateAttitude(current, event, tuning?) — pure signed-scalar update, reset-to-hostile on attack / capped linear accrual on peace"
affects: ["01-06"]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "AI driver is an Intent producer only — same trust boundary as the human UI; never mutates GameState directly, only returns Intent[] for the shared IntentQueue"
    - "Every AI magic number lives in aiTuning.ts (AI_TUNING), never inlined in realmDriver.ts — one-file retuning surface for playtest iteration"
    - "Deferred-but-documented constant pattern: atWarPenalty is not declared (no persistent war-state concept exists in Phase 1), with an inline comment explaining why and when to revisit, rather than a silently-unused dead constant"

key-files:
  created:
    - src/sim/ai/aiTuning.ts
    - src/sim/ai/realmDriver.ts
  modified:
    - tests/sim/realmDriver.test.ts

key-decisions:
  - "ambition is a fixed 0.5 default for every AI realm this phase (no personality system exists yet) — Claude's Discretion default per the plan's action spec, not a deviation."
  - "hostility term derived from -attitude/1000 clamped to [0,1], consistent with the -500..0 hostile-to-neutral attitude range AI_TUNING establishes."

patterns-established:
  - "Pattern: pure AI functions over plain data — decideAiIntents()/updateAttitude() take Realm/GameState/number in, return Intent[]/number out, zero GameState writes, zero side effects"

requirements-completed: [AI-01, AI-02]

# Metrics
duration: ~5min active work
completed: 2026-11-29
---

# Phase 1 Plan 5: AI Opponent Driver Summary

**decideAiIntents() (D-07 weighted-sum-vs-threshold war-declaration heuristic) and updateAttitude() (D-08 continuous signed attitude scalar) in realmDriver.ts, both pure functions over plain data, all magic numbers sourced from a new aiTuning.ts config.**

## Performance

- **Duration:** ~5 min active execution (2 tasks, both TDD RED/GREEN pairs)
- **Started:** 2026-11-29T03:14:46+01:00
- **Completed:** 2026-11-29T03:16:21+01:00
- **Tasks:** 2/2
- **Files modified:** 3 (2 new source files, 1 test file)

## Accomplishments
- `decideAiIntents()` scans `candidateBorderTiles()` and emits `BroadAttack` Intents only when the weighted sum of militaryAdvantage/hostility/expansionism/ambition clears `AI_TUNING.declareWeightThreshold` (0.55) — never mutates `GameState`, never throws on a fully boxed-in realm (empty candidate list → empty array)
- `updateAttitude()` implements AI-02's D-08 behavior exactly: instant reset to `attackResetsToHostile` (-500) on `"attacked"` regardless of current value, or `+1` capped at `attitudeMax` (500) per peaceful tick, with normal uncapped-from-below recovery off the hostile floor
- `aiTuning.ts` centralizes every AI constant in one file (Pitfall 5), including an explicit inline-documented deferral of `atWarPenalty` (no persistent war-state flag exists until a real war/ceasefire system lands — revisit alongside D-09/Phase-2 diplomacy)
- Both functions verified pure: no `state.tiles[...]=`/`state.realms[...]=` assignment patterns anywhere in `realmDriver.ts` (grep-verified), `tsc --noEmit` clean, full 48-test project suite green

## Task Commits

Each task was committed atomically as a TDD RED/GREEN pair:

1. **Task 1: AI expansion heuristic — decideAiIntents (AI-01, D-07)** - `631de0c` (test, RED) → `f19bd8a` (feat, GREEN)
2. **Task 2: Attitude scalar update — updateAttitude (AI-02, D-08)** - `9e78452` (test, RED) → `2e7662e` (feat, GREEN)

**Plan metadata:** pending (this SUMMARY.md commit, made next as the final-metadata commit)

## Files Created/Modified
- `src/sim/ai/aiTuning.ts` - `AI_TUNING`: `declareWeightThreshold`, `weights` (militaryAdvantage/hostility/expansionism/ambition), `attitude` (sustainedPeacePerTurnBonus/attackResetsToHostile), `attitudeMin`/`attitudeMax`; `atWarPenalty` deferral documented inline
- `src/sim/ai/realmDriver.ts` - `decideAiIntents(realm, state, tuning?)` and `updateAttitude(current, event, tuning?)`, both pure, both sourcing every constant from `aiTuning.ts`
- `tests/sim/realmDriver.test.ts` - 8 behavior-test cases: 4 for `decideAiIntents` (threshold-clearing BroadAttack, below-threshold no-Intent, zero-candidate empty array, BroadAttack-only kind), 4 exact-value cases for `updateAttitude` (attack reset, peaceful accrual, cap at max, floor recovery)

## Decisions Made
- `ambition` is a fixed `0.5` value applied to every AI realm this phase — the plan's own action spec calls this out as Claude's Discretion ("no personality system exists yet"), so this is not a deviation, just an explicit implementation choice worth flagging for whichever later phase adds a personality/trait system that would make `ambition` realm-specific.
- `hostility` is computed as `clamp01(-targetAttitude / 1000)`, matching the plan action's suggested derivation and consistent with `AI_TUNING`'s `-500` hostile floor and `500` friendly ceiling (a fully-hostile `-500` attitude yields `hostility = 0.5`, not `1.0` — intentional per the plan's literal formula, not re-derived to force a `1.0` ceiling at the floor value, since the plan didn't ask for that rescale).

## Deviations from Plan

None - plan executed exactly as written. Both tasks' behavior cases, acceptance criteria (grep checks for no inlined weight/threshold literals, no direct state mutation, `atWarPenalty` documented-not-silently-unused), and done criteria were met without needing any Rule 1-4 auto-fixes.

## Issues Encountered

None.

## Known Stubs

None. Both `decideAiIntents()` and `updateAttitude()` are complete, fully-tested implementations of the functions the plan specifies — no placeholder logic, no hardcoded empty returns outside the legitimately-empty "zero candidates" case.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- `decideAiIntents()` and `updateAttitude()` are ready for 01-06's systems-glue plan to call per AI realm per tick: `decideAiIntents()`'s returned `Intent[]` pushes into the same `IntentQueue` the human UI uses, and `updateAttitude()` is the pure function 01-06 calls when resolving a `ResolveAttitudeContact` Execution to update `GameState.attitudes`.
- Flag for 01-06 (or later diplomacy work): `aiTuning.ts`'s inline comment on the deferred `atWarPenalty` term is the explicit marker for where a persistent war-state concept would plug in once one exists (D-09/Phase-2 diplomacy).
- Flag for a later AI/personality phase: `ambition`'s fixed `0.5` default (no per-realm personality system yet) is the seam where a future trait/personality system would make this realm-specific instead of a shared constant.

## Self-Check: PASSED

All created files confirmed present on disk; all four commit hashes confirmed present in `git log` (`631de0c`, `f19bd8a`, `9e78452`, `2e7662e`).

---
*Phase: 01-grid-sandbox-core*
*Completed: 2026-11-29*
