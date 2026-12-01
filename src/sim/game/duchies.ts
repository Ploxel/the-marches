// Duchies (D-63, D-64; v0.5 custom): formed by rulers from their own counties
// (titles.ts). This module keeps the older names the rest of the game uses.
import { blocOf } from "./territory";
import { claimDuchy, claimDuchyBlocker, duchyOf as duchyOfCasilla, titlesOf as duchiesHeldBy } from "./titles";
import type { Duchy, GameState, Realm } from "./types";

// Functions, not aliases: these modules import each other, and an alias read at load time could be undefined.
export const TITLE_COST = 150; // = DUCHY_COST
export const TITLE_TAX = 1.1; // = DUCHY_TAX
export const duchyOf = (state: GameState, casilla: number) => duchyOfCasilla(state, casilla);
export const titlesOf = (state: GameState, realm: number) => duchiesHeldBy(state, realm);

/** Casillas of the duchy held by `realm` and its vassals. */
export function duchyHeld(state: GameState, duchy: Duchy, realm: number): number {
  const bloc = new Set(blocOf(state, realm));
  return duchy.counties.filter((c) => bloc.has(state.countyOwner[c]!)).length;
}

/** Taking up a lapsed duchy. */
export const titleBlocker = (state: GameState, realm: Realm, duchy: Duchy) => claimDuchyBlocker(state, realm, duchy);
export const createTitle = (state: GameState, realm: Realm, duchy: Duchy) => claimDuchy(state, realm, duchy);
