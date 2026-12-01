// Duchies (D-63, D-64): county titles grouped into CK3-style duchies, generated per
// match (titles.ts). A realm holding half of a duchy's casillas may create its
// title: +10 % tax there, +1 domain limit, and a duchy claim casus belli.
import { blocOf, topLiege } from "./territory";
import type { Duchy, GameState, Realm } from "./types";

export const TITLE_COST = 150;
export const TITLE_SHARE = 0.5;
export const TITLE_TAX = 1.1;

// v0.5: duchies are generated over county titles (titles.ts, generateDuchiesFromTitles).

export const duchyOf = (state: GameState, county: number): Duchy => state.duchies[state.countyDuchy[county]!]!;

/** Counties of the duchy held by `realm` and its vassals. */
export function duchyHeld(state: GameState, duchy: Duchy, realm: number): number {
  const bloc = new Set(blocOf(state, realm));
  return duchy.counties.filter((c) => bloc.has(state.countyOwner[c]!)).length;
}

export function titlesOf(state: GameState, realm: number): Duchy[] {
  return state.duchies.filter((d) => d.holder === realm);
}

export function titleBlocker(state: GameState, realm: Realm, duchy: Duchy): string | null {
  if (duchy.holder === realm.id) return "You already hold this title.";
  if (realm.liege) return "Only independent rulers create titles.";
  if (duchy.holder && state.realms[duchy.holder]?.alive) return `${state.realms[duchy.holder]!.name} holds this title.`;
  const need = Math.ceil(duchy.counties.length * TITLE_SHARE);
  const held = duchyHeld(state, duchy, realm.id);
  if (held < need) return `Hold ${need} of its ${duchy.counties.length} casillas (you hold ${held}).`;
  if (realm.gold < TITLE_COST) return `Needs ${TITLE_COST} gold.`;
  return null;
}

export function createTitle(state: GameState, realm: Realm, duchy: Duchy): boolean {
  if (titleBlocker(state, realm, duchy)) return false;
  realm.gold -= TITLE_COST;
  duchy.holder = realm.id;
  if (realm.id === state.playerId || realm.kind === "kingdom") {
    state.events.push({ tick: state.tick, kind: "info", text: `${realm.name} creates the title ${duchy.name}.`, realm: realm.id });
  }
  return true;
}

/** Monthly: titles lapse when the holder's realm holds none of the duchy. */
export function duchiesTick(state: GameState): void {
  if (state.tick % 30 !== 15) return;
  for (const d of state.duchies) {
    if (!d.holder) continue;
    const h = state.realms[d.holder];
    if (!h?.alive || duchyHeld(state, d, topLiege(state, d.holder)) === 0) d.holder = 0;
  }
}
