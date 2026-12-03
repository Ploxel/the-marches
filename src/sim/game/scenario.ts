// "Realms of Astrenne, 534 AS" (v0.6, user 2026-12-03): the Kingdoms scenario.
// The map is fixed: realms, duchies and counties come from the border editor
// (.planning/kingdoms/border-editor → public/world/avantrere/kingdoms-534.json).
// Every realm holds its land from the first day; each duchy but the crown's own
// is held by a duke sworn to the realm; every county has a seat town. The player
// picks any realm or duke to play.
import { realmPopCap, seedRealmPopulation } from "./counties";
import { setupCharacters } from "./characters";
import { makeVassal } from "./diplomacy";
import { domainLimit, grossIncome, realmUpkeep } from "./economy";
import { syncHighTitles } from "./highTitles";
import { SITE } from "./sites";
import { setCountyOwner } from "./territory";
import { REGIMENT_SIZE } from "./units";
import { tint } from "./vassals";
import type { Duchy, GameState, Realm } from "./types";
import type { TownDesign } from "../world/townDesign";
import { applyTownDesigns } from "./sprawl";

export interface ScenarioRealm {
  key: string;
  name: string;
  /** Its kingdom title, e.g. "Imperium of Solaria". */
  title: string;
  color: string;
  /** great | minor | horde | zone (from the lore). */
  kind: string;
  culture: string;
  cells: number;
  capital: number;
}
export interface ScenarioDuchy {
  key: string;
  name: string;
  realm: number;
  /** Named in the lore (a minor realm or province), not generated. */
  named: boolean;
  kind: string;
  cells: number;
  capital: number;
}
export interface ScenarioCounty {
  name: string;
  duchy: number;
  /** Cell of its seat town. */
  seat: number;
}
export interface ScenarioData {
  format: number;
  year: number;
  era: string;
  source: string;
  cellCount: number;
  realms: ScenarioRealm[];
  duchies: ScenarioDuchy[];
  counties: ScenarioCounty[];
  /** County index per world cell, -1 for water. */
  cellCounty: number[];
}

export const SCENARIO_ID = "kingdoms534";
/** Share of the land's room for people filled at the start. */
const START_FILL = 0.92;

const LORE_PREFIX = /^(Grand Duchy|Duchy|County Palatine|County|Principality|Margraviate|Temple-Electorate|Free City|Free Workshop|Abbey|Republic|Banate|Despotate|Theme|Archontate|Jarldom|Hold|Valley|City|Clan|Lordship|Pontifical See|Leagues|Kingdom|Imperium|Basileia|Oath|Holds|Deep Courts|Jarls|League|Order|Principalities) of (the )?/;
/** "Duchy of Brennach" → "Brennach"; "Rocheval (north coast)" → "Rocheval". */
export const coreName = (name: string): string => name.replace(/\s*\(.*\)\s*/, "").replace(LORE_PREFIX, "").replace(/^the /i, "").trim();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const hexColor = (h: string) => parseInt(h.replace("#", ""), 16) || 0x888888;
/** A plain name becomes "Duchy of X"; lore titles keep their own style. */
const duchyTitle = (d: ScenarioDuchy) => (LORE_PREFIX.test(d.name) || /\(/.test(d.name) ? d.name.replace(/\s*\(.*\)\s*/, "") : `Duchy of ${d.name}`);

/** Why the data can't be used on this world, or null. */
export function scenarioBlocker(state: GameState, data: ScenarioData): string | null {
  if (data.format !== 1) return "The Kingdoms map is in an unknown format.";
  if (data.cellCount !== state.world.cellCount) return "The Kingdoms map was made for a different world.";
  return null;
}

export function setupScenario(state: GameState, data: ScenarioData, towns: TownDesign[] = []): void {
  const geo = state.geo;
  const casilla = (cell: number) => geo.cellCounty[cell]!;
  state.scenario = SCENARIO_ID;

  // Crowns.
  const crown: Realm[] = data.realms.map((r) => {
    const realm = makeRealmLike(state, cap(r.name.replace(/^the /, "")), hexColor(r.color), "kingdom");
    realm.capital = casilla(r.capital);
    return realm;
  });

  // Each realm keeps the duchy of its capital; every other duchy has a duke.
  const holder: number[] = data.duchies.map((d, i) => {
    const liege = crown[d.realm]!;
    const crownDuchy = /^Crown domain/i.test(d.name) || casilla(d.capital) === liege.capital;
    if (crownDuchy) return liege.id;
    const duke = makeRealmLike(state, cap(coreName(d.name)), tint(liege.color, i * 7 + 3), "minor");
    duke.capital = casilla(d.capital);
    makeVassal(state, duke, liege.id);
    // Great dukes of an old realm owe the low contract (10 % of their taxes): with 1,500 cells each
    // crown would otherwise draw ten times its own domain's taxes from tribute alone.
    duke.obligation = 0;
    return duke.id;
  });

  // Land.
  for (let cell = 0; cell < data.cellCount; cell++) {
    const k = data.cellCounty[cell]!;
    if (k < 0) continue;
    const c = casilla(cell);
    if (c < 0) continue;
    setCountyOwner(state, c, holder[data.counties[k]!.duchy]!);
  }
  // setCountyOwner clears a capital it passes over; put them back.
  for (const r of crown) r.capital = casilla(data.realms[crown.indexOf(r)]!.capital);
  data.duchies.forEach((d, i) => {
    const h = state.realms[holder[i]!]!;
    if (h.kind === "minor") h.capital = casilla(d.capital);
  });

  // County titles, each with its seat town.
  const countyCells: number[][] = data.counties.map(() => []);
  for (let cell = 0; cell < data.cellCount; cell++) {
    const k = data.cellCounty[cell]!;
    if (k >= 0 && casilla(cell) >= 0) countyCells[k]!.push(casilla(cell));
  }
  const capitals = new Set<number>([...crown.map((r) => r.capital), ...data.duchies.map((d) => casilla(d.capital))]);
  state.countyTitles = [];
  state.countyTitle.fill(-1);
  data.counties.forEach((k, i) => {
    const seat = casilla(k.seat);
    const t: Duchy = { id: i, name: `County of ${k.name}`, seat, counties: countyCells[i]!, holder: state.countyOwner[seat]! };
    state.countyTitles.push(t);
    for (const c of t.counties) state.countyTitle[c] = i;
    const data0 = state.counties[seat]!;
    state.sites[seat]! |= SITE;
    data0.kind = "city";
    if (!data0.holdings.length) {
      data0.holdings.push({ id: state.nextHoldingId++, cell: geo.counties[seat]!.seat, kind: "city", name: k.name, daysLeft: 0, districts: capitals.has(seat) ? [{ id: "walls", level: 1 }] : [] });
    }
    if (capitals.has(seat)) data0.development += 5;
  });

  // Duchy titles.
  state.duchies = [];
  state.countyDuchy.fill(-1);
  data.duchies.forEach((d, i) => {
    const titles = data.counties.map((k, j) => (k.duchy === i ? j : -1)).filter((j) => j >= 0);
    const counties = titles.flatMap((t) => state.countyTitles[t]!.counties);
    state.duchies.push({ id: i, name: duchyTitle(d), seat: casilla(d.capital), counties, titles, holder: holder[i]! });
    for (const c of counties) state.countyDuchy[c] = i;
  });

  // Kingdom titles: one per crown, made of its duchies.
  state.kingdoms = data.realms.map((r, i) => ({
    id: i,
    name: r.title.replace(/^The /, ""),
    seat: crown[i]!.capital,
    counties: [],
    titles: data.duchies.map((d, j) => (d.realm === i ? j : -1)).filter((j) => j >= 0),
    holder: crown[i]!.id,
  }));
  state.empires = [];
  syncHighTitles(state);
  state.titleVersion = (state.titleVersion ?? 0) + 1;

  // v0.7: baked towns — outer cells, names and holding kinds — before people fill the land.
  if (towns.length) for (const w of applyTownDesigns(state, towns)) console.warn(`towns-534: ${w}`);

  // People, treasuries, courts and standing troops, by size.
  for (const r of state.realms) {
    if (!r?.alive || r.id <= 1) continue;
    // v0.6: people fill the land to just under what it can feed (above it they would starve at once).
    seedRealmPopulation(state, r.id, realmPopCap(state, r.id) * START_FILL);
    if (r.kind === "kingdom") {
      r.gold = 300 + Math.round(r.counties * 0.15);
      setupCharacters(state, r.id, 3);
      // v0.6: a crown keeps men-at-arms for its whole realm (its dukes bring levies), ~1 company per 120 cells.
      const realmCells = data.duchies.reduce((n, d, i) => n + (holder[i] && state.realms[holder[i]!]!.liege === r.id ? d.cells : 0), r.counties);
      const regiments = Math.max(2, Math.round(realmCells / 120));
      const mix = ["spearmen", "spearmen", "archers", "heavyInfantry", "lightCavalry"] as const;
      for (let k = 0; k < regiments; k++) state.regiments.push({ id: state.nextRegimentId++, owner: r.id, type: mix[k % mix.length]!, size: REGIMENT_SIZE, army: 0 });
    } else {
      // A sworn duke is a minor lord, as in the free game: no income of its own (its liege takes a
      // share of its taxes) and so no standing troops to pay; its levies defend it.
      r.gold = 60 + Math.round(r.counties * 0.1);
      setupCharacters(state, r.id, 1);
    }
    r.nextThinkTick = 10 + (r.id % 60);
  }
  grantCrownCounties(state, crown);
  state.setup = { kingdoms: crown.length, minors: state.realms.filter((r) => r?.alive && r.kind === "minor").length };
}

/**
 * v0.6 (user 2026-12-03): a crown keeps only the county titles it can manage (its domain limit),
 * nearest its capital; each other one goes to a count sworn to it, as in CK3 — so no crown starts
 * at half income, and the map shows the counts' lands in the crown's shades.
 */
function grantCrownCounties(state: GameState, crowns: Realm[]): void {
  const geo = state.geo.counties;
  for (const crown of crowns) {
    const at = geo[crown.capital]!;
    const own = state.countyTitles
      .filter((t) => t.holder === crown.id)
      .sort((a, b) => Math.hypot(geo[a.seat]!.x - at.x, geo[a.seat]!.y - at.y) - Math.hypot(geo[b.seat]!.x - at.x, geo[b.seat]!.y - at.y));
    const keep = domainLimit(state, crown);
    own.slice(keep).forEach((t, i) => {
      const count = makeRealmLike(state, cap(coreName(t.name)), tint(crown.color, state.realms.length + i), "minor");
      for (const c of t.counties) if (state.countyOwner[c] === crown.id) setCountyOwner(state, c, count.id);
      count.capital = t.seat;
      t.holder = count.id;
      makeVassal(state, count, crown.id);
      count.obligation = 1;
      count.gold = 30 + Math.round(count.counties * 0.1);
      setupCharacters(state, count.id, 1);
      count.nextThinkTick = 10 + (count.id % 60);
    });
  }
  syncHighTitles(state);
  state.titleVersion = (state.titleVersion ?? 0) + 1;
}

/** A realm appended to the state (makeRealm lives in createGame.ts; injected to avoid an import cycle). */
let makeRealmFn: (id: number, name: string, color: number, kind: Realm["kind"]) => Realm = () => {
  throw new Error("scenario: makeRealm not set");
};
export function setScenarioMakeRealm(fn: typeof makeRealmFn): void {
  makeRealmFn = fn;
}
function makeRealmLike(state: GameState, name: string, color: number, kind: Realm["kind"]): Realm {
  const r = makeRealmFn(state.realms.length, name, color, kind);
  state.realms.push(r);
  return r;
}

/** Spawn phase of the scenario: the realm the player would rule by clicking `county`, or why not. */
export function scenarioSpawnBlocker(state: GameState, county: number): string | null {
  if (county < 0) return "Choose land held by a realm.";
  const owner = state.realms[state.countyOwner[county]!];
  if (!owner?.alive) return "No one rules there.";
  return null;
}

/** The lords of `county`, CK3-style: its holder, then each liege above it up to the crown. */
export function lordsOf(state: GameState, county: number): Realm[] {
  const out: Realm[] = [];
  let r = state.realms[state.countyOwner[county] ?? 0];
  while (r?.alive && r.id !== 0 && !out.includes(r)) {
    out.push(r);
    r = r.liege ? state.realms[r.liege] : undefined;
  }
  return out;
}

/** Take up the rule of `realm` (the holder of `county` by default, or one of its lieges). */
export function scenarioSpawn(state: GameState, county: number, realm?: number): boolean {
  if (state.phase !== "spawn" || scenarioSpawnBlocker(state, county)) return false;
  const lords = lordsOf(state, county);
  const t = realm === undefined ? lords[0]! : lords.find((r) => r.id === realm);
  if (!t) return false;
  const placeholder = state.realms[state.playerId];
  if (placeholder && placeholder.id !== t.id) placeholder.kind = "minor"; // the unused founder slot stays dead
  t.kind = "player";
  state.playerId = t.id;
  // A duke taken up by the player starts with a company of men-at-arms, as a new realm does.
  if (!state.regiments.some((r) => r.owner === t.id)) state.regiments.push({ id: state.nextRegimentId++, owner: t.id, type: "spearmen", size: REGIMENT_SIZE, army: 0 });
  state.phase = "play";
  // The top bar shows the rates from the first frame, not +0 until the first day.
  t.income = grossIncome(state, t);
  t.upkeep = realmUpkeep(state, t);
  for (let c = 0; c < state.counties.length; c++) state.changed.push(c);
  const liege = t.liege ? state.realms[t.liege] : undefined;
  state.events.push({ tick: state.tick, kind: "info", text: liege ? `You rule ${t.name}, sworn to ${liege.name}.` : `You rule ${t.name}.`, realm: t.id });
  return true;
}
