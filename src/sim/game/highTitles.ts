// Kingdoms and empires (v0.5, user 2026-12-02): the two tiers above the duchy.
// - A **kingdom** is formed by an independent ruler from two or more duchies held by
//   them or their vassals, under a name of their choosing. AI kingdoms start with one.
// - An **empire** is formed the same way from two or more kingdoms.
// - A ruler's rank is their highest title: count, duke, king or emperor.
// - A title lapses when its holder falls or no longer holds most of its de jure titles;
//   whoever then holds most of them may take it up.
// New duchies (and kingdoms) formed inside a realm join its ruler's kingdom (empire).
import { adoptTitleName, cleanTitleName, primaryRank } from "./titles";
import { blocOf, topLiege } from "./territory";
import type { Duchy, GameState, Realm } from "./types";

export type HighTier = "kingdom" | "empire";
export const KINGDOM_MIN_DUCHIES = 2;
export const EMPIRE_MIN_KINGDOMS = 2;
export const KINGDOM_COST = 400;
export const EMPIRE_COST = 1000;
/** Tax in the casillas the holder rules directly. */
export const KINGDOM_TAX = 1.05;
export const EMPIRE_TAX = 1.1;

export type Rank = 1 | 2 | 3 | 4;
export const RANK_TITLE = ["", "Count", "Duke", "King", "Emperor"] as const;
export const RANK_REALM = ["", "County", "Duchy", "Kingdom", "Empire"] as const;

const list = (state: GameState, tier: HighTier): Duchy[] => (tier === "kingdom" ? (state.kingdoms ??= []) : (state.empires ??= []));
/** The titles one tier down that make up a title of `tier`. */
const parts = (state: GameState, tier: HighTier): Duchy[] => (tier === "kingdom" ? state.duchies : list(state, "kingdom"));
const cost = (tier: HighTier) => (tier === "kingdom" ? KINGDOM_COST : EMPIRE_COST);
const minParts = (tier: HighTier) => (tier === "kingdom" ? KINGDOM_MIN_DUCHIES : EMPIRE_MIN_KINGDOMS);
const partWord = (tier: HighTier) => (tier === "kingdom" ? "duchies" : "kingdoms");

export const kingdomsOf = (state: GameState, realm: number) => list(state, "kingdom").filter((k) => k.holder === realm);
export const empiresOf = (state: GameState, realm: number) => list(state, "empire").filter((e) => e.holder === realm);

/** A ruler's rank: their highest title. */
export function realmRank(state: GameState, realm: number): Rank {
  if (empiresOf(state, realm).length) return 4;
  if (kingdomsOf(state, realm).length) return 3;
  if (state.duchies.some((d) => d.holder === realm)) return 2;
  return 1;
}

/** The kingdom a duchy belongs to, and the empire a kingdom belongs to. */
export const kingdomOfDuchy = (state: GameState, duchy: number) => list(state, "kingdom").find((k) => k.titles?.includes(duchy));
export const empireOfKingdom = (state: GameState, kingdom: number) => list(state, "empire").find((e) => e.titles?.includes(kingdom));
export function kingdomOf(state: GameState, casilla: number): Duchy | undefined {
  const d = state.countyDuchy[casilla]!;
  return d >= 0 ? kingdomOfDuchy(state, d) : undefined;
}
export function empireOf(state: GameState, casilla: number): Duchy | undefined {
  const k = kingdomOf(state, casilla);
  return k ? empireOfKingdom(state, k.id) : undefined;
}

const outerOf = (state: GameState, tier: HighTier, part: number) => (tier === "kingdom" ? kingdomOfDuchy(state, part) : empireOfKingdom(state, part));

/** Titles one tier down that `realm` could put into a new title of `tier`: held by its bloc and in no title of that tier. */
export function highCandidates(state: GameState, realm: number, tier: HighTier): Duchy[] {
  const bloc = new Set(blocOf(state, realm));
  return parts(state, tier).filter((p) => p.holder && bloc.has(p.holder) && !outerOf(state, tier, p.id));
}

export function highBlocker(state: GameState, realm: Realm, tier: HighTier): string | null {
  if (!realm.alive) return "Your realm has fallen.";
  if (realm.liege) return `Only independent rulers form a ${tier}.`;
  const n = highCandidates(state, realm.id, tier).length;
  if (n < minParts(tier)) return `A ${tier} needs ${minParts(tier)} ${partWord(tier)} held by you or your vassals, in no other ${tier} (you have ${n}).`;
  if (realm.gold < cost(tier)) return `Needs ${cost(tier)} gold.`;
  return null;
}

/** Recompute the casillas of high titles from their parts. */
export function syncHighTitles(state: GameState): void {
  for (const k of list(state, "kingdom")) k.counties = (k.titles ?? []).flatMap((d) => state.duchies[d]?.counties ?? []);
  for (const e of list(state, "empire")) e.counties = (e.titles ?? []).flatMap((k) => list(state, "kingdom")[k]?.counties ?? []);
}

function make(state: GameState, tier: HighTier, holder: number, name: string, titles: number[], seat: number): Duchy {
  const all = list(state, tier);
  const t: Duchy = { id: all.length, name, seat, counties: [], titles, holder };
  all.push(t);
  syncHighTitles(state);
  state.titleVersion = (state.titleVersion ?? 0) + 1;
  return t;
}

const defaultName = (_state: GameState, tier: HighTier, realm: Realm) => `${tier === "kingdom" ? "Kingdom" : "Empire"} of ${realm.name}`;

/** Form a kingdom or an empire from every eligible title one tier down. */
export function createHighTitle(state: GameState, realm: Realm, tier: HighTier, name?: string): Duchy | null {
  if (highBlocker(state, realm, tier)) return null;
  const before = primaryRank(state, realm.id);
  realm.gold -= cost(tier);
  const titles = highCandidates(state, realm.id, tier).map((p) => p.id);
  const seat = realm.capital >= 0 ? realm.capital : parts(state, tier)[titles[0]!]!.seat;
  const t = make(state, tier, realm.id, cleanTitleName(name ?? "") || defaultName(state, tier, realm), titles, seat);
  adoptTitleName(state, realm, tier, t, before);
  state.events.push({ tick: state.tick, kind: "info", text: `${realm.name} proclaims the ${t.name}.`, realm: realm.id });
  return t;
}

/** Start of a match: a kingdom title for every AI kingdom (its duchies join it as they are formed). */
export function seedKingdoms(state: GameState): void {
  for (const r of state.realms) {
    if (!r?.alive || r.kind !== "kingdom") continue;
    make(state, "kingdom", r.id, `Kingdom of ${r.name}`, [], r.capital);
  }
}

/** A new duchy formed in a realm joins its top liege's kingdom; a new kingdom joins its empire. */
export function adoptIntoRealm(state: GameState, tier: "duchy" | "kingdom", id: number, former: number): void {
  const top = topLiege(state, former);
  const outer = tier === "duchy" ? kingdomsOf(state, top)[0] : empiresOf(state, top)[0];
  if (!outer || outer.titles?.includes(id)) return;
  (outer.titles ??= []).push(id);
  syncHighTitles(state);
}

/** Parts of a high title held by `realm`'s bloc. */
export function highPartsHeld(state: GameState, tier: HighTier, title: Duchy, realm: number): number {
  const bloc = new Set(blocOf(state, realm));
  const p = parts(state, tier);
  return (title.titles ?? []).filter((id) => bloc.has(p[id]?.holder ?? 0)).length;
}

export function claimHighBlocker(state: GameState, realm: Realm, tier: HighTier, title: Duchy): string | null {
  if (title.holder === realm.id) return "You already hold this title.";
  if (realm.liege) return `Only independent rulers hold a ${tier}.`;
  if (title.holder && state.realms[title.holder]?.alive) return `${state.realms[title.holder]!.name} holds this title.`;
  const n = (title.titles ?? []).length;
  const held = highPartsHeld(state, tier, title, realm.id);
  if (!n || held * 2 <= n) return `Hold most of its ${n} ${partWord(tier)} (you hold ${held}).`;
  if (realm.gold < cost(tier)) return `Needs ${cost(tier)} gold.`;
  return null;
}

export function claimHighTitle(state: GameState, realm: Realm, tier: HighTier, title: Duchy): boolean {
  if (claimHighBlocker(state, realm, tier, title)) return false;
  const before = primaryRank(state, realm.id);
  realm.gold -= cost(tier);
  title.holder = realm.id;
  adoptTitleName(state, realm, tier, title, before);
  state.events.push({ tick: state.tick, kind: "info", text: `${realm.name} takes up the ${title.name}.`, realm: realm.id });
  return true;
}

/** Weekly (after titlesTick): casillas follow their duchies; titles of fallen or landless holders lapse. */
export function highTitlesTick(state: GameState): void {
  if (state.tick % 7 !== 3) return;
  syncHighTitles(state);
  for (const tier of ["kingdom", "empire"] as const) {
    for (const t of list(state, tier)) {
      if (!t.holder) continue;
      const h = state.realms[t.holder];
      const n = (t.titles ?? []).length;
      const lost = !h?.alive || (n > 0 && highPartsHeld(state, tier, t, topLiege(state, t.holder)) * 2 < n);
      if (!lost) continue;
      if (t.holder === state.playerId && h?.alive) state.events.push({ tick: state.tick, kind: "info", text: `The ${t.name} lapses: you no longer hold most of its ${partWord(tier)}.`, realm: t.holder });
      t.holder = 0;
    }
  }
}

/** Rule-of-thumb tax bonus for land the holder rules directly. */
export function highTitleTax(state: GameState, realm: number): number {
  return empiresOf(state, realm).length ? EMPIRE_TAX : kingdomsOf(state, realm).length ? KINGDOM_TAX : 1;
}

export const highTitleList = list;
