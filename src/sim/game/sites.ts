// v0.5 settlement sites (user, 2026-12-01): towns only make sense where something
// draws people — a river, a harbour, rich soil, high ground, ore. A casilla is a
// site when it is the best spot around it and has at least one of those; only
// sites can be settled, so the world holds a few thousand towns, not 33,000.
// Fixed geography, rebuilt from the world on every match and load.
import { Terrain } from "../world/terrain";
import type { GameState } from "./types";

export const SITE = 1;
export const RIVER = 2;
export const HARBOUR = 4;
export const FERTILE = 8;
export const HIGH = 16;
export const ORE = 32;

export const SITE_TAGS: { bit: number; label: string; note: string }[] = [
  { bit: RIVER, label: "River", note: "fresh water, mills and a road for boats" },
  { bit: HARBOUR, label: "Harbour", note: "a sheltered shore for ships and trade" },
  { bit: FERTILE, label: "Rich soil", note: "the best farmland around" },
  { bit: HIGH, label: "High ground", note: "a defensible hill for a castle" },
  { bit: ORE, label: "Ore", note: "stone and metal in the hills" },
];

/** Tags and site flag for every casilla. */
export function generateSites(state: GameState): Uint8Array {
  const { world, geo } = state;
  const n = geo.count;
  const fert = geo.counties.map((c) => c.fertility).sort((a, b) => a - b);
  const rich = fert[Math.floor(fert.length * 0.7)] ?? 1;
  const flags = new Uint8Array(n);
  const score = new Float32Array(n);
  for (let c = 0; c < n; c++) {
    const g = geo.counties[c]!;
    const cell = g.seat;
    const t = world.terrain[cell]!;
    let f = 0;
    if (world.river[cell]) f |= RIVER;
    if (g.coastal) f |= HARBOUR;
    if (g.fertility >= rich) f |= FERTILE;
    if (t === Terrain.Hills) f |= HIGH;
    if ((t === Terrain.Hills || t === Terrain.Mountains) && g.neighbors.some((nb) => world.terrain[geo.counties[nb]!.seat] === Terrain.Mountains)) f |= ORE;
    flags[c] = f;
    if (t === Terrain.Mountains || !f) {
      score[c] = -1;
      continue;
    }
    score[c] = g.fertility * 3 + (f & RIVER ? 4 : 0) + (f & HARBOUR ? 3 : 0) + (f & HIGH ? 1.5 : 0) + (f & ORE ? 1 : 0) + world.pop[cell]! * 0.3;
  }
  // A site is the best spot among its neighbours (ties to the lower id): never two side by side.
  for (let c = 0; c < n; c++) {
    if (score[c]! < 0) continue;
    const best = geo.counties[c]!.neighbors.every((nb) => score[nb]! < score[c]! || (score[nb] === score[c] && nb > c));
    if (best) flags[c]! |= SITE;
  }
  return flags;
}

export const isSite = (state: GameState, casilla: number) => ((state.sites?.[casilla] ?? SITE) & SITE) !== 0;

export function siteTags(state: GameState, casilla: number): string[] {
  const f = state.sites?.[casilla] ?? 0;
  return SITE_TAGS.filter((t) => f & t.bit).map((t) => t.label);
}
