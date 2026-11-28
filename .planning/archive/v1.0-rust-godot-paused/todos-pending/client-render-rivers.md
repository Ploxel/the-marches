---
type: todo
created: 2026-05-29
source: P2 UAT (user feedback)
area: client/rendering
suggested_phase: 3
---

# Render rivers (and trade routes) on the macro client

**Observed (P2 UAT):** rivers don't load/render in the Godot macro view. The server
parses `Eryndor Rivers *.geojson` (and routes) but they are NOT exported to the client.

**What's needed:**
- Export river polylines (and optionally trade routes) to a client-loadable file
  (extend `cells_export` or add a `rivers.bin`), normalized in the SAME bbox/uniform-scale
  space as the cell mesh (see `macro_view::normalize_vert`).
- Render as 2D polylines (Line2D or a line ArrayMesh) above the cell mesh, below tokens.

**Fits:** Phase 3 (open-world streaming / richer macro rendering) or a P2 visual polish quickfix.
