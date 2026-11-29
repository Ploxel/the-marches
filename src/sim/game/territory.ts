// County ownership (single writer, D-14) and colonisation claims.
// Replaces 1.1's per-tile waves: on a continent-sized map the unit of land is
// the county, as in Paradox games.
import type { GameState, Realm } from "./types";

export const CLAIM_DAYS = 45;
const CLAIM_BASE_GOLD = 90;
const CLAIM_GOLD_GROWTH = 1.035;
const CLAIM_SETTLERS = 150;
const MAX_CLAIMS = 2;

export function setCountyOwner(state: GameState, county: number, owner: number): void {
  const prev = state.countyOwner[county]!;
  if (prev === owner) return;
  const geo = state.geo.counties[county]!;
  if (prev) {
    const r = state.realms[prev]!;
    r.counties--;
    r.area -= geo.area;
    r.fertility -= geo.fertility;
    if (r.capital === county) r.capital = -1;
  }
  if (owner) {
    const r = state.realms[owner]!;
    r.counties++;
    r.area += geo.area;
    r.fertility += geo.fertility;
    if (r.capital < 0) r.capital = county;
  }
  state.countyOwner[county] = owner;
  state.changed.push(county);
  state.claims = state.claims.filter((c) => c.county !== county);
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
  realm.troops = 0;
  // Remnant counties go to the conqueror (or fall back to unclaimed land).
  for (const c of countiesOfRealm(state, realm.id)) setCountyOwner(state, c, by);
  state.claims = state.claims.filter((c) => c.realm !== realm.id);
  const conqueror = by ? state.realms[by] : undefined;
  state.events.push({
    tick: state.tick,
    kind: "eliminated",
    text: conqueror ? `${realm.name} has fallen to ${conqueror.name}.` : `${realm.name} has fallen.`,
    realm: realm.id,
  });
}

export function claimCost(realm: Realm): number {
  return Math.round(CLAIM_BASE_GOLD * Math.pow(CLAIM_GOLD_GROWTH, realm.counties));
}

export function claimBlocker(state: GameState, realm: Realm, county: number): string | null {
  if (state.countyOwner[county] !== 0) return "This county already has a lord.";
  if (state.claims.some((c) => c.county === county)) return "Someone is already settling this county.";
  if (state.claims.filter((c) => c.realm === realm.id).length >= MAX_CLAIMS) return `At most ${MAX_CLAIMS} settlements at a time.`;
  if (!state.geo.counties[county]!.neighbors.some((nb) => state.countyOwner[nb] === realm.id)) {
    return "You can only settle counties next to your own.";
  }
  if (realm.gold < claimCost(realm)) return `Not enough gold — need ${claimCost(realm)}.`;
  if (realm.troops < CLAIM_SETTLERS * 2) return "Not enough people to send settlers.";
  return null;
}

export function startClaim(state: GameState, realm: Realm, county: number): boolean {
  if (claimBlocker(state, realm, county)) return false;
  realm.gold -= claimCost(realm);
  realm.troops -= CLAIM_SETTLERS;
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
    onSettled(realm, claim.county);
  }
}
