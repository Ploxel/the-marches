---
type: todo
created: 2026-11-30
source: user design intent (web prototype review)
area: gameplay/territory
suggested_phase: web P2-P3
---

# Player-defined counties built from small cells

**Intent:** counties are not prefixed. They are clusters of small Voronoi cells ("mini-casillas"),
so territory can be split and re-shaped by players.

**Design:**
- Founding a castle/settlement claims nearby cells -> new county.
- Cells can be transferred between adjacent counties of the same owner.
- Constraints: contiguous (BFS check), min/max cell count, exactly one seat cell.
- Duchies (~270) must be computed from cells, or recomputed on any county change.
- AI must found/reshape counties too, otherwise only the player uses it.
- Avoid free-paint county editing (micromanagement + illegible borders).

**Fits:** CLAUDE.md "Adaptive Voronoi polygons (mutable by player action)".
