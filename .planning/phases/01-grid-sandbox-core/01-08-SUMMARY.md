---
phase: 01-grid-sandbox-core
plan: 08
subsystem: ui
tags: [typescript, pixijs, pixi-v8, plain-dom, pointer-input, hud]

# Dependency graph
requires:
  - phase: 01-grid-sandbox-core (plan 02)
    provides: "IntentQueue, Intent union, isAdjacent()/sharedBorderTiles() grid math"
  - phase: 01-grid-sandbox-core (plan 04)
    provides: "CommandProcessor.resolve() as the authoritative, defense-in-depth Intent validator"
  - phase: 01-grid-sandbox-core (plan 06)
    provides: "GameState.playerRealmId/matchResult, endConditionSystem.checkEndCondition()"
  - phase: 01-grid-sandbox-core (plan 07)
    provides: "TileLayer (sprites keyed by \"x,y\" string, eventMode=\"static\"), renderLoop.ts's app.ticker.add wiring, main.ts's real world bootstrap"
provides:
  - "src/render/input/attackInput.ts: wireAttackInput() — tap-to-BroadAttack and drag-to-DirectedOffensive pointer handling, pushing Intents into the shared IntentQueue; client-side adjacency pre-check for instant invalid-attack feedback (non-authoritative)"
  - "src/ui/hud.ts: getCommitSliderValue()/renderHud()/showOutcome()/showAttackError()/initHud() — plain-DOM HUD, textContent-only"
  - "index.html: resource bar, native commit-% range slider, attitude panel, error banner, outcome modal markup + styling"
  - "src/sim/state/components/Realm.ts: optional Realm.name field for HUD/outcome display"
affects: []

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "render/input/ ports pattern: wireAttackInput() takes an AttackInputHudPorts interface ({getCommitSliderValue, showAttackError}) as a parameter instead of importing src/ui/hud.ts directly — keeps the two files independently buildable/testable and lets each plan task's file be committed standalone without a forward-reference across tasks"
    - "Hand-rolled dashed-line rendering (drawDashedLine in attackInput.ts) via short moveTo/lineTo segments — PixiJS v8's public Graphics API has no documented dash-array primitive (the DashLineShader found in node_modules is an internal/undocumented legacy module, not part of the public API surface)"
    - "Client-side Intent pre-validation as a UX-only nicety, explicitly commented as non-authoritative — CommandProcessor.resolve() remains the single source of truth for Intent validity (defense-in-depth, ASVS V5)"
    - "A second app.ticker.add() registration in main.ts for HUD-render/outcome-check, rather than editing render/renderLoop.ts — both callbacks run once per rendered frame at the same default Ticker priority, in registration order"

key-files:
  created:
    - src/render/input/attackInput.ts
    - src/ui/hud.ts
  modified:
    - src/main.ts
    - index.html
    - src/sim/state/components/Realm.ts

key-decisions:
  - "wireAttackInput()'s commit-slider/error-banner access is injected as an AttackInputHudPorts object ({getCommitSliderValue, showAttackError}) rather than attackInput.ts importing ui/hud.ts directly — this decouples Task 1's file from Task 2's file entirely, so each task's commit type-checks and builds independently rather than Task 1's commit landing in a temporarily-broken state pending Task 2's hud.ts."
  - "Added an optional Realm.name field (mirrors the playerRealmId/matchResult optional-field precedent 01-06 set) rather than threading a required `name` parameter through createRealmWithRuler (01-02) — avoids touching that function's signature/tests, while still giving the HUD attitude list and outcome screen the '{Realm Name}' the locked copy requires. main.ts sets realm.name post-creation (\"Player\", \"AI Realm 1/2/3\")."
  - "showOutcome(result: MatchResult, state: GameState) takes the full state rather than the plan's illustrative (result, realmName, dominancePct) signature — lets the function look up the winner's name and compute the dominance percentage itself from state.tiles, instead of making main.ts duplicate that lookup/computation before calling it."
  - "HUD render + state.matchResult.ended check is wired as a second `app.ticker.add()` callback registered in main.ts after startRenderLoop(), instead of editing render/renderLoop.ts (not in this plan's files_modified list) — Pixi's Ticker runs same-priority callbacks in registration order, so this still executes once per rendered frame, immediately after the tick-advance + tile/token sync."
  - "Invalid-attack/tap-pulse/drag-line visuals use a dedicated Graphics outline layer (stroke-only, added on top of TileLayer's container) rather than touching tile sprite .tint — TileLayer's syncTileColors() overwrites .tint from ownership every rendered frame (not just every sim tick), so any tint-based flash would be erased within one frame."
  - "Dashed drag-preview line is hand-rolled via repeated short moveTo/lineTo segments and a single .stroke() call, since PixiJS v8's public Graphics API has no documented dash-array option (01-RESEARCH.md Pattern 7 confirms only solid strokes are documented; a DashLineShader module exists in node_modules but belongs to an internal/legacy smooth-graphics code path, not the public v8 API)."
  - "The commit-% slider's accent-color-on-nonzero-value requirement (01-UI-SPEC.md) is implemented via the CSS `accent-color` property (toggled by a JS class on the slider's 'input' event) rather than a custom-styled thumb/track — colors both track and thumb in one property, and the project's target is evergreen browsers (STACK.md) where accent-color is supported."

requirements-completed: [EXP-01, UI-01, UI-02]

# Metrics
duration: ~25min active work
completed: 2026-11-29
---

# Phase 1 Plan 8: Attack Input, HUD, and Outcome Screen Summary

**Pointer-driven Broad Attack (tap) and Directed Offensive (drag) input, both gated by a native commit-% range slider, now push real Intents into the shared IntentQueue; a plain-DOM HUD shows live gold/population/AI-attitude values and a Victory/Defeat outcome modal with the locked copy appears when `endConditionSystem` ends the match — Phase 1's playable loop is now complete end to end.**

## Performance

- **Duration:** ~25 min active execution (2 tasks, both plain `type="auto"`, no TDD)
- **Started:** 2026-11-29 (sequential-mode on main, continuing from 01-07)
- **Completed:** 2026-11-29
- **Tasks:** 2/2
- **Files modified:** 5 (2 new, 3 modified)

## Accomplishments

- `src/render/input/attackInput.ts`'s `wireAttackInput()` wires `pointertap` (Broad Attack), `pointerdown`/`pointerup` (Directed Offensive drag), `pointerupoutside` (drag-cancel safety net), and a container-level `globalpointermove` (dashed drag-line tracking) onto every tile sprite `TileLayer` built. Both modes read the commit-% slider at the moment of commitment and push correctly-shaped `BroadAttack`/`DirectedOffensive` Intents into the `IntentQueue`. Client-side adjacency checks mirror `CommandProcessor.resolve()`'s own logic purely for instant visual feedback (accent-colored `150ms` tap pulse on shared-border tiles; destructive-red `200ms` flash + the exact locked error microcopy on an invalid tap/drag) — explicitly commented as a non-authoritative UX nicety, since `CommandProcessor.resolve()` re-validates every Intent regardless.
- `src/ui/hud.ts` exposes `getCommitSliderValue()`, `renderHud()`, `showOutcome()`, `showAttackError()`, and `initHud()` — all plain DOM, `textContent` only (verified via `grep -n "innerHTML" src/ui/hud.ts` returning no matches). `renderHud()` updates the player's gold/population labels and rebuilds one row per AI realm in the attitude panel (`"{Realm Name}: {signed integer}"`) every frame. `showOutcome()` reads the full `GameState` to resolve the winner's name and compute the dominance percentage itself, rendering the locked "Victory"/"Defeat" heading and body copy.
- `index.html` adds the HUD bar (gold/population/commit-slider), attitude panel, error banner, and an initially-hidden outcome modal with a "Start New Match" CTA that calls `location.reload()`. The native `<input type="range" min="0" max="100" value="50">` commit slider's track/thumb switch to the locked accent color (`#F5C84C`) via CSS `accent-color` whenever its value is non-zero.
- `src/sim/state/components/Realm.ts` gained an optional `name` field (same optional-field pattern 01-06 used for `playerRealmId`/`matchResult`) so the HUD and outcome screen can display real realm names; `src/main.ts` sets `"Player"`/`"AI Realm 1/2/3"` on each bootstrapped realm, wires `initHud()` + `wireAttackInput()`, and registers a second `app.ticker.add()` callback that calls `renderHud(state)` every frame and shows the outcome modal exactly once when `state.matchResult.ended` first flips true.
- `npx tsc --noEmit`, `npm run build`, and the full Vitest suite (64/64 across 13 files, unaffected) all pass. A dev-server smoke check (existing `vite` process on port 5193, left running from a prior session) confirmed `index.html`, `main.ts`, `hud.ts`, and `attackInput.ts` all resolve/transform with HTTP 200 and no import errors.

## Task Commits

Each task was committed atomically:

1. **Task 1: Attack input — tap (Broad Attack) and drag (Directed Offensive)** - `c04ae13` (feat)
2. **Task 2: HUD (resource bar, slider, attitude list, outcome modal) and main.ts wiring** - `e1bcb4a` (feat)

**Plan metadata:** this SUMMARY.md commit (sequential-mode execution on main, per orchestrator instruction)

## Files Created/Modified

- `src/render/input/attackInput.ts` - `wireAttackInput()`, `AttackInputHudPorts` interface
- `src/ui/hud.ts` - `getCommitSliderValue()`, `renderHud()`, `showOutcome()`, `showAttackError()`, `initHud()`
- `src/main.ts` - realm naming, `wireAttackInput()`/`initHud()` wiring, HUD-render/outcome-check ticker callback
- `index.html` - HUD bar, commit slider, attitude panel, error banner, outcome modal markup + styles
- `src/sim/state/components/Realm.ts` - optional `name?: string` field

## Decisions Made

See `key-decisions` in frontmatter for full detail on: (1) the `AttackInputHudPorts` injection pattern decoupling attackInput.ts from hud.ts for independent task commits, (2) `Realm.name` as an optional field rather than a `createRealmWithRuler` signature change, (3) `showOutcome`'s signature taking full `GameState` instead of pre-computed strings, (4) wiring the HUD/outcome check via a second `app.ticker.add()` call instead of editing `renderLoop.ts`, (5) using a dedicated Graphics outline layer instead of tile-sprite `.tint` for feedback flashes, (6) hand-rolled dashed-line rendering, and (7) CSS `accent-color` for the slider's accent-on-nonzero-value requirement.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Missing Critical] Added a display-name field for realms**
- **Found during:** Task 2 (HUD/outcome implementation)
- **Issue:** 01-UI-SPEC.md's locked copy requires `"{Realm Name}: ..."` (attitude list) and `"{Realm Name} reached/eliminated..."` (outcome screen), but no `Realm` field held a human-readable name anywhere in the codebase — `Ruler.ts` is an intentional Phase-1 stub, and `EntityId` is an opaque branded string (`"e0"`, `"e1"`, ...), unsuitable for display.
- **Fix:** Added an optional `name?: string` field to `Realm` (same pattern as 01-06's `playerRealmId`/`matchResult`), set in `main.ts`'s `createRealm()` to `"Player"`/`"AI Realm 1/2/3"`. Zero edits needed to any pre-existing test file that constructs `Realm` literals, since the field is optional.
- **Files modified:** src/sim/state/components/Realm.ts, src/main.ts
- **Verification:** `npx tsc --noEmit`, `npm run build`, full Vitest suite (64/64) all pass; `showOutcome`/`renderHud` fall back to `"Unknown Realm"` if `name` is ever unset.
- **Committed in:** e1bcb4a (Task 2 commit)

---

**Total deviations:** 1 auto-fixed (1 missing critical)
**Impact on plan:** Necessary to satisfy UI-01/UI-02's locked copy contract at all — without it, the HUD/outcome screen could not display the specified text. No scope creep beyond the one optional field + its three assignment sites.

## Issues Encountered

- The plan's illustrative `showOutcome(result, realmName, dominancePct)` signature doesn't actually carry enough information to also determine the Victory/Defeat heading (it needs `state.playerRealmId` to compare against `result.winnerId`, per the plan's own action text) — resolved by taking `(result: MatchResult, state: GameState)` instead, documented as a key decision rather than treated as a bug fix, since it's a Claude's-Discretion signature refinement that still produces the exact literal locked copy.
- A `vite` dev server from a prior session was still running on port 5193 (not started by this execution) when this plan's own smoke check attempted to start a fresh instance on port 5194 and hit Vite 8's command-lock guard; used the already-running instance to confirm all new/modified files resolve with HTTP 200 and transform cleanly instead of forcing a second instance.

## Known Stubs

None. All HUD/outcome values (gold, population, attitude, dominance %, winner name) are read live from `GameState` each frame; no hardcoded/placeholder values flow to the DOM.

## User Setup Required

None - no external service configuration required.

- **Manual visual verification recommended (this plan has no `checkpoint:human-verify` task, Pattern A fully autonomous):** run `npm run dev`, open the printed localhost URL, and confirm: tapping an adjacent neutral/enemy tile shows the accent-colored border-tile pulse and queues an attack; dragging from an owned border tile to an adjacent tile shows the dashed line turning solid on release; dragging/tapping an invalid target shows the red flash + the exact error microcopy auto-dismissing after ~2s; the commit slider's thumb/track turn gold-accent at non-zero values; gold/population/attitude numbers update live; playing until one realm reaches 70% territory or eliminates all rivals shows the correct Victory/Defeat heading + body text, and "Start New Match" reloads to a fresh match.

## Next Phase Readiness

- Phase 1's full playable loop (ROADMAP.md Success Criteria #1, #2, #5) is now wired end to end: a human can tap/drag to attack, watch the AI respond via `realmDriver.ts`, watch territory/economy update via the sim tick pipeline, and see a legible outcome screen when the match ends.
- `AttackInputHudPorts` (in `attackInput.ts`) is a reusable decoupling pattern — any future plan adding more HUD-driven render/input wiring should consider the same "inject a narrow ports interface" approach rather than importing `ui/hud.ts` directly, to keep per-task commits independently verifiable.
- Carried-forward flag from 01-07 (unaffected by this plan): the economy-reads-ownership-before-territory-recomputes-it one-tick lag on newly captured tiles is still present.
- No blockers for Phase 2 (Fief Construction + Vassalage) — Phase 1's REQUIREMENTS.md scope (GRID/SIM/EXP/ECON/AI/UI) is now fully implemented and manually playable, pending the user's own visual playthrough confirmation noted above.

## Self-Check: PASSED

All created files confirmed present on disk; both commit hashes confirmed present in `git log`.

---
*Phase: 01-grid-sandbox-core*
*Completed: 2026-11-29*
