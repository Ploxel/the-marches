// v0.5 (user): people spread along the connections between settlements. Each
// week, settlements within a few casillas of each other by land (roads make the
// way shorter) trade people: the fuller sends to the emptier. It crosses borders
// with allies and neutrals, never between realms at war. An isolated new town
// grows only from its own few settlers.
import { isWeekTick } from "./calendar";
import { addCountyPop, countyPopCap } from "./counties";
import { atWar } from "./diplomacy";
import { MinHeap } from "./heap";
import { edgeKey, roadedEdges } from "./roads";
import type { GameState } from "./types";

/** How far people walk to another settlement, in casilla steps (a road step counts half). */
export const MIGRATION_RANGE = 4;
/** Share of the fill difference that moves per week. */
const MIGRATION_RATE = 0.04;

interface Conn {
  to: number;
  d: number;
}
interface Cache {
  isTown: Uint8Array;
  /** Roaded edges as of the last build (roads only ever get built, never lost). */
  roads: Set<number>;
  links: Map<number, Conn[]>;
  /** Cells each town's search touched: a change there may change its connections. */
  reach: Map<number, Int32Array>;
}
// Keyed by the counties array: a loaded game swaps in its saved counties on the same state.
const cache = new WeakMap<GameState["counties"], Cache>();

const standing = (state: GameState, c: number) => state.counties[c]!.holdings.some((h) => h.daysLeft <= 0);

// Reused search buffers (generation-stamped).
let buf: { gen: number; stamp: Int32Array; dist: Float64Array } | null = null;

function connectionsOf(state: GameState, a: number, isTown: Uint8Array, roads: Set<number>): { out: Conn[]; reach: Int32Array } {
  const n = state.links.length;
  if (!buf || buf.stamp.length < n) buf = { gen: 0, stamp: new Int32Array(n), dist: new Float64Array(n) };
  const S = buf;
  const gen = ++S.gen;
  const out: Conn[] = [];
  const touched: number[] = [a];
  S.stamp[a] = gen;
  S.dist[a] = 0;
  const heap = new MinHeap();
  heap.push(0, a);
  while (heap.size) {
    const c = heap.pop()!;
    const d = S.dist[c]!;
    if (c !== a && isTown[c]) out.push({ to: c, d });
    for (const l of state.links[c]!) {
      if (l.sea) continue;
      const nd = d + (roads.has(edgeKey(c, l.to)) ? 0.5 : 1);
      if (nd > MIGRATION_RANGE || (S.stamp[l.to] === gen && nd >= S.dist[l.to]!)) continue;
      if (S.stamp[l.to] !== gen) touched.push(l.to);
      S.stamp[l.to] = gen;
      S.dist[l.to] = nd;
      heap.push(nd, l.to);
    }
  }
  return { out, reach: Int32Array.from(touched) };
}

/**
 * Settlement → settlements within reach by land. Kept between calls: when towns rise or fall, or a
 * road is built, only the towns whose reach touched the change are searched again.
 */
export function settlementConnections(state: GameState): Map<number, Conn[]> {
  const n = state.counties.length;
  const isTown = new Uint8Array(n);
  for (let c = 0; c < n; c++) if (standing(state, c)) isTown[c] = 1;
  const roads = roadedEdges(state);
  const hit = cache.get(state.counties);
  if (!hit) {
    const links = new Map<number, Conn[]>();
    const reach = new Map<number, Int32Array>();
    for (let a = 0; a < n; a++) {
      if (!isTown[a]) continue;
      const r = connectionsOf(state, a, isTown, roads);
      links.set(a, r.out);
      reach.set(a, r.reach);
    }
    cache.set(state.counties, { isTown, roads: new Set(roads), links, reach });
    return links;
  }
  // What changed since the last build.
  const dirty = new Uint8Array(n);
  let any = false;
  for (let c = 0; c < n; c++) if (isTown[c] !== hit.isTown[c]) (dirty[c] = 1), (any = true);
  if (roads.size !== hit.roads.size) {
    for (const e of roads) {
      if (hit.roads.has(e)) continue;
      dirty[Math.floor(e / 65536)] = 1;
      dirty[e % 65536] = 1;
      any = true;
    }
  }
  if (!any) return hit.links;
  const links = new Map<number, Conn[]>();
  for (let a = 0; a < n; a++) {
    if (!isTown[a]) {
      hit.reach.delete(a);
      continue;
    }
    const old = hit.reach.get(a);
    let stale = !old || !hit.isTown[a];
    if (!stale) for (const c of old!) if (dirty[c]) { stale = true; break; }
    if (stale) {
      const r = connectionsOf(state, a, isTown, roads);
      links.set(a, r.out);
      hit.reach.set(a, r.reach);
    } else links.set(a, hit.links.get(a)!);
  }
  hit.isTown = isTown;
  hit.roads = new Set(roads);
  hit.links = links;
  return links;
}

/** Weekly: people move from fuller settlements to emptier connected ones. */
export function migrationTick(state: GameState): void {
  if (!isWeekTick(state.tick)) return;
  const links = settlementConnections(state);
  const fill = new Map<number, number>();
  const cap = new Map<number, number>();
  for (const a of links.keys()) {
    const k = countyPopCap(state, state.counties[a]!);
    cap.set(a, k);
    fill.set(a, state.counties[a]!.population / Math.max(1, k));
  }
  const moves: [number, number, number][] = [];
  for (const [a, conns] of links) {
    const oa = state.countyOwner[a]!;
    if (!oa || state.counties[a]!.occupier || !conns.length) continue;
    for (const { to, d } of conns) {
      const ob = state.countyOwner[to]!;
      if (!ob || state.counties[to]!.occupier || (oa !== ob && atWar(state, oa, ob))) continue;
      const diff = fill.get(a)! - fill.get(to)!;
      if (diff <= 0.05) continue;
      const room = Math.max(0, cap.get(to)! - state.counties[to]!.population);
      const n = Math.min(room * 0.25, (MIGRATION_RATE * state.counties[a]!.population * diff) / (conns.length * (0.5 + d / 2)));
      if (n >= 0.5) moves.push([a, to, n]);
    }
  }
  for (const c of state.counties) if (c.moved) c.moved = 0;
  for (const [a, b, n] of moves) {
    const moved = -addCountyPop(state, a, -n);
    addCountyPop(state, b, moved);
    const A = state.counties[a]!;
    const B = state.counties[b]!;
    A.moved = (A.moved ?? 0) - moved;
    B.moved = (B.moved ?? 0) + moved;
  }
}
