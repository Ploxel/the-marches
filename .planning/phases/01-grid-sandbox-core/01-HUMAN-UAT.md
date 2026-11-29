---
status: partial
phase: 01-grid-sandbox-core
source: [01-VERIFICATION.md]
started: 2026-11-29T13:15:00Z
updated: 2026-11-29T13:15:00Z
---

## Current Test

[awaiting human testing]

## Tests

### 1. Self-attack guard UX (CR-01)
Tap or drag onto one of your own interior tiles. Expected: invalid-attack flash + error banner appear, no troops lost, no gold spent. Confirms `ownsTile()`/`isOwnTile()` guards actually block the action in the live UI, not just in unit tests.

### 2. Attacker-loss cap game feel (WR-01)
Commit a small attack (low %) against a strongly-defended tile. Expected: your losses never exceed the troops you actually committed to that attack — no more "send 10, lose 40" outcomes. Confirms the fix reads right in practice, not just that the number is mathematically capped.

### 3. Full match playthrough (phase goal)
Play from world load to a dominance/elimination outcome screen against the 3 AI realms. Expected: territory visibly shifts tile-by-tile as attacks land, gold/population/attitude update live in the HUD, and the match ends with the locked Victory/Defeat copy and correct realm name. This is the core "a human can play a full match" claim — only a real playthrough establishes it.

### 4. AI attitude over extended play (WR-02)
Let the match run a few minutes without attacking a given AI realm, including ticks where that AI realm attacks neutral (unowned) tiles rather than you or another AI. Expected: the AI's attitude score toward you still climbs via `turnPassedPeaceful` even on those neutral-attack ticks — the fix should not have silently suppressed the bonus for AI realms that happen to be expanding into neutral territory that tick.

## Gaps

First human pass (2026-11-29): "No funciona nada". Live playtest in the browser found six real defects that automated verification (16/16 must-haves, 66/66 tests) could not see. All fixed in commits `8983b5a` and `edfbd6a`; 75/75 tests, build clean.

| # | Gap | Root cause | Fix |
|---|-----|-----------|-----|
| G-1 | Player can't see or aim at their own territory | `#hud` overlay covered the top ~200px of the canvas on every window size; player capital at (2,2) sat under it | Map fitted into a world container laid out below a compact one-row HUD; error toast moved to the bottom |
| G-2 | AI never expands; map stays static | Max AI score for neutral land was 0.475 < 0.55 threshold; hostility read the target's attitude entry instead of the AI's own | Rebalanced weights + per-category expansionism; hostility = AI's attitude toward the player; one best target per AI every 3 ticks, ranked for compact round growth |
| G-3 | Gold falls to −∞ | Paid troops raised every tick while affordable but unsustainable; no desertion | Raise only when net income after upkeep stays ≥ 0.25; paid troops desert while gold < 0 |
| G-4 | Enemy tiles near a capital can't be taken | Capture source (strength 1) tied the capital's ambient radius-1 influence; stability tie-break kept the defender | Captures use a strength-2, radius-0 source (flips exactly one tile) |
| G-5 | Expanding into neutral land is free | Neutral defender troops = 0 | Terrain-based settling garrison (plains 2 / forest 3 / hills 4), paid in troops |
| G-6 | No feedback on army size; realm tokens invisible | HUD showed no army; token fill = territory fill | HUD shows ARMY and TERRITORY %; tokens outlined; 1px tile grid gaps; clear messages for own-tile and zero-troop attacks |

Tests 1–4 above still need the user's own pass on the fixed build.
