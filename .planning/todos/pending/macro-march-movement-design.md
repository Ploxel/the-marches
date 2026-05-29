---
type: todo
created: 2026-05-29
source: P2 UAT (user design intent)
area: gameplay/movement
suggested_phase: 4-5
---

# Macro marches / cell-to-cell movement — design (NOT the P2 click-to-move)

**User intent:** the way tokens march between cells will be computed *totally differently*
from the P2 click-to-move stub. Two directions to explore:
1. **Macro route planning** — plan routes across the macro scale considering **army resources**
   (supply, terrain, distance), i.e. armies follow planned multi-cell routes, not single hops.
2. **Seamless "portals" between adjacent Voronoi cells** — near-seamless transitions between
   neighboring cells (relevant to the macro↔micro seam and to streaming).

**Status:** P2's left-click → MoveToken is a throwaway proof of the lockstep round-trip and
is explicitly deprioritized ("el movimiento NO funciona pero da igual"). Do not invest in the
P2 click-to-move; the real movement model is a later design (Phase 4 tactical / Phase 5
territorial + logistics, and ties into the macro/micro scale + streaming work).

**Related:** `macro-micro-scale-design.md` (army stacks vs micro tokens).
