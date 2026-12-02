// v0.5 titles (user, 2026-12-01): nothing is drawn on the map in advance.
// - A **county** is born when a town or temple stands: its casilla and every casilla
//   within two steps that no other county has yet. Its holder is whoever holds the town.
//   Land near no town is unorganised frontier.
// - A **duchy** is formed by a ruler who holds at least four neighbouring counties, under
//   a name of their choosing; it is kept while they hold most of its counties.
// - Every title its holder keeps can be renamed.
// Fixed per match only in what was founded: titles are saved with the match.
import { blocOf, topLiege } from "./territory";
import { adoptIntoRealm, highTitleList } from "./highTitles";
import type { Duchy, GameState, Realm } from "./types";

/** Casilla steps from the town that its county reaches. */
export const COUNTY_RADIUS = 2;
export const COUNTY_TITLE_TAX = 1.05;
export const DUCHY_MIN_COUNTIES = 4;
export const DUCHY_MAX_COUNTIES = 8;
export const DUCHY_COST = 150;
export const DUCHY_TAX = 1.1;
export const MAX_TITLE_NAME = 40;

const standingTown = (state: GameState, c: number) => state.counties[c]!.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle");

export const countyTitleOf = (state: GameState, casilla: number): Duchy | undefined => {
  const t = state.countyTitle[casilla]!;
  return t >= 0 ? state.countyTitles[t] : undefined;
};
export const duchyOf = (state: GameState, casilla: number): Duchy | undefined => {
  const d = state.countyDuchy[casilla]!;
  return d >= 0 ? state.duchies[d] : undefined;
};

/** Bumped whenever county or duchy membership changes (the map redraws its title lines). */
export function titlesVersion(state: GameState): number {
  return state.titleVersion ?? 0;
}
const bump = (state: GameState) => (state.titleVersion = (state.titleVersion ?? 0) + 1);

/** A town or temple stands at `casilla`: found its county (no-op if it already seats one). */
export function foundCounty(state: GameState, casilla: number): Duchy {
  const existing = countyTitleOf(state, casilla);
  if (existing && existing.seat === casilla) return existing;
  const id = state.countyTitles.length;
  const title: Duchy = { id, name: `County of ${state.geo.counties[casilla]!.name}`, seat: casilla, counties: [], holder: state.countyOwner[casilla]! };
  state.countyTitles.push(title);
  // The town's own casilla always belongs to its county, even if a neighbour's county had reached it.
  const prev = countyTitleOf(state, casilla);
  if (prev) prev.counties = prev.counties.filter((c) => c !== casilla);
  state.countyTitle[casilla] = id;
  title.counties.push(casilla);
  organize(state);
  return title;
}

/** Give every free casilla within COUNTY_RADIUS of a county seat to the nearest seat (multi-source BFS). */
function organize(state: GameState): boolean {
  const dist = new Map<number, number>();
  let frontier: number[] = [];
  for (const t of state.countyTitles) {
    dist.set(t.seat, 0);
    frontier.push(t.seat);
  }
  let changed = false;
  for (let d = 1; d <= COUNTY_RADIUS; d++) {
    const next: number[] = [];
    for (const c of frontier) {
      const t = state.countyTitle[c]!;
      for (const nb of state.geo.counties[c]!.neighbors) {
        if (dist.has(nb)) continue;
        dist.set(nb, d);
        if (state.countyTitle[nb]! < 0 && t >= 0) {
          // Only casillas reached through the county's own land join it.
          state.countyTitle[nb] = t;
          state.countyTitles[t]!.counties.push(nb);
          changed = true;
        }
        if (state.countyTitle[nb] === t) next.push(nb);
      }
    }
    frontier = next;
  }
  if (changed) {
    syncDuchies(state);
    bump(state);
  }
  return changed;
}

/** Duchies' casilla lists follow their counties. */
function syncDuchies(state: GameState): void {
  state.countyDuchy.fill(-1);
  for (const d of state.duchies) {
    d.counties = [];
    for (const t of d.titles ?? []) for (const c of state.countyTitles[t]!.counties) {
      d.counties.push(c);
      state.countyDuchy[c] = d.id;
    }
  }
}

/** Casillas of a title held by `realm` and its vassals. */
export function titleHeld(state: GameState, title: Duchy, realm: number): number {
  const bloc = new Set(blocOf(state, realm));
  return title.counties.filter((c) => bloc.has(state.countyOwner[c]!)).length;
}

/** County titles of a duchy whose holder is `realm` (or a vassal of it). */
export function duchyCountiesHeld(state: GameState, duchy: Duchy, realm: number): number {
  const bloc = new Set(blocOf(state, realm));
  return (duchy.titles ?? []).filter((t) => bloc.has(state.countyTitles[t]!.holder)).length;
}

/** County titles the realm holds (it holds the seat town). */
export const countyTitlesOf = (state: GameState, realm: number) => state.countyTitles.filter((t) => t.holder === realm);
/** Duchies the realm holds. */
export const titlesOf = (state: GameState, realm: number): Duchy[] => state.duchies.filter((d) => d.holder === realm);

/** The counties a new duchy around `from` would take: the realm's, not yet in a duchy, linked by land, nearest first. */
export function duchyCandidates(state: GameState, realm: number, from: number): number[] {
  const free = (t: number) => state.countyTitles[t]!.holder === realm && state.countyDuchy[state.countyTitles[t]!.seat]! < 0;
  if (!free(from)) return [];
  const out = [from];
  const seen = new Set(out);
  for (let i = 0; i < out.length && out.length < DUCHY_MAX_COUNTIES; i++) {
    for (const c of state.countyTitles[out[i]!]!.counties) for (const nb of state.geo.counties[c]!.neighbors) {
      const t = state.countyTitle[nb]!;
      if (t < 0 || seen.has(t)) continue;
      seen.add(t);
      if (free(t) && out.length < DUCHY_MAX_COUNTIES) out.push(t);
    }
  }
  return out;
}

export function duchyBlocker(state: GameState, realm: Realm, from: number): string | null {
  if (realm.liege) return "Only independent rulers create duchies.";
  const t = state.countyTitles[from];
  if (!t || t.holder !== realm.id) return "You must hold this county.";
  if (state.countyDuchy[t.seat]! >= 0) return `It already belongs to the ${duchyOf(state, t.seat)!.name}.`;
  const n = duchyCandidates(state, realm.id, from).length;
  if (n < DUCHY_MIN_COUNTIES) return `A duchy needs ${DUCHY_MIN_COUNTIES} neighbouring counties of yours outside any duchy (you have ${n} here).`;
  if (realm.gold < DUCHY_COST) return `Needs ${DUCHY_COST} gold.`;
  return null;
}

/** "Duchy of Stonehelm" → "Stonehelm". */
export const titleCore = (name: string) => name.replace(/^(County|Duchy|Kingdom|Empire) of /i, "");
const TIER_RANK: Record<string, number> = { county: 1, duchy: 2, kingdom: 3, empire: 4 };

/**
 * v0.5 (user 2026-12-02): a ruler is known by their highest title. The realm's name follows
 * its primary title — the county first (named after the realm when it is founded), then the
 * duchy, kingdom or empire it rises to.
 */
export function primaryTitle(state: GameState, realm: number): { tier: TitleTier; title: Duchy } | null {
  const emp = highTitleList(state, "empire").find((t) => t.holder === realm);
  if (emp) return { tier: "empire", title: emp };
  const kin = highTitleList(state, "kingdom").find((t) => t.holder === realm);
  if (kin) return { tier: "kingdom", title: kin };
  const du = state.duchies.find((d) => d.holder === realm);
  if (du) return { tier: "duchy", title: du };
  const cap = state.realms[realm]?.capital ?? -1;
  const capTitle = cap >= 0 ? countyTitleOf(state, cap) : undefined;
  if (capTitle && capTitle.holder === realm) return { tier: "county", title: capTitle };
  const any = state.countyTitles.find((t) => t.holder === realm);
  return any ? { tier: "county", title: any } : null;
}

/** A new title: if it outranks the ruler's primary title, the realm takes its name. */
export function adoptTitleName(_state: GameState, realm: Realm, tier: TitleTier, title: Duchy, before: number): void {
  if ((TIER_RANK[tier] ?? 0) > before) realm.name = titleCore(title.name) || realm.name;
}
export const primaryRank = (state: GameState, realm: number) => TIER_RANK[primaryTitle(state, realm)?.tier ?? ""] ?? 0;

export const cleanTitleName = (name: string) => name.replace(/[<>&"]/g, "").replace(/\s+/g, " ").trim().slice(0, MAX_TITLE_NAME);

/** Form a duchy around county `from`, under a name of the ruler's choosing. */
export function createDuchy(state: GameState, realm: Realm, from: number, name?: string): Duchy | null {
  if (duchyBlocker(state, realm, from)) return null;
  const before = primaryRank(state, realm.id);
  realm.gold -= DUCHY_COST;
  const titles = duchyCandidates(state, realm.id, from);
  const seat = state.countyTitles[from]!.seat;
  const clean = cleanTitleName(name ?? "");
  // Named after the realm unless the ruler names it (user: "duke of Stonehelm").
  const d: Duchy = { id: state.duchies.length, name: clean || `Duchy of ${realm.name}`, seat, counties: [], titles, holder: realm.id };
  state.duchies.push(d);
  syncDuchies(state);
  adoptIntoRealm(state, "duchy", d.id, realm.id);
  adoptTitleName(state, realm, "duchy", d, before);
  bump(state);
  if (realm.id === state.playerId || realm.kind === "kingdom") {
    state.events.push({ tick: state.tick, kind: "info", text: `${realm.name} forms the ${d.name}.`, realm: realm.id });
  }
  return d;
}

/** A lapsed duchy (no holder) can be taken by whoever now holds most of its counties. */
export function claimDuchyBlocker(state: GameState, realm: Realm, d: Duchy): string | null {
  if (d.holder === realm.id) return "You already hold this title.";
  if (realm.liege) return "Only independent rulers hold duchies.";
  if (d.holder && state.realms[d.holder]?.alive) return `${state.realms[d.holder]!.name} holds this title.`;
  const n = (d.titles ?? []).length;
  const held = duchyCountiesHeld(state, d, realm.id);
  if (held * 2 <= n) return `Hold most of its ${n} counties (you hold ${held}).`;
  if (realm.gold < DUCHY_COST) return `Needs ${DUCHY_COST} gold.`;
  return null;
}

export function claimDuchy(state: GameState, realm: Realm, d: Duchy): boolean {
  if (claimDuchyBlocker(state, realm, d)) return false;
  const before = primaryRank(state, realm.id);
  realm.gold -= DUCHY_COST;
  d.holder = realm.id;
  adoptTitleName(state, realm, "duchy", d, before);
  if (realm.id === state.playerId || realm.kind === "kingdom") state.events.push({ tick: state.tick, kind: "info", text: `${realm.name} takes the title ${d.name}.`, realm: realm.id });
  return true;
}

/** Rename a title you hold (tier "realm" renames your kingdom). */
export type TitleTier = "county" | "duchy" | "kingdom" | "empire" | "realm";
const titleAt = (state: GameState, tier: Exclude<TitleTier, "realm">, id: number) =>
  tier === "county" ? state.countyTitles[id] : tier === "duchy" ? state.duchies[id] : highTitleList(state, tier)[id];

export function renameBlocker(state: GameState, realm: Realm, tier: TitleTier, id: number, name: string): string | null {
  if (!cleanTitleName(name)) return "Give it a name.";
  if (tier === "realm") return id === realm.id ? null : "Not your realm.";
  const t = titleAt(state, tier, id);
  if (!t) return "No such title.";
  if (t.holder !== realm.id) return "Only its holder can rename a title.";
  return null;
}

export function renameTitle(state: GameState, realm: Realm, tier: TitleTier, id: number, name: string): boolean {
  if (renameBlocker(state, realm, tier, id, name)) return false;
  const clean = cleanTitleName(name);
  const primary = primaryTitle(state, realm.id);
  if (tier === "realm") {
    // Renaming the realm renames its primary title, and the other way round.
    realm.name = clean;
    if (primary) primary.title.name = `${primary.tier[0]!.toUpperCase()}${primary.tier.slice(1)} of ${clean}`;
  } else {
    const t = titleAt(state, tier, id)!;
    t.name = clean;
    if (primary?.title === t) realm.name = titleCore(clean) || realm.name;
  }
  return true;
}

/** Weekly: new casillas join the county of a nearby town, county holders follow their towns, duchies lapse. */
export function titlesTick(state: GameState): void {
  if (state.tick % 7 !== 3) return;
  for (const t of state.countyTitles) {
    if (!standingTown(state, t.seat)) continue;
    t.holder = state.countyOwner[t.seat]!;
  }
  organize(state);
  for (const d of state.duchies) {
    if (!d.holder) continue;
    const h = state.realms[d.holder];
    const n = (d.titles ?? []).length;
    if (!h?.alive || duchyCountiesHeld(state, d, topLiege(state, d.holder)) * 2 < n) {
      if (d.holder === state.playerId) state.events.push({ tick: state.tick, kind: "info", text: `The ${d.name} lapses: you no longer hold most of its counties.`, realm: d.holder });
      d.holder = 0;
    }
  }
}

/** Setup: found the counties of every standing town (start of a match). */
export function organizeStartingCounties(state: GameState): void {
  for (let c = 0; c < state.counties.length; c++) if (standingTown(state, c)) foundCounty(state, c);
}
