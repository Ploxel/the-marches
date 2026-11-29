---
phase: 01-grid-sandbox-core
reviewed: 2026-11-29T00:00:00Z
depth: standard
files_reviewed: 38
files_reviewed_list:
  - src/data/realmColors.ts
  - src/grid/squareGrid.ts
  - src/main.ts
  - src/render/input/attackInput.ts
  - src/render/layers/TileLayer.ts
  - src/render/layers/TokenLayer.ts
  - src/render/renderLoop.ts
  - src/sim/ai/aiTuning.ts
  - src/sim/ai/realmDriver.ts
  - src/sim/combat/resolveCombat.ts
  - src/sim/commands/CommandProcessor.ts
  - src/sim/economy/economyModule.ts
  - src/sim/events.ts
  - src/sim/intents/Intent.ts
  - src/sim/intents/IntentQueue.ts
  - src/sim/intents/schemas.ts
  - src/sim/rng.ts
  - src/sim/state/EntityId.ts
  - src/sim/state/GameState.ts
  - src/sim/state/components/InfluenceSource.ts
  - src/sim/state/components/Realm.ts
  - src/sim/state/components/Ruler.ts
  - src/sim/systems/combatSystem.ts
  - src/sim/systems/economySystem.ts
  - src/sim/systems/endConditionSystem.ts
  - src/sim/systems/territorySystem.ts
  - src/sim/tick.ts
  - src/ui/hud.ts
  - tests/grid/squareGrid.test.ts
  - tests/sim/combatSystem.test.ts
  - tests/sim/commandProcessor.test.ts
  - tests/sim/economyModule.test.ts
  - tests/sim/economySystem.test.ts
  - tests/sim/endConditionSystem.test.ts
  - tests/sim/realmDriver.test.ts
  - tests/sim/resolveCombat.test.ts
  - tests/sim/rng.test.ts
  - tests/sim/state/Realm.test.ts
  - tests/sim/territorySystem.test.ts
  - tests/sim/tick.test.ts
findings:
  critical: 1
  warning: 3
  info: 2
  total: 6
status: issues_found
---

# Phase 01: Code Review Report

**Reviewed:** 2026-11-29T00:00:00Z
**Depth:** standard
**Files Reviewed:** 38
**Status:** issues_found

## Summary

Reviewed the GRID-01/EXP-01/EXP-02/SIM-01/SIM-02/AI-01/AI-02/ECON-01..04/UI-01/UI-02 slice: sim core (tick accumulator, influence-based territory, combat, economy, AI driver, attitude), the CommandProcessor validation gate, and the Pixi render/HUD layer.

The architecture is sound and the invariants the code comments assert (single-writer `tile.owner`, pure `sim/combat` and `sim/economy` modules, grep-enforced ownership rules) hold up under inspection. However, tracing the actual attack pipeline end-to-end (UI tap → `CommandProcessor.resolve` → `combatSystem.applyExecution`) surfaces a critical gap: **neither the UI layer nor the "authoritative" CommandProcessor rejects a BroadAttack/DirectedOffensive whose target tile is already owned by the attacking realm.** Because `sharedBorderTiles`/`isAdjacent` only check adjacency, not "target is not mine," tapping (or drag-attacking into) any interior tile of your own contiguous territory — which is the normal case after the very first tick, since starting capitals already own a 3×3 block — queues a self-targeting attack that resolves attacker and defender against the *same* Realm object, inflicting real army losses on yourself with no error feedback. This is the standout finding below (CR-01).

Two further logic bugs were found in the AI/combat loop: `resolveCombat`'s attacker-loss formula is not bounded by the troops actually committed (so a low-commit-% attack can still drain the realm's full uncommitted reserve), and `tick.ts`'s `attackedAiRealmsFromQueued` duplicates `combatSystem.ts`'s `aiContactIntent` predicate with a subtly different condition, causing AI realms that attack a neutral (unowned) tile to silently lose their per-tick peaceful-attitude bonus with no compensating event.

## Critical Issues

### CR-01: No validation anywhere prevents attacking (and self-damaging) your own territory

**File:** `src/sim/commands/CommandProcessor.ts:54-79`, `src/render/input/attackInput.ts:156-171, 182-214`, `src/sim/systems/combatSystem.ts:52-95`

**Issue:**
`CommandProcessor.resolve()`'s `BroadAttack` branch only checks `isValidCommitPct` and that `sharedBorderTiles(...).length > 0` (line 57-58) — it never checks that `intent.targetTile` is *not already owned by* `intent.realmId`. `sharedBorderTiles` returns tiles owned by `realmId` that are adjacent to `targetTile`; if `targetTile` is itself owned by `realmId` and has at least one same-realm neighbor (true for essentially every interior/contiguous tile of a realm's territory, which already exists after tick 0 since capitals start with a 3×3 influence block), this returns a non-empty border and the attack is accepted as valid.

The `DirectedOffensive` branch (lines 68-79) has the same gap: it checks `fromTile` is owned by `realmId` and is adjacent to `targetTile`, but never checks `targetTile` isn't *also* owned by `realmId`.

The UI layer (`attackInput.ts`) doesn't add this check either:
- `pointertap` (lines 156-171) pushes a `BroadAttack` against whatever tile was tapped once `sharedBorderTiles` is non-empty — with no "is this my own tile" guard, and no visual difference from a legitimate attack, so the player gets no error/invalid feedback.
- the drag handler's `pointerup` (lines 182-214) only checks `isAdjacent(origin, coord)` (line 188) before pushing `DirectedOffensive` — dragging between two of your own adjacent tiles is accepted silently.

Once such an Intent reaches `combatSystem.applyCombatExecution` (lines 52-95), `defendingRealmId` equals `attackerRealmId`, so `attackingRealm` and `defendingRealm` (lines 59, 64) are **the same object**. Both `attackingRealm.army -= outcome.attackerLosses` (line 76) and `defendingRealm.army -= outcome.defenderLosses` (line 78) then mutate that one realm's army, and if `outcome.attackerWins` is true (common once `sharedBorderLength >= 2`, since `attackPower` scales with it but `defensePower` doesn't), `defenderLosses` wipes the *entire* army (`resolveCombat.ts:39`, `defenderLosses: attackerWins ? input.defenderTroops : ...`).

Net effect: ordinary play (tapping anywhere inside your own territory instead of precisely on a border tile) can silently zero out your own army, with no error message and no test coverage exercising this path (`tests/sim/commandProcessor.test.ts` and `tests/sim/combatSystem.test.ts` only exercise targets that are unowned or owned by a *different* realm). The AI driver is incidentally safe from this because `candidateBorderTiles` (`src/grid/squareGrid.ts:105-114`) already excludes the realm's own tiles — but that filter lives only in the AI's candidate-scan, not in the shared validation seam, so the human-player path and any future caller of `CommandProcessor.resolve()` remain exposed.

**Fix:** Add a same-realm-ownership check to both branches of `CommandProcessor.resolve()` (the one place this must be fixed for defense-in-depth, per the file's own stated design intent) and mirror it in `attackInput.ts`'s UX-feedback checks so self-targets show the existing "invalid" flash instead of resolving silently:

```typescript
// CommandProcessor.ts
if (isBroadAttack(intent)) {
  if (!isValidCommitPct(intent.commitPct)) return NO_OP;
  if (ownsTile(state.tiles, intent.realmId, intent.targetTile)) return NO_OP; // new
  const border = sharedBorderTiles(state.tiles, intent.realmId, intent.targetTile);
  if (border.length === 0) return NO_OP;
  ...
}

if (isDirectedOffensive(intent)) {
  if (!isValidCommitPct(intent.commitPct)) return NO_OP;
  if (!isAdjacent(intent.fromTile, intent.targetTile)) return NO_OP;
  if (!ownsTile(state.tiles, intent.realmId, intent.fromTile)) return NO_OP;
  if (ownsTile(state.tiles, intent.realmId, intent.targetTile)) return NO_OP; // new
  ...
}
```

And in `attackInput.ts`, treat a tapped/dropped tile already owned by `playerRealmId` as invalid before pushing the Intent (reusing the existing `findTile`/`showInvalid` helpers already in the file).

## Warnings

### WR-01: Attacker losses are not bounded by the troops actually committed

**File:** `src/sim/combat/resolveCombat.ts:38`
**Issue:** `attackerLosses: Math.round(defensePower * 0.3)` is computed purely from the defender's `defensePower`, independent of `attackerTroops`/`commitPct`. The commit-% slider is documented (`attackInput.ts` header comment, EXP-01) as a risk/reward control, but a low-commit attack against a strong defender can still produce `attackerLosses` far larger than the troops actually committed — `combatSystem.ts:76` then subtracts that from `attackingRealm.army` (the realm's *entire* standing army, not just the committed portion). E.g. army=100, commitPct=10% (10 troops committed) vs. defenderTroops=50 (defensePower=50) → `attackerLosses = round(50*0.3) = 15`, i.e. the realm loses 15 troops total even though only 10 were "sent in." This silently drains the uncommitted reserve and defeats the purpose of letting the player commit a small fraction of their army.
**Fix:** Cap `attackerLosses` at `attackerTroops` (the realm can't lose more than it committed):
```typescript
attackerLosses: Math.min(input.attackerTroops, Math.round(defensePower * 0.3)),
```

### WR-02: `tick.ts`'s queued-attack predicate diverges from `combatSystem.ts`'s applied predicate

**File:** `src/sim/tick.ts:60-72` vs `src/sim/systems/combatSystem.ts:35-50`
**Issue:** `combatSystem.ts`'s `aiContactIntent()` only emits a `SetAttitudeContact{event:"attacked"}` follow-up when `defenderRealmId !== undefined` (lines 43, 46) — i.e. only when the target tile actually has an owner. `tick.ts`'s `attackedAiRealmsFromQueued()` is meant to mirror that same condition (its own comment says "Mirrors combatSystem.ts's own AI-contact condition") but its first branch omits the `defenderId !== undefined` check:
```typescript
if (attackerIsAi && !defenderIsAi) attacked.add(intent.realmId); // missing defenderId !== undefined
```
When an AI realm attacks a neutral (unowned) tile — a very common case, since `candidateBorderTiles` includes unowned border tiles — `defenderId` is `undefined`, so `defenderIsAi` is `false`, and this branch incorrectly adds the attacking AI realm to `attacked`. That realm is then skipped for the `"turnPassedPeaceful"` bonus this tick (`tick.ts:95`), even though `combatSystem.ts` never actually emits a compensating `"attacked"` event for that same case (since `defenderRealmId` is `undefined` there too). The AI realm silently loses its per-tick peaceful-attitude increment with no corresponding event — a real (if low-impact) attitude-tracking bug caused by two copies of the same predicate drifting out of sync.
**Fix:** Add the missing guard so the two predicates match exactly:
```typescript
if (attackerIsAi && !defenderIsAi && defenderId !== undefined) attacked.add(intent.realmId);
```

### WR-03: Terrain union type is duplicated instead of imported, with no compile-time guard against drift

**File:** `src/sim/combat/resolveCombat.ts:11`
**Issue:** `type TerrainType = "plains" | "forest" | "hills";` is a hand-copied duplicate of `src/sim/state/GameState.ts:6`'s `TerrainType`. The file comment explains this is deliberate (keeping `resolveCombat.ts` import-free for a future tactical sub-map), which is a reasonable tradeoff, but there is currently nothing that fails the build if the two unions ever diverge (e.g. a new terrain added to `GameState.ts` but not here, or vice versa) — `TERRAIN_MODIFIERS: Record<TerrainType, ...>` would just silently use the stale local type. Since `combatSystem.ts` passes `targetTile.terrain` (typed via `GameState.ts`'s `TerrainType`) directly into `resolveCombat()`'s `CombatInput.terrain`, TS structural typing currently makes this work, but adding a terrain variant to one union without the other will fail at the `combatSystem.ts` call site in a way that's easy to misdiagnose (type error pointing at the call site, not at the actual duplicated-type root cause).
**Fix:** Low priority given the documented tradeoff; consider a one-line comment at both `TerrainType` declarations cross-referencing the other, or a `tests/` type-level check (`const _assertSame: TerrainType = {} as import("../../state/GameState").TerrainType` style) so drift fails loudly in CI rather than silently at a distant call site.

## Info

### IN-01: `src/sim/events.ts`'s `EventBus` is entirely unused

**File:** `src/sim/events.ts:1-32`
**Issue:** `EventBus`, `EventPayloads`, `EventName`, and `Handler` are exported but never imported anywhere in `src/` (confirmed via project-wide search). The file's own header comment acknowledges this ("Not wired to anything yet — later plans emit/consume these"), so this is intentional scaffolding rather than an oversight, but it's worth flagging since unused exported infrastructure has no test coverage and no caller to validate its API shape is actually what a future consumer will need.
**Fix:** No action required if this is deliberately deferred per plan; if a near-future phase doesn't consume it, consider removing it until there's a real caller (YAGNI) to avoid carrying untested dead code.

### IN-02: `parseCoordKey`'s `?? 0` fallback doesn't actually guard against malformed keys

**File:** `src/render/input/attackInput.ts:46-49`
**Issue:**
```typescript
function parseCoordKey(key: string): TileCoord {
  const [x, y] = key.split(",").map(Number);
  return { x: x ?? 0, y: y ?? 0 };
}
```
`??` only substitutes on `null`/`undefined`. If `key` is malformed (e.g. missing a comma, or non-numeric), `Number(...)` produces `NaN`, and `NaN ?? 0` evaluates to `NaN` (not `0`), so the apparent safety net does nothing for the actual failure mode it looks like it's guarding against. In practice this is harmless today since every call site generates `key` via `coordKey()`'s own `${x},${y}` format (`TileLayer.ts:25-27`), so malformed input never actually reaches this function — but the fallback reads as a safety guarantee it doesn't provide.
**Fix:** Either drop the fallback (since it's currently unreachable/decorative) or make it real: `const x = Number.isFinite(parsed[0]) ? parsed[0] : 0;`.

---

_Reviewed: 2026-11-29T00:00:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
