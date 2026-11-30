# Changelog

All notable changes to the web prototype. Versions follow `.planning/VERSIONS-WEB.md`.

## [Unreleased] — v0.2 (branch `ccr-f3e2828c-qrt4h4`, not yet released)

### Added

- **Population per county**: each county holds its own people, growing toward what its land feeds (fertility, development, farms, capital). People move with the land on conquest, grant, revoke and absorb; levies killed in battle are missed in the counties that sent them; settlers leave the bordering counties; occupation costs the county 20 % of its people.
- **Houses and manual urban sprawl**: a county shelters 150 people on farmsteads plus 25 per house. *Build houses* in the county panel: click places one house, drag lays out a street (1 gold, 20 days each, within 4 tiles of a settlement). Homes are a hard ceiling on growth. AI realms and vassals build automatically; player counties can opt into *Steward builds*.
- **Smaller towns**: houses, plots and landmarks drawn at half size; max zoom doubled (96 px/tile).

### Fixed

- Granted counties no longer lose their population.
- Vassal colours are a different hue from the liege, with hatching over vassal land.
- Event feed shows only events touching your realm and vassals (plus fallen kingdoms).

### Known issues

- Houses can be placed over a river (rivers are drawn over land cells, not water).
- At max zoom the terrain is visibly pixelated (96 px per 4 km tile).
- AI expansion with houses was tuned on one seed in a headless sim; not playtested by hand.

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
