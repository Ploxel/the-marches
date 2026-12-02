// Match setup on the fixed world (Phase 01.35): counties are generated over
// the imported geography, AI kingdoms and minor polities are placed, most of
// the land starts unclaimed for colonisation, and the player picks a
// starting county during the "spawn" phase (D-16).
import { createRng } from "../rng";
import { generateCasillas } from "../world/countyGen";
import { Terrain } from "../world/terrain";
import type { World, WorldTiles } from "../world/world";
import { buildLinks } from "./routes";
import { createCountyData, levyCap, refreshRealmPopulation, seedRealmPopulation } from "./counties";
import { setupCharacters } from "./characters";
import { setCountyOwner } from "./territory";
import { REGIMENT_SIZE } from "./units";
import type { GameState, HoldingKind, Realm, RealmKind } from "./types";
import { SITE, generateSites } from "./sites";
import { generateResources } from "./resources";
import { foundCounty, organizeStartingCounties } from "./titles";
import { seedKingdoms } from "./highTitles";
import { generateMarkets } from "./markets";
import { seedFields } from "./fields";

const START_POPULATION = 1500;
/** v0.5 casillas: AI kingdoms start with about a duchy (~30 casillas), minors with a county or two. */
const KINGDOM_START_POPULATION = 3000;
const KINGDOM_START_CASILLAS = 30;
const MINORS_PER_KINGDOM = 3;
const START_GOLD = 250;

export const PLAYER_COLOR = 0x2346d8;
const KINGDOMS: Array<{ name: string; color: number }> = [
  { name: "Aldmere", color: 0xa8323a },
  { name: "Brannoch", color: 0x2e8b57 },
  { name: "Corvel", color: 0x6a3d9a },
  { name: "Drevan", color: 0xc8811e },
  { name: "Elsmoor", color: 0x1f7a8c },
  { name: "Faerholt", color: 0xb5487a },
  { name: "Gwynfar", color: 0x7a8c1f },
  { name: "Hrothmark", color: 0x8c4a1f },
  { name: "Isembard", color: 0x3d6a9a },
  { name: "Jorvale", color: 0x9a3d7a },
];
const MINOR_PRE = ["Hol", "Wy", "Mar", "Gris", "Tam", "Oak", "Red", "Salt", "Fen", "Ash", "Dun", "Kes", "Mor", "Rav", "Thorn", "Low", "Bryn", "Cael", "Dor", "Esk"];
const MINOR_SUF = ["lin", "ke", "row", "dale", "ford", "hurst", "march", "by", "wick", "combe", "mere", "trel", "sby", "wick", "moor"];
export const MINOR_COLOR = 0xd8c8a0;

export interface GameOptions {
  seed: number;
  kingdoms: number;
  minors: number;
  playerName: string;
  /** Banner colour chosen in the main menu (v0.3). */
  playerColor: number;
  /** The world's tiles: water crossings and sea routes are read from them (v0.2). */
  tiles?: WorldTiles;
}

export function makeRealm(id: number, name: string, color: number, kind: RealmKind): Realm {
  return {
    id, name, color, kind,
    alive: true,
    population: 0, // sum of its counties, kept by setCountyOwner/addCountyPop
    gold: START_GOLD,
    counties: 0,
    area: 0,
    fertility: 0,
    capital: -1,
    income: 0,
    upkeep: 0,
    attitude: 0,
    grudges: {},
    nextThinkTick: 0,
    liege: 0,
    obligation: 1,
    vassalSince: 0,
    tyranny: 0,
  };
}

function holdingFor(rng: () => number): HoldingKind {
  const r = rng();
  return r < 0.6 ? "castle" : r < 0.85 ? "city" : "temple";
}

export function createGame(world: World, options: Partial<GameOptions> = {}): GameState {
  const opts: GameOptions = { seed: 7, kingdoms: 8, minors: 140, playerName: "Your Realm", playerColor: PLAYER_COLOR, ...options };
  const geo = generateCasillas(world, opts.seed);
  // Without tiles (bare tests) armies move over the county borders with no water rules.
  const links = opts.tiles
    ? buildLinks(world, opts.tiles, geo)
    : geo.counties.map((c) => c.neighbors.map((b) => ({ to: b, sea: false, river: 0, water: 0, km: Math.hypot(geo.counties[b]!.x - c.x, geo.counties[b]!.y - c.y) * world.kmPerTile })));
  const rng = createRng(opts.seed * 7919 + 13);
  const state: GameState = {
    seed: opts.seed,
    tick: 0,
    links,
    roads: {},
    phase: "spawn",
    world,
    geo,
    countyOwner: new Uint16Array(geo.count),
    counties: [],
    duchies: [],
    countyDuchy: new Int32Array(geo.count).fill(-1),
    sites: new Uint8Array(geo.count),
    resources: new Uint8Array(geo.count),
    countyTitles: [],
    countyTitle: new Int32Array(geo.count).fill(-1),
    kingdoms: [],
    empires: [],
    nextHoldingId: 1,
    claims: [],
    realms: [makeRealm(0, "", 0, "minor")],
    playerId: 1,
    armies: [],
    nextArmyId: 1,
    battles: [],
    nextBattleId: 1,
    reports: [],
    wars: [],
    nextWarId: 1,
    pacts: [],
    truces: [],
    lastAggression: {},
    regiments: [],
    nextRegimentId: 1,
    fleets: [],
    nextFleetId: 1,
    characters: [],
    nextCharacterId: 1,
    commands: [],
    changed: [],
    events: [],
    result: null,
    rng,
  };
  state.realms[0]!.alive = false;

  // County data: development from Azgaar's population potential.
  for (const g of geo.counties) {
    let pop = 0;
    for (const c of g.cells) pop += world.pop[c]!;
    const density = pop / Math.max(1, g.area);
    const dev = Math.round(Math.min(25, 3 + density * 18 + rng() * 4));
    state.counties.push(createCountyData(g.id, holdingFor(rng), dev));
  }

  state.sites = generateSites(state);
  state.resources = generateResources(state);

  const player = makeRealm(1, opts.playerName, opts.playerColor, "player");
  player.alive = false; // until spawned
  state.realms.push(player);

  const taken: number[] = [];
  const farFrom = (county: number, minDist: number) =>
    taken.every((t) => Math.hypot(geo.counties[t]!.x - geo.counties[county]!.x, geo.counties[t]!.y - geo.counties[county]!.y) >= minDist);
  const pick = (minDist: number): number => {
    for (let attempt = 0; attempt < 3000; attempt++) {
      const c = Math.floor(rng() * geo.count);
      const relaxed = minDist * (1 - attempt / 3000);
      if (state.countyOwner[c] !== 0 || world.terrain[geo.counties[c]!.seat] === Terrain.Mountains || !(state.sites[c]! & SITE)) continue;
      if (geo.counties[c]!.neighbors.length < 2) continue;
      if (farFrom(c, relaxed)) return c;
    }
    return -1;
  };
  const grant = (realm: Realm, capital: number, extra: number) => {
    setCountyOwner(state, capital, realm.id);
    realm.capital = capital;
    seatHolding(state, capital);
    const frontier = [...geo.counties[capital]!.neighbors];
    while (extra > 0 && frontier.length) {
      const c = frontier.splice(Math.floor(rng() * frontier.length), 1)[0]!;
      if (state.countyOwner[c] !== 0) continue;
      setCountyOwner(state, c, realm.id);
      extra--;
      for (const nb of geo.counties[c]!.neighbors) frontier.push(nb);
    }
  };

  for (let k = 0; k < opts.kingdoms && k < KINGDOMS.length; k++) {
    const def = KINGDOMS[k]!;
    const realm = makeRealm(state.realms.length, def.name, def.color, "kingdom");
    state.realms.push(realm);
    const spot = pick(130);
    if (spot < 0) {
      realm.alive = false;
      continue;
    }
    taken.push(spot);
    grant(realm, spot, KINGDOM_START_CASILLAS - 1);
    state.counties[spot]!.kind = "city";
    state.counties[spot]!.development += 5;
    seedRealmPopulation(state, realm.id, KINGDOM_START_POPULATION);
    realm.nextThinkTick = 10 + k * 2;
    setupCharacters(state, realm.id, 2);
    state.regiments.push({ id: state.nextRegimentId++, owner: realm.id, type: "spearmen", size: REGIMENT_SIZE, army: 0 });
  }

  // v0.5: the world is vast, so each kingdom starts ringed by a few minor lords it will meet early.
  const kingdomSpots = [...taken];
  const near = (around: number): number => {
    const A = geo.counties[around]!;
    for (let attempt = 0; attempt < 400; attempt++) {
      const c = Math.floor(rng() * geo.count);
      const g = geo.counties[c]!;
      const d = Math.hypot(g.x - A.x, g.y - A.y);
      if (d < 20 || d > 36 || state.countyOwner[c] !== 0 || world.terrain[g.seat] === Terrain.Mountains || g.neighbors.length < 2 || !(state.sites[c]! & SITE)) continue;
      if (farFrom(c, 14)) return c;
    }
    return -1;
  };
  const usedNames = new Set<string>();
  for (let k = 0; k < opts.minors; k++) {
    let name = "";
    for (let t = 0; t < 30 && (!name || usedNames.has(name)); t++) {
      name = MINOR_PRE[Math.floor(rng() * MINOR_PRE.length)]! + MINOR_SUF[Math.floor(rng() * MINOR_SUF.length)]!;
    }
    usedNames.add(name);
    const realm = makeRealm(state.realms.length, name, MINOR_COLOR, "minor");
    state.realms.push(realm);
    const ring = k < kingdomSpots.length * MINORS_PER_KINGDOM ? kingdomSpots[k % kingdomSpots.length]! : -1;
    const spot = ring >= 0 ? near(ring) : pick(45);
    if (spot < 0) {
      realm.alive = false;
      continue;
    }
    taken.push(spot);
    grant(realm, spot, 2 + Math.floor(rng() * 9));
    seedRealmPopulation(state, realm.id, 200 + realm.fertility * 40);
    realm.gold = 0;
    setupCharacters(state, realm.id, 0);
  }

  organizeStartingCounties(state); // v0.5: each starting town founds its county
  seedKingdoms(state); // v0.5: AI kingdoms start as kings
  generateMarkets(state); // v0.5: market regions around the greatest towns
  for (const r of state.realms) if (r?.alive && r.capital >= 0) seedFields(state, r.capital); // and works its best land
  fillLevies(state);
  state.changed.length = 0;
  return state;
}

/** A standing castle at a county's seat (starting capitals only — everything else is founded). */
function seatHolding(state: GameState, county: number): void {
  const data = state.counties[county]!;
  state.sites[county]! |= SITE; // a seat is always a site
  if (data.holdings.length) return;
  // v0.5: a seat is a walled town (castles are separate fortresses, built later).
  data.holdings.push({ id: state.nextHoldingId++, cell: state.geo.counties[county]!.seat, kind: "city", name: state.geo.counties[county]!.name, daysLeft: 0, districts: [{ id: "walls", level: 1 }] });
  data.kind = "city";
}

function fillLevies(state: GameState): void {
  refreshRealmPopulation(state);
  for (const c of state.counties) c.peak = c.population; // no ruins at the start
  for (let i = 0; i < state.countyOwner.length; i++) {
    if (state.countyOwner[i]) state.counties[i]!.levies = levyCap(state, state.counties[i]!);
  }
}

/** Reason the player can't start in `county`, or null. */
export function spawnBlocker(state: GameState, county: number): string | null {
  if (county < 0) return "Choose a county on land.";
  if (state.countyOwner[county] !== 0) return "That county already has a lord — pick unclaimed land.";
  if (state.world.terrain[state.geo.counties[county]!.seat] === Terrain.Mountains) return "Too rugged to rule from — pick lower ground.";
  const near = state.geo.counties[county]!.neighbors.flatMap((nb) => [nb, ...state.geo.counties[nb]!.neighbors]);
  if (near.some((c) => state.countyOwner[c] !== 0)) {
    return "Too close to another realm — leave some room.";
  }
  return null;
}

export function spawnPlayer(state: GameState, county: number): boolean {
  if (state.phase !== "spawn" || spawnBlocker(state, county)) return false;
  const player = state.realms[state.playerId]!;
  player.alive = true;
  setCountyOwner(state, county, player.id);
  player.capital = county;
  seatHolding(state, county);
  // v0.5: the player starts with the casillas around the seat; the town founds its county.
  for (const c of state.geo.counties[county]!.neighbors) if (state.countyOwner[c] === 0) setCountyOwner(state, c, player.id);
  // v0.5 (user): the realm's first title bears its name — the County of <realm>.
  foundCounty(state, county).name = `County of ${player.name}`;
  seedFields(state, county);
  state.counties[county]!.kind = "city";
  state.counties[county]!.development += 5;
  seedRealmPopulation(state, player.id, START_POPULATION);
  setupCharacters(state, player.id, 2);
  state.regiments.push({ id: state.nextRegimentId++, owner: player.id, type: "spearmen", size: REGIMENT_SIZE, army: 0 });
  fillLevies(state);
  state.phase = "play";
  state.events.push({ tick: state.tick, kind: "info", text: `${player.name} is founded in ${state.geo.counties[county]!.name}.`, realm: player.id });
  return true;
}
