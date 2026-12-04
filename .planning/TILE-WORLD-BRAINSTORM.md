# Tile world — brainstorm (2026-12-04)

The tile town (`src/render/townTiles.ts`) is the first generator on the RPG's 1 m grid. The same foundation has to
carry villages, forests, dungeons and anything else the world grows. This lists what that foundation needs and
what we could build on it, ranked. Guardrail at the end: the strategy game comes first.

## Foundation: the render path every tile generator shares
1. **One chunk format.** 128×128 tiles: ground (u8), object id (i32), flags (walkable, solid, door, lit, indoor),
   and an entity list (trees, wells, lamps, NPC spawns). Towns, villages, forests and dungeons all emit it, and one
   renderer and one pathfinder read it. Today `Raster` is most of this; make it the API.
2. **Fixed pixel size.** 32 px per tile shows 40 × 22 m in a 1280×720 camera; 16 px shows 80 × 45 m. Pick one
   before drawing a tileset (the lab's `scale` layer shows both).
3. **Tileset atlas and autotiling** (blob or Wang tiles per ground code) to replace flat colours: grass, field
   strips, paving, cobbles, dirt, water, wall, roofs by kind. Buildings drawn as roof sprites built from rects.
4. **Stable ids.** Building id = hash(town seed, footprint). The world stores only overrides (owner, damage,
   player edits, interiors once generated) over the procedural base: "generate, then override", as in the
   roadmap.
5. **LOD chain from one source:** 1 m tiles → 4 m minimap → 125 m strategy subcell → map tile, each derived from the
   level below. The strategy map then shows the real town (user ask), with lights and mills.
6. **Streaming.** Generate chunks in a Web Worker; cache them in IndexedDB. Districts are already lazy.
7. **Navigation.** A walk mask per chunk, doors as nodes, hierarchical A* with portals between chunks, and flow
   fields for crowds.

## Content on that foundation
- **Interiors** (user ask): a floor-plan generator per kind, generated on first entry and saved.
  - Kinds: house (hall, chamber, shop front), tavern (taproom, rooms upstairs), workshop with yard, church.
  - Storeys linked by stairs; the entrance is the door tile.
- **Villages and hamlets** (100–1,500 people): church, green, crofts along a street, open fields. The countryside
  code already does most of it.
- **Forests:** species by biome, clearings, paths, charcoal burners, hunting lodges, density from the map biome.
- **Dungeons on the same chunks:** BSP rooms or cellular caves.
  - Kinds: crypts under churches, sewers and cisterns under cities, castle cellars, mines.
  - Entrances placed on the surface (a well leads to the cistern, the cathedral to the crypt).
- **Between settlements:** inns, toll bridges, milestones, gallows, shrines, waystations on the roads.
- **State layers that persist (the core value):**
  - burnt or ruined buildings, a breached wall, siege works, fields in season, snow;
  - war damage stays on the map.
- **Street life cues:** market stalls on market day, carts, lamps, smoke from chimneys, mill sails turning.

## More ideas (added after review)
- **Building catalogue as data:** `BUILDING_TYPES` in `townTiles.ts` is the registry: label, group, stone, door,
  night light, roof colour. A new type is a row there and a placement rule. Next step: a shape template per type
  (L-house, U-shaped inn round a yard, courtyard house, hall with porch, round tower) instead of rect + wing. The lab's
  `view=catalog` shows every type at one scale beside the player's 1 m tile.
- **Brushes and editor** (roadmap step 3), rivers included (draw and reshape them): zone and ward paint, road brush by type, building place, draw, fill and
  swap, walls and towers, regenerate area, lock, undo. Edits are saved as overrides (foundation step 4), so they
  survive regeneration.
- **Regional style from the map's culture and biome:** roofs of thatch, tile, slate or shingle; stone or timber;
  walls of wood (palisade) or stone. The same town reads differently in the north and the south.
- **Terrain height:** the castle on the rise, terraces on slopes, streets that follow contours. The map has
  heights; the tile grid ignores them today. Regional style depends on it. With height: fantasy structures of many
  storeys, bridges from one mountain to another, cliff towns.
- **History layers:** an older wall line becomes a ring street, a ruined tower, an abandoned quarter. The town
  shows its past and grows outward the way real ones did.
- **Quarters with identity:** tanners and dyers downstream, a butchers' row, a Jewish or foreign merchants'
  quarter, a red-light lane by the gate; named streets and districts for quests and NPC addresses.
- **Heraldry on the ground:** banners on the town hall, keep and guildhalls. Needs a heraldry system first (none exists yet; the user may build it as a separate app).

## Hooks into the simulation (why this matters to the game)
- **Buildings → economy:** the workshops and shops a town has are its production. The tile town's trade mix should
  come from, and feed, `sim` (today it only reads the profile).
- **Fields → food:** farmland area should match the population the town feeds.
- **Growth and decline:** a growing town adds suburb blocks; a sacked one shows ruins. Tiles follow sim state.
- **Offline players:** Home Anchoring has a real house tile. Their NPC routine is home, work, church, tavern on
  the walk graph.
- **Battles:** a siege uses the town's actual wall, gates and ditch.

## Guardrail: don't lose the game
- **Next, only what the strategy game needs:**
  - the strategy-map stamp from the tile town (LOD chain, step 5);
  - the chunk API and stable ids (steps 1 and 4), so saves and overrides are settled early.
- **Then back to game features.**
- **RPG-only items wait until the RPG milestone:** tileset, interiors, navigation, dungeons, forests.

## Settlement density (user, 2026-12-04; to look at after this list)
- Far too many towns in game, too close together; almost no open land between them.
- A city's region of influence should cover many more map tiles, so it has room to grow (toward ~300,000 people).
- Needs a look at the distribution: fewer, farther-apart seats; villages and hamlets between; open country, woods
  and waste that stay empty. Holding spacing (`HOLDING_MIN_SPACING`) and the scenario's town placement are where to
  start. Not done yet.

## Map review (user, 2026-12-04, after the strategy-map towns)
Done: farmland translucent and tinted to the biome, furlongs offset like brickwork and some split (strips two
ways), nothing farmed on the map's river tiles, map trees kept off rivers and lakes, hamlets are a few farmsteads
round a well on one road (no wards, halls or shops; `HAMLET_K` = 140 m per map tile), rivers in the lakes' blues.
Open:
- Roads between towns read as spiders: tie to the settlement-density work (fewer seats, a road hierarchy).
- Winter snow (weather layer, sampled every few tiles and blurred) bleeds over lakes and whitens them while rivers
  stay blue: freeze both or neither.
- Terrain is one texel per 4 km tile, drawn nearest: blocky next to 1 m towns. Proposal: bake it finer (4–8 texels
  per tile) with noise-warped biome edges and smooth blending, water edges kept crisp. Decide before the biome update.
- All 1,199 unnamed hamlets have 0 people at game start (worked land, no holding): drawn at 20.

## Order agreed (2026-12-04)
1. Shape templates — done: U inns round a stable yard, L corner houses, merchants' houses round a court, halls with
   a tower, the hospital's chapel, sheds behind workshops, round or square towers, roof by region (tile, thatch,
   slate, shingle; from the seed until culture drives it).
2. Strategy-map view from the tile town — done (first pass): from 10 px per map tile, each town is its tile town
   shrunk to one image (built in a web worker, `src/render/townImage.worker.ts`; the plan drawing shows until it
   comes). Grass and water are left to the map; farmland ends on whole furlongs, at most two map tiles out; the
   ground is tinted toward the map's biome colour under the town; lit windows from the houses at night. Hamlets and
   towns over 16 M tiles keep the plan drawing. `?oldtowns` turns it off.
3. Chunk format, stable building ids, overrides.
4. Brushes and editor (rivers too).
5. Terrain height, regional style, fantasy structures; the rest of this list.
6. Then back to the game.
