---
type: todo
created: 2026-05-29
source: P2 UAT (user feedback)
area: client/rendering
suggested_phase: 3
---

# Macro render visual polish vs Azgaar reference

**Observed (P2 UAT), after the 13-biome palette fix:**
- Interior seas / lakes read as flat uniform ocean — Azgaar shows lighter water + a
  coastline halo. Consider a coastline outline pass and a lake/marine tone split.
- Some ocean-area cells the user wasn't sure were correctly placed — verify cell-id ↔
  centroid join in `cells_export` (centroid uses parse_full_json normalized coords; the
  client now derives token centroids from polygon means, but server-side join should be
  spot-checked).
- Token size: tokens are radius ~4 in an 8192-wide space → very small at full zoom; scale
  token size with the map extent or zoom for visibility.

**Fits:** Phase 3 macro-rendering polish. Not a P2 blocker.
