---
type: todo
created: 2026-05-29
source: P2 UAT (user added files to Mapa/)
area: server/import
suggested_phase: 3-5
---

# Import the extra Azgaar export layers (provinces, cities, relations, routes, states, rivers, religions)

**User added these to `Mapa/` (2026-05-29-16:5x exports):**
- `Eryndor Rivers *.geojson` + `Eryndor Rivers *.csv` — river polylines
- `Eryndor Routes *.geojson` + `Eryndor Routes *.csv` — roads / sea routes
- `Eryndor Burgs *.csv` — cities / settlements
- `Eryndor Provinces *.csv` — provinces
- `Eryndor States *.csv` — states / realms
- `Eryndor Relations *.csv` — diplomatic relations between states
- `Eryndor Religions *.csv` — religions
- `Eryndor Heightmap.png` — dedicated heightmap (server heightmap load is now non-fatal)

**Status:** P1/P2 import currently parses the Full JSON + Cells GeoJSON only. These extra
layers are not yet ingested. They feed later systems:
- Rivers/Routes → client rendering (see `client-render-rivers.md`) + logistics (P5).
- Provinces/States/Relations → territorial sovereignty + geopolitics (P5/P6).
- Religions → culture/politics (P6).

**Action:** plan importers for these layers when their consuming phase lands. Keep the
source-agnostic `ParsedWorld` seam (per PROJECT.md / STATE.md note) so they slot in cleanly.
Look at later — not P2.
