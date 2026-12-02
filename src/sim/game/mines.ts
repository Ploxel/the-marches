// Coin and mines (v0.5; user 2026-12-02).
// - Copper, silver and gold are not sold like other goods: they pile up as **bullion**. The ruler
//   **mints** it (×1.5 its worth in coin, but every minting stokes inflation) or **sells** it at the
//   market (its worth, no inflation). **Inflation** eats a share of the realm's income each month and
//   fades slowly.
// - Every mine works a **vein** that runs out: when it does, the resource is gone.
// - **Prospecting** hills and mountains with no resource may find a new vein.
import { dateOf } from "./calendar";
import { countyName } from "./counties";
import { priceAt } from "./markets";
import { RESOURCES, SALE_SHARE, casillaOutput, mineOdds, resourceOf } from "./resources";
import { Terrain } from "../world/terrain";
import { casillasOf } from "./ownership";
import type { GameState, Realm } from "./types";

export const MINT_GAIN = 1.5;
/** Inflation added by minting a month's income worth of coin. */
export const MINT_INFLATION = 0.02;
export const MAX_INFLATION = 0.5;
/** Inflation keeps this share each month (about a 3-year half-life), less a small flat fade. */
const INFLATION_KEEP = 0.98;
const INFLATION_FADE = 0.001;
export const PROSPECT_COST = 60;
export const PROSPECT_DAYS = 45;
export const PROSPECT_CHANCE = 0.4;

const hash01 = (a: number, b: number) => ((Math.imul(a + 1, 2654435761) ^ Math.imul(b + 13, 40503)) >>> 0) / 4294967296;

export const isMine = (state: GameState, casilla: number) => resourceOf(state, casilla)?.work === "mine";

/** Units left in a vein, without recording it (for the interface; B6 v0.4.1). */
export function veinPeek(state: GameState, casilla: number): number {
  if (!isMine(state, casilla)) return 0;
  return state.veins?.[casilla] ?? Math.round(80 + hash01(casilla, state.seed) * 160);
}

/** Units left in a mine's vein (about months of work at 1 unit a month). */
export function veinLeft(state: GameState, casilla: number): number {
  if (!isMine(state, casilla)) return 0;
  const v = (state.veins ??= {});
  return (v[casilla] ??= Math.round(80 + hash01(casilla, state.seed) * 160));
}

/** Monthly: mines dig their veins; coin metals go to bullion; AI rulers mint or sell; inflation fades; prospects finish. */
export function minesTick(state: GameState): void {
  const d = dateOf(state.tick);
  const month = d.year * 12 + d.month;
  if (state.mineMonth === month) return;
  state.mineMonth = month;
  for (let c = 0; c < state.geo.count; c++) {
    const owner = state.countyOwner[c]!;
    if (!owner || !isMine(state, c)) continue;
    const units = casillaOutput(state, c);
    if (!units) continue;
    const r = resourceOf(state, c)!;
    const realm = state.realms[owner]!;
    if (r.group === "coin") realm.bullion = (realm.bullion ?? 0) + units * r.price * priceAt(state, c, r.id) * SALE_SHARE;
    const left = veinLeft(state, c) - units;
    state.veins![c] = Math.max(0, left);
    if (left <= 0) {
      state.resources[c] = 0;
      delete state.veins![c];
      state.changed.push(c);
      if (owner === state.playerId) state.events.push({ tick: state.tick, kind: "info", text: `The ${r.name.toLowerCase()} vein at ${countyName(state, c)} is worked out. Prospect the hills for another.`, realm: owner });
    }
  }
  for (const realm of state.realms) {
    if (!realm?.alive) continue;
    if (realm.inflation) {
      realm.inflation = Math.max(0, realm.inflation * INFLATION_KEEP - INFLATION_FADE);
      if (realm.inflation < 0.001) realm.inflation = 0;
    }
    if (realm.id === state.playerId) continue;
    // AI: mint while inflation is low, sell otherwise; now and then send prospectors into its hills.
    if ((realm.bullion ?? 0) > 20) {
      if ((realm.inflation ?? 0) < 0.06) mintBullion(state, realm);
      else sellBullion(state, realm);
    }
    if (realm.kind !== "minor" && realm.gold > 300 && state.rng() < 0.08) {
      const spots = casillasOf(state, realm.id).filter((c) => !prospectBlocker(state, realm, c));
      if (spots.length) prospect(state, realm, spots[Math.floor(state.rng() * spots.length)]!);
    }
  }
  prospectsTick(state);
}

export function mintBullion(_state: GameState, realm: Realm): number {
  const b = realm.bullion ?? 0;
  if (b <= 0) return 0;
  const coin = b * MINT_GAIN;
  realm.gold += coin;
  realm.bullion = 0;
  realm.inflation = Math.min(MAX_INFLATION, (realm.inflation ?? 0) + (MINT_INFLATION * coin) / Math.max(10, realm.income));
  return coin;
}

export function sellBullion(_state: GameState, realm: Realm): number {
  const b = realm.bullion ?? 0;
  if (b <= 0) return 0;
  realm.gold += b;
  realm.bullion = 0;
  return b;
}

/** Inflation added if the realm minted all its bullion now. */
export const mintInflation = (realm: Realm) => Math.min(MAX_INFLATION - (realm.inflation ?? 0), (MINT_INFLATION * (realm.bullion ?? 0) * MINT_GAIN) / Math.max(10, realm.income));

/** Gold/month inflation costs the realm. */
export const inflationCost = (realm: Realm) => Math.max(0, realm.income) * (realm.inflation ?? 0);

// ---------- prospecting ----------

export function prospectBlocker(state: GameState, realm: Realm, casilla: number): string | null {
  if (state.countyOwner[casilla] !== realm.id) return "Only in your own land.";
  const t = state.world.terrain[state.geo.counties[casilla]!.seat]!;
  if (t !== Terrain.Hills && t !== Terrain.Mountains) return "Only hills and mountains hide veins.";
  if (resourceOf(state, casilla)) return "This land already yields something.";
  if ((state.prospects ?? []).some((p) => p.casilla === casilla)) return "Prospectors are already at work here.";
  if (!mineOdds(state, casilla).length) return "Nothing worth digging for in this rock.";
  if (realm.gold < PROSPECT_COST) return `Needs ${PROSPECT_COST} gold.`;
  return null;
}

export function prospect(state: GameState, realm: Realm, casilla: number): boolean {
  if (prospectBlocker(state, realm, casilla)) return false;
  realm.gold -= PROSPECT_COST;
  (state.prospects ??= []).push({ casilla, realm: realm.id, done: state.tick + PROSPECT_DAYS });
  return true;
}

function prospectsTick(state: GameState): void {
  const list = state.prospects;
  if (!list?.length) return;
  state.prospects = list.filter((p) => {
    if (state.tick < p.done) return true;
    if (state.countyOwner[p.casilla] !== p.realm || resourceOf(state, p.casilla)) return false;
    const odds = mineOdds(state, p.casilla);
    const total = odds.reduce((s, o) => s + o.w, 0);
    const mine = p.realm === state.playerId;
    if (!total || state.rng() > PROSPECT_CHANCE) {
      if (mine) state.events.push({ tick: state.tick, kind: "info", text: `Prospectors in ${countyName(state, p.casilla)} found nothing worth digging.`, realm: p.realm });
      return false;
    }
    let roll = state.rng() * total;
    let pick = odds[0]!.id;
    for (const o of odds) if ((roll -= o.w) < 0) {
      pick = o.id;
      break;
    }
    state.resources[p.casilla] = pick;
    (state.veins ??= {})[p.casilla] = Math.round(40 + state.rng() * 120);
    state.changed.push(p.casilla);
    if (mine) state.events.push({ tick: state.tick, kind: "settled", text: `Prospectors struck ${RESOURCES[pick - 1]!.name.toLowerCase()} in ${countyName(state, p.casilla)}! Work the land to mine it.`, realm: p.realm });
    return false;
  });
}
