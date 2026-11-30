---
type: todo
created: 2026-11-30
source: user design intent (web prototype review)
area: sim/time
suggested_phase: web now; server P3+
---

# Clock: hours next to the day counter + per-system tick rates

**Intent:** slower time. Multiplayer runs real-time; tick ~= 1 game hour.

**Design:**
- Sim tick = 1 game hour. Show date + hour in the HUD.
- Per-system rates (avoid 24x cost): movement/caravans hourly, economy daily, taxes/levies monthly.
- Speed configurable in single-player; multiplayer uses a fixed real:game ratio (TBD, e.g. 1 game day = 1 real hour).
- Character aging on its own scale so dynasties don't die in a real-time weekend
  (1 tick/real second => 1 game year ~2.4 real hours).
