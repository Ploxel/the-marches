// Composition helpers for armies made of levies + men-at-arms (D-42, D-43).
import { LEVY, UNITS, type UnitStats } from "./units";
import type { Army, GameState, Regiment } from "./types";
import { addCountyPop, takeRealmPop } from "./counties";

export function regimentsOf(state: GameState, army: Army): Regiment[] {
  const out: Regiment[] = [];
  for (const id of army.regiments) {
    const r = state.regiments.find((x) => x.id === id);
    if (r) out.push(r);
  }
  return out;
}

export function recountArmy(state: GameState, army: Army): void {
  let size = army.levies;
  for (const r of regimentsOf(state, army)) size += r.size;
  army.size = size;
}

/** Fighting groups: levies plus each regiment, with their stats. */
export interface Group {
  stats: UnitStats;
  men: number;
  reg: Regiment | null;
  type: string;
}

export function groupsOf(state: GameState, army: Army): Group[] {
  const groups: Group[] = [];
  if (army.levies > 0) groups.push({ stats: LEVY, men: army.levies, reg: null, type: "levy" });
  for (const r of regimentsOf(state, army)) {
    if (r.size > 0) groups.push({ stats: UNITS[r.type], men: r.size, reg: r, type: r.type });
  }
  return groups;
}

function takeLevies(state: GameState, army: Army, dead: number, killsPopulation: boolean): void {
  dead = Math.min(dead, army.levies);
  if (dead <= 0) return;
  // The dead are missed at home: each county that sent men loses its share (v0.2).
  if (killsPopulation) {
    let sent = 0;
    for (const k of Object.keys(army.levyFrom)) sent += army.levyFrom[+k]!;
    let missing = dead;
    if (sent > 0) {
      for (const k of Object.keys(army.levyFrom)) {
        const c = +k;
        if (state.countyOwner[c] === army.owner) missing += addCountyPop(state, c, (-dead * army.levyFrom[c]!) / sent);
      }
    }
    if (missing > 1e-6) takeRealmPop(state, army.owner, missing); // home lost or unknown: spread it
  }
  const share = army.levies > 0 ? dead / army.levies : 0;
  for (const k of Object.keys(army.levyFrom)) army.levyFrom[+k] = army.levyFrom[+k]! * (1 - share);
  army.levies -= dead;
}

/** Spread `men` losses over the army by headcount. */
export function applyLosses(state: GameState, army: Army, men: number, killsPopulation = true): void {
  if (men <= 0 || army.size <= 0) return;
  const total = army.size;
  takeLevies(state, army, (army.levies / total) * men, killsPopulation);
  for (const r of regimentsOf(state, army)) r.size = Math.max(0, r.size - (r.size / total) * men);
  recountArmy(state, army);
}

/** Apply losses to one fighting group (battle damage). */
export function applyGroupLoss(state: GameState, army: Army, group: Group, men: number): void {
  if (group.reg) group.reg.size = Math.max(0, group.reg.size - men);
  else takeLevies(state, army, men, true);
}
