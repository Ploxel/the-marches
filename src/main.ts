// World bootstrap for the v2.0 Browser Sandbox (GRID-01 made visible for
// the first time): a freshly generated 24x24 square grid (D-01/D-02 — never
// derived from the Eryndor/Azgaar map), 4 realms (1 player + 3 AI), 6 city
// tiles, seeded terrain, wired to the PixiJS render layer + sim tick loop.
import { Application, Container } from "pixi.js";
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
import { wireAttackInput } from "./render/input/attackInput";
import { getCommitSliderValue, initHud, renderHud, showAttackError, showOutcome } from "./ui/hud";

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

const WORLD_MARGIN_PX = 16;
const MAX_WORLD_SCALE = 2;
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

function createRealm(
  registry: Registry,
  colorIndex: number,
  capital: TileCoord,
  name: string,
): RealmBootstrap {
  const color = REALM_COLORS[colorIndex];
  if (color === undefined) throw new Error(`Missing REALM_COLORS entry for index ${colorIndex}`);
  const { realm, ruler } = createRealmWithRuler(registry, color);
  realm.gold = 50;
  realm.population = 10;
  realm.army = 0;
  // 01-08: display name for the HUD attitude list and outcome screen —
  // Realm.name is optional (see Realm.ts), set here rather than threaded
  // through createRealmWithRuler to avoid touching that 01-02 signature.
  realm.name = name;
  return { realm, ruler, capital };
}

function buildGameState(): GameState {
  const registry = new Registry();
  const tiles = buildTiles();

  // Player realm is created first, anchored to REALM_COLORS[0] (blue) — the
  // palette's player slot, per 01-UI-SPEC.md's Game World Palette table.
  const player = createRealm(registry, 0, CAPITALS[0], "Player");
  const ai1 = createRealm(registry, 1, CAPITALS[1], "AI Realm 1");
  const ai2 = createRealm(registry, 2, CAPITALS[2], "AI Realm 2");
  const ai3 = createRealm(registry, 3, CAPITALS[3], "AI Realm 3");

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

// Fits the map into the space below the HUD row and centers it horizontally.
// The HUD is an overlay (pointer-events pass through), so without this the
// top rows of the map — including the player's capital — sit behind it.
function layoutWorld(world: Container, worldWidthPx: number, worldHeightPx: number): void {
  const hud = document.getElementById("hud");
  const hudBottom = hud ? hud.getBoundingClientRect().bottom : 0;
  const top = hudBottom + WORLD_MARGIN_PX;
  const availableWidth = Math.max(1, window.innerWidth - WORLD_MARGIN_PX * 2);
  const availableHeight = Math.max(1, window.innerHeight - top - WORLD_MARGIN_PX);
  const scale = Math.min(
    availableWidth / worldWidthPx,
    availableHeight / worldHeightPx,
    MAX_WORLD_SCALE,
  );
  world.scale.set(scale);
  world.position.set((window.innerWidth - worldWidthPx * scale) / 2, top);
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

  // Both layers live in one world container so the whole map can be scaled
  // and positioned below the HUD as a unit. Hit-testing and the drag line
  // already work in local coordinates (sprite events, container.toLocal), so
  // nothing downstream needs to know about this transform.
  const world = new Container();
  world.addChild(tileLayer.container);
  world.addChild(tokenLayer.container);
  app.stage.addChild(world);

  // Replace the "Loading..." placeholder with the mounted canvas now that
  // the first snapshot (initial ownership sweep above) is live.
  const root = document.querySelector<HTMLDivElement>("#app");
  if (root) {
    root.innerHTML = "";
    root.appendChild(app.canvas);
  }

  initHud();
  // Populate the attitude rows before measuring, so the HUD has its final
  // height when the world is laid out under it.
  renderHud(state);
  const layout = () => layoutWorld(world, GRID_WIDTH * TILE_SIZE_PX, GRID_HEIGHT * TILE_SIZE_PX);
  layout();
  window.addEventListener("resize", layout);

  wireAttackInput(tileLayer, state, intentQueue, TILE_SIZE_PX, {
    getCommitSliderValue,
    showAttackError,
  });

  startRenderLoop(app, state, intentQueue, tileLayer, tokenLayer);

  // HUD render + match-end check, registered as a second app.ticker.add()
  // callback rather than editing render/renderLoop.ts (01-07) directly —
  // Pixi's Ticker runs callbacks in registration order at the same default
  // priority, so this still runs once per rendered frame, right after
  // startRenderLoop()'s tick-advance + tile/token sync above. See
  // 01-08-SUMMARY.md key-decisions for why this file, not renderLoop.ts, was
  // extended.
  let outcomeShown = false;
  app.ticker.add(() => {
    renderHud(state);
    if (!outcomeShown && state.matchResult?.ended) {
      showOutcome(state.matchResult, state);
      outcomeShown = true;
    }
  });
}

bootstrap();
