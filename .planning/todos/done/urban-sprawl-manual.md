---
type: todo
created: 2026-11-30
source: user design intent (web prototype review)
area: gameplay/fief
suggested_phase: web v0.2
---

# Manual urban sprawl, smaller buildings

Sprawl becomes fully manual (AoE-style layout). Shrink building footprints first,
before manual placement, to avoid redoing layouts. Capacity tied to county population.

## Outcome (2026-11-30)

Built as manual house placement (cce0609), then replaced at the user's request by
living towns: no stored buildings, a generated street plan per settlement that
fills as the population grows, and trades from support values
(src/sim/game/towns.ts, src/render/townPlan.ts). See CHANGELOG [Unreleased].
