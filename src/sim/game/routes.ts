// Routes between counties (v0.2): how armies get from one county to the next.
//
// Land links follow county borders; crossing water on the way costs time by
// depth (the map's colour code, tiles.depth): fords and shallows ×1.5,
// middling rivers ×2.5, and a great river can only be crossed on a bridge
// (a road — roads.ts). Medium or deep sea and lake water cannot be waded.
// Sea links, CK3-style, let armies embark at a coastal county and land at
// another across the water: a few days to embark and land, then sailing,
// with upkeep doubled while at sea. Every coastal piece of land is reachable
// this way, so no island is ever cut off. Links are fixed geography, built
// once per match.
import type { CountyMap } from "../world/countyGen";
import type { Army, GameState } from "./types";
import type { World, WorldTiles } from "../world/world";
import { DEPTH_MEDIUM, DEPTH_SHALLOW } from "../world/subcells";

export interface Link {
  to: number;
  /** Across the water by ship (embark here, land there). */
  sea: boolean;
  /** Land links: the largest river crossed (0 none .. 3 great) and the deepest open water waded (0..1). */
  river: number;
  water: number;
  /** Length in km (sea links: the sailing distance). */
  km: number;
}

/** Hired ships (no fleet of your own): slow to gather and board (v0.4: 3 → 5 days). */
export const EMBARK_DAYS = 5;
export const SAIL_KM_PER_DAY = 60;
/** Sea links reach this far (tiles) between coastal counties, nearest first, at most SEA_LINKS each. */
const SEA_RANGE = 60;
const SEA_LINKS = 6;
/** Time multiplier for wading: shallow water or a small river, a middling river. */
export const FORD_SLOW = 1.5;
export const RIVER_SLOW = 2.5;

/** Walk the straight line between two map points, tile by tile. */
function sampleLine(ax: number, ay: number, bx: number, by: number, visit: (i: number) => void, W: number): number {
  const steps = Math.ceil(Math.hypot(bx - ax, by - ay) * 2) + 1;
  let last = -1;
  for (let k = 0; k <= steps; k++) {
    const i = Math.floor(ay + ((by - ay) * k) / steps) * W + Math.floor(ax + ((bx - ax) * k) / steps);
    if (i !== last) visit(i);
    last = i;
  }
  return steps;
}

export function buildLinks(world: World, tiles: WorldTiles, geo: CountyMap): Link[][] {
  const W = world.width;
  const km = world.kmPerTile;
  const links: Link[][] = geo.counties.map(() => []);
  const wet = (i: number) => !!world.water[tiles.cell[i]!];
  // Land links: what lies on the way between the two seats.
  for (let a = 0; a < geo.count; a++) {
    const A = geo.counties[a]!;
    for (const b of A.neighbors) {
      const B = geo.counties[b]!;
      let river = 0, water = 0;
      sampleLine(A.x, A.y, B.x, B.y, (i) => {
        if (wet(i)) water = Math.max(water, tiles.depth[i]!);
        else river = Math.max(river, tiles.river[i]!);
      }, W);
      if (water >= DEPTH_MEDIUM) continue; // that way is open water: only by ship
      links[a]!.push({ to: b, sea: false, river, water, km: Math.hypot(B.x - A.x, B.y - A.y) * km });
    }
  }
  // Sea links between coastal counties: mostly-water crossings, nearest first.
  const coastal = geo.counties.filter((c) => c.coastal).map((c) => c.id);
  const seaLink = (a: number, b: number, dist: number) => {
    if (links[a]!.some((l) => l.sea && l.to === b)) return;
    const len = dist * km * 1.25; // ships don't sail in straight lines
    links[a]!.push({ to: b, sea: true, river: 0, water: 0, km: len });
    links[b]!.push({ to: a, sea: true, river: 0, water: 0, km: len });
  };
  const mostlyWater = (A: { x: number; y: number }, B: { x: number; y: number }) => {
    let n = 0, w = 0;
    sampleLine(A.x, A.y, B.x, B.y, (i) => {
      n++;
      if (wet(i)) w++;
    }, W);
    return w / Math.max(1, n) >= 0.5;
  };
  for (const a of coastal) {
    const A = geo.counties[a]!;
    const near = coastal
      .filter((b) => b !== a)
      .map((b) => ({ b, d: Math.hypot(geo.counties[b]!.x - A.x, geo.counties[b]!.y - A.y) }))
      .filter((o) => o.d <= SEA_RANGE)
      .sort((p, q) => p.d - q.d);
    let made = 0;
    for (const o of near) {
      if (made >= SEA_LINKS) break;
      if (!mostlyWater(A, geo.counties[o.b]!)) continue;
      seaLink(a, o.b, o.d);
      made++;
    }
  }
  // No land left behind: join every coastal piece still cut off to the nearest coast outside it.
  for (let guard = 0; guard < 500; guard++) {
    const comp = components(links, geo.count);
    const size = new Map<number, number>();
    for (const c of comp) size.set(c, (size.get(c) ?? 0) + 1);
    const main = [...size.entries()].sort((x, y) => y[1] - x[1])[0]![0];
    const lonely = coastal.find((c) => comp[c] !== main);
    if (lonely === undefined) break;
    const mine = comp[lonely]!;
    let best: { a: number; b: number; d: number } | null = null;
    for (const a of coastal) {
      if (comp[a] !== mine) continue;
      for (const b of coastal) {
        if (comp[b] === mine) continue;
        const d = Math.hypot(geo.counties[b]!.x - geo.counties[a]!.x, geo.counties[b]!.y - geo.counties[a]!.y);
        if (!best || d < best.d) best = { a, b, d };
      }
    }
    if (!best) break;
    seaLink(best.a, best.b, best.d);
  }
  return links;
}

/** Connected pieces of the link graph (great rivers count as joined: a bridge can always be built). */
function components(links: Link[][], n: number): Int32Array {
  const comp = new Int32Array(n).fill(-1);
  let id = 0;
  for (let s = 0; s < n; s++) {
    if (comp[s] !== -1) continue;
    const stack = [s];
    comp[s] = id;
    while (stack.length) {
      const c = stack.pop()!;
      for (const l of links[c]!) {
        if (comp[l.to] !== -1) continue;
        comp[l.to] = id;
        stack.push(l.to);
      }
    }
    id++;
  }
  return comp;
}

/** The link from county a to b, if any (land preferred over sea). */
export function linkBetween(links: Link[][], a: number, b: number): Link | undefined {
  let sea: Link | undefined;
  for (const l of links[a] ?? []) {
    if (l.to !== b) continue;
    if (!l.sea) return l;
    sea = l;
  }
  return sea;
}

/** An army sailing between two coastal counties (CK3-style embarked: no battles, double upkeep). */
export function atSea(state: GameState, army: Army): boolean {
  if (!army.path.length || army.progress <= 0) return false;
  return !!linkBetween(state.links, army.county, army.path[0]!)?.sea;
}

/** Wading penalty of a land link without a road: 1 dry, ×1.5 fords and shallows, ×2.5 middling rivers, Infinity for a great river. */
export function wadeFactor(link: Link): number {
  if (link.sea) return 1;
  if (link.river >= 3) return Infinity;
  if (link.river === 2) return RIVER_SLOW;
  if (link.river === 1 || link.water === DEPTH_SHALLOW) return FORD_SLOW;
  return 1;
}
