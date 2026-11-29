---
phase: 01-grid-sandbox-core
plan: 02
subsystem: sim-core
tags: [typescript, vitest, state-shapes, intent-pipeline, square-grid, seeded-rng, event-bus]

# Dependency graph
requires:
  - phase: 01-grid-sandbox-core (plan 01)
    provides: Runnable Vite+TS+PixiJS+Vitest scaffold, strict tsconfig, sim/render/ui import-boundary enforcement
provides:
  - "EntityId.ts: branded EntityId type + Registry.issue() monotonic-counter ID source"
  - "GameState.ts: root state shape (tick, tiles, width/height, realms, rulers, influenceSources, attitudes, realmCreationOrder)"
  - "Realm.ts: Realm interface (incl. army field) + createRealmWithRuler() mechanically enforcing GRID-03"
  - "Ruler.ts: intentionally minimal stub entity, 1:1 linked to Realm via ownerCharacterId"
  - "InfluenceSource.ts: InfluenceSource interface + shared TileCoord type"
  - "grid/squareGrid.ts: 8 pure functions (neighbors, chebyshevDistance, isAdjacent, sharedBorderTiles, tilesInRange, toPixel, fromPixel, tilesReachable, candidateBorderTiles) shared by sim/ and render/"
  - "Intent.ts: 3-kind discriminated union (BroadAttack, DirectedOffensive, SetAttitudeContact)"
  - "IntentQueue.ts: push/flush buffer for SIM-02's Intent pipeline"
  - "rng.ts: mulberry32 seeded PRNG, createRng(seed) => () => number in [0,1)"
  - "events.ts: typed EventBus (TileCaptured, RealmEliminated, DominanceReached), not wired to any system yet"
affects: ["01-03", "01-04", "01-05", "01-06", "01-07", "01-08"]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Branded string type (EntityId) + a single Registry.issue() as the only valid ID source — no entity ever constructs its own id string"
    - "createRealmWithRuler() is the one place GRID-03's invariant (every Realm has a linked Ruler from creation) is enforced mechanically, not left to caller discipline"
    - "grid/squareGrid.ts kept top-level (not nested in sim/), pure functions over flat Tile[], zero Math.random — the one shared boundary sim/ and render/ will both import from"
    - "Intent union simplified vs. 01-RESEARCH.md's general sketch: SetAttitudeContact drops otherRealmId since Phase 1 only tracks the player-pair attitude subset (CONTEXT.md D-08)"
    - "EventBus typed via a keyof-mapped EventPayloads interface; internal storage uses a single Map<EventName, Handler[]> with narrow casts at the two call sites (on/emit) rather than a mapped-type dictionary, to satisfy strict mode's covariance checking on the push site"

key-files:
  created:
    - src/sim/state/EntityId.ts
    - src/sim/state/GameState.ts
    - src/sim/state/components/Realm.ts
    - src/sim/state/components/Ruler.ts
    - src/sim/state/components/InfluenceSource.ts
    - src/grid/squareGrid.ts
    - src/sim/intents/Intent.ts
    - src/sim/intents/IntentQueue.ts
    - src/sim/rng.ts
    - src/sim/events.ts
    - tests/sim/state/Realm.test.ts
    - tests/grid/squareGrid.test.ts
    - tests/sim/rng.test.ts
  modified: []

key-decisions:
  - "Added tests/sim/state/Realm.test.ts (not in the plan's files_modified list) because Task 1's acceptance criteria explicitly required a Vitest test asserting id distinctness across two createRealmWithRuler calls — the plan named the requirement but not a file path, so one was added under Rule 2 (missing critical functionality: an acceptance criterion with no corresponding deliverable)."
  - "Fixed an incorrect test fixture in squareGrid.test.ts's sharedBorderTiles case: the original draft used target {1,1} against an owned tile at {0,0}, not realizing isAdjacent (Chebyshev distance 1) counts diagonal neighbors as adjacent, so {0,0} would also match. Moved the target to {2,0} to isolate the single intended match ({1,0}) — this was a test-authoring bug caught by actually running RED/GREEN, not an implementation bug."
  - "Reworded two source comments (squareGrid.ts, rng.ts) that originally contained the literal substring the acceptance-criteria grep checks for ('Math.random') inside prose explaining why the pattern is avoided — the comment's own text was tripping the zero-matches grep check. Reworded to describe the constraint without using the literal banned token, preserving the same documentation intent."

patterns-established:
  - "Pattern: single-writer ID issuance via Registry — only EntityId.ts's Registry.issue() may mint an EntityId; no file constructs one by string-interpolating an id"
  - "Pattern: grid/squareGrid.ts as the one sim/render shared boundary — pure functions, no class, no mutation, no randomness; import from here instead of re-deriving tile/pixel math in render/ later"
  - "Pattern: Intent-only mutation surface — Intent.ts defines the exhaustive set of mutation requests; IntentQueue.ts is the buffer; no system in this plan performs any GameState mutation (that seam is CommandProcessor, built in 01-04)"

requirements-completed: [GRID-03, SIM-02]

# Metrics
duration: ~15min active work
completed: 2026-11-29
---

# Phase 1 Plan 2: Shared State & Intent Contracts Summary

**EntityId registry + GameState/Realm/Ruler/InfluenceSource shapes (GRID-03's Realm-Ruler split mechanically enforced via createRealmWithRuler), an 8-function square-grid utility module, and the Intent/IntentQueue/seeded-RNG/event-bus primitives every later Phase 1 plan imports.**

## Performance

- **Duration:** ~15 min active execution (3 tasks, 2 of them TDD RED/GREEN pairs)
- **Started:** 2026-11-29T02:42 (approx, worktree reset to base commit)
- **Completed:** 2026-11-29T02:49
- **Tasks:** 3/3
- **Files modified:** 13 new files (10 source, 3 test)

## Accomplishments
- Root `GameState` shape frozen: `tick`, `tiles`, `width`/`height`, `realms`, `rulers`, `influenceSources`, `attitudes`, `realmCreationOrder` — every field name later plans will import directly
- GRID-03's Realm/Ruler split is not just typed but mechanically enforced: `createRealmWithRuler()` is the only way to construct a Realm, and it always issues a linked Ruler in the same call, verified by a Vitest test asserting 4 distinct ids across two realms
- `grid/squareGrid.ts` ships all 8 required pure functions (neighbors, chebyshevDistance, isAdjacent, sharedBorderTiles, tilesInRange, toPixel/fromPixel, tilesReachable BFS, candidateBorderTiles) with full behavior-test coverage, zero randomness
- `Intent` union, `IntentQueue`, seeded `rng.ts` (mulberry32), and a typed `EventBus` all compile and pass their determinism/behavior tests — the exact primitives SIM-02's Intent→Command→Execution pipeline needs before 01-04 builds CommandProcessor on top

## Task Commits

Each task was committed atomically:

1. **Task 1: State & entity contracts (GameState, Realm, Ruler, InfluenceSource)** - `8bb7dd0` (feat)
2. **Task 2: Square-grid utilities** - `c6e6fcb` (test, RED) → `a5beaea` (feat, GREEN)
3. **Task 3: Intent union, IntentQueue, seeded RNG, event bus** - `e88b801` (test, RED) → `707fe11` (feat, GREEN)

**Plan metadata:** pending (this SUMMARY.md commit, made by the orchestrator per worktree-mode instructions — STATE.md/ROADMAP.md excluded)

## Files Created/Modified
- `src/sim/state/EntityId.ts` - branded `EntityId` string type + `Registry.issue()` monotonic-counter id source
- `src/sim/state/GameState.ts` - root state shape; `TerrainType`, `Tile` interfaces
- `src/sim/state/components/Realm.ts` - `Realm` interface (incl. `army` field for D-06's CK3-style funding) + `createRealmWithRuler()` helper
- `src/sim/state/components/Ruler.ts` - intentionally minimal `Ruler` stub, `{ id, realmId }` only
- `src/sim/state/components/InfluenceSource.ts` - `InfluenceSource` interface + shared `TileCoord` type
- `src/grid/squareGrid.ts` - 8 pure functions over flat `Tile[]`: `neighbors`, `chebyshevDistance`, `isAdjacent`, `sharedBorderTiles`, `tilesInRange`, `toPixel`, `fromPixel`, `tilesReachable`, `candidateBorderTiles`
- `src/sim/intents/Intent.ts` - 3-kind discriminated union: `BroadAttack`, `DirectedOffensive`, `SetAttitudeContact`
- `src/sim/intents/IntentQueue.ts` - `push`/`flush` buffer
- `src/sim/rng.ts` - `createRng(seed)` via mulberry32
- `src/sim/events.ts` - typed `EventBus` with `on`/`emit`, `EventPayloads` for `TileCaptured`/`RealmEliminated`/`DominanceReached`
- `tests/sim/state/Realm.test.ts` - id-distinctness + Realm↔Ruler link assertions (added, see Deviations)
- `tests/grid/squareGrid.test.ts` - full behavior coverage for all 8 grid functions
- `tests/sim/rng.test.ts` - RNG determinism (same-seed replay, cross-seed divergence, range) + IntentQueue push/flush order

## Decisions Made
- **Added `tests/sim/state/Realm.test.ts`** — Task 1's acceptance criteria explicitly required "A Vitest test constructing two realms via `createRealmWithRuler` asserts their `id` and `ownerCharacterId` values are all four distinct," but the plan's `files_modified` frontmatter list didn't include a path for it. Added the file under Rule 2 (missing critical functionality — an explicit acceptance criterion needs a corresponding artifact to be verifiable).
- **`EventBus` internal storage uses a single `Map<EventName, Handler<EventName>[]>` with narrow casts at `on`/`emit`**, rather than a `{ [K in EventName]?: Handler<K>[] }` mapped-type dictionary. The mapped-type version failed strict-mode compilation (`Handler<E>` not assignable to `never` when pushing into an indexed-access array) — a known TypeScript limitation with covariant generic handler arrays keyed by a mapped type. The `Map`-based version with two narrow casts at the only two call sites preserves full type safety for callers (both `on()` and `emit()` are still generic over `E extends EventName` and type-check their own payload correctly) while avoiding the internal-storage covariance issue entirely.
- **Reworded two source comments** (in `squareGrid.ts` and `rng.ts`) that explained "no Math.random()" using the literal substring `Math.random`. Both plan's acceptance criteria (`grep -c "Math.random" ... returns 0` and `grep -rn "Math.random" src/sim/` returns no matches) check for that exact string anywhere in the file, including comments, so the explanatory prose itself was tripping the check. Reworded to describe the same constraint ("no randomness" / "never use the built-in non-seeded random source") without the literal token — no change to actual code behavior.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Added `tests/sim/state/Realm.test.ts`, not listed in plan frontmatter**
- **Found during:** Task 1 (State & entity contracts)
- **Issue:** Task 1's `<acceptance_criteria>` explicitly requires a Vitest test asserting 4 distinct ids across two `createRealmWithRuler` calls, but the plan's `files_modified` list only covers `tests/grid/squareGrid.test.ts` and `tests/sim/rng.test.ts` — no test file was named for Task 1's own stated criterion.
- **Fix:** Created `tests/sim/state/Realm.test.ts` with two test cases: id-distinctness across two realms, and the Realm↔Ruler link itself (`ownerCharacterId === ruler.id`, `ruler.realmId === realm.id`).
- **Files modified:** `tests/sim/state/Realm.test.ts`
- **Verification:** `npx vitest run tests/sim/state/Realm.test.ts` — 2/2 pass
- **Committed in:** `8bb7dd0` (Task 1 commit)

**2. [Rule 1 - Bug] Fixed `EventBus`'s mapped-type dictionary failing strict-mode compilation**
- **Found during:** Task 3 (Intent union, IntentQueue, seeded RNG, event bus)
- **Issue:** `{ [K in EventName]?: Handler<K>[] }` as the internal handler store caused `npx tsc --noEmit` to fail with `Argument of type 'Handler<E>' is not assignable to parameter of type 'never'` on the `push()` call inside `on()` — a known TS limitation where a generic handler type indexed through a mapped type loses its specific payload type at the push site.
- **Fix:** Replaced the mapped-type dictionary with `Map<EventName, Handler<EventName>[]>` plus narrow `as` casts at the two call sites inside `on`/`emit` (not exposed to callers — both methods remain fully generic and type-safe from the outside).
- **Files modified:** `src/sim/events.ts`
- **Verification:** `npx tsc --noEmit` exits 0
- **Committed in:** `707fe11` (Task 3 GREEN commit)

**3. [Rule 1 - Bug] Fixed a test-authoring bug in `sharedBorderTiles`'s test case**
- **Found during:** Task 2 (Square-grid utilities, RED→GREEN)
- **Issue:** The initial test asserted `sharedBorderTiles(tiles, REALM_A, {x:1,y:1})` returns only the tile at `{1,0}`, but `{0,0}` (also owned by REALM_A) is diagonally adjacent to `{1,1}` under the spec's own `isAdjacent` definition (Chebyshev distance === 1 includes diagonals) — so the correct implementation returns both tiles, and the test's expected value was wrong, not the code.
- **Fix:** Moved the target tile to `{2,0}`, which is adjacent only to `{1,0}` and not to `{0,0}` (distance 2) or `{5,5}`, isolating the single intended match.
- **Files modified:** `tests/grid/squareGrid.test.ts`
- **Verification:** `npx vitest run tests/grid/squareGrid.test.ts` — 8/8 pass
- **Committed in:** `a5beaea` (Task 2 GREEN commit)

**4. [Rule 1 - Bug] Reworded comments that contained the literal grep-checked substring**
- **Found during:** Task 2 and Task 3 (acceptance criteria verification)
- **Issue:** Explanatory comments in `squareGrid.ts` and `rng.ts` describing the "no randomness" constraint used the literal phrase "Math.random()", which caused the plan's own acceptance-criteria greps (`grep -c "Math.random" src/grid/squareGrid.ts` expecting `0`; `grep -rn "Math.random" src/sim/` expecting no matches) to fail — not because randomness was actually used, but because the comment text itself matched.
- **Fix:** Reworded both comments to convey the same constraint without the literal substring.
- **Files modified:** `src/grid/squareGrid.ts`, `src/sim/rng.ts`
- **Verification:** Both grep checks now return the expected zero-match result; vitest suites re-run clean afterward.
- **Committed in:** `a5beaea` (squareGrid), `707fe11` (rng.ts)

---

**Total deviations:** 4 auto-fixed (1 missing critical, 3 bugs — 1 production type-error, 1 test fixture error, 1 comment-wording/acceptance-criteria conflict)
**Impact on plan:** All auto-fixes were necessary for the plan's own stated acceptance criteria to pass, or for correctness (EventBus type error). No scope creep — no new files beyond the plan's named set except the one test file required by an already-stated acceptance criterion.

## Issues Encountered

- The worktree's HEAD was initially on stale v1.0-era commits (`fix(02-05): ...` lineage, not an ancestor of the expected base commit `4657b54d9ceebb0482a600dbd4d3491b83e8e544`) when this agent started — same class of issue 01-01's SUMMARY flagged. Working tree was clean, so per the mandated `worktree_branch_check` protocol the branch was reset (`git reset --hard`) to the expected base commit before any plan work began. No uncommitted work was lost. `node_modules` was also absent (lockfile present, dependencies not installed) — resolved with a plain `npm install` before running any `tsc`/`vitest` commands.

## Known Stubs

None. Every file in this plan is a complete, typed implementation of the shape/function it claims to provide — there is no partial/placeholder logic. (The *systems* that will consume these contracts — `CommandProcessor`, `territorySystem`, `combatSystem`, `economySystem`, the AI driver, and all of `render/`/`ui/` — are explicitly out of scope for this plan and land in 01-03 through 01-08, per the plan's own objective: "No systems logic yet — this is the 'write the blueprints' plan.")

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Every later Phase 1 plan (01-03 through 01-08) can now import `GameState`, `Realm`, `Ruler`, `InfluenceSource`, `TileCoord`, `Intent`, `IntentQueue`, `createRng`, and `EventBus` directly from the paths fixed in this plan — no shape renegotiation expected.
- `grid/squareGrid.ts`'s full function set is ready for `01-RESEARCH.md` Pattern 5's `territorySystem.recomputeOwnership()` (01-03 or later) to call `chebyshevDistance`/`tilesInRange` directly, and for the AI driver (`realmDriver.ts`) to call `candidateBorderTiles` as its expansion-candidate scan.
- Flag for the next planner/executor: this plan does not implement `tile.owner`'s single-writer invariant (01-RESEARCH.md Pitfall 2) since no system that writes `tile.owner` exists yet — that invariant becomes enforceable (and testable via the grep-based check) starting with whichever plan adds `territorySystem.ts`.
- Flag carried forward from 01-01's SUMMARY: 01-RESEARCH.md's Pattern 5 (ownership-as-computed-field algorithm) remains explicitly MEDIUM confidence per that document — still a plan-check/discuss item for whichever plan implements `territorySystem.ts`, not resolved by this plan.

## Self-Check: PASSED

All created files confirmed present on disk; all five commit hashes confirmed present in `git log` (`8bb7dd0`, `c6e6fcb`, `a5beaea`, `e88b801`, `707fe11`).

---
*Phase: 01-grid-sandbox-core*
*Completed: 2026-11-29*
