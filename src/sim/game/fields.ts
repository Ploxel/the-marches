// v0.5 worked land (user, 2026-12-01): expanding only moves your borders — new
// casillas are empty. A town works the land around it only where you clear fields
// by hand: each field feeds the nearest town of yours within two steps, and a town
// can keep a few fields (more with its level). Everything else stays unworked.
import { topLiege } from "./territory";
import type { GameState, Realm } from "./types";
import { urbanCellsOf, urbanSeat } from "./sprawl";

export const FIELD_COST = 40;
export const FIELD_DAYS = 60;
/** Fields a town can work: 2 at level 1, +1 per level (capital +1). */
export const fieldsAllowed = (state: GameState, town: number) => {
  const h = state.counties[town]!.holdings.find((x) => x.daysLeft <= 0 && x.kind !== "castle");
  if (!h) return 0;
  const capital = state.realms[state.countyOwner[town]!]?.capital === town ? 1 : 0;
  return 1 + (h.level ?? 1) + capital;
};
const FIELD_REACH = 2;

const isTown = (state: GameState, c: number) => state.counties[c]!.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle");

// v0.6 perf: the two searches below mark visited casillas in reusable stamp arrays instead of fresh Sets
// (they run for every town each time caps are worked out). Two arrays, as fieldsOf calls fieldTown inside its search.
class Stamps {
  private a = new Int32Array(0);
  private m = 0;
  start(n: number): void {
    if (this.a.length < n) {
      this.a = new Int32Array(n);
      this.m = 0;
    }
    if (++this.m > 2e9) {
      this.a.fill(0);
      this.m = 1;
    }
  }
  /** True the first time `c` is seen since start(). */
  visit(c: number): boolean {
    if (this.a[c] === this.m) return false;
    this.a[c] = this.m;
    return true;
  }
}
const townSeen = new Stamps();
const fieldSeen = new Stamps();

/** The town of the same lord that a casilla's fields would feed: the nearest within two steps, or −1. */
export function fieldTown(state: GameState, casilla: number): number {
  const owner = state.countyOwner[casilla]!;
  if (!owner) return -1;
  const top = topLiege(state, owner);
  townSeen.start(state.counties.length);
  townSeen.visit(casilla);
  let frontier = [casilla];
  for (let d = 1; d <= FIELD_REACH; d++) {
    const next: number[] = [];
    let found = -1;
    for (const c of frontier) for (const nb of state.geo.counties[c]!.neighbors) {
      if (!townSeen.visit(nb)) continue;
      next.push(nb);
      // A town of the same lord, or of the same realm (a vassal's fields beside the liege's town).
      if (found >= 0) continue;
      const o = state.countyOwner[nb]!;
      if (o && (o === owner || topLiege(state, o) === top)) {
        if (isTown(state, nb)) found = nb;
        else if (state.sprawl) {
          // v0.7: land beside a town's outer cell feeds that town.
          const s = urbanSeat(state, nb);
          if (s >= 0) found = s;
        }
      }
    }
    if (found >= 0) return found;
    frontier = next;
  }
  return -1;
}

/** Worked (or being cleared) casillas that feed `town`. */
export function fieldsOf(state: GameState, town: number, includeWorks = false): number[] {
  const out: number[] = [];
  fieldSeen.start(state.counties.length);
  fieldSeen.visit(town);
  let frontier = [town];
  // v0.7: a town over several cells works the land around all of them.
  if (state.sprawl) for (const u of urbanCellsOf(state, town)) if (fieldSeen.visit(u)) frontier.push(u);
  for (let d = 1; d <= FIELD_REACH; d++) {
    const next: number[] = [];
    for (const c of frontier) for (const nb of state.geo.counties[c]!.neighbors) {
      if (!fieldSeen.visit(nb)) continue;
      next.push(nb);
      const k = state.counties[nb]!;
      if ((k.worked || (includeWorks && k.fieldWorks)) && fieldTown(state, nb) === town) out.push(nb);
    }
    frontier = next;
  }
  return out;
}

export function fieldBlocker(state: GameState, realm: Realm, casilla: number): string | null {
  const c = state.counties[casilla]!;
  if (state.countyOwner[casilla] !== realm.id) return "Not your land.";
  if (c.worked) return "Already worked.";
  if (c.fieldWorks) return "Fields are being cleared here.";
  if (c.holdings.length) return "A settlement stands here.";
  if (urbanSeat(state, casilla) >= 0) return "Part of a town: its streets, not fields.";
  if (c.occupier) return "Occupied.";
  const town = fieldTown(state, casilla);
  if (town < 0) return "No town of yours within two cells to work it.";
  const n = fieldsOf(state, town, true).length;
  if (n >= fieldsAllowed(state, town)) return `${state.geo.counties[town]!.name} already works ${n} fields — raise its level for more.`;
  if (realm.gold < FIELD_COST) return `Needs ${FIELD_COST} gold.`;
  return null;
}

export function startFields(state: GameState, realm: Realm, casilla: number): boolean {
  if (fieldBlocker(state, realm, casilla)) return false;
  realm.gold -= FIELD_COST;
  state.counties[casilla]!.fieldWorks = { daysLeft: FIELD_DAYS };
  return true;
}

export function abandonFields(state: GameState, realm: Realm, casilla: number): boolean {
  const c = state.counties[casilla]!;
  if (state.countyOwner[casilla] !== realm.id || (!c.worked && !c.fieldWorks)) return false;
  c.worked = false;
  c.fieldWorks = null;
  return true;
}

/** Weekly: clearing advances; fields cut off from any town of their lord go back to the wild. */
export function fieldsTick(state: GameState): void {
  if (state.tick % 7 !== 4) return;
  for (const c of state.counties) {
    if (c.fieldWorks && !c.occupier) {
      c.fieldWorks.daysLeft -= 7;
      if (c.fieldWorks.daysLeft <= 0) {
        c.fieldWorks = null;
        c.worked = true;
      }
    }
    if ((c.worked || c.fieldWorks) && (!state.countyOwner[c.id] || fieldTown(state, c.id) < 0)) {
      c.worked = false;
      c.fieldWorks = null;
    }
  }
}

/** Setup: a starting town works its best neighbouring land. */
export function seedFields(state: GameState, town: number): void {
  const allowed = fieldsAllowed(state, town);
  const best = state.geo.counties[town]!.neighbors
    .filter((c) => state.countyOwner[c] === state.countyOwner[town] && !state.counties[c]!.holdings.length && urbanSeat(state, c) < 0)
    .sort((a, b) => state.geo.counties[b]!.fertility - state.geo.counties[a]!.fertility);
  for (const c of best.slice(0, allowed)) state.counties[c]!.worked = true;
}
