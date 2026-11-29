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

None yet — awaiting first test pass.
