// Food in three layers (v0.5; user 2026-12-01): each town's granary, then the realm's
// stores, then the market. A unit of food feeds one person for a month.
// - Every month a town's land (its own cell and the fields it works) grows food — more in
//   the harvest months, less in winter, bad weather and war damage; its people eat it.
// - A surplus fills the town's granary, then the realm's stores; what is left is sold at
//   the market. A shortfall is taken from the granary, then the realm's stores, then bought
//   at the market while there is food and gold. What is still missing is famine: people
//   die, and the town stops growing.
// - A besieged town is cut off: it lives on its granary and what little it grows inside.
import { harvestFactors } from "./climate";
import { atWar } from "./diplomacy";
import { addCountyPop, countyPopCap } from "./counties";
import { holdingLevelBonus } from "./districts";
import { fieldsOf } from "./fields";
import { levyYield } from "./levies";
import { FOOD_PRICE, MARKET_PROFIT, marketOf, updateInfluence, updatePrices } from "./markets";
import { dateOf } from "./calendar";
import { countyName } from "./counties";
import { cellOutputs } from "./resources";
import { foodBoost } from "./improvements";
import { caravanTrade, flowFood, wearTracksTick } from "./caravans";
import type { County, GameState } from "./types";
import { urbanCellsOf } from "./sprawl";

/** Food a person working the land grows in an average month, over the one unit they eat (a normal year's margin). */
export const FOOD_PER_PERSON = 1.15;
/** The land itself caps the harvest: this much over the people it can hold. */
export const LAND_FOOD_CAP = 1.3;
/** A granary holds this many months of its town's food, plus one per settlement level. */
export const GRANARY_MONTHS = 3;
/** The realm's stores hold this many months of all its people's food. */
export const REALM_STORE_MONTHS = 1.5;
/** The game opens in Deepfrost, after the harvest: the stores start this full (v0.6, was half). */
const START_STORES = 0.9;
/** Share of the market price the sellers get, and the markup when buying. */
export const FOOD_SALE_SHARE = 0.7;
export const FOOD_BUY_MARKUP = 1.3;
/** Of the people left unfed for a month, this share dies. */
export const FAMINE_DEATHS = 0.12;
/** A besieged town grows this share of its usual food inside its walls. */
const BESIEGED_YIELD = 0.25;

/** Last month's food account, per town (on the town's cell) or per realm. */
export interface FoodAccount {
  grown: number;
  eaten: number;
  /** + from stores, − into stores. */
  stores: number;
  /** + bought, − sold (food units). */
  traded: number;
  /** Food missing at the end: famine. */
  missing: number;
}

const blank = (): FoodAccount => ({ grown: 0, eaten: 0, stores: 0, traded: 0, missing: 0 });

const standing = (c: County) => c.holdings.some((h) => h.daysLeft <= 0);

/**
 * Food a cell grows this month: its people work the land (a little over what they eat), up to what
 * the land can give — so burned fields starve a full town — by season, weather and men away at war.
 */
export function cellFood(state: GameState, cell: number): number {
  const c = state.counties[cell]!;
  if (c.occupier || !state.countyOwner[cell]) return 0;
  const h = harvestFactors(state, cell);
  const work = Math.min(c.population * FOOD_PER_PERSON, countyPopCap(state, c) * LAND_FOOD_CAP);
  return work * h.season * h.weather * levyYield(state, cell) * foodBoost(state, cell); // v0.5.0: orchards, fisheries…
}

export function granaryCap(town: County, eaters: number): number {
  return Math.max(100, eaters * (GRANARY_MONTHS + holdingLevelBonus(town)));
}

export function realmStoreCap(state: GameState, realm: number): number {
  return (state.realms[realm]?.population ?? 0) * REALM_STORE_MONTHS;
}

/** The cells each standing settlement feeds from (itself and its fields); other peopled cells stand alone. */
function catchments(state: GameState): number[][] {
  const out: number[][] = [];
  const covered = new Uint8Array(state.geo.count);
  for (let c = 0; c < state.geo.count; c++) {
    if (!state.countyOwner[c] || !standing(state.counties[c]!)) continue;
    // v0.7: a town over several cells eats and grows on all of them.
    const urban = state.sprawl ? urbanCellsOf(state, c) : [];
    const cells = [c, ...urban, ...fieldsOf(state, c).filter((f) => !covered[f] && !urban.includes(f))];
    for (const f of cells) covered[f] = 1;
    out.push(cells);
  }
  for (let c = 0; c < state.geo.count; c++) {
    if (covered[c] || !state.countyOwner[c] || state.counties[c]!.population < 1) continue;
    out.push([c]);
  }
  return out;
}

/** The month's food, run on the first day of each month. */
export function foodTick(state: GameState): void {
  const d = dateOf(state.tick);
  const month = d.year * 12 + d.month;
  if (state.foodMonth === month) return;
  const first = state.foodMonth === undefined;
  state.foodMonth = month;
  const markets = state.markets ?? [];
  for (const m of markets) {
    m.trade = 0;
    m.foodMade = 0;
    m.foodEaten = 0;
  }
  // v0.5 caravans: grain shipped from markets with plenty to markets short of food.
  flowFood(state);
  const realmAcc = new Map<number, FoodAccount>();
  const accOf = (r: number) => {
    let a = realmAcc.get(r);
    if (!a) realmAcc.set(r, (a = blank()));
    return a;
  };
  const trade = new Map<number, number>(); // gold/month from food, per realm
  // Besieged towns: an enemy army stands in them.
  const besieged = new Set<number>();
  for (const a of state.armies) {
    const owner = state.countyOwner[a.county]!;
    // B2 (v0.4.1): only an enemy at war besieges; allies and armies passing through do not.
    if (owner && a.owner !== owner && a.state !== "routed" && standing(state.counties[a.county]!) && atWar(state, a.owner, owner)) besieged.add(a.county);
  }
  for (const cells of catchments(state)) {
    const seat = cells[0]!;
    const town = state.counties[seat]!;
    const owner = state.countyOwner[seat]!;
    const realm = state.realms[owner]!;
    const cut = besieged.has(seat);
    let grown = 0, eaten = 0;
    for (const c of cells) {
      if (state.countyOwner[c] !== owner) continue;
      grown += cellFood(state, c) * (cut ? BESIEGED_YIELD : 1);
      eaten += state.counties[c]!.population;
    }
    const market = marketOf(state, seat);
    if (market) {
      market.foodMade += grown;
      market.foodEaten += eaten;
    }
    const acc: FoodAccount = { grown, eaten, stores: 0, traded: 0, missing: 0 };
    const hasGranary = standing(town);
    const cap = hasGranary ? granaryCap(town, eaten) : 0;
    if (first && hasGranary && town.food === undefined) town.food = cap * START_STORES;
    let store = town.food ?? 0;
    let net = grown - eaten;
    const realmTotal = accOf(owner);
    if (first && realm.food === undefined) realm.food = realmStoreCap(state, owner) * START_STORES;
    if (net >= 0) {
      const into = Math.min(net, Math.max(0, cap - store));
      store += into;
      net -= into;
      acc.stores -= into;
      if (net > 0 && !cut) {
        const room = Math.max(0, realmStoreCap(state, owner) - (realm.food ?? 0));
        const up = Math.min(net, room);
        realm.food = (realm.food ?? 0) + up;
        net -= up;
        acc.stores -= up;
        if (net > 0 && market) {
          // Sold to the market's traders.
          const gold = net * market.foodPrice * FOOD_SALE_SHARE;
          market.stock += net;
          market.trade += net * market.foodPrice;
          trade.set(owner, (trade.get(owner) ?? 0) + gold);
          acc.traded -= net;
        }
      }
    } else {
      let need = -net;
      const fromGranary = Math.min(need, store);
      store -= fromGranary;
      need -= fromGranary;
      acc.stores += fromGranary;
      if (need > 0 && !cut) {
        const fromRealm = Math.min(need, realm.food ?? 0);
        realm.food = (realm.food ?? 0) - fromRealm;
        need -= fromRealm;
        acc.stores += fromRealm;
        if (need > 0 && market && market.stock > 0) {
          const price = market.foodPrice * FOOD_BUY_MARKUP;
          const afford = realm.kind === "minor" ? need : Math.max(0, realm.gold + (trade.get(owner) ?? 0)) / price;
          const bought = Math.min(need, market.stock, afford);
          market.stock -= bought;
          market.trade += bought * market.foodPrice;
          trade.set(owner, (trade.get(owner) ?? 0) - bought * price);
          need -= bought;
          acc.traded += bought;
        }
      }
      acc.missing = need;
    }
    if (hasGranary) town.food = store;
    // Famine: a share of the unfed die; the town stops growing for the month.
    const unfed = eaten > 0 ? acc.missing / eaten : 0;
    for (const c of cells) {
      const k = state.counties[c]!;
      if (state.countyOwner[c] !== owner) continue;
      k.hunger = unfed;
      if (unfed > 0) addCountyPop(state, c, -k.population * unfed * FAMINE_DEATHS);
    }
    if (hasGranary) town.foodAcc = acc;
    realmTotal.grown += grown;
    realmTotal.eaten += eaten;
    realmTotal.stores += acc.stores;
    realmTotal.traded += acc.traded;
    realmTotal.missing += acc.missing;
    if (unfed > 0.05 && owner === state.playerId && (town.hungerSince ?? -1) < 0) {
      state.events.push({ tick: state.tick, kind: "attacked", text: `Famine in ${countyName(state, seat)}: its granary is empty and ${Math.round(unfed * 100)} % of its people go hungry.`, realm: owner });
    }
    town.hungerSince = unfed > 0.05 ? (town.hungerSince ?? -1) < 0 ? state.tick : town.hungerSince : -1;
  }
  for (const r of state.realms) {
    if (!r?.alive) continue;
    r.foodAcc = realmAcc.get(r.id) ?? blank();
    r.foodTrade = trade.get(r.id) ?? 0;
    r.marketDues = 0;
    if (r.food !== undefined) r.food = Math.min(r.food, realmStoreCap(state, r.id));
  }
  // Goods sold at each market count toward its trade too (paid daily in economy.ts).
  for (let c = 0; c < state.geo.count; c++) {
    if (!state.countyOwner[c]) continue;
    const m = marketOf(state, c);
    if (m) for (const { r, units } of cellOutputs(state, c)) if (r.group !== "food") m.trade += units * r.price * (m.prices[r.id] ?? 1);
  }
  // Prices settle (caravans move goods first); the caravans' trade counts for both ends.
  updatePrices(state);
  caravanTrade(state);
  wearTracksTick(state);
  // The market's profit, split by influence (80 % influence takes 80 % of it).
  updateInfluence(state);
  for (const m of markets) {
    for (const [id, share] of Object.entries(m.influence ?? {})) {
      const r = state.realms[Number(id)];
      if (r?.alive) r.marketDues = (r.marketDues ?? 0) + m.trade * MARKET_PROFIT * share;
    }
  }
  // A warning when the realm's food will not last.
  const p = state.realms[state.playerId];
  if (p?.alive && p.foodAcc && p.foodAcc.grown < p.foodAcc.eaten && foodStored(state, p.id) < p.foodAcc.eaten - p.foodAcc.grown && !first) {
    state.events.push({ tick: state.tick, kind: "info", text: "Your stores will not last another month: food is short.", realm: p.id });
  }
  void FOOD_PRICE;
}

/** Food in the realm's stores and its towns' granaries. */
export function foodStored(state: GameState, realm: number): number {
  let sum = state.realms[realm]?.food ?? 0;
  for (let c = 0; c < state.geo.count; c++) if (state.countyOwner[c] === realm) sum += state.counties[c]!.food ?? 0;
  return sum;
}
