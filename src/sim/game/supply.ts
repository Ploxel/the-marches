// Army supply (v0.5; user 2026-12-01/02): armies eat. Each carries wagons with about two months
// of food (a unit feeds a man for a month). On its own land it refills from the town it stands in,
// the realm's stores and the capital's granary — food the realm then lacks. Abroad it is fed along a
// supply line: within a few cells of its own land, through land with no enemy army on it, at half the
// pace. In enemy land it can forage, which burns the land it eats. With empty wagons it starves:
// men die and heart goes. A picture of logistics, not a full convoy simulation.
import { atWar } from "./diplomacy";
import { blocOf } from "./territory";
import { FOOD_BUY_MARKUP, cellFood } from "./food";
import { marketOf } from "./markets";
import { applyLosses } from "./armyUnits";
import type { Army, GameState } from "./types";

/** Days of food the wagons carry when full. */
export const SUPPLY_DAYS = 60;
/** Cells from its own land within which an army is fed along a supply line. */
export const SUPPLY_LINE_STEPS = 5;
const REFILL_SHARE = 0.15; // of full wagons per day at home (half along a line)
const STARVE_LOSS = 0.015;
const STARVE_MORALE = 0.02;
const FORAGE_DAMAGE = 0.02;

export type SupplyState = "home" | "line" | "forage" | "cut" | "starving" | "sea";
export const SUPPLY_TEXT: Record<SupplyState, string> = {
  home: "Resupplied from your stores",
  line: "Fed along a supply line",
  forage: "Foraging in enemy land",
  cut: "Cut off — living off its wagons",
  starving: "Starving",
  sea: "At sea — living off its wagons",
};

export const supplyMax = (a: Army) => Math.max(30, (a.size * SUPPLY_DAYS) / 30);
export const supplyDays = (a: Army) => (a.size > 0 ? ((a.supplies ?? supplyMax(a)) / a.size) * 30 : 0);

/** Take up to `want` food from the stores near an army on its realm's land. */
function draw(state: GameState, a: Army, want: number, spend: Map<number, number>): number {
  let got = 0;
  const take = (have: number) => Math.min(have, want - got);
  const here = state.counties[a.county]!;
  if (here.food && state.countyOwner[a.county] === a.owner) {
    const t = take(here.food);
    here.food -= t;
    got += t;
  }
  const realm = state.realms[a.owner]!;
  if (got < want && realm.food) {
    const t = take(realm.food);
    realm.food -= t;
    got += t;
  }
  // B9 (v0.4.1): a capital that is occupied or under siege can't send its grain out.
  const cap = realm.capital >= 0 && !capitalCutOff(state, realm.capital, a.owner) ? state.counties[realm.capital]! : null;
  if (got < want && cap?.food) {
    const t = take(cap.food);
    cap.food -= t;
    got += t;
  }
  // Stores empty: buy provisions at the market (at a markup) while the treasury holds.
  const m = marketOf(state, a.county) ?? (realm.capital >= 0 ? marketOf(state, realm.capital) : undefined);
  if (got < want && m && realm.gold > 0) {
    const price = m.foodPrice * FOOD_BUY_MARKUP;
    const t = Math.min(want - got, realm.gold / price);
    m.stock = Math.max(0, m.stock - t);
    spend.set(a.owner, (spend.get(a.owner) ?? 0) + t * price);
    realm.gold -= t * price; // B8 (v0.4.1): paid when bought, not a month later
    got += t;
  }
  return got;
}

function capitalCutOff(state: GameState, cell: number, owner: number): boolean {
  if (state.counties[cell]!.occupier) return true;
  return state.armies.some((e) => e.county === cell && e.owner !== owner && e.state !== "routed" && atWar(state, e.owner, owner));
}

/** Steps from `from` to the nearest cell of the bloc through cells with no enemy army (≤ max), or −1. */
function lineSteps(state: GameState, from: number, bloc: Set<number>, enemyAt: Set<number>, max: number): number {
  let frontier = [from];
  const seen = new Set(frontier);
  for (let d = 1; d <= max; d++) {
    const next: number[] = [];
    for (const c of frontier) for (const nb of state.geo.counties[c]!.neighbors) {
      if (seen.has(nb) || enemyAt.has(nb)) continue;
      seen.add(nb);
      if (bloc.has(state.countyOwner[nb]!)) return d;
      next.push(nb);
    }
    frontier = next;
  }
  return -1;
}

/** Daily: armies eat, refill, forage or starve. */
export function supplyTick(state: GameState): void {
  const blocs = new Map<number, Set<number>>();
  const spend = new Map<number, number>();
  for (const a of state.armies) {
    if (a.size <= 0) continue;
    const max = supplyMax(a);
    if (a.supplies === undefined) a.supplies = max;
    const eat = a.size / 30;
    let got = 0;
    let st: SupplyState = "cut";
    if (a.fleet) st = "sea";
    else {
      if (!blocs.has(a.owner)) blocs.set(a.owner, new Set(blocOf(state, a.owner)));
      const bloc = blocs.get(a.owner)!;
      const owner = state.countyOwner[a.county]!;
      const room = Math.max(0, max - a.supplies + eat);
      if (bloc.has(owner)) {
        got = draw(state, a, Math.min(room, max * REFILL_SHARE), spend);
        st = "home";
      } else {
        const enemyAt = new Set(state.armies.filter((e) => e.owner !== a.owner && atWar(state, e.owner, a.owner)).map((e) => e.county));
        if (lineSteps(state, a.county, bloc, enemyAt, SUPPLY_LINE_STEPS) > 0) {
          got = draw(state, a, Math.min(room, max * REFILL_SHARE * 0.5), spend);
          st = "line";
        }
        // In enemy land, forage when the wagons run low — and burn the land doing it.
        if (owner && atWar(state, a.owner, owner) && a.supplies + got < max * 0.5) {
          const k = state.counties[a.county]!;
          // A fresh cell feeds the army; burned land feeds less and less, so it must move on.
          const food = Math.min(room - got, ((cellFood(state, a.county) + k.population) / 30 + a.size / 24) * (1 - (k.devastation ?? 0)));
          if (food > 0) {
            got += food;
            k.devastation = Math.min(1, (k.devastation ?? 0) + FORAGE_DAMAGE);
            st = "forage";
          }
        }
      }
    }
    a.supplies = Math.min(max, a.supplies + got - eat);
    if (a.supplies <= 0) {
      a.supplies = 0;
      // Starving: men die or slip away, and the rest lose heart.
      if (!a.battle) applyLosses(state, a, a.size * STARVE_LOSS);
      a.morale = Math.max(0, a.morale - STARVE_MORALE);
      st = "starving";
      if (a.owner === state.playerId && a.supplyState !== "starving") {
        state.events.push({ tick: state.tick, kind: "attacked", text: "One of your armies has run out of food: its men are starving and deserting.", realm: a.owner });
      }
    }
    a.supplyState = st;
  }
  // Provisions bought: a running month's average, shown with the upkeep (already paid when bought).
  for (const r of state.realms) {
    if (!r?.alive) continue;
    const day = spend.get(r.id) ?? 0;
    if (!day && !r.provisions) continue;
    r.provisions = (r.provisions ?? 0) * (1 - 1 / 30) + day;
    if (r.provisions < 0.01) r.provisions = 0;
  }
}

