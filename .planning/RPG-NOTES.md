# RPG mode — design notes (user, 2026-12-03)

Captured from conversation; not yet planned into phases. Builds on `RANKS-MMO-NOTES.md`.

## Philosophy (user's words, condensed)
- The RPG mode is largely **procedural**; the macro map's size is not a constraint (a cell is ~16 × 16 km, ~265 km²,
  far too big to hand-author — content inside a cell is generated).
- **No pointless farming loops.** Quests and hunts must make sense and carry **risk**. Realistic damage makes players
  careful; weapons are mostly bows and blades, firearms very rare at low levels.
- Risk is the appeal: being careful when hunting, not grinding the same mob for 20 coins.

## Cells, streaming, server load
- Moving from cell to cell changes what is **rendered/streamed**, not the server.
- A cell with nobody in it is **not loaded or simulated in detail** by the server (macro sim only).
- Some cells without land/settlement (wilds) can host **procedural dungeons**: generated from a seed, so the server
  stores the seed and only the changes (what was looted/killed), not the whole dungeon.
- Dungeons in some regions can be **re-rolled** (new seed after an epoch/event) so they can be searched again —
  without becoming a farm loop.

## Open questions (for when the RPG milestone starts)
- What re-rolls a dungeon: time, a world event (collapse, new occupants), or player action? Time alone invites farming.
- How the macro (abstract) sim and a detailed cell agree: an army or a harvest simulated abstractly while empty,
  physically while a player is there — the handover must not create or lose things.
- Realistic damage needs ways to learn. **Decided (user, 2026-12-03):** injuries that heal are already part of the
  design; new players get a **grace period / tutorial mode** where the harshest outcomes can't happen at low levels.
  Still open: how long the grace lasts and what ends it (time, level, leaving a starting region).
- Reward must scale with risk, or careful players simply avoid danger.

## Strategy-layer request from the same talk: natural disasters on the map
- Floods, droughts, ruined harvests (and later blight, fire…) mark the **affected cells with a hatch pattern**
  (crosshatch/diagonals, colour by kind), with **one icon per affected area**, not one per cell.
- Hovering/clicking a hatched cell shows a **tooltip**: what it is, its effects (harvest −x %, crossings closed…),
  how long it lasts.
- Today (v0.5) droughts and floods exist in the sim (`climate.ts`, `weather.ts`) but only as weather icons.
