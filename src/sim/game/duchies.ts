// Duchies (D-63, D-64): counties grouped into CK3-style duchies, generated per
// match from the county graph. A realm holding half of a duchy may create its
// title: +10 % tax there, +1 domain limit, and a duchy claim casus belli.
import { blocOf, topLiege } from "./territory";
import type { Duchy, GameState, Realm } from "./types";

export const DUCHY_SIZE = 9;
export const TITLE_COST = 150;
export const TITLE_SHARE = 0.5;
export const TITLE_TAX = 1.1;

/** Group counties into duchies: farthest-point seeds, then a geographic multi-source Dijkstra. */
export function generateDuchies(state: GameState): void {
  const { geo } = state;
  const n = geo.count;
  const k = Math.max(1, Math.round(n / DUCHY_SIZE));
  const seeds: number[] = [];
  const minD = new Float64Array(n).fill(Infinity);
  const dist2 = (a: number, b: number) => {
    const A = geo.counties[a]!;
    const B = geo.counties[b]!;
    return (A.x - B.x) ** 2 + (A.y - B.y) ** 2;
  };
  let next = Math.floor(state.rng() * n);
  while (seeds.length < k) {
    seeds.push(next);
    let best = -1;
    let bestD = -1;
    for (let c = 0; c < n; c++) {
      const d = dist2(c, next);
      if (d < minD[c]!) minD[c] = d;
      if (minD[c]! > bestD) {
        bestD = minD[c]!;
        best = c;
      }
    }
    if (bestD <= 0) break;
    next = best;
  }
  const owner = new Int32Array(n).fill(-1);
  const cost = new Float64Array(n).fill(Infinity);
  const grow = (sources: number[]) => {
    // Small heap-free Dijkstra: counties are few (~2k), a sorted frontier is enough.
    const open: number[] = [];
    for (const s of sources) {
      cost[s] = 0;
      open.push(s);
    }
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (cost[open[i]!]! < cost[open[bi]!]!) bi = i;
      const c = open.splice(bi, 1)[0]!;
      for (const nb of geo.counties[c]!.neighbors) {
        const nc = cost[c]! + Math.sqrt(dist2(c, nb));
        if (nc < cost[nb]!) {
          cost[nb] = nc;
          owner[nb] = owner[c]!;
          open.push(nb);
        }
      }
    }
  };
  seeds.forEach((s, i) => (owner[s] = i));
  grow(seeds);
  // Islands without a seed become their own duchies.
  for (let c = 0; c < n; c++) {
    if (owner[c] !== -1) continue;
    owner[c] = seeds.length;
    seeds.push(c);
    grow([c]);
  }
  // Merge slivers (under 3 counties) into a neighbouring duchy.
  const size = new Int32Array(seeds.length);
  for (let c = 0; c < n; c++) size[owner[c]!]!++;
  for (let c = 0; c < n; c++) {
    const d = owner[c]!;
    if (size[d]! >= 3) continue;
    const nb = geo.counties[c]!.neighbors.find((x) => owner[x] !== d && size[owner[x]!]! >= 3);
    if (nb === undefined) continue;
    size[d]!--;
    owner[c] = owner[nb]!;
    size[owner[c]!]!++;
  }
  const remap = new Map<number, number>();
  state.duchies = [];
  state.countyDuchy = new Int32Array(n);
  for (let c = 0; c < n; c++) {
    let id = remap.get(owner[c]!);
    if (id === undefined) {
      id = state.duchies.length;
      remap.set(owner[c]!, id);
      const seat = size[owner[c]!]! > 0 && owner[seeds[owner[c]!]!] === owner[c] ? seeds[owner[c]!]! : c;
      state.duchies.push({ id, name: `Duchy of ${geo.counties[seat]!.name}`, seat, counties: [], holder: 0 });
    }
    state.duchies[id]!.counties.push(c);
    state.countyDuchy[c] = id;
  }
}

export const duchyOf = (state: GameState, county: number): Duchy => state.duchies[state.countyDuchy[county]!]!;

/** Counties of the duchy held by `realm` and its vassals. */
export function duchyHeld(state: GameState, duchy: Duchy, realm: number): number {
  const bloc = new Set(blocOf(state, realm));
  return duchy.counties.filter((c) => bloc.has(state.countyOwner[c]!)).length;
}

export function titlesOf(state: GameState, realm: number): Duchy[] {
  return state.duchies.filter((d) => d.holder === realm);
}

export function titleBlocker(state: GameState, realm: Realm, duchy: Duchy): string | null {
  if (duchy.holder === realm.id) return "You already hold this title.";
  if (realm.liege) return "Only independent rulers create titles.";
  if (duchy.holder && state.realms[duchy.holder]?.alive) return `${state.realms[duchy.holder]!.name} holds this title.`;
  const need = Math.ceil(duchy.counties.length * TITLE_SHARE);
  const held = duchyHeld(state, duchy, realm.id);
  if (held < need) return `Hold ${need} of its ${duchy.counties.length} counties (you hold ${held}).`;
  if (realm.gold < TITLE_COST) return `Needs ${TITLE_COST} gold.`;
  return null;
}

export function createTitle(state: GameState, realm: Realm, duchy: Duchy): boolean {
  if (titleBlocker(state, realm, duchy)) return false;
  realm.gold -= TITLE_COST;
  duchy.holder = realm.id;
  if (realm.id === state.playerId || realm.kind === "kingdom") {
    state.events.push({ tick: state.tick, kind: "info", text: `${realm.name} creates the title ${duchy.name}.`, realm: realm.id });
  }
  return true;
}

/** Monthly: titles lapse when the holder's realm holds none of the duchy. */
export function duchiesTick(state: GameState): void {
  if (state.tick % 30 !== 15) return;
  for (const d of state.duchies) {
    if (!d.holder) continue;
    const h = state.realms[d.holder];
    if (!h?.alive || duchyHeld(state, d, topLiege(state, d.holder)) === 0) d.holder = 0;
  }
}
