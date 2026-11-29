// Match setup: procedural map, AI kingdoms and minor polities placed up
// front; the player picks their spawn during the "spawn" phase (D-16).
import { createRng } from "../rng";
import { generateMap, isLand, Terrain } from "../map/generateMap";
import { claimBlob, claimDisc } from "./conquest";
import { createCounty, levyCap, rebuildCountyMap } from "./counties";
import { setupCharacters } from "./characters";
import { REGIMENT_SIZE } from "./units";
import type { GameState, Realm, RealmKind } from "./types";

export const MAP_WIDTH = 200;
export const MAP_HEIGHT = 130;
export const SPAWN_RADIUS = 4;
const START_TROOPS = 1200;
const START_GOLD = 200;

export const PLAYER_COLOR = 0x2346d8;
const KINGDOMS: Array<{ name: string; color: number }> = [
  { name: "Aldmere", color: 0xa8323a },
  { name: "Brannoch", color: 0x2e8b57 },
  { name: "Corvel", color: 0x6a3d9a },
  { name: "Drevan", color: 0xc8811e },
  { name: "Elsmoor", color: 0x1f7a8c },
  { name: "Faerholt", color: 0xb5487a },
];
const MINOR_NAMES = [
  "Hollin", "Wyke", "Marrow Fen", "Grisdale", "Tamsford", "Oakhurst", "Redmarch",
  "Saltby", "Fenwick", "Ashcombe", "Dunmere", "Kestrel Vale", "Morrow", "Ravensby",
  "Thornwick", "Lowmoor",
];
export const MINOR_COLOR = 0xd8c8a0;

export interface GameOptions {
  seed: number;
  kingdoms: number;
  minors: number;
  playerName: string;
}

function makeRealm(id: number, name: string, color: number, kind: RealmKind): Realm {
  return {
    id,
    name,
    color,
    kind,
    alive: true,
    troops: START_TROOPS,
    gold: START_GOLD,
    tiles: 0,
    fertility: 0,
    income: 0,
    upkeep: 0,
    settlements: [],
    attitude: 0,
    grudges: {},
    nextThinkTick: 0,
  };
}

function spawnable(state: GameState, i: number): boolean {
  const t = state.map.terrain[i]!;
  return isLand(t) && t !== Terrain.Mountains && state.owner[i] === 0;
}

function farFrom(state: GameState, i: number, others: number[], minDist: number): boolean {
  const w = state.map.width;
  const x = i % w;
  const y = (i / w) | 0;
  return others.every((o) => {
    const dx = (o % w) - x;
    const dy = ((o / w) | 0) - y;
    return dx * dx + dy * dy >= minDist * minDist;
  });
}

function pickSpot(state: GameState, taken: number[], minDist: number): number {
  const n = state.owner.length;
  for (let attempt = 0; attempt < 4000; attempt++) {
    const i = Math.floor(state.rng() * n);
    const relaxed = minDist * (1 - attempt / 4000);
    if (spawnable(state, i) && farFrom(state, i, taken, relaxed)) return i;
  }
  return -1;
}

export function createGame(options: Partial<GameOptions> = {}): GameState {
  const opts: GameOptions = { seed: 7, kingdoms: 5, minors: 14, playerName: "Your Realm", ...options };
  const map = generateMap(MAP_WIDTH, MAP_HEIGHT, opts.seed);
  const state: GameState = {
    seed: opts.seed,
    tick: 0,
    phase: "spawn",
    map,
    owner: new Uint16Array(map.width * map.height),
    realms: [makeRealm(0, "", 0, "minor")],
    playerId: 1,
    attacks: [],
    nextAttackId: 1,
    armies: [],
    nextArmyId: 1,
    counties: {},
    countyOf: new Int32Array(map.width * map.height).fill(-1),
    countySignature: "",
    regiments: [],
    nextRegimentId: 1,
    characters: [],
    nextCharacterId: 1,
    commands: [],
    changed: [],
    events: [],
    result: null,
    rng: createRng(opts.seed * 7919 + 13),
  };
  state.realms[0]!.alive = false;

  const player = makeRealm(1, opts.playerName, PLAYER_COLOR, "player");
  player.alive = false; // until spawned
  state.realms.push(player);

  const capitals: number[] = [];
  for (let k = 0; k < opts.kingdoms && k < KINGDOMS.length; k++) {
    const def = KINGDOMS[k]!;
    const realm = makeRealm(state.realms.length, def.name, def.color, "kingdom");
    state.realms.push(realm);
    const spot = pickSpot(state, capitals, 34);
    if (spot < 0) {
      realm.alive = false;
      continue;
    }
    capitals.push(spot);
    claimDisc(state, realm.id, spot, SPAWN_RADIUS);
    realm.settlements.push(spot);
    realm.nextThinkTick = 20 + k * 3;
    realm.attitude = 0;
    foundRealmHousehold(state, realm.id, spot);
  }

  const minorSeeds: number[] = [...capitals];
  for (let k = 0; k < opts.minors && k < MINOR_NAMES.length; k++) {
    const realm = makeRealm(state.realms.length, MINOR_NAMES[k]!, MINOR_COLOR, "minor");
    state.realms.push(realm);
    const spot = pickSpot(state, minorSeeds, 16);
    if (spot < 0) {
      realm.alive = false;
      continue;
    }
    minorSeeds.push(spot);
    claimBlob(state, realm.id, spot, 60 + Math.floor(state.rng() * 160));
    realm.settlements.push(spot);
    realm.troops = 300 + realm.tiles * 6;
    realm.gold = 0;
    if (realm.tiles < 15) realm.alive = realm.tiles > 0;
    if (realm.alive) {
      createCounty(state, spot, "castle", { capital: true, name: realm.name });
      setupCharacters(state, realm.id, 0);
    }
  }

  fillLevies(state);
  state.changed.length = 0;
  return state;
}

/** Capital county, ruler + knights and a starting regiment for a kingdom. */
function foundRealmHousehold(state: GameState, realmId: number, capital: number): void {
  createCounty(state, capital, "castle", { capital: true });
  setupCharacters(state, realmId, 2);
  state.regiments.push({ id: state.nextRegimentId++, owner: realmId, type: "spearmen", size: REGIMENT_SIZE, army: 0 });
}

function fillLevies(state: GameState): void {
  rebuildCountyMap(state);
  for (const c of Object.values(state.counties)) c.levies = levyCap(state, c);
}

/** Reason the player can't start at `tile`, or null. */
export function spawnBlocker(state: GameState, tile: number): string | null {
  if (!isLand(state.map.terrain[tile]!)) return "Choose a spot on land.";
  if (state.owner[tile] !== 0) return "That land is already claimed — pick open land.";
  if (state.map.terrain[tile] === Terrain.Mountains) return "Too rugged to settle — pick lower ground.";
  const w = state.map.width;
  const cx = tile % w;
  const cy = (tile / w) | 0;
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= w || y >= state.map.height) continue;
      if (state.owner[y * w + x] !== 0) return "Too close to another realm — leave some room.";
    }
  }
  return null;
}

export function spawnPlayer(state: GameState, tile: number): boolean {
  if (state.phase !== "spawn" || spawnBlocker(state, tile)) return false;
  return forceSpawnPlayer(state, tile);
}

function forceSpawnPlayer(state: GameState, tile: number): boolean {
  const player = state.realms[state.playerId]!;
  player.alive = true;
  claimDisc(state, player.id, tile, SPAWN_RADIUS);
  player.settlements.push(tile);
  foundRealmHousehold(state, player.id, tile);
  fillLevies(state);
  state.phase = "play";
  state.events.push({ tick: state.tick, kind: "info", text: `${player.name} is founded.`, realm: player.id });
  return true;
}
