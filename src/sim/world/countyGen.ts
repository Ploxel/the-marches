// Dynamic counties (Phase 01.35, user: provinces are simulated, not taken
// from Azgaar). ~1,000 counties grown at match start from spaced seeds over
// the cell graph; growth is costlier through mountains, hills and forest, so
// borders tend to follow relief. Islands without a seed become their own
// county or join the nearest one. Deterministic from the match seed.
import { createRng } from "../rng";
import { MinHeap } from "../game/heap";
import { Terrain } from "./terrain";
import { neighborsOf, type World } from "./world";

export interface CountyGeo {
  id: number;
  name: string;
  seat: number; // cell
  cells: Int32Array;
  area: number; // px²
  fertility: number;
  /** Centroid in map px. */
  x: number;
  y: number;
  neighbors: number[];
  coastal: boolean;
  /** Second moments for label orientation (area-weighted). */
  m: { sx: number; sy: number; sxx: number; syy: number; sxy: number; w: number };
}

export interface CountyMap {
  count: number;
  cellCounty: Int32Array; // -1 for water
  counties: CountyGeo[];
}

const GROW_COST: Record<number, number> = {
  [Terrain.Sand]: 1.2,
  [Terrain.Plains]: 1,
  [Terrain.Grassland]: 1,
  [Terrain.Forest]: 1.5,
  [Terrain.Hills]: 2.2,
  [Terrain.Mountains]: 5,
};

const PRE = [
  "Ash", "Brom", "Cal", "Dun", "Eld", "Fen", "Gar", "Hol", "Ive", "Kel", "Lor", "Mar", "Nor", "Oak", "Pen", "Ros",
  "Stan", "Thorn", "Ul", "Wen", "Yar", "Ald", "Bel", "Cor", "Dra", "Elm", "Frey", "Glen", "Hart", "Ingle", "Kir",
  "Lyn", "Mor", "Nether", "Orm", "Pyr", "Quen", "Rav", "Sel", "Tarn", "Vale", "Wyn", "Ard", "Brae", "Craig", "Dal",
];
const SUF = [
  "ford", "wick", "ham", "dale", "mere", "by", "ton", "holt", "stead", "bury", "moor", "wood", "field", "combe",
  "lea", "haven", "march", "gate", "watch", "fell", "hollow", "brook", "crest", "barrow", "reach",
  "thorpe", "well", "ridge", "ness", "wold", "shaw", "burn", "cliff", "glen", "mouth",
];

export function generateCounties(world: World, seed: number, target = 2000): CountyMap {
  const rng = createRng(seed * 31 + 7);
  const n = world.cellCount;
  const avgArea = world.landArea / target;
  const minDist = Math.sqrt(avgArea) * 0.92;
  const B = Math.max(4, minDist);
  const bw = Math.ceil(world.width / B) + 1;
  const grid = new Map<number, number[]>();

  // 1. Seeds: random order, accepted when far enough from every other seed.
  const order: number[] = [];
  for (let i = 0; i < n; i++) if (!world.water[i] && world.terrain[i] !== Terrain.Mountains) order.push(i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const seeds: number[] = [];
  for (const c of order) {
    const x = world.cx[c]!;
    const y = world.cy[c]!;
    const gx = Math.floor(x / B);
    const gy = Math.floor(y / B);
    let ok = true;
    for (let dy = -1; dy <= 1 && ok; dy++) {
      for (let dx = -1; dx <= 1 && ok; dx++) {
        for (const s of grid.get((gy + dy) * bw + gx + dx) ?? []) {
          if ((world.cx[s]! - x) ** 2 + (world.cy[s]! - y) ** 2 < minDist * minDist) {
            ok = false;
            break;
          }
        }
      }
    }
    if (!ok) continue;
    seeds.push(c);
    const key = gy * bw + gx;
    const list = grid.get(key);
    if (list) list.push(c);
    else grid.set(key, [c]);
  }

  // 2. Multi-source growth (Dijkstra) over land cells.
  const owner = new Int32Array(n).fill(-1);
  const cost = new Float32Array(n).fill(Infinity);
  const heap = new MinHeap();
  seeds.forEach((s, k) => {
    owner[s] = k;
    cost[s] = 0;
    heap.push(0, s);
  });
  while (heap.size) {
    const c = heap.pop()!;
    for (const nb of neighborsOf(world, c)) {
      if (world.water[nb]) continue;
      const d = Math.hypot(world.cx[nb]! - world.cx[c]!, world.cy[nb]! - world.cy[c]!);
      const riverCross = world.river[nb] && world.river[c] && world.river[nb] !== world.river[c] ? 3 : 0;
      const next = cost[c]! + d * (GROW_COST[world.terrain[nb]!] ?? 1) + riverCross;
      if (next < cost[nb]!) {
        cost[nb] = next;
        owner[nb] = owner[c]!;
        heap.push(next, nb);
      }
    }
  }

  // 3. Seedless land (small islands): own county if big enough, else nearest.
  let countyCount = seeds.length;
  const seen = new Uint8Array(n);
  const extraSeats: number[] = [];
  for (let i = 0; i < n; i++) {
    if (world.water[i] || owner[i]! >= 0 || seen[i]) continue;
    const comp: number[] = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      comp.push(c);
      for (const nb of neighborsOf(world, c)) {
        if (!world.water[nb] && !seen[nb] && owner[nb]! < 0) {
          seen[nb] = 1;
          stack.push(nb);
        }
      }
    }
    if (comp.length >= 4) {
      const id = countyCount++;
      for (const c of comp) owner[c] = id;
      extraSeats.push(comp.reduce((a, b) => (world.pop[b]! > world.pop[a]! ? b : a), comp[0]!));
    } else {
      for (const c of comp) {
        let best = 0;
        let bestD = Infinity;
        seeds.forEach((s, k) => {
          const d = (world.cx[s]! - world.cx[c]!) ** 2 + (world.cy[s]! - world.cy[c]!) ** 2;
          if (d < bestD) {
            bestD = d;
            best = k;
          }
        });
        owner[c] = best;
      }
    }
  }

  // 4. Build county records.
  const members: number[][] = Array.from({ length: countyCount }, () => []);
  for (let i = 0; i < n; i++) if (owner[i]! >= 0) members[owner[i]!]!.push(i);
  const usedNames = new Set<string>();
  const counties: CountyGeo[] = members.map((cells, id) => {
    let area = 0;
    let fert = 0;
    const m = { sx: 0, sy: 0, sxx: 0, syy: 0, sxy: 0, w: 0 };
    let coastal = false;
    let seat = id < seeds.length ? seeds[id]! : extraSeats[id - seeds.length]!;
    let bestPop = -1;
    for (const c of cells) {
      const a = world.area[c]!;
      const x = world.cx[c]!;
      const y = world.cy[c]!;
      area += a;
      fert += world.fertility[c]!;
      m.sx += x * a;
      m.sy += y * a;
      m.sxx += x * x * a;
      m.syy += y * y * a;
      m.sxy += x * y * a;
      m.w += a;
      if (world.coast[c]) coastal = true;
      const score = world.pop[c]! * (world.terrain[c] === Terrain.Mountains ? 0.3 : 1);
      if (score > bestPop) {
        bestPop = score;
        seat = c;
      }
    }
    let name = "";
    for (let tries = 0; tries < 20 && (!name || usedNames.has(name)); tries++) {
      name = PRE[Math.floor(rng() * PRE.length)]! + SUF[Math.floor(rng() * SUF.length)]!;
    }
    for (let k = 0; usedNames.has(name); k++) name = `${name.split(" ")[0]} ${["Minor", "Upper", "Lower", "East", "West", "Old", "New", "High", "Nether"][k % 9]}${k >= 9 ? " " + (k + 1) : ""}`;
    usedNames.add(name);
    return {
      id,
      name,
      seat,
      cells: Int32Array.from(cells),
      area,
      fertility: fert,
      x: m.sx / Math.max(m.w, 1),
      y: m.sy / Math.max(m.w, 1),
      neighbors: [],
      coastal,
      m,
    };
  });

  // 5. Adjacency.
  const adj = counties.map(() => new Set<number>());
  for (let i = 0; i < n; i++) {
    const a = owner[i]!;
    if (a < 0) continue;
    for (const nb of neighborsOf(world, i)) {
      const b = owner[nb]!;
      if (b >= 0 && b !== a) adj[a]!.add(b);
    }
  }
  counties.forEach((c, k) => (c.neighbors = [...adj[k]!].sort((x, y) => x - y)));

  return { count: countyCount, cellCounty: owner, counties };
}

// ---------- v0.5 casillas: one territorial unit per Azgaar land cell ----------

/** Casillas (user, 2026-12-01): every land cell is its own unit of ownership, conquest and building. */
export function generateCasillas(world: World, seed: number): CountyMap {
  const rng = createRng(seed * 131 + 17);
  const n = world.cellCount;
  const cellCounty = new Int32Array(n).fill(-1);
  const counties: CountyGeo[] = [];
  for (let c = 0; c < n; c++) {
    if (world.water[c]) continue;
    const id = counties.length;
    cellCounty[c] = id;
    const a = world.area[c]!;
    const x = world.cx[c]!;
    const y = world.cy[c]!;
    counties.push({
      id,
      name: PRE[Math.floor(rng() * PRE.length)]! + SUF[Math.floor(rng() * SUF.length)]!,
      seat: c,
      cells: Int32Array.of(c),
      area: a,
      fertility: world.fertility[c]!,
      x,
      y,
      neighbors: [],
      coastal: !!world.coast[c],
      m: { sx: x * a, sy: y * a, sxx: x * x * a, syy: y * y * a, sxy: x * y * a, w: a },
    });
  }
  for (const g of counties) {
    const set = new Set<number>();
    for (const nb of neighborsOf(world, g.seat)) {
      const b = cellCounty[nb]!;
      if (b >= 0) set.add(b);
    }
    g.neighbors = [...set].sort((p, q) => p - q);
  }
  return { count: counties.length, cellCounty, counties };
}
