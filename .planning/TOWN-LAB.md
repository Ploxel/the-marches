# Town lab (v0.7, 2026-12-03)

The town generator on its own, to change it and see the result at once — and the bench the road rework and the
RPG's real-scale towns will be built on.

## Use
- `npm run lab` (or `/town-lab.html` on the dev server). Edit `src/render/townPlan.ts`: Vite reloads, the settings
  stay (they live in the URL).
- Sites: synthetic `flat`, `river`, `coast`, `estuary`, `lake`, `hills-pass` (roads 2–6, river width in subcells,
  reach for multi-cell); a real world cell (+ N neighbouring cells, the world's water, cell borders); a baked
  town from `towns-534.json`.
- Grid of 1/4/9/16 seeds; click one for a large view (wheel zoom, drag pan, Esc back) with a readout under the
  mouse: tile, subcell, metres from the centre, world cell (casilla), ward, lot (m², subcells, standing or not).
- Layers: wards, lots, lots not standing yet, roads, wall, water, cells, tile grid (4 km), subcell grid (125 m),
  landmarks. View `raster` shows the subcell grid the game actually lays the town on.
- Per plan: fingerprint, plan + raster ms, lots standing/planned, median lot side and area, span, built area,
  road length, lots the raster could not place. "Set baseline" freezes fingerprints, numbers and images; after a
  change every panel says `= baseline` or what changed; hold B to see the baseline image. "Bench ×10" times.
- No browser: `npm run town-stats -- [--seeds 100] [--pop 3000] [--baked] [--save f.json] [--compare f.json]` —
  averages per site and how many plans changed against a saved run.

The lab runs the game's own code (`designInput → planTown → rasterizeTown`, `cellDesignGeo` for real ground, the
game's roof count and wall rule); a test checks it builds the same plan the game builds. It is a dev page: not in
the build.

## Scale — what the lab shows today (the hard truth for the RPG)
Avantrère: 1 tile = 4 km, 1 subcell = 125 m (`SUB` = 32). Town plans are drawn at `TOWN_SCALE` 0.5 of a tile.
- A **lot is ~430–500 m across (~20 ha)**; a 3,000-person town shows ~100 lots and **spans 7–11 km**.
  A real medieval town of 3,000 is ~0.5–1 km across, with houses of ~5–10 m and plots of ~100–400 m².
- So today's plan is a **symbol at strategy scale**, ~50× too big linearly; one "lot" stands for a block or a
  quarter, and a subcell (125 m) is far coarser than a house.
- For the RPG at 1:1 the town needs a second, finer level: keep wards/streets/walls from this plan (scaled to real
  size) and subdivide blocks into real plots and buildings (~1 m grid), generated on demand per town. The design
  format already stores only wards, roads, walls and landmarks, so it carries over; what changes is the scale
  constant and a new lot/building level. The lab is where that level gets built and measured.

## Next (road rework, other chat)
- Use the lab's `roads` layer and `roadKm` / `onRoad` numbers; `--compare` to catch unintended changes elsewhere.
- Designs store roads as polylines; a road network with junctions would be a v2 field (additive).
