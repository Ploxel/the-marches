---
type: todo
created: 2026-11-30
source: user design intent (web prototype review)
area: client/render + sim/logistics
suggested_phase: web v0.4 (dots/WebGL), v0.5 (caravans)
---

# Mini-dots (villagers, garrison, caravans) on WebGL

**Rendering:** move map to WebGL with instancing (e.g. PixiJS). Keep sim logic decoupled
from rendering so the swap only touches the draw layer; UI/text stays HTML.

**Dots are representation; the sim holds numbers.**
- Villager dots per settlement; garrison dots (smaller, distinct) per city defence.
- Macro: 1 dot = N people (~100). 1:1 only when zoomed into a county.
- War casualties = numeric delta, visualised by dots disappearing.

**Caravans:**
- Mini-dots travelling between settlements along computed routes.
- Route network: A* over the cell graph (cost: terrain, rivers, roads, borders/war), computed
  once and cached; recompute on border/war/road change.
- Sim advances caravans per hourly tick; renderer interpolates along the polyline per frame.
- Carry goods (ties to economy); can be raided/blockaded in war.
- Related: macro-march-movement-design.md.

## Armies as dots (user, 2026-11-30)

- Army icons change with their composition (levies, men-at-arms types, cavalry…). Later.
- Zoomed in, an army shows as **dots** (its men) with only a **minimal banner indicator**;
  battles read as dots vs dots, while the resolution stays CK3-style (numbers, phases,
  advantage) — the dots are representation only.
