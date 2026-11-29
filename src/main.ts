// World bootstrap for the v2.0 Browser Sandbox (GRID-01 made visible for
// the first time): a freshly generated 24x24 square grid (D-01/D-02 — never
// derived from the Eryndor/Azgaar map), 4 realms (1 player + 3 AI), 6 city
// tiles, seeded terrain, wired to the PixiJS render layer + sim tick loop.
import { Application } from "pixi.js";
import { Registry } from "./sim/state/EntityId";
import type { EntityId } from "./sim/state/EntityId";
import { createRealmWithRuler } from "./sim/state/components/Realm";
import type { Realm } from "./sim/state/components/Realm";
import type { Ruler } from "./sim/state/components/Ruler";
import { createRng } from "./sim/rng";
import { recomputeOwnership } from "./sim/systems/territorySystem";
import { IntentQueue } from "./sim/intents/IntentQueue";
import type { GameState, Tile, TerrainType } from "./sim/state/GameState";
import type { InfluenceSource, TileCoord } from "./sim/state/components/InfluenceSource";
import { REALM_COLORS } from "./data/realmColors";
import { buildTileLayer, syncTileColors } from "./render/layers/TileLayer";
import { buildTokenLayer, syncTokens } from "./render/layers/TokenLayer";
import { startRenderLoop } from "./render/renderLoop";

const GRID_WIDTH = 24;
const GRID_HEIGHT = 24;
const TILE_SIZE_PX = 32;
const WORLD_SEED = 42;
const BACKGROUND_COLOR = 0x15161a; // dominant hex, 01-UI-SPEC.md

// D-01/D-02: freshly generated for this prototype, not derived from Eryndor.
// Index order matches REALM_COLORS: capitals[0] is the player (REALM_COLORS[0]).
const CAPITALS: [TileCoord, TileCoord, TileCoord, TileCoord] = [
  { x: 2, y: 2 }, // player — REALM_COLORS[0]
  { x: 21, y: 2 }, // AI realm 1 — REALM_COLORS[1]
  { x: 2, y: 21 }, // AI realm 2 — REALM_COLORS[2]
  { x: 21, y: 21 }, // AI realm 3 — REALM_COLORS[3]
];
const NEUTRAL_CITIES: TileCoord[] = [
  { x: 8, y: 8 },
  { x: 15, y: 15 },
];

function pickTerrain(roll: number): TerrainType {
  if (roll < 0.6) return "plains";
  if (roll < 0.85) return "forest";
  return "hills";
}

function isCityTile(coord: TileCoord): boolean {
  return (
    CAPITALS.some((capital) => capital.x === coord.x && capital.y === coord.y) ||
    NEUTRAL_CITIES.some((city) => city.x === coord.x && city.y === coord.y)
  );
}

function buildTiles(): Tile[] {
  const rng = createRng(WORLD_SEED);
  const tiles: Tile[] = [];
  for (let y = 0; y < GRID_HEIGHT; y++) {
    for (let x = 0; x < GRID_WIDTH; x++) {
      const coord: TileCoord = { x, y };
      tiles.push({
        coord,
        terrain: pickTerrain(rng()),
        isCity: isCityTile(coord),
      });
    }
  }
  return tiles;
}

interface RealmBootstrap {
  realm: Realm;
  ruler: Ruler;
  capital: TileCoord;
}

function createRealm(registry: Registry, colorIndex: number, capital: TileCoord): RealmBootstrap {
  const color = REALM_COLORS[colorIndex];
  if (color === undefined) throw new Error(`Missing REALM_COLORS entry for index ${colorIndex}`);
  const { realm, ruler } = createRealmWithRuler(registry, color);
  realm.gold = 50;
  realm.population = 10;
  realm.army = 0;
  return { realm, ruler, capital };
}

function buildGameState(): GameState {
  const registry = new Registry();
  const tiles = buildTiles();

  // Player realm is created first, anchored to REALM_COLORS[0] (blue) — the
  // palette's player slot, per 01-UI-SPEC.md's Game World Palette table.
  const player = createRealm(registry, 0, CAPITALS[0]);
  const ai1 = createRealm(registry, 1, CAPITALS[1]);
  const ai2 = createRealm(registry, 2, CAPITALS[2]);
  const ai3 = createRealm(registry, 3, CAPITALS[3]);

  const realms = new Map<EntityId, Realm>();
  const rulers = new Map<EntityId, Ruler>();
  const influenceSources: InfluenceSource[] = [];
  const attitudes = new Map<EntityId, number>();
  const realmCreationOrder: EntityId[] = [];

  for (const bootstrap of [player, ai1, ai2, ai3]) {
    realms.set(bootstrap.realm.id, bootstrap.realm);
    rulers.set(bootstrap.ruler.id, bootstrap.ruler);
    realmCreationOrder.push(bootstrap.realm.id);
    influenceSources.push({
      realmId: bootstrap.realm.id,
      tile: bootstrap.capital,
      strength: 1.0,
      radius: 1,
    });
  }

  // Attitude tracked toward the player for the 3 AI realms only (D-08) —
  // never seeded for the player's own realm.
  attitudes.set(ai1.realm.id, 0);
  attitudes.set(ai2.realm.id, 0);
  attitudes.set(ai3.realm.id, 0);

  const state: GameState = {
    tick: 0,
    tiles,
    width: GRID_WIDTH,
    height: GRID_HEIGHT,
    realms,
    rulers,
    influenceSources,
    attitudes,
    realmCreationOrder,
    playerRealmId: player.realm.id,
  };

  // Seed initial ownership immediately via the one sanctioned sweep
  // (territorySystem.recomputeOwnership) so the first render shows capital
  // territory rather than an all-neutral grid for one accumulator step.
  recomputeOwnership(state);

  return state;
}

async function bootstrap(): Promise<void> {
  const app = new Application();
  await app.init({ background: BACKGROUND_COLOR, resizeTo: window });

  const state = buildGameState();
  const intentQueue = new IntentQueue();

  const tileLayer = buildTileLayer(state.tiles, TILE_SIZE_PX);
  const tokenLayer = buildTokenLayer([...state.realms.values()]);

  syncTileColors(tileLayer, state);
  syncTokens(tokenLayer, state);

  app.stage.addChild(tileLayer.container);
  app.stage.addChild(tokenLayer.container);

  // Replace the "Loading..." placeholder with the mounted canvas now that
  // the first snapshot (initial ownership sweep above) is live.
  const root = document.querySelector<HTMLDivElement>("#app");
  if (root) {
    root.innerHTML = "";
    root.appendChild(app.canvas);
  }

  startRenderLoop(app, state, intentQueue, tileLayer, tokenLayer);
}

bootstrap();
