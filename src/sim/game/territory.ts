// County ownership (single writer, D-14) and colonisation claims.
// Replaces 1.1's per-tile waves: on a continent-sized map the unit of land is
// the county, as in Paradox games.
import type { GameState, Realm } from "./types";
import { bumpOwnership, casillasOf } from "./ownership";

export const CLAIM_DAYS = 45;
/** v0.5 casillas: settling one casilla (~265 km²) costs less, but the price climbs with every three you hold. */
const CLAIM_BASE_GOLD = 40;
const CLAIM_GOLD_GROWTH = 1.035;
const CLAIM_GROWTH_PER = 3;
/** v0.5 (user: two was too slow): settler bands at a time — 3, +1 per two towns, up to 8. */
export function maxClaims(state: GameState, realm: number): number {
  let towns = 0;
  for (const c of casillasOf(state, realm)) if (state.counties[c]!.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle")) towns++;
  return Math.min(8, 3 + Math.floor(towns / 2));
}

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
  bumpOwnership(state);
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
  return casillasOf(state, realmId).slice();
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
  const max = maxClaims(state, realm.id);
  if (state.claims.filter((c) => c.realm === realm.id).length >= max) return `At most ${max} settler bands at a time (more with more towns).`;
  if (!state.geo.counties[county]!.neighbors.some((nb) => state.countyOwner[nb] === realm.id)) {
    return "You can only settle casillas next to your own.";
  }
  if (realm.gold < claimCost(realm)) return `Not enough gold — need ${claimCost(realm)}.`;

  return null;
}

export function startClaim(state: GameState, realm: Realm, county: number): boolean {
  if (claimBlocker(state, realm, county)) return false;
  realm.gold -= claimCost(realm);
  // v0.5 (user): settlers only mark the land as yours — it stays empty until you found a town or clear fields.
  state.claims.push({ realm: realm.id, county, daysLeft: CLAIM_DAYS });
  return true;
}

/** v0.5 (user): towns spread on their own — the free land within two casillas of a town slowly becomes its lord's. */
const TOWN_REACH = 2;
const TOWN_SPREAD_CHANCE = 1 / 4; // per town per month: about three casillas a year until its reach is full
export function townSpreadTick(state: GameState): void {
  if (state.tick % 30 !== 9) return;
  for (let t = 0; t < state.counties.length; t++) {
    const owner = state.countyOwner[t]!;
    const data = state.counties[t]!;
    if (!owner || data.occupier || !data.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle")) continue;
    if (state.rng() >= TOWN_SPREAD_CHANCE) continue;
    // The nearest free casilla in reach that touches the realm (and nobody is settling).
    let frontier = [t];
    const seen = new Set(frontier);
    let pick = -1;
    for (let d = 0; d < TOWN_REACH && pick < 0; d++) {
      const next: number[] = [];
      for (const c of frontier) for (const nb of state.geo.counties[c]!.neighbors) {
        if (seen.has(nb)) continue;
        seen.add(nb);
        next.push(nb);
        if (pick < 0 && !state.countyOwner[nb] && !state.claims.some((x) => x.county === nb) && state.geo.counties[nb]!.neighbors.some((x) => state.countyOwner[x] === owner)) pick = nb;
      }
      frontier = next;
    }
    if (pick >= 0) setCountyOwner(state, pick, owner);
  }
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
    onSettled(realm, claim.county);
  }
}
