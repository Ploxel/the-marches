// Houses (v0.2, manual urban sprawl). A county houses RURAL_HOUSING people on
// scattered farmsteads plus HOUSE_POP per standing house; its population cap is
// the lower of that and what the land can feed (counties.ts). The player lays
// houses out by hand around a settlement (AoE-style, one click or a dragged
// row); AI realms, vassals and any county left to the steward build them
// automatically along the roads and around the centre. Positions are map
// tiles (floats); a point's cell is the nearest cell centre, which matches the
// Voronoi raster exactly.
import { builtHoldings, countyLandCap } from "./counties";
import type { County, GameState, House, Realm } from "./types";
import type { World } from "../world/world";

export const HOUSE_POP = 25;
export const RURAL_HOUSING = 150;
export const HOUSE_COST = 1;
export const HOUSE_DAYS = 20;
/** Tiles between house centres. */
export const HOUSE_SPACING = 0.17;
/** Tiles from a settlement (or the rural county seat) within which houses may stand. */
export const HOUSE_RADIUS = 4;
export const MAX_HOUSES_PER_COUNTY = 240;
/** Rows dragged by the player are capped so one gesture can't empty the treasury. */
export const MAX_ROW = 30;
const STEWARD_FILL = 0.75; // build once the people fill this share of the housing
const STEWARD_PER_MONTH = 8;

// ---------- point → cell (nearest cell centre, bucketed) ----------

const BUCKET = 8;
const indexes = new WeakMap<World, { cols: number; rows: number; start: Int32Array; items: Int32Array }>();

function cellIndex(world: World) {
  let idx = indexes.get(world);
  if (idx) return idx;
  const cols = Math.ceil(world.width / BUCKET) + 1;
  const rows = Math.ceil(world.height / BUCKET) + 1;
  const n = world.cx.length;
  const bucketOf = new Int32Array(n);
  const count = new Int32Array(cols * rows + 1);
  for (let i = 0; i < n; i++) {
    const bx = Math.min(cols - 1, Math.max(0, Math.floor(world.cx[i]! / BUCKET)));
    const by = Math.min(rows - 1, Math.max(0, Math.floor(world.cy[i]! / BUCKET)));
    bucketOf[i] = by * cols + bx;
    count[bucketOf[i]! + 1]!++;
  }
  for (let b = 0; b < cols * rows; b++) count[b + 1]! += count[b]!;
  const start = count.slice();
  const fill = count.slice();
  const items = new Int32Array(n);
  for (let i = 0; i < n; i++) items[fill[bucketOf[i]!]!++] = i;
  idx = { cols, rows, start, items };
  indexes.set(world, idx);
  return idx;
}

/** The cell a map point (tiles) falls in, or -1 off the map. */
export function cellAtPoint(world: World, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height) return -1;
  const { cols, rows, start, items } = cellIndex(world);
  const bx = Math.floor(x / BUCKET);
  const by = Math.floor(y / BUCKET);
  let best = -1;
  let bestD = Infinity;
  for (let ring = 1; ring <= 4 && best < 0; ring++) {
    for (let yy = Math.max(0, by - ring); yy <= Math.min(rows - 1, by + ring); yy++) {
      for (let xx = Math.max(0, bx - ring); xx <= Math.min(cols - 1, bx + ring); xx++) {
        const b = yy * cols + xx;
        for (let k = start[b]!; k < start[b + 1]!; k++) {
          const i = items[k]!;
          const d = (world.cx[i]! - x) ** 2 + (world.cy[i]! - y) ** 2;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
      }
    }
  }
  return best;
}

// ---------- housing ----------

export function standingHouses(county: County): number {
  let n = 0;
  for (const h of county.houses) if (h.daysLeft <= 0) n++;
  return n;
}

/** People the county's homes can shelter. */
export function housingCap(county: County): number {
  return RURAL_HOUSING + standingHouses(county) * HOUSE_POP;
}

/** Where houses gather: built settlements, or the county seat while the county is rural. */
export function houseAnchors(state: GameState, county: County): { x: number; y: number }[] {
  const w = state.world;
  const built = builtHoldings(county);
  if (built.length) return built.map((h) => ({ x: w.cx[h.cell]!, y: w.cy[h.cell]! }));
  const seat = state.geo.counties[county.id]!.seat;
  return [{ x: w.cx[seat]!, y: w.cy[seat]! }];
}

/** Why a house can't stand at (x, y) in `county` for `realm`, ignoring gold; null if it can. */
export function houseSpotBlocker(state: GameState, realm: Realm, county: number, x: number, y: number, extra: House[] = []): string | null {
  if (state.countyOwner[county] !== realm.id) return "You can only build in your own counties.";
  const data = state.counties[county]!;
  if (data.houses.length + extra.length >= MAX_HOUSES_PER_COUNTY) return `At most ${MAX_HOUSES_PER_COUNTY} houses per county.`;
  const cell = cellAtPoint(state.world, x, y);
  if (cell < 0 || state.geo.cellCounty[cell] !== county || state.world.water[cell]) return "Build on land inside this county.";
  if (!houseAnchors(state, data).some((a) => Math.hypot(a.x - x, a.y - y) <= HOUSE_RADIUS)) {
    return builtHoldings(data).length ? "Too far from the settlement." : "Too far from the county seat — found a settlement to build elsewhere.";
  }
  const min2 = HOUSE_SPACING * HOUSE_SPACING;
  for (const h of data.houses) if ((h.x - x) ** 2 + (h.y - y) ** 2 < min2) return "Too close to another house.";
  for (const h of extra) if ((h.x - x) ** 2 + (h.y - y) ** 2 < min2) return "Too close to another house.";
  for (const hd of data.holdings) {
    if ((state.world.cx[hd.cell]! - x) ** 2 + (state.world.cy[hd.cell]! - y) ** 2 < (HOUSE_SPACING * 2.2) ** 2) return "Keep the market square open.";
  }
  return null;
}

/** Realms without income (minor polities) build for free; the rest pay per house. */
const pays = (realm: Realm) => realm.kind !== "minor";

/** Lay out houses (the player's click or dragged row). Returns how many were started. */
export function buildHouses(state: GameState, realm: Realm, county: number, spots: { x: number; y: number; rot: number }[]): number {
  const placed: House[] = [];
  for (const s of spots.slice(0, MAX_ROW)) {
    if (pays(realm) && realm.gold < HOUSE_COST) break;
    if (!Number.isFinite(s.x) || !Number.isFinite(s.y) || houseSpotBlocker(state, realm, county, s.x, s.y, placed)) continue;
    if (pays(realm)) realm.gold -= HOUSE_COST;
    placed.push({ x: s.x, y: s.y, rot: Number.isFinite(s.rot) ? s.rot : 0, daysLeft: HOUSE_DAYS });
  }
  state.counties[county]!.houses.push(...placed);
  return placed.length;
}

/** Daily: houses under construction go up on held counties that aren't occupied. */
export function housesTick(state: GameState, besieged: Set<number>): void {
  const o = state.countyOwner;
  for (let c = 0; c < o.length; c++) {
    if (!o[c] || besieged.has(c)) continue;
    for (const h of state.counties[c]!.houses) if (h.daysLeft > 0) h.daysLeft--;
  }
}

// ---------- steward (AI, vassals, counties left to the steward) ----------

function hashRng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Directions of the roads out of an anchor: toward the neighbouring county seats. */
function roadAngles(state: GameState, county: number, ax: number, ay: number): number[] {
  const w = state.world;
  return state.geo.counties[county]!.neighbors.slice(0, 4).map((nb) => {
    const s = state.geo.counties[nb]!.seat;
    return Math.atan2(w.cy[s]! - ay, w.cx[s]! - ax);
  });
}

/**
 * A spot for the next house: ribbons along the roads out of town first (both
 * sides, spreading outward), then infill in blocks around the centre.
 */
export function stewardSpot(state: GameState, realm: Realm, county: number, rnd: () => number): { x: number; y: number; rot: number } | null {
  const data = state.counties[county]!;
  const anchors = houseAnchors(state, data);
  for (let attempt = 0; attempt < 40; attempt++) {
    const a = anchors[attempt % anchors.length]!;
    const roads = roadAngles(state, county, a.x, a.y);
    const reach = HOUSE_SPACING * (2 + Math.sqrt(data.houses.length + 1) * (1 + attempt / 20));
    let x: number;
    let y: number;
    let rot: number;
    if (roads.length && rnd() < 0.55) {
      const road = roads[Math.floor(rnd() * roads.length)]! + (rnd() - 0.5) * 0.15;
      const along = HOUSE_SPACING * (1.5 + rnd() * (reach / HOUSE_SPACING));
      const side = (rnd() < 0.5 ? -1 : 1) * HOUSE_SPACING * 0.8;
      x = a.x + Math.cos(road) * along - Math.sin(road) * side;
      y = a.y + Math.sin(road) * along + Math.cos(road) * side;
      rot = road;
    } else {
      const ang = rnd() * Math.PI * 2;
      const d = HOUSE_SPACING * 2 + rnd() * reach;
      // Snap to a rough grid aligned with the first road: blocks and lanes.
      const g = roads[0] ?? 0;
      const u = Math.round((Math.cos(ang - g) * d) / (HOUSE_SPACING * 1.25)) * HOUSE_SPACING * 1.25;
      const v = Math.round((Math.sin(ang - g) * d) / (HOUSE_SPACING * 1.1)) * HOUSE_SPACING * 1.1;
      x = a.x + u * Math.cos(g) - v * Math.sin(g);
      y = a.y + u * Math.sin(g) + v * Math.cos(g);
      rot = g + (rnd() < 0.8 ? 0 : Math.PI / 2);
    }
    if (!houseSpotBlocker(state, realm, county, x, y)) return { x, y, rot };
  }
  return null;
}

/** Houses a county should get now: its people are outgrowing their homes and the land can feed more. */
function wantsHouses(state: GameState, county: County): boolean {
  const housing = housingCap(county);
  if (housing >= countyLandCap(state, county)) return false;
  const building = county.houses.length - standingHouses(county);
  return county.population >= housing * STEWARD_FILL && building < STEWARD_PER_MONTH;
}

/** Whether the steward plans this county: always for the AI and vassals, by choice for the player. */
export function stewardRuns(state: GameState, realm: Realm, county: County): boolean {
  return realm.id !== state.playerId || county.autoHouses;
}

/** Monthly, staggered by county: the steward lays out houses where people need them. */
export function stewardTick(state: GameState): void {
  const o = state.countyOwner;
  for (let c = state.tick % 30; c < o.length; c += 30) {
    const owner = o[c]!;
    if (!owner) continue;
    const realm = state.realms[owner]!;
    const data = state.counties[c]!;
    if (data.occupier || !stewardRuns(state, realm, data) || !wantsHouses(state, data)) continue;
    const rnd = hashRng(c * 7919 + data.houses.length * 31 + state.tick);
    for (let k = 0; k < STEWARD_PER_MONTH; k++) {
      const s = stewardSpot(state, realm, c, rnd);
      if (!s || !buildHouses(state, realm, c, [s])) break;
    }
  }
}

/** Match setup and spawn: build (already standing) enough houses for the people a county starts with. */
export function houseStartingPopulation(state: GameState, county: number): void {
  const data = state.counties[county]!;
  const realm = state.realms[state.countyOwner[county]!];
  if (!realm) return;
  const need = Math.ceil((data.population * 1.1 - housingCap(data)) / HOUSE_POP);
  const rnd = hashRng(county * 104729 + 17);
  for (let k = 0; k < need; k++) {
    const s = stewardSpot(state, realm, county, rnd);
    if (!s) break;
    data.houses.push({ x: s.x, y: s.y, rot: s.rot, daysLeft: 0 });
  }
}
