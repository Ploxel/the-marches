// Town plans (v0.2, living towns). A settlement's street plan is fixed by a
// seed and its roads, and generated only when the town is drawn up close.
// Growth is the reveal order of its building lots: lots along the main roads
// near the market square come first (ribbon development), then the side
// streets branching off them, then the back lanes — so a hamlet is a cluster
// at the crossroads, a village stretches along its roads and a town fills
// the blocks between them. A bigger population reveals more lots; nothing
// already standing ever moves. Pure geometry: no Pixi, testable in node.
//
// v0.2 towns 2: roads open one by one as the town grows (the first two form a
// through-road; a metropolis fills six), density comes in stages (wall-to-wall
// near the square, gaps further out, loose suburbs), about a third of towns
// grow in rings, and lots by the water are marked for docks and tanneries.

export interface Lot {
  x: number;
  y: number;
  /** Street direction (radians): the building's long side faces it. */
  rot: number;
  /** Reveal order (lower = built earlier). */
  key: number;
  /** Distance from the square along the streets (tiles). */
  d: number;
  /** 0 main road, 1 side street, 2 lane. */
  rank: number;
  /** Street it fronts (index into `streets`). */
  street: number;
  /** Main road it grows from (0 = the first road out of the square): its quarter. */
  road: number;
  /** Water within half a house-width or so (river bank, shore). */
  water: boolean;
}

export interface Street {
  rank: number;
  /** Polyline x0,y0,x1,y1,… from where it starts. */
  pts: number[];
  /** Reveal key at each point: a street is drawn as far as its lots are built. */
  keys: number[];
}

export interface TownPlan {
  x: number;
  y: number;
  square: number;
  /** Grows in rings (circular streets) rather than only by branching. */
  ringed: boolean;
  /** Direction of each main road, in opening order. */
  roads: number[];
  lots: Lot[];
  streets: Street[];
}

export interface PlanInput {
  seed: number;
  x: number;
  y: number;
  /** Directions (radians) and lengths (tiles) of the roads to neighbouring places. */
  roads: { a: number; len: number }[];
  isLand: (x: number, y: number) => boolean;
  /** Where a main road may run (e.g. across a river on a bridge); defaults to `isLand`. */
  isCrossable?: (x: number, y: number) => boolean;
  /** Footprint scale: 1 = a 0.4-tile house. */
  scale: number;
}

function rng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rank weights: how much later a side street / lane fills than the road it leaves. */
const RANK_DELAY = [0, 0.9, 1.9];
/** How much later (in reveal key) each main road starts filling: a village has two, a metropolis six. */
export const ROAD_OPEN = [0, 0.3, 2.3, 3.6, 5.3, 7.8];

export function planTown(input: PlanInput): TownPlan {
  const S = input.scale;
  const r = rng(input.seed);
  const PLOT = 0.34 * S; // lot pitch along a street (suburbs)
  const SETBACK = 0.27 * S; // lot centre to street centre
  const MIN_GAP = 0.24 * S; // between lot centres
  const square = 0.8 * S;
  const ringed = r() < 0.3;
  /** Density stages by distance from the square: dense core, gaps, loose suburbs. */
  const stage = (d: number) => (d < 2.5 * S ? { pitch: 0.75, gap: 0.03 } : d < 5 * S ? { pitch: 0.9, gap: 0.12 } : { pitch: 1.1, gap: 0.3 });
  const { x: ox, y: oy } = input;
  const streets: Street[] = [];
  const candidates: Lot[] = [];

  /** Walk a street from (x, y) heading `a`, laying lots on both sides; returns its points. */
  const walk = (x: number, y: number, a: number, len: number, rank: number, key0: number, d0: number, wander: number, road: number, onPoint?: (x: number, y: number, a: number, t: number, key: number, d: number) => void, turn = 0) => {
    const street: Street = { rank, pts: [x, y], keys: [key0] };
    const id = streets.length;
    streets.push(street);
    let t = 0;
    while (t < len) {
      const st = stage(Math.hypot(x - ox, y - oy));
      const step = PLOT * st.pitch;
      a += (r() - 0.5) * wander + turn * step;
      const nx = x + Math.cos(a) * step;
      const ny = y + Math.sin(a) * step;
      // Streets stop at the water; main roads may bridge a river (but lots never stand in it).
      if (!(rank === 0 && input.isCrossable ? input.isCrossable(nx, ny) : input.isLand(nx, ny))) break;
      x = nx;
      y = ny;
      t += step;
      const key = key0 + (t / S) * (1 + rank * 0.25);
      street.pts.push(x, y);
      street.keys.push(key);
      for (const side of [-1, 1]) {
        if (r() < st.gap) continue; // a gap: yard, alley or garden
        const lx = x + Math.cos(a + (side * Math.PI) / 2) * SETBACK;
        const ly = y + Math.sin(a + (side * Math.PI) / 2) * SETBACK;
        candidates.push({ x: lx, y: ly, rot: a, key: key + r() * 0.35, d: d0 + t, rank, street: id, road, water: false });
      }
      onPoint?.(x, y, a, t, key, d0 + t);
    }
  };

  // Opening order: the nearest place first, then the road most opposite it (a through-road), then the rest.
  let pool = input.roads.length ? input.roads.slice() : [{ a: r() * Math.PI * 2, len: 12 }];
  // Roads in almost the same direction merge into one.
  pool = pool.filter((p, i) => pool.findIndex((q) => Math.abs(Math.atan2(Math.sin(p.a - q.a), Math.cos(p.a - q.a))) < 0.5) === i);
  const roads = [pool.shift()!];
  if (pool.length) {
    const opp = pool.reduce((best, p) => (Math.cos(p.a - roads[0]!.a) < Math.cos(best.a - roads[0]!.a) ? p : best));
    roads.push(opp);
    pool = pool.filter((p) => p !== opp);
  } else {
    roads.push({ a: roads[0]!.a + Math.PI + (r() - 0.5) * 0.6, len: 10 }); // a lane out the other way
  }
  roads.push(...pool.slice(0, 6 - roads.length));
  roads.forEach((road, ri) => {
    const len = Math.min(road.len * 0.45, 14 * S);
    const sx = ox + Math.cos(road.a) * square;
    const sy = oy + Math.sin(road.a) * square;
    let nextBranch = 0.8 * S + r() * 0.4 * S;
    let side = r() < 0.5 ? -1 : 1;
    walk(sx, sy, road.a, len, 0, ROAD_OPEN[ri]!, square, 0.1, ri, (x, y, a, t, key, d) => {
      if (t < nextBranch) return;
      nextBranch = t + (0.9 + r() * 0.5) * S;
      if (ringed && r() < 0.5) return; // ringed towns branch less: the rings do the filling
      const both = r() < 0.35;
      for (const sd of both ? [-1, 1] : [side]) {
        const ba = a + sd * (Math.PI / 2 + (r() - 0.5) * 0.35);
        const blen = (1.4 + r() * 1.6) * S * Math.max(0.45, 1 - t / (len * 1.4));
        let nextLane = 0.9 * S;
        walk(x + Math.cos(ba) * 0.12 * S, y + Math.sin(ba) * 0.12 * S, ba, blen, 1, key + RANK_DELAY[1]!, d, 0.14, ri, (lx, ly, la, lt, lkey, ld) => {
          if (lt < nextLane || r() < 0.45) return;
          nextLane = lt + (0.9 + r() * 0.6) * S;
          const sd2 = r() < 0.5 ? -1 : 1;
          const lane = la + sd2 * (Math.PI / 2 + (r() - 0.5) * 0.3);
          walk(lx + Math.cos(lane) * 0.12 * S, ly + Math.sin(lane) * 0.12 * S, lane, (0.7 + r() * 0.7) * S, 2, lkey + RANK_DELAY[2]! - RANK_DELAY[1]!, ld, 0.2, ri);
        });
      }
      side = -side;
    });
  });

  // Ringed towns: circular streets at set distances, each filling once the town has reached it.
  if (ringed) {
    const near = (a: number) => roads.reduce((bi, rd, i) => (Math.cos(a - rd.a) > Math.cos(a - roads[bi]!.a) ? i : bi), 0);
    for (const radius of [2, 3.6, 5.2]) {
      const R = radius * S;
      const a0 = r() * Math.PI * 2;
      const arc = Math.PI * 2 * R * (0.92 - r() * 0.15); // rings are rarely closed
      walk(ox + Math.cos(a0) * R, oy + Math.sin(a0) * R, a0 + Math.PI / 2, arc, 1, radius * 1.05 + 1.2, R, 0.04, near(a0), undefined, 1 / R);
    }
  }

  // Accept lots in reveal order; an earlier lot wins any clash.
  candidates.sort((p, q) => p.key - q.key);
  const cell = MIN_GAP;
  const grid = new Map<number, Lot[]>();
  const keyOf = (gx: number, gy: number) => gx * 73856093 ^ gy * 19349663;
  const lots: Lot[] = [];
  // Streets are kept clear: no lot centre on top of another street's line.
  const streetGrid = new Map<number, number[]>();
  streets.forEach((st, id) => {
    for (let i = 0; i < st.pts.length; i += 2) {
      const k = keyOf(Math.floor(st.pts[i]! / cell), Math.floor(st.pts[i + 1]! / cell));
      const list = streetGrid.get(k);
      if (list) list.push(id, i);
      else streetGrid.set(k, [id, i]);
    }
  });
  const clear2 = (0.17 * S) ** 2;
  for (const lot of candidates) {
    if (Math.hypot(lot.x - ox, lot.y - oy) < square + 0.1 * S) continue;
    if (!input.isLand(lot.x, lot.y)) continue;
    const gx = Math.floor(lot.x / cell);
    const gy = Math.floor(lot.y / cell);
    let ok = true;
    for (let dx = -1; dx <= 1 && ok; dx++) {
      for (let dy = -1; dy <= 1 && ok; dy++) {
        for (const o of grid.get(keyOf(gx + dx, gy + dy)) ?? []) {
          if ((o.x - lot.x) ** 2 + (o.y - lot.y) ** 2 < MIN_GAP * MIN_GAP) {
            ok = false;
            break;
          }
        }
        const sp = streetGrid.get(keyOf(gx + dx, gy + dy));
        if (sp) {
          for (let i = 0; i < sp.length && ok; i += 2) {
            if (sp[i] === lot.street) continue;
            const st = streets[sp[i]!]!;
            const px = st.pts[sp[i + 1]!]!;
            const py = st.pts[sp[i + 1]! + 1]!;
            if ((px - lot.x) ** 2 + (py - lot.y) ** 2 < clear2) ok = false;
          }
        }
      }
    }
    if (!ok) continue;
    for (let k = 0; k < 8 && !lot.water; k++) {
      const a = (k / 8) * Math.PI * 2;
      if (!input.isLand(lot.x + Math.cos(a) * 0.45 * S, lot.y + Math.sin(a) * 0.45 * S)) lot.water = true;
    }
    lots.push(lot);
    const k = keyOf(gx, gy);
    const list = grid.get(k);
    if (list) list.push(lot);
    else grid.set(k, [lot]);
  }
  return { x: ox, y: oy, square, ringed, roads: roads.map((rd) => rd.a), lots, streets };
}

/** The highest reveal key among the first `n` lots (streets are drawn up to it). */
export function revealedKey(plan: TownPlan, n: number): number {
  if (n <= 0) return -Infinity;
  return plan.lots[Math.min(n, plan.lots.length) - 1]!.key;
}
