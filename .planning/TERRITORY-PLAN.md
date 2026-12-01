# Territory rework: casillas (plan, 2026-11-30, from the user's notes)

## What the user asked
- Much smaller territorial units ("casillas"), so a realm spans many of them and **expansion is slow**,
  even late game. Each casilla has **one biome** (today 76 % of counties mix biomes).
- **One construction per casilla**: a city, a castle, a temple or another building. A city grows to take more
  casillas with development; a capital has more slots; each building has its own levels (CK3-like holding view —
  the user will send a CK3 screenshot).
- **Counties as titles over casillas**: a county is ~3–4 casillas; you create the title by holding them, and the UI
  shows which ones are missing. Custom counties maybe later, balanced.
- **Colonists by sea**: a fifth ship type (colonist ship) from a port settles islands and far coasts.
- **Huge world, realistic mobility** — essential for multiplayer (dungeons, legendary creatures to find).
- All realms human for now. **Resources** per casilla later (deliberately unbalanced; permanent in MP,
  could rotate in SP).

## The data we have
- Azgaar cells: 48,610 (33,024 land), **~16 km across (265 km²), one biome each** — a natural casilla
  (close to a CK3 barony in size).
- Today's counties: 1,777, ~19 cells each. Render tiles: 4 km; subcells: 125 m (towns, roads, rivers).
- World: 7,616 × 4,256 km.

## Proposal
1. **Casilla = Azgaar cell.** Ownership, holdings and colonisation move from counties to casillas
   (33k land units). Counties become titles of ~3–4 neighbouring casillas, drawn to keep one biome where possible;
   duchies and kingdoms above them as now.
2. **Expansion per casilla**: settlers claim one neighbouring casilla at a time (by land), or any coastal casilla
   reachable by a colonist ship from your port. Cost and time scale with distance from your nearest holding.
3. **One holding per casilla** (city / castle / temple / farm estate / mine / lumber camp / port / fort…),
   each with levels; cities spread to adjacent casillas as they grow; capitals get extra slots.
4. **County titles**: hold all (or most) of a county's casillas → create the title; the county window highlights the
   missing ones on the map.
5. Armies march between casillas (16 km steps): movement and battles become local, which suits a big world.
6. Performance: weekly cycles over 33k casillas are fine; daily systems stay on armies; territory overlay per cell.

## Open decision: scale ("1 km per pixel")
- A. **Keep the world at 7,600 km** (4 km render tiles, 125 m subcells for close-up). Casillas are 16 km. *Recommended.*
- B. Read today's map at 1 km/pixel: the world shrinks to 1,900 × 1,060 km (smaller, not bigger).
- C. A new, much bigger raster at 1 km/pixel (7,616 × 4,256 px = 32 M pixels, 16× today's memory): needs
  chunked streaming of the map; heavy for a browser and a tablet. Possible later with the production engine.

## Status (2026-12-01)
- **Phase 1 done**: casillas = cells, county titles ~5 casillas by majority, duchies over titles, CB per county title,
  rural occupation, one settlement per casilla, starts (5 / 30 casillas), rescaled economy and AI, borders by level.
- **Next — phase 2**: one building per casilla within reach of a settlement (radius grows with its level), workers from
  the casilla, flat yields instead of stacking percentages, biome requirements; cities spreading over casillas.
- **Then**: de jure kingdoms over duchies; custom provinces (Stellaris-like, user still deciding); colonist ship.
