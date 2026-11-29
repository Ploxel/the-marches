import { describe, it, expect } from "vitest";
import { applyExecution } from "../../src/sim/systems/combatSystem";
import type { GameState, Tile } from "../../src/sim/state/GameState";
import type { Realm } from "../../src/sim/state/components/Realm";
import type { EntityId } from "../../src/sim/state/EntityId";
import type { InfluenceSource } from "../../src/sim/state/components/InfluenceSource";

const REALM_A = "e0" as EntityId; // attacker, player
const REALM_B = "e1" as EntityId; // defender, AI

function makeTile(x: number, y: number, owner?: EntityId): Tile {
  return { coord: { x, y }, owner, terrain: "plains", isCity: false };
}

function makeRealm(id: EntityId, army: number): Realm {
  return { id, ownerCharacterId: id, color: 0x000000, gold: 0, population: 0, army };
}

function makeState(
  tiles: Tile[],
  realms: Map<EntityId, Realm>,
  influenceSources: InfluenceSource[] = [],
  attitudes: Map<EntityId, number> = new Map(),
): GameState {
  return {
    tick: 0,
    tiles,
    width: 5,
    height: 5,
    realms,
    rulers: new Map(),
    influenceSources,
    attitudes,
    realmCreationOrder: [REALM_A, REALM_B],
  };
}

describe("combatSystem.applyExecution", () => {
  it("ResolveBroadAttack, attacker wins: adds a new InfluenceSource, removes the old owner's, applies losses", () => {
    const targetCoord = { x: 1, y: 0 };
    const tiles = [makeTile(0, 0, REALM_A), makeTile(targetCoord.x, targetCoord.y, REALM_B)];
    const attacker = makeRealm(REALM_A, 10); // attackerTroops = round(10*100/100)=10
    const defender = makeRealm(REALM_B, 2); // defenderTroops = 2
    const oldSource: InfluenceSource = { realmId: REALM_B, tile: targetCoord, strength: 1.0, radius: 1 };
    const state = makeState(
      tiles,
      new Map([
        [REALM_A, attacker],
        [REALM_B, defender],
      ]),
      [oldSource],
      new Map([[REALM_B, 0]]), // REALM_B is the AI realm
    );

    const followUps = applyExecution(state, {
      kind: "ResolveBroadAttack",
      realmId: REALM_A,
      targetTile: targetCoord,
      commitPct: 100,
      border: [tiles[0]],
    });

    // attackPower = 10*1*1.0=10, defensePower=2*1.0=2 -> attacker wins
    // attackerLosses = round(2*0.3)=1 (round-half-to-even -> Math.round(0.6)=1)
    // defenderLosses = defenderTroops = 2 (full wipe on win)
    expect(attacker.army).toBe(9);
    expect(defender.army).toBe(0);

    const sourcesAtTile = state.influenceSources.filter(
      (s) => s.tile.x === targetCoord.x && s.tile.y === targetCoord.y,
    );
    expect(sourcesAtTile).toEqual([
      { realmId: REALM_A, tile: targetCoord, strength: 1.0, radius: 1 },
    ]);
    expect(followUps).toEqual([{ kind: "SetAttitudeContact", realmId: REALM_B, event: "attacked" }]);
  });

  it("ResolveDirectedOffensive: identical to BroadAttack but sharedBorderLength is fixed at 1", () => {
    const targetCoord = { x: 1, y: 0 };
    const tiles = [makeTile(0, 0, REALM_A), makeTile(targetCoord.x, targetCoord.y)]; // neutral target
    const attacker = makeRealm(REALM_A, 10);
    const state = makeState(tiles, new Map([[REALM_A, attacker]]));

    const followUps = applyExecution(state, {
      kind: "ResolveDirectedOffensive",
      realmId: REALM_A,
      fromTile: { x: 0, y: 0 },
      targetTile: targetCoord,
      commitPct: 100,
    });

    // neutral tile: defenderTroops=0, attacker always wins, defenderLosses=0
    expect(attacker.army).toBe(10); // attackerLosses = round(0*1.0*0.3)=0
    const sourcesAtTile = state.influenceSources.filter(
      (s) => s.tile.x === targetCoord.x && s.tile.y === targetCoord.y,
    );
    expect(sourcesAtTile).toEqual([
      { realmId: REALM_A, tile: targetCoord, strength: 1.0, radius: 1 },
    ]);
    expect(followUps).toEqual([]); // no AI realm involved (no owner, no attitudes entry)
  });

  it("ResolveAttitudeContact: writes updateAttitude()'s result into state.attitudes", () => {
    const state = makeState([], new Map(), [], new Map([[REALM_B, 0]]));

    const followUps = applyExecution(state, {
      kind: "ResolveAttitudeContact",
      realmId: REALM_B,
      event: "attacked",
    });

    expect(state.attitudes.get(REALM_B)).toBe(-500); // AI_TUNING.attitude.attackResetsToHostile
    expect(followUps).toEqual([]);
  });

  it("never writes tile.owner directly (grep-enforced invariant, Pitfall 2)", () => {
    const { readFileSync } = require("fs") as typeof import("fs");
    const source = readFileSync("src/sim/systems/combatSystem.ts", "utf8");
    const matches = source.match(/\.owner\s*=/g) ?? [];
    expect(matches).toEqual([]);
  });
});
