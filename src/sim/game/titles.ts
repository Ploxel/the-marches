// v0.5 de jure titles over casillas (user, 2026-12-01): a county title groups ~5
// neighbouring casillas and is created by holding most of them; duchies group
// ~6 county titles. Both are generated per match from the geography.
import { generateCounties } from "../world/countyGen";
import { MinHeap } from "./heap";
import { blocOf, topLiege } from "./territory";
import type { Duchy, GameState, Realm } from "./types";

export const CASILLAS_PER_COUNTY = 5;
export const COUNTIES_PER_DUCHY = 6;
export const COUNTY_TITLE_COST = 60;
/** A county title needs most of its casillas (user: majority, so the last ones are worth fighting for). */
export const COUNTY_TITLE_SHARE = 0.5;
export const COUNTY_TITLE_TAX = 1.05;

/** County titles: grown over the cell graph like the old counties (borders follow relief), then mapped onto casillas. */
export function generateCountyTitles(state: GameState): void {
  const { world, geo } = state;
  // generateCounties lands ~10 % under its target (islands merge), so aim a little high.
  const groups = generateCounties(world, state.seed * 3 + 1, Math.round((world.landCells / CASILLAS_PER_COUNTY) * 1.3));
  state.countyTitles = groups.counties.map((g) => ({ id: g.id, name: `County of ${g.name}`, seat: geo.cellCounty[g.seat]!, counties: [], holder: 0 }));
  state.countyTitle = new Int32Array(geo.count).fill(-1);
  for (const c of geo.counties) {
    const t = groups.cellCounty[c.seat]!;
    state.countyTitle[c.id] = t;
    state.countyTitles[t]!.counties.push(c.id);
  }
  // The seat casilla carries the county's name.
  for (const g of groups.counties) geo.counties[geo.cellCounty[g.seat]!]!.name = g.name;
  splitBigTitles(state);
}

/** Mountain ranges and seedless islands grow a few huge titles: split anything over twice the size. */
function splitBigTitles(state: GameState): void {
  const { geo } = state;
  const MAX = CASILLAS_PER_COUNTY * 2;
  const count = state.countyTitles.length;
  for (let t = 0; t < count; t++) {
    const title = state.countyTitles[t]!;
    const cells = title.counties;
    if (cells.length <= MAX) continue;
    const k = Math.round(cells.length / CASILLAS_PER_COUNTY);
    const pos = (c: number) => geo.counties[c]!;
    const seeds = [title.seat];
    const minD = new Map<number, number>(cells.map((c) => [c, Infinity]));
    while (seeds.length < k) {
      const last = pos(seeds[seeds.length - 1]!);
      let best = -1;
      let bestD = -1;
      for (const c of cells) {
        const d = Math.min(minD.get(c)!, (pos(c).x - last.x) ** 2 + (pos(c).y - last.y) ** 2);
        minD.set(c, d);
        if (d > bestD) {
          bestD = d;
          best = c;
        }
      }
      if (bestD <= 0) break;
      seeds.push(best);
    }
    // Multi-source BFS inside the title.
    const inside = new Set(cells);
    const group = new Map<number, number>();
    const queue = seeds.slice();
    seeds.forEach((c, i) => group.set(c, i));
    for (let q = 0; q < queue.length; q++) {
      const c = queue[q]!;
      for (const nb of pos(c).neighbors) {
        if (!inside.has(nb) || group.has(nb)) continue;
        group.set(nb, group.get(c)!);
        queue.push(nb);
      }
    }
    const ids = seeds.map((seat, i) => {
      if (i === 0) return t;
      const id = state.countyTitles.length;
      state.countyTitles.push({ id, name: `County of ${pos(seat).name}`, seat, counties: [], holder: 0 });
      return id;
    });
    title.counties = [];
    for (const c of cells) {
      const id = ids[group.get(c) ?? 0]!;
      state.countyTitles[id]!.counties.push(c);
      state.countyTitle[c] = id;
    }
  }
}

/** Duchies over county titles: farthest-point seeds, then a geographic multi-source Dijkstra on the title graph. */
export function generateDuchiesFromTitles(state: GameState): void {
  const { geo } = state;
  const T = state.countyTitles;
  const n = T.length;
  const adj = T.map(() => new Set<number>());
  for (const c of geo.counties) {
    const a = state.countyTitle[c.id]!;
    for (const nb of c.neighbors) {
      const b = state.countyTitle[nb]!;
      if (b !== a) adj[a]!.add(b);
    }
  }
  const pos = T.map((t) => geo.counties[t.seat]!);
  const dist2 = (a: number, b: number) => (pos[a]!.x - pos[b]!.x) ** 2 + (pos[a]!.y - pos[b]!.y) ** 2;
  const k = Math.max(1, Math.round(n / COUNTIES_PER_DUCHY));
  const seeds: number[] = [];
  const minD = new Float64Array(n).fill(Infinity);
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
    const heap = new MinHeap();
    for (const s of sources) {
      cost[s] = 0;
      heap.push(0, s);
    }
    while (heap.size) {
      const c = heap.pop()!;
      for (const nb of adj[c]!) {
        const nc = cost[c]! + Math.sqrt(dist2(c, nb));
        if (nc < cost[nb]!) {
          cost[nb] = nc;
          owner[nb] = owner[c]!;
          heap.push(nc, nb);
        }
      }
    }
  };
  seeds.forEach((s, i) => (owner[s] = i));
  grow(seeds);
  for (let c = 0; c < n; c++) {
    if (owner[c] !== -1) continue;
    owner[c] = seeds.length;
    seeds.push(c);
    grow([c]);
  }
  // Merge slivers (under 3 titles) into a neighbouring duchy.
  const size = new Int32Array(seeds.length);
  for (let c = 0; c < n; c++) size[owner[c]!]!++;
  for (let c = 0; c < n; c++) {
    const d = owner[c]!;
    if (size[d]! >= 3) continue;
    const nb = [...adj[c]!].find((x) => owner[x] !== d && size[owner[x]!]! >= 3);
    if (nb === undefined) continue;
    size[d]!--;
    owner[c] = owner[nb]!;
    size[owner[c]!]!++;
  }
  const remap = new Map<number, number>();
  state.duchies = [];
  state.countyDuchy = new Int32Array(geo.count);
  for (let t = 0; t < n; t++) {
    let id = remap.get(owner[t]!);
    if (id === undefined) {
      id = state.duchies.length;
      remap.set(owner[t]!, id);
      const s = seeds[owner[t]!]!;
      const seatTitle = owner[s] === owner[t] ? s : t;
      state.duchies.push({ id, name: `Duchy of ${geo.counties[T[seatTitle]!.seat]!.name}`, seat: T[seatTitle]!.seat, counties: [], titles: [], holder: 0 });
    }
    const d = state.duchies[id]!;
    d.titles!.push(t);
    for (const c of T[t]!.counties) {
      d.counties.push(c);
      state.countyDuchy[c] = id;
    }
  }
}

export const countyTitleOf = (state: GameState, casilla: number): Duchy => state.countyTitles[state.countyTitle[casilla]!]!;

/** Casillas of the title held by `realm` and its vassals. */
export function titleHeld(state: GameState, title: Duchy, realm: number): number {
  const bloc = new Set(blocOf(state, realm));
  return title.counties.filter((c) => bloc.has(state.countyOwner[c]!)).length;
}

export function countyTitleBlocker(state: GameState, realm: Realm, title: Duchy): string | null {
  if (title.holder === realm.id) return "You already hold this title.";
  if (title.holder && state.realms[title.holder]?.alive) return `${state.realms[title.holder]!.name} holds this title.`;
  const need = Math.floor(title.counties.length * COUNTY_TITLE_SHARE) + 1;
  const held = titleHeld(state, title, realm.id);
  if (held < need) return `Hold ${need} of its ${title.counties.length} casillas (you hold ${held}).`;
  if (realm.gold < COUNTY_TITLE_COST) return `Needs ${COUNTY_TITLE_COST} gold.`;
  return null;
}

export function createCountyTitle(state: GameState, realm: Realm, title: Duchy): boolean {
  if (countyTitleBlocker(state, realm, title)) return false;
  realm.gold -= COUNTY_TITLE_COST;
  title.holder = realm.id;
  if (realm.id === state.playerId) state.events.push({ tick: state.tick, kind: "info", text: `${realm.name} creates the title ${title.name}.`, realm: realm.id });
  return true;
}

/** A realm takes the county title outright when it holds every casilla (starting lands, full conquests). */
export function grantFullTitles(state: GameState, realm: number): void {
  for (const t of state.countyTitles) {
    if (t.holder) continue;
    if (t.counties.every((c) => state.countyOwner[c] === realm)) t.holder = realm;
  }
}

/** Monthly: county titles lapse when the holder's bloc keeps none of their casillas. */
export function countyTitlesTick(state: GameState): void {
  if (state.tick % 30 !== 16) return;
  for (const t of state.countyTitles) {
    if (!t.holder) continue;
    const h = state.realms[t.holder];
    if (!h?.alive || titleHeld(state, t, topLiege(state, t.holder)) === 0) t.holder = 0;
  }
}

/** County titles the realm holds. */
export const countyTitlesOf = (state: GameState, realm: number) => state.countyTitles.filter((t) => t.holder === realm);
