---
type: todo
created: 2026-11-30
source: user design intent (web prototype review)
area: sim/time
suggested_phase: web v0.3
---

# Clock: hours next to the day counter + per-system tick rates

**Intent:** slower time. Multiplayer runs real-time; tick ~= 1 game hour.

**Design:**
- Sim tick = 1 game hour. Show date + hour in the HUD.
- Per-system rates (avoid 24x cost): movement/caravans hourly, economy daily, taxes/levies monthly.
- Speed configurable in single-player; multiplayer uses a fixed real:game ratio (TBD, e.g. 1 game day = 1 real hour).
- Character aging on its own scale so dynasties don't die in a real-time weekend
  (1 tick/real second => 1 game year ~2.4 real hours).

**User input 2026-11-30:** multiplayer will run slower than 1 game day per real hour, maybe even less.
So the hour tick matters for pacing: at that speed armies and caravans must move visibly within the hour,
and economy/aging cannot use the same clock (a game year would take 15+ real days). The real-time
pace ratio is left to the implementation ("como vayas viendo"). The v0.3 clock shows the hour already,
but only as display: the sim still steps one day at a time.

**Decision 2026-11-30 (multiplayer time):** one authoritative clock on the server; every player sees
the same game time and the same day/night. Not each player's local time. Fixed real:game ratio,
1 game day per real hour or slower. Character aging on its own slower clock.
