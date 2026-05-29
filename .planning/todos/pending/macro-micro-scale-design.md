---
type: todo
created: 2026-05-29
source: P2 UAT (user design intent)
area: client/gameplay
suggested_phase: 3-4
---

# Macro↔Micro scale design (tokens, armies, real-scale cells)

**User intent (verbatim sense):**
- At **macro** scale, individual player tokens should NOT be the primary visual. Macro is
  for **moving armies** — a single macro token logically represents MANY underlying micro
  tokens (a legion/stack). Small relative dots are fine to show how many players are active
  (e.g. when a player enters the game / is at the menu, see active population), but macro is
  army-level command.
- On **massive zoom-in**, the view should **transition to the micro scale**, where each cell
  is instantiated at **real (1:1) scale** — physical cells, real terrain, per-soldier tokens.

**Implications / fit:**
- This is the Macro↔Micro zoom spine (ROADMAP P3 streaming + P4 tactical wedge). Macro tokens
  = aggregated army chits; micro = RegionManifest-streamed 1:1 cell with floating origin.
- P2 renders single player tokens on the macro map purely to prove the lockstep round-trip;
  the army-aggregation + zoom-to-micro transition is later work, not P2.
- Token sizing/representation at macro should become "army stack" glyphs, not 1 dot per entity.

**Action:** revisit in P3 (streaming + camera-vector prefetch + macro→micro transition budget)
and P4 (tactical sub-map). Capture only — do not implement in P2.
