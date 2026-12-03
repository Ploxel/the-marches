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
  return Math.min(5, 2 + Math.floor(towns / 3)); // v0.5 (user): fewer settlers, more passive spread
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
  // v0.6 perf: one pass over the realms builds who serves whom (a crown with 60 vassals used to scan them all 60 times).
  const kids = new Map<number, number[]>();
  for (const r of state.realms) {
    if (!r || !r.alive || !r.liege || r.liege === r.id) continue;
    let l = kids.get(r.liege);
    if (!l) kids.set(r.liege, (l = []));
    l.push(r.id);
  }
  const out = [id];
  for (let i = 0; i < out.length; i++) for (const v of kids.get(out[i]!) ?? []) out.push(v);
  return out;
}

/** Is `id` the realm `realm` or a vassal of it at any depth? (`blocOf(realm).includes(id)` without building the bloc.) */
export function inBloc(state: GameState, id: number, realm: number): boolean {
  let r = id;
  for (let guard = 0; guard < 10; guard++) {
    if (r === realm) return true;
    const v = state.realms[r];
    if (!v?.alive || !v.liege || v.liege === v.id) return false;
    r = v.liege;
  }
  return false;
}

export const sameRealm = (state: GameState, a: number, b: number) => !!a && !!b && topLiege(state, a) === topLiege(state, b);

/** People of a realm with all its vassals (CK3: the realm, not only the domain). */
export function blocPopulation(state: GameState, id: number): number {
  return blocOf(state, id).reduce((s, r) => s + state.realms[r]!.population, 0);
}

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
  if (state.countyOwner[county] !== 0) return "This cell already has a lord.";
  if (state.claims.some((c) => c.county === county)) return "Someone is already settling this cell.";
  const max = maxClaims(state, realm.id);
  if (state.claims.filter((c) => c.realm === realm.id).length >= max) return `At most ${max} settler bands at a time (more with more towns).`;
  if (!state.geo.counties[county]!.neighbors.some((nb) => state.countyOwner[nb] === realm.id)) {
    return "You can only settle cells next to your own.";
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

/**
 * v0.5 (user): towns spread on their own — the free land within two cells of a town slowly
 * becomes its lord's. Each town works on one cell at a time (progress shown on the map: a
 * green dot), about one every two to three months, faster for bigger, higher-level towns.
 */
export const TOWN_REACH = 3; // user: more passive expansion, fewer settlers
export const SPREAD_WEEKS = 12;
const standingTownAt = (state: GameState, c: number) => state.counties[c]!.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle");

/** Free cells within reach of a town that touch its lord's land and nobody is settling. */
export function spreadCandidates(state: GameState, town: number): number[] {
  const owner = state.countyOwner[town]!;
  const out: number[] = [];
  let frontier = [town];
  const seen = new Set(frontier);
  for (let d = 0; d < TOWN_REACH; d++) {
    const next: number[] = [];
    for (const c of frontier) for (const nb of state.geo.counties[c]!.neighbors) {
      if (seen.has(nb)) continue;
      seen.add(nb);
      next.push(nb);
      if (!state.countyOwner[nb] && !state.claims.some((x) => x.county === nb) && state.geo.counties[nb]!.neighbors.some((x) => state.countyOwner[x] === owner)) out.push(nb);
    }
    frontier = next;
  }
  return out;
}

export function townSpreadTick(state: GameState): void {
  if (state.tick % 7 !== 5) return;
  const taken = new Set<number>();
  for (const c of state.counties) if (c.spread) taken.add(c.spread.cell);
  for (let t = 0; t < state.counties.length; t++) {
    const owner = state.countyOwner[t]!;
    const data = state.counties[t]!;
    if (!owner || data.occupier || !standingTownAt(state, t)) {
      data.spread = undefined;
      continue;
    }
    let sp = data.spread;
    if (sp && (state.countyOwner[sp.cell] !== 0 || state.claims.some((x) => x.county === sp!.cell))) {
      taken.delete(sp.cell);
      sp = undefined;
    }
    if (!sp) {
      const pick = spreadCandidates(state, t).filter((c) => !taken.has(c)).sort((a, b) => state.geo.counties[b]!.fertility - state.geo.counties[a]!.fertility)[0];
      if (pick === undefined) {
        data.spread = undefined;
        continue;
      }
      sp = { cell: pick, progress: 0 };
      taken.add(pick);
    }
    const level = data.holdings.reduce((s, h) => s + (h.daysLeft <= 0 ? (h.level ?? 1) - 1 : 0), 0);
    sp.progress += (1 + 0.25 * level + Math.min(1, data.population / 4000)) / SPREAD_WEEKS;
    if (sp.progress >= 1) {
      setCountyOwner(state, sp.cell, owner);
      data.spread = undefined;
    } else data.spread = sp;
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
