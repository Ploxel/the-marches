---
phase: 01-grid-sandbox-core
fixed_at: 2026-11-29T04:17:30Z
review_path: .planning/phases/01-grid-sandbox-core/01-REVIEW.md
iteration: 1
findings_in_scope: 4
fixed: 4
skipped: 0
status: all_fixed
---

# Phase 01: Code Review Fix Report

**Fixed at:** 2026-11-29T04:17:30Z
**Source review:** .planning/phases/01-grid-sandbox-core/01-REVIEW.md
**Iteration:** 1

**Summary:**
- Findings in scope: 4 (CR-01, WR-01, WR-02, WR-03 — fix_scope: critical_warning; IN-01/IN-02 out of scope for this pass)
- Fixed: 4
- Skipped: 0

All in-scope findings matched the code state described in the review and were fixed cleanly. `npx vitest run` went from 64/64 to 66/66 passing (2 new regression tests added for CR-01) and `npx tsc --noEmit` remained clean after every commit.

## Fixed Issues

### CR-01: No validation anywhere prevents attacking (and self-damaging) your own territory

**Files modified:** `src/sim/commands/CommandProcessor.ts`, `src/render/input/attackInput.ts`, `tests/sim/commandProcessor.test.ts`
**Commit:** `3c5d6e7`
**Applied fix:** Added an `ownsTile(state.tiles, intent.realmId, intent.targetTile)` guard (reusing the existing `ownsTile` helper already in `CommandProcessor.ts`) to both the `BroadAttack` and `DirectedOffensive` branches of `resolve()`, returning `NO_OP` when the target is already owned by the attacking realm. Mirrored the same check in `attackInput.ts` via a new `isOwnTile()` helper, invoked in both the tap handler (`pointertap`) and the drag-release handler (`pointerup`) so a self-target now triggers the existing `showInvalid()` flash/error UX instead of resolving silently. Added two regression tests to `tests/sim/commandProcessor.test.ts` — one per Intent kind — each targeting an owned, adjacent tile (the exact shape that previously slipped through `sharedBorderTiles`/`isAdjacent`) to confirm `resolve()` now returns `NO_OP`.
**Status:** fixed — logic-sensitive change (adds a new validation branch gating combat); existing and new unit tests pass and `tsc --noEmit` is clean, but a human should double check the fix against live play (tap/drag UX) since this agent could not run the browser-based render layer.

### WR-01: Attacker losses are not bounded by the troops actually committed

**Files modified:** `src/sim/combat/resolveCombat.ts`
**Commit:** `1b06e62`
**Applied fix:** Changed `attackerLosses: Math.round(defensePower * 0.3)` to `attackerLosses: Math.min(input.attackerTroops, Math.round(defensePower * 0.3))`, exactly as suggested in the review. Verified against the existing `tests/sim/resolveCombat.test.ts` cases (Case A: `min(10, round(5*0.3))=2`, unchanged; Case B: `min(5, round(11.5*0.3))=3`, unchanged) — the cap only changes behavior for inputs where committed troops are smaller than 30% of the defender's defense power, which none of the existing fixture cases exercise.
**Status:** fixed: requires human verification — this is a logic/formula change (bounding a combat-loss calculation), not a structural/syntax fix. Both tiers of automated verification (re-read + `tsc`/`vitest`) pass, but confirming the new cap produces the intended risk/reward balance in actual gameplay is a human judgment call the review itself frames as a balance question, not purely a correctness bug.

### WR-02: `tick.ts`'s queued-attack predicate diverges from `combatSystem.ts`'s applied predicate

**Files modified:** `src/sim/tick.ts`
**Commit:** `9822224`
**Applied fix:** Added the missing `&& defenderId !== undefined` guard to the first branch of `attackedAiRealmsFromQueued()`'s attack-accumulation logic, exactly as suggested in the review, so it now matches `combatSystem.ts`'s `aiContactIntent()` condition exactly. Confirmed via `tests/sim/tick.test.ts` (6/6 passing) and full suite re-run.
**Status:** fixed: requires human verification — this is a logic/condition fix (aligning two predicates that had silently drifted), flagged per the review's own classification as an attitude-tracking bug. Automated checks pass; a human should confirm AI attitude behavior is now correct in a longer simulated playthrough, since this agent's test run only exercises the existing unit-test fixtures, not an extended AI-vs-neutral-tile scenario.

### WR-03: Terrain union type is duplicated instead of imported, with no compile-time guard against drift

**Files modified:** `src/sim/state/GameState.ts`, `src/sim/combat/resolveCombat.ts`
**Commit:** `3e9e247`
**Applied fix:** Per the review's explicitly "low priority" framing and documented tradeoff, added a one-line cross-referencing comment at both `TerrainType` declarations (`GameState.ts` and `resolveCombat.ts`) pointing to the other and flagging that the two must be kept in sync by hand. Did not add the alternative type-level CI assertion test suggested in the review, since the comment-only approach is the lower-risk option the review itself offers and this is explicitly a low-priority, no-functional-impact finding.
**Status:** fixed — documentation-only change (comments), no logic altered; `tsc --noEmit` clean.

## Skipped Issues

None — all 4 in-scope findings (CR-01, WR-01, WR-02, WR-03) were fixed. IN-01 and IN-02 were out of scope for this `critical_warning` fix pass and were not attempted.

---

_Fixed: 2026-11-29T04:17:30Z_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_
