---
type: todo
created: 2026-11-30
source: user decision (v0.3 seasons/weather)
area: sim/economy
suggested_phase: web v0.5 (economy + logistics)
---

# Economy rework: many resources, tied to seasons and weather

Today gold is the only currency and weather/seasons only scale the land's yield and growth (v0.3).
The rework will add more resources than gold (grain, timber, stone, iron, wool, salt, horses…),
produced per county by biome, and each one will answer to the season and the weather in its own
way (harvests in Reaping/Harvestmoon, timber in winter, fishing stopped by storms, mines unaffected).
Keep the v0.3 weather module (src/sim/world/weather.ts) as the single source of climate for it.
