import { describe, it, expect } from "vitest";
import { createTickDriver, FIXED_STEP_MS, MAX_STEPS_PER_FRAME } from "../../src/sim/tick";
import { IntentQueue } from "../../src/sim/intents/IntentQueue";
import { AI_TUNING } from "../../src/sim/ai/aiTuning";
import type { GameState, Tile } from "../../src/sim/state/GameState";
import type { Realm } from "../../src/sim/state/components/Realm";
import type { EntityId } from "../../src/sim/state/EntityId";
import type { InfluenceSource } from "../../src/sim/state/components/InfluenceSource";

const REALM_A = "e0" as EntityId; // player
const REALM_B = "e1" as EntityId; // AI, isolated (zero candidate border tiles)

function makeTile(x: number, y: number, owner?: EntityId): Tile {
  return { coord: { x, y }, owner, terrain: "plains", isCity: false };
}

function makeRealm(id: EntityId, gold: number, population: number, army: number): Realm {
  return { id, ownerCharacterId: id, color: 0x000000, gold, population, army };
}

function buildScenario(): { state: GameState; intentQueue: IntentQueue } {
  const tiles = [makeTile(0, 0, REALM_A), makeTile(1, 0), makeTile(4, 4, REALM_B)];
  const influenceSources: InfluenceSource[] = [
    { realmId: REALM_A, tile: { x: 0, y: 0 }, strength: 1.0, radius: 1 },
    { realmId: REALM_B, tile: { x: 4, y: 4 }, strength: 1.0, radius: 1 },
  ];
  const state: GameState = {
    tick: 0,
    tiles,
    width: 5,
    height: 5,
    realms: new Map([
      // 4 troops: enough to settle a plains tile (garrison 2) and land back
      // exactly at the 1-tile levy cap of 2, so economy math stays simple.
      [REALM_A, makeRealm(REALM_A, 0, 0, 4)],
      [REALM_B, makeRealm(REALM_B, 0, 0, 1)],
    ]),
    rulers: new Map(),
    influenceSources,
    attitudes: new Map([[REALM_B, 0]]),
    realmCreationOrder: [REALM_A, REALM_B],
    playerRealmId: REALM_A,
  };
  const intentQueue = new IntentQueue();
  return { state, intentQueue };
}

describe("tick.ts constants", () => {
  it("FIXED_STEP_MS is 200, MAX_STEPS_PER_FRAME is 5", () => {
    expect(FIXED_STEP_MS).toBe(200);
    expect(MAX_STEPS_PER_FRAME).toBe(5);
  });
});

describe("createTickDriver accumulator", () => {
  it("feeding elapsedMS=50 four times in a row (200ms total) advances the tick exactly once", () => {
    const { state, intentQueue } = buildScenario();
    const onFrame = createTickDriver(state, intentQueue);

    onFrame(50);
    expect(state.tick).toBe(0);
    onFrame(50);
    expect(state.tick).toBe(0);
    onFrame(50);
    expect(state.tick).toBe(0);
    onFrame(50);
    expect(state.tick).toBe(1);
  });

  it("feeding elapsedMS=1100 in one call advances at most MAX_STEPS_PER_FRAME(5) times, not 5.5", () => {
    const { state, intentQueue } = buildScenario();
    const onFrame = createTickDriver(state, intentQueue);

    onFrame(1100);

    expect(state.tick).toBe(5); // capped, not 5.5
  });

  it("runs the full ordered pipeline each tick: AI decisions + attitude bookkeeping fold into the same tick, combat capture is reflected in tile.owner, economy applies, match result is stored", () => {
    const { state, intentQueue } = buildScenario();
    intentQueue.push({ kind: "BroadAttack", realmId: REALM_A, targetTile: { x: 1, y: 0 }, commitPct: 100 });
    const onFrame = createTickDriver(state, intentQueue);

    onFrame(FIXED_STEP_MS);

    // Combat + territory: the neutral tile is captured by A within this
    // same tick (no "wait a tick" lag for the capture itself).
    const capturedTile = state.tiles.find((t) => t.coord.x === 1 && t.coord.y === 0)!;
    expect(capturedTile.owner).toBe(REALM_A);

    // Economy: ran with territoryTileCount=1 (only (0,0) was owned by A at
    // the point economySystem reads ownership, per this plan's action-step
    // order: combat -> economy -> territory within a single tick).
    const realmA = state.realms.get(REALM_A)!;
    expect(realmA.gold).toBeCloseTo(0.5, 10);

    // AI bookkeeping: REALM_B was not involved in any attack this tick, so
    // it gets the sustainedPeacePerTurnBonus, not left untouched.
    expect(state.attitudes.get(REALM_B)).toBe(AI_TUNING.attitude.sustainedPeacePerTurnBonus);

    // End condition: stored on state.matchResult, not yet ended (A owns
    // 2/3 tiles = 66.6%, below the 70% dominance threshold; B still alive).
    expect(state.matchResult).toEqual({ ended: false });
  });

  it("grep: tick.ts's accumulator uses elapsedMS exclusively, never deltaTime", () => {
    const { readFileSync } = require("fs") as typeof import("fs");
    const source = readFileSync("src/sim/tick.ts", "utf8");
    expect(source.match(/deltaTime/g)).toBeNull();
  });
});

describe("createTickDriver determinism", () => {
  it("two independent runs of the same seeded scenario produce byte-identical tiles/realms snapshots after the same number of ticks", () => {
    function run(): { tiles: unknown; realms: unknown } {
      const { state, intentQueue } = buildScenario();
      intentQueue.push({ kind: "BroadAttack", realmId: REALM_A, targetTile: { x: 1, y: 0 }, commitPct: 100 });
      const onFrame = createTickDriver(state, intentQueue);
      onFrame(FIXED_STEP_MS);
      onFrame(FIXED_STEP_MS);
      return { tiles: state.tiles, realms: [...state.realms.entries()] };
    }

    const first = run();
    const second = run();

    expect(JSON.stringify(first.tiles)).toBe(JSON.stringify(second.tiles));
    expect(JSON.stringify(first.realms)).toBe(JSON.stringify(second.realms));
  });
});
