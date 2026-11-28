---
type: todo
created: 2026-05-29
source: P2 UAT (user vision)
area: client/rendering
suggested_phase: future
---

# Future: render the world as a planet (spherical/globe view)

**User vision:** long-term, the macro world should be viewable as a round planet (globe),
not just a flat 2D rectangle.

**Notes / implications:**
- This is a significant rendering change: either a 3D sphere with the Azgaar map projected
  onto it (equirectangular → sphere UV), or a 2.5D globe shader. Interacts with the
  Macro↔Micro zoom spine and floating-origin work in Phase 3.
- Current macro render is flat 2D (D-03/D-12 minimalist token/chit). A globe is an
  additive "world overview" mode, likely zoom-out beyond the flat macro.
- Determinism unaffected (pure client rendering).

**Fits:** revisit during/after Phase 3 (streaming infra) or as a dedicated visual milestone.
Capture only — do not implement in P2.
