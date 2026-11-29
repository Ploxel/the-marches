import { describe, expect, it } from "vitest";
import { decideAiIntents, updateAttitude } from "../../src/sim/ai/realmDriver";
import { AI_TUNING } from "../../src/sim/ai/aiTuning";
import type { GameState, Tile } from "../../src/sim/state/GameState";
import type { Realm } from "../../src/sim/state/components/Realm";
import type { EntityId } from "../../src/sim/state/EntityId";

const REALM_AI = "e0" as EntityId;
const REALM_ENEMY = "e1" as EntityId;

function makeRealm(id: EntityId, army: number): Realm {
  return { id, ownerCharacterId: id, color: 0x000000, gold: 0, population: 0, army };
}

function makeTile(x: number, y: number, owner?: EntityId, isCity = false): Tile {
  return { coord: { x, y }, owner, terrain: "plains", isCity };
}

function makeState(
  tiles: Tile[],
  realms: Map<EntityId, Realm>,
  attitudes: Map<EntityId, number> = new Map(),
): GameState {
  return {
    tick: 0,
    tiles,
    width: 5,
    height: 5,
    realms,
    rulers: new Map(),
    influenceSources: [],
    attitudes,
    realmCreationOrder: [REALM_AI, REALM_ENEMY],
  };
}

describe("decideAiIntents", () => {
  it("emits a BroadAttack when high military advantage + high expansionism (city tile) clears the threshold", () => {
    const aiRealm = makeRealm(REALM_AI, 100);
    const enemyRealm = makeRealm(REALM_ENEMY, 10);
    const tiles = [
      makeTile(0, 0, REALM_AI),
      makeTile(1, 0, REALM_ENEMY, true), // city tile, adjacent to REALM_AI
    ];
    const state = makeState(
      tiles,
      new Map([
        [REALM_AI, aiRealm],
        [REALM_ENEMY, enemyRealm],
      ]),
    );

    const intents = decideAiIntents(aiRealm, state);

    expect(intents).toEqual([
      { kind: "BroadAttack", realmId: REALM_AI, targetTile: { x: 1, y: 0 }, commitPct: 40 },
    ]);
  });

  it("emits no Intent when every term scores near 0 (low advantage, low value, no hostility)", () => {
    const aiRealm = makeRealm(REALM_AI, 1);
    const enemyRealm = makeRealm(REALM_ENEMY, 100);
    const tiles = [
      makeTile(0, 0, REALM_AI),
      makeTile(1, 0, REALM_ENEMY, false), // non-city tile, adjacent
    ];
    const state = makeState(
      tiles,
      new Map([
        [REALM_AI, aiRealm],
        [REALM_ENEMY, enemyRealm],
      ]),
    );

    const intents = decideAiIntents(aiRealm, state);

    expect(intents).toEqual([]);
  });

  it("returns an empty array, never throws, when there are zero candidate border tiles", () => {
    const aiRealm = makeRealm(REALM_AI, 50);
    const tiles = [makeTile(0, 0, REALM_AI)]; // fully boxed in, no other tiles exist
    const state = makeState(tiles, new Map([[REALM_AI, aiRealm]]));

    expect(() => decideAiIntents(aiRealm, state)).not.toThrow();
    expect(decideAiIntents(aiRealm, state)).toEqual([]);
  });

  it("expands into unclaimed land once it has a few troops", () => {
    const aiRealm = makeRealm(REALM_AI, 10);
    const tiles = [makeTile(0, 0, REALM_AI), makeTile(1, 0)]; // neutral plains, adjacent
    const state = makeState(tiles, new Map([[REALM_AI, aiRealm]]));

    expect(decideAiIntents(aiRealm, state)).toEqual([
      { kind: "BroadAttack", realmId: REALM_AI, targetTile: { x: 1, y: 0 }, commitPct: 40 },
    ]);
  });

  it("does not expand with almost no army", () => {
    const aiRealm = makeRealm(REALM_AI, 1);
    const tiles = [makeTile(0, 0, REALM_AI), makeTile(1, 0)];
    const state = makeState(tiles, new Map([[REALM_AI, aiRealm]]));

    expect(decideAiIntents(aiRealm, state)).toEqual([]);
  });

  it("returns only the single best target, preferring a neutral city over plain land", () => {
    const aiRealm = makeRealm(REALM_AI, 10);
    const tiles = [
      makeTile(1, 1, REALM_AI),
      makeTile(0, 1), // neutral plains
      makeTile(2, 1, undefined, true), // neutral city
    ];
    const state = makeState(tiles, new Map([[REALM_AI, aiRealm]]));

    expect(decideAiIntents(aiRealm, state)).toEqual([
      { kind: "BroadAttack", realmId: REALM_AI, targetTile: { x: 2, y: 1 }, commitPct: 40 },
    ]);
  });

  it("retaliates against a player who attacked it, but leaves a peaceful player alone at the same odds", () => {
    const PLAYER = REALM_ENEMY;
    const aiRealm = makeRealm(REALM_AI, 20);
    const player = makeRealm(PLAYER, 10); // advantage 20/30 = 0.67
    const tiles = [makeTile(0, 0, REALM_AI), makeTile(1, 0, PLAYER)];
    const realms = new Map([
      [REALM_AI, aiRealm],
      [PLAYER, player],
    ]);

    const hostile = makeState(tiles, realms, new Map([[REALM_AI, AI_TUNING.attitude.attackResetsToHostile]]));
    hostile.playerRealmId = PLAYER;
    expect(decideAiIntents(aiRealm, hostile)).toEqual([
      { kind: "BroadAttack", realmId: REALM_AI, targetTile: { x: 1, y: 0 }, commitPct: 40 },
    ]);

    const peaceful = makeState(tiles, realms, new Map([[REALM_AI, 100]]));
    peaceful.playerRealmId = PLAYER;
    expect(decideAiIntents(aiRealm, peaceful)).toEqual([]);
  });

  it("only ever emits BroadAttack-kind Intents (no DirectedOffensive from AI this phase)", () => {
    const aiRealm = makeRealm(REALM_AI, 100);
    const enemyRealm = makeRealm(REALM_ENEMY, 10);
    const tiles = [makeTile(0, 0, REALM_AI), makeTile(1, 0, REALM_ENEMY, true)];
    const state = makeState(
      tiles,
      new Map([
        [REALM_AI, aiRealm],
        [REALM_ENEMY, enemyRealm],
      ]),
    );

    const intents = decideAiIntents(aiRealm, state);

    expect(intents.length).toBeGreaterThan(0);
    for (const intent of intents) {
      expect(intent.kind).toBe("BroadAttack");
    }
  });
});

describe("updateAttitude", () => {
  it('returns attackResetsToHostile on "attacked", regardless of the current value', () => {
    expect(updateAttitude(0, "attacked")).toBe(AI_TUNING.attitude.attackResetsToHostile);
    expect(updateAttitude(300, "attacked")).toBe(AI_TUNING.attitude.attackResetsToHostile);
  });

  it('returns current + sustainedPeacePerTurnBonus on "turnPassedPeaceful"', () => {
    expect(updateAttitude(0, "turnPassedPeaceful")).toBe(AI_TUNING.attitude.sustainedPeacePerTurnBonus);
  });

  it("caps accrual at attitudeMax, never exceeding it", () => {
    expect(updateAttitude(AI_TUNING.attitudeMax - 0.01, "turnPassedPeaceful")).toBe(AI_TUNING.attitudeMax);
  });

  it("recovers from the hostile floor normally, one bonus step per tick, no special-case re-floor", () => {
    expect(updateAttitude(-500, "turnPassedPeaceful")).toBeCloseTo(
      -500 + AI_TUNING.attitude.sustainedPeacePerTurnBonus,
      10,
    );
  });
});
