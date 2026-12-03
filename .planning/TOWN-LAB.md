# Town lab (v0.8, 2026-12-03)

The town generator on its own, to change it and see the result at once — and the bench the road rework and the
RPG's real-scale towns will be built on.

## Use
- Tablet: `node scripts/build-tablet.mjs` also writes `dist-tablet/town-lab.html` (one file, reads the same
  `world/avantrere/` files as the game). Touch: tap a panel, drag pans, pinch zooms, tap a house for its readout,
  "Back to grid" and "Fit" buttons stand in for Esc and F. Settings and baseline may not persist in a sandboxed
  viewer.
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

## Real scale (view `real`, `src/render/townFine.ts`) — roadmap step 2, first cut
Derived from the plan (same wards, gates, wall, water), re-proportioned, not just scaled:
- Each standing map lot becomes one block (inset by a 1.2 m lane); blocks are cut into strip plots perpendicular
  to their street front, frontage/depth/storeys by ward kind; one house at the front of each plot, the back is
  yard. Deep blocks split back to back. Landmark lots become a keep or church.
- Scale `k` (metres per map tile) is solved so the houses hold about the population (capacity ∝ k²; ≤3 passes,
  clamped 40–2000 m/tile). Streets at real width (main 8 m, lane 4 m), wall 2.5 m thick.
- Numbers: 3,000 people → ~500 houses of ~60 m², ~0.6–0.7 km across, k ≈ 250 m/tile (the map plan is ~16×
  larger than the real town); 15,000 → ~1.4 km; ~5–15 ms per town, ~15–30 ms for 12,000 with trades.
- Trades from the town's profile (`sim/game/towns.ts`, the same counts the game uses): every shoemaker, tavern,
  smithy, dock… gets its own house, chosen as on the map (`render/markers.ts`): crafts in their guild's quarter,
  shops and taverns on the main roads toward the market, halls central, tanneries out on the water, docks on the
  shore (or as near it as the town reaches). 3,000 people → ~140 trade buildings in ~470 houses. The rest are
  homes (manors, hovels, barracks by ward). Rural towns get no trades.
- Nothing stands on water but bridges: every plot and house is dry all round its outline (checked every 1.5 m);
  a road over water becomes a bridge (`bridge: true`, drawn as a timber deck); the wall stops at the river or the
  shore (`wall.runs`). On the map the same holds: buildings never took water subcells, and now the wall, its
  towers and gates skip them too (`render/markers.ts`).
- Readout under the mouse: trade, house kind, storeys, people, plot and house m², metres. Scale bar down to 1 m.
- Tests (`tests/render/townFine.test.ts`): deterministic, capacity within ±15% of population, house sizes,
  no house on water.

Known limits (honest): street widths between wards come from the scaled map insets, so they vary with `k`;
houses are row strips only (no courtyards, no irregular infill); a trade takes a normal plot (a hall or a
chapel is not bigger than its neighbours yet); nothing is editable at this level yet; the game
does not use it yet (lab only).

## Next (road rework, other chat)
- Use the lab's `roads` layer and `roadKm` / `onRoad` numbers; `--compare` to catch unintended changes elsewhere.
- Designs store roads as polylines; a road network with junctions would be a v2 field (additive).
