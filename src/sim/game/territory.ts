// County ownership (single writer, D-14) and colonisation claims.
// Replaces 1.1's per-tile waves: on a continent-sized map the unit of land is
// the county, as in Paradox games.
import type { GameState, Realm } from "./types";
import { addCountyPop, takeRealmPop } from "./counties";

export const CLAIM_DAYS = 45;
/** v0.5 casillas: settling one casilla (~265 km²) costs less, but the price climbs with every three you hold. */
const CLAIM_BASE_GOLD = 40;
const CLAIM_GOLD_GROWTH = 1.035;
const CLAIM_GROWTH_PER = 3;
const CLAIM_SETTLERS = 40;
const MAX_CLAIMS = 2;

export function setCountyOwner(state: GameState, county: number, owner: number): void {
  const prev = state.countyOwner[county]!;
  if (prev === owner) return;
  const geo = state.geo.counties[county]!;
  const people = state.counties[county]?.population ?? 0; // the people stay with the land (v0.2)
  if (prev) {
    const r = state.realms[prev]!;
    r.population -= people;
    r.counties--;
    r.area -= geo.area;
    r.fertility -= geo.fertility;
    if (r.capital === county) r.capital = -1;
  }
  if (owner) {
    const r = state.realms[owner]!;
    r.population += people;
    r.counties++;
    r.area += geo.area;
    r.fertility += geo.fertility;
    if (r.capital < 0) r.capital = county;
  }
  state.countyOwner[county] = owner;
  state.changed.push(county);
  state.claims = state.claims.filter((c) => c.county !== county);
}

// ---------- realm hierarchy (D-65) ----------

/** The independent realm at the top of `id`'s liege chain (itself if independent). */
export function topLiege(state: GameState, id: number): number {
  let r = id;
  for (let guard = 0; guard < 8; guard++) {
    const l = state.realms[r]?.liege ?? 0;
    if (!l || !state.realms[l]?.alive) return r;
    r = l;
  }
  return r;
}

/** Direct vassals of a realm. */
export function vassalsOf(state: GameState, id: number): number[] {
  const out: number[] = [];
  for (const r of state.realms) if (r && r.alive && r.liege === id && r.id !== id) out.push(r.id);
  return out;
}

/** The realm and every vassal below it. */
export function blocOf(state: GameState, id: number): number[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) for (const v of vassalsOf(state, out[i]!)) out.push(v);
  return out;
}

export const sameRealm = (state: GameState, a: number, b: number) => !!a && !!b && topLiege(state, a) === topLiege(state, b);

/** Area of a realm with all its vassals (dominance, leaderboard). */
export function blocArea(state: GameState, id: number): number {
  return blocOf(state, id).reduce((s, r) => s + state.realms[r]!.area, 0);
}

export function countiesOfRealm(state: GameState, realmId: number): number[] {
  const out: number[] = [];
  const o = state.countyOwner;
  for (let i = 0; i < o.length; i++) if (o[i] === realmId) out.push(i);
  return out;
}

/** Owners (0 = unclaimed) bordering `realmId`, with shared-border counts. */
export function borderingRealms(state: GameState, realmId: number): Map<number, number> {
  const out = new Map<number, number>();
  const o = state.countyOwner;
  for (let i = 0; i < o.length; i++) {
    if (o[i] !== realmId) continue;
    for (const nb of state.geo.counties[i]!.neighbors) {
      const other = o[nb]!;
      if (other !== realmId) out.set(other, (out.get(other) ?? 0) + 1);
    }
  }
  return out;
}

export function sharesBorder(state: GameState, a: number, b: number): boolean {
  return borderingRealms(state, a).has(b);
}

export function countyDistance(state: GameState, a: number, b: number): number {
  const A = state.geo.counties[a]!;
  const B = state.geo.counties[b]!;
  return Math.hypot(A.x - B.x, A.y - B.y);
}

export function eliminate(state: GameState, realm: Realm, by: number): void {
  if (!realm.alive) return;
  realm.alive = false;
  // Its vassals go free; it no longer serves anyone.
  for (const v of vassalsOf(state, realm.id)) state.realms[v]!.liege = 0;
  realm.liege = 0;
  for (const d of state.duchies) if (d.holder === realm.id) d.holder = 0;
  for (const t of state.countyTitles) if (t.holder === realm.id) t.holder = 0;
  // Remnant counties go to the conqueror (or fall back to unclaimed land).
  for (const c of countiesOfRealm(state, realm.id)) setCountyOwner(state, c, by);
  state.claims = state.claims.filter((c) => c.realm !== realm.id);
  const conqueror = by ? state.realms[by] : undefined;
  state.events.push({
    tick: state.tick,
    kind: "eliminated",
    text: conqueror ? `${realm.name} has fallen to ${conqueror.name}.` : `${realm.name} has fallen.`,
    realm: realm.id,
    about: by ? [by] : [],
  });
}

export function claimCost(realm: Realm): number {
  return Math.round(CLAIM_BASE_GOLD * Math.pow(CLAIM_GOLD_GROWTH, realm.counties / CLAIM_GROWTH_PER));
}

export function claimBlocker(state: GameState, realm: Realm, county: number): string | null {
  if (state.countyOwner[county] !== 0) return "This casilla already has a lord.";
  if (state.claims.some((c) => c.county === county)) return "Someone is already settling this casilla.";
  if (state.claims.filter((c) => c.realm === realm.id).length >= MAX_CLAIMS) return `At most ${MAX_CLAIMS} settlements at a time.`;
  if (!state.geo.counties[county]!.neighbors.some((nb) => state.countyOwner[nb] === realm.id)) {
    return "You can only settle casillas next to your own.";
  }
  if (realm.gold < claimCost(realm)) return `Not enough gold — need ${claimCost(realm)}.`;
  if (realm.population < CLAIM_SETTLERS * 2) return "Not enough people to send settlers.";
  return null;
}

export function startClaim(state: GameState, realm: Realm, county: number): boolean {
  if (claimBlocker(state, realm, county)) return false;
  realm.gold -= claimCost(realm);
  // Settlers leave the bordering counties of the realm (v0.2) and arrive when the claim completes.
  const from = state.geo.counties[county]!.neighbors.filter((nb) => state.countyOwner[nb] === realm.id);
  const pool = from.reduce((s, c) => s + state.counties[c]!.population, 0);
  if (pool >= CLAIM_SETTLERS) for (const c of from) addCountyPop(state, c, (-CLAIM_SETTLERS * state.counties[c]!.population) / pool);
  else takeRealmPop(state, realm.id, CLAIM_SETTLERS);
  state.claims.push({ realm: realm.id, county, daysLeft: CLAIM_DAYS });
  return true;
}

/** Daily: finished claims become owned counties. */
export function claimsTick(state: GameState, onSettled: (realm: Realm, county: number) => void): void {
  for (const claim of [...state.claims]) {
    const realm = state.realms[claim.realm]!;
    if (!realm.alive || state.countyOwner[claim.county] !== 0) {
      state.claims = state.claims.filter((c) => c !== claim);
      continue;
    }
    if (--claim.daysLeft > 0) continue;
    state.claims = state.claims.filter((c) => c !== claim);
    setCountyOwner(state, claim.county, realm.id);
    addCountyPop(state, claim.county, CLAIM_SETTLERS);
    onSettled(realm, claim.county);
  }
}
