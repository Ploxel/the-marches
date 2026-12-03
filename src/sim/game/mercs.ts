// v0.6 R5 (Realm Life): free companies — a fixed pool of sellsword bands roaming the world.
// They are the gold sink a rich crown needs: hired at once (no manpower, no regiment cap), seasoned,
// and twice as dear to keep as the crown's own men-at-arms. They leave when the pay stops.
// A band keeps its losses after it leaves and refills slowly between contracts.
import { UNITS } from "./units";
import { recountArmy } from "./armyUnits";
import type { GameState, Realm, Regiment, RegimentType } from "./types";

export interface MercBand {
  id: number;
  name: string;
  /** Men the band musters now (refills between contracts up to `full`). */
  men: number;
  full: number;
  /** Its mix of troops, one entry per company of 100 (by type). */
  mix: RegimentType[];
  /** Realm paying it (0 = free for hire). */
  hiredBy: number;
  since: number;
}

const NAMES = [
  "The Grey Company", "The Iron Brotherhood", "The Black Lances", "The Red Hand", "Sons of the Marches", "The White Wolves",
  "The Golden Banners", "The Lantern Guard", "The Ashen Host", "The Free Spears", "The Hollow Crowns", "The Ravens of the Pass",
];
const MIXES: RegimentType[][] = [
  ["heavyInfantry", "heavyInfantry", "spearmen", "archers", "heavyCavalry"],
  ["spearmen", "spearmen", "archers", "archers", "lightCavalry"],
  ["heavyCavalry", "lightCavalry", "heavyInfantry", "archers"],
];
/** Upkeep of a sellsword against the crown's own regiment of the same type, raised. */
export const MERC_UPKEEP_FACTOR = 2;
/** Hiring costs this many months of the band's upkeep up front. */
export const MERC_HIRE_MONTHS = 4;
export const MERC_EXPERIENCE = 0.35;
/** A free band refills this share of its full strength a month. */
const MERC_REFILL = 0.05;
/** Months a band waits for its pay before it walks away. */
const MERC_PATIENCE_DAYS = 30;
const MIN_HIRE_MEN = 300;

/** The world's bands, made on first use (old saves get them too). */
export function mercBands(state: GameState): MercBand[] {
  if (state.mercBands) return state.mercBands;
  const crowns = state.realms.filter((r) => r && r.alive && r.kind === "kingdom").length;
  const n = Math.max(4, Math.min(NAMES.length, Math.round(crowns / 2)));
  const bands: MercBand[] = [];
  for (let i = 0; i < n; i++) {
    const full = 100 * (10 + Math.floor(state.rng() * 16)); // 1,000–2,500 men
    bands.push({ id: i + 1, name: NAMES[i]!, men: full, full, mix: MIXES[i % MIXES.length]!, hiredBy: 0, since: 0 });
  }
  state.mercBands = bands;
  return bands;
}

export const bandById = (state: GameState, id: number) => mercBands(state).find((b) => b.id === id);
export const bandsOf = (state: GameState, realm: number) => mercBands(state).filter((b) => b.hiredBy === realm);

/** Upkeep of one of our regiments if it were a sellsword company (no half pay at home). */
export const mercRegimentUpkeep = (r: Regiment) => UNITS[r.type].upkeep * (r.size / UNITS[r.type].size) * MERC_UPKEEP_FACTOR;

function companies(band: MercBand): { type: RegimentType; size: number }[] {
  const out: { type: RegimentType; size: number }[] = [];
  let left = band.men;
  for (let i = 0; left >= 25; i++) {
    const type = band.mix[i % band.mix.length]!;
    const size = Math.min(UNITS[type].size, left);
    out.push({ type, size });
    left -= size;
  }
  return out;
}

/** Gold/month the band costs while hired, at its current strength. */
export function bandUpkeep(band: MercBand): number {
  return companies(band).reduce((s, c) => s + UNITS[c.type].upkeep * (c.size / UNITS[c.type].size) * MERC_UPKEEP_FACTOR, 0);
}
export const hireCost = (band: MercBand) => Math.round(bandUpkeep(band) * MERC_HIRE_MONTHS);

export function hireBlocker(state: GameState, realm: Realm, band: MercBand | undefined): string | null {
  if (!band) return "No such company.";
  if (realm.kind === "minor") return "Only crowns can hire free companies.";
  if (band.hiredBy === realm.id) return "Already in your pay.";
  if (band.hiredBy) return `In the pay of ${state.realms[band.hiredBy]!.name}.`;
  if (band.men < MIN_HIRE_MEN) return "Still rebuilding its ranks.";
  if (realm.capital < 0) return "You have no capital to muster them at.";
  if (realm.gold < hireCost(band)) return `Not enough gold — need ${hireCost(band)}.`;
  return null;
}

/** The band musters at our capital as men-at-arms at home, ready to march with the next army raised. */
export function hireBand(state: GameState, realm: Realm, band: MercBand | undefined): Regiment[] {
  if (hireBlocker(state, realm, band)) return [];
  realm.gold -= hireCost(band!);
  band!.hiredBy = realm.id;
  band!.since = state.tick;
  const regs: Regiment[] = [];
  for (const c of companies(band!)) {
    const r: Regiment = { id: state.nextRegimentId++, owner: realm.id, type: c.type, size: c.size, army: 0, experience: MERC_EXPERIENCE, level: 1, recruits: 0, merc: band!.id };
    state.regiments.push(r);
    regs.push(r);
  }
  return regs;
}

/** The band leaves our pay with the men it has left. */
export function dismissBand(state: GameState, band: MercBand | undefined): boolean {
  if (!band || !band.hiredBy) return false;
  let men = 0;
  const touched = new Set<number>();
  for (const r of state.regiments) {
    if (r.merc !== band.id) continue;
    men += r.size;
    if (r.army) touched.add(r.army);
  }
  state.regiments = state.regiments.filter((r) => r.merc !== band.id);
  for (const a of state.armies) {
    if (!touched.has(a.id)) continue;
    a.regiments = a.regiments.filter((id) => state.regiments.some((r) => r.id === id));
    recountArmy(state, a);
  }
  band.men = Math.round(men);
  band.hiredBy = 0;
  band.since = state.tick;
  return true;
}

/** Monthly: free bands refill; hired bands whose employer fell or stopped paying walk away. */
export function mercsTick(state: GameState): void {
  if (!state.mercBands) return;
  for (const band of state.mercBands) {
    if (!band.hiredBy) {
      band.men = Math.min(band.full, band.men + band.full * MERC_REFILL);
      continue;
    }
    const boss = state.realms[band.hiredBy];
    const alive = state.regiments.some((r) => r.merc === band.id);
    if (!boss || !boss.alive || !alive) {
      dismissBand(state, band);
      if (!alive) band.men = 0; // wiped out: the name lives on, the men must be found again
      continue;
    }
    if (boss.gold < 0) {
      boss.mercsUnpaid = (boss.mercsUnpaid ?? 0) + 30;
      if (boss.mercsUnpaid >= MERC_PATIENCE_DAYS) {
        dismissBand(state, band);
        if (boss.id === state.playerId) state.events.push({ tick: state.tick, kind: "info", text: `${band.name} walked away: their pay stopped.`, realm: boss.id, about: [boss.id] });
      }
    } else boss.mercsUnpaid = 0;
  }
}
