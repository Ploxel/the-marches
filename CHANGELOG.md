# Changelog

All notable changes to the web prototype. Versions follow `.planning/VERSIONS-WEB.md`.

## [Unreleased] — v0.2 (branch `ccr-f3e2828c-qrt4h4`, not yet released)

### Added

- **Population per county**: each county holds its own people, growing toward what its land feeds (fertility, development, farms, capital). People move with the land on conquest, grant, revoke and absorb; levies killed in battle are missed in the counties that sent them; settlers leave the bordering counties; occupation costs the county 20 % of its people.
- **Living towns**: nothing about buildings is stored; each settlement's look follows from its population. A fixed street plan per town (main roads toward its neighbours, side streets, back lanes, a market square) is generated only when you zoom in, and growth builds the next lots outward: ribbons along the roads first, then the blocks between. Trades come from support values (one shoemaker per ~150 people, a tavern per ~400, a smithy per ~1,500…, after S. John Ross's *Medieval Demographics Made Easy*) and show as shops with awnings, taverns, smithies, tanneries at the edge, chapels, watch towers at the entrances, market stalls and windmills in the fields. Cities get walls; a shrinking town leaves ruins that fade over about a decade; rural counties show a hamlet at their seat. The county panel lists households and trades.
- **Smaller towns**: houses, plots and landmarks drawn at half size; max zoom doubled (96 px/tile).

### Fixed

- Granted counties no longer lose their population.
- Vassal colours are a different hue from the liege, with hatching over vassal land.
- Event feed shows only events touching your realm and vassals (plus fallen kingdoms).

### Known issues

- Town streets and lots can run over rivers (rivers are drawn over land cells, not water).
- Walls are an outline of the inner town and can cut through a few houses.
- The first look at the whole map at mid zoom takes ~120 ms while town plans are generated (cached afterwards).
- Trade support values are approximations, not checked against the source.
- At max zoom the terrain is visibly pixelated (96 px per 4 km tile).
- Not playtested by hand yet.

## [0.1.0] — 2026-11-30

First tagged snapshot of the browser sandbox (TypeScript + PixiJS 8/WebGL, client-only).
Playable from spawn to war, peace and vassal grants.

### Included

- **Core sim** (phase 01): pure `src/sim` (never imports render/UI), fixed day tick, Intent → Command → Execution pipeline, seeded RNG, computed ownership, Realm/Ruler split, pluggable combat resolver, isolated economy module (gold, population, taxes, upkeep, debt).
- **Crownage look** (01.1): textured terrain, soft realm fill, Crownage-style HUD (realm card, leaderboard, clock with 5 speeds, control bar, side panels, event feed).
- **Single Azgaar world** (01.35): the Avantrere map imported as a fixed asset (`public/world/avantrere`), ~1,000 counties generated from its cells, county-level ownership and province-graph movement; smooth county/realm borders and settlement markers.
- **Counties and armies** (01.2–01.4): development, control, holdings (castle/city/temple), buildings, levies, men-at-arms, commanders, army stacks that march/merge/split, battles with phases and reports, supply/attrition, sieges with assault and occupation.
- **Diplomacy** (01.5): casus belli (border, duchy claim, subjugation, independence), war score, peace (enforce / white / surrender), truces, non-aggression pacts and alliances, opinion breakdown.
- **Duchies and vassals** (02, slice 1): duchies grouping counties, title creation, granting counties to knights, offering vassalage to minors, obligation levels (tax/levy shares), revocation with tyranny, absorption, vassal independence revolts.

### Verified for this release

- `npm test` (9 files, 41 tests), `npm run build`: green.
- Browser smoke test: world loads, map renders, spawn, declare war, white peace and county grant all work with no console errors.

### Known issues

- **Vassal vs. liege colour**: a vassal's tint is a small shift of the liege's colour and is hard to tell apart on the map.
- **Granted county loses its population**: a county granted to a knight becomes a `minor` realm, whose population cap (`300 + fertility × 11`) is far below a kingdom's, so its population collapses after the grant.
- **Event log noise**: the feed fills with AI oaths of fealty and other foreign events; it should be filtered to the player's realm.
- Population is tracked per realm and only apportioned to counties for display; there is no real per-county population yet (v0.2).
