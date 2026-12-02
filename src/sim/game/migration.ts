// v0.5 (user): people spread along the connections between settlements. Each
// week, settlements within a few casillas of each other by land (roads make the
// way shorter) trade people: the fuller sends to the emptier. It crosses borders
// with allies and neutrals, never between realms at war. An isolated new town
// grows only from its own few settlers.
import { isWeekTick } from "./calendar";
import { addCountyPop, countyPopCap } from "./counties";
import { atWar } from "./diplomacy";
import { MinHeap } from "./heap";
import { roadLevel } from "./roads";
import type { GameState } from "./types";

/** How far people walk to another settlement, in casilla steps (a road step counts half). */
export const MIGRATION_RANGE = 4;
/** Share of the fill difference that moves per week. */
const MIGRATION_RATE = 0.04;

interface Conn {
  to: number;
  d: number;
}
const cache = new WeakMap<GameState, { sig: string; links: Map<number, Conn[]> }>();

const standing = (state: GameState, c: number) => state.counties[c]!.holdings.some((h) => h.daysLeft <= 0);

/** Settlement → settlements within reach by land (cached until settlements or roads change). */
export function settlementConnections(state: GameState): Map<number, Conn[]> {
  const towns: number[] = [];
  for (let c = 0; c < state.counties.length; c++) if (standing(state, c)) towns.push(c);
  // Road levels count too (a better road shortens the way): a stale cache made a loaded game drift.
  let roadSig = 0;
  for (const r of Object.values(state.roads)) roadSig = (Math.imul(roadSig, 31) + r.a * 7 + r.b * 13 + (r.level ?? 0)) | 0;
  const sig = `${towns.join(",")}|${roadSig}`;
  const hit = cache.get(state);
  if (hit && hit.sig === sig) return hit.links;
  const isTown = new Set(towns);
  const links = new Map<number, Conn[]>();
  for (const a of towns) {
    const out: Conn[] = [];
    const dist = new Map<number, number>([[a, 0]]);
    const heap = new MinHeap();
    heap.push(0, a);
    while (heap.size) {
      const c = heap.pop()!;
      const d = dist.get(c)!;
      if (c !== a && isTown.has(c)) out.push({ to: c, d });
      for (const l of state.links[c]!) {
        if (l.sea) continue;
        const nd = d + (roadLevel(state, c, l.to) > 0 ? 0.5 : 1);
        if (nd > MIGRATION_RANGE || nd >= (dist.get(l.to) ?? Infinity)) continue;
        dist.set(l.to, nd);
        heap.push(nd, l.to);
      }
    }
    links.set(a, out);
  }
  cache.set(state, { sig, links });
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
