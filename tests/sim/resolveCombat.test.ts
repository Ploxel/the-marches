import { describe, it, expect } from "vitest";
import { resolveCombat, TERRAIN_MODIFIERS } from "../../src/sim/combat/resolveCombat";

describe("resolveCombat", () => {
  it("Case A: plains, attacker wins", () => {
    const outcome = resolveCombat({
      attackerTroops: 10,
      defenderTroops: 5,
      sharedBorderLength: 2,
      terrain: "plains",
    });
    expect(outcome.attackerWins).toBe(true);
    expect(outcome.attackerLosses).toBe(2);
    expect(outcome.defenderLosses).toBe(5);
  });

  it("Case B: forest, defender wins", () => {
    const outcome = resolveCombat({
      attackerTroops: 5,
      defenderTroops: 10,
      sharedBorderLength: 1,
      terrain: "forest",
    });
    expect(outcome.attackerWins).toBe(false);
    expect(outcome.attackerLosses).toBe(3);
    expect(outcome.defenderLosses).toBe(1);
  });

  it("Case C: hills, exact tie favors defender (strict > comparison)", () => {
    const hillsMod = TERRAIN_MODIFIERS.hills;
    const attackerTroops = 10;
    const sharedBorderLength = 1;
    const attackPower = attackerTroops * sharedBorderLength * hillsMod.attackSpeed; // 7.5
    const defenderTroops = attackPower / hillsMod.defenseBonus; // chosen so defensePower === attackPower exactly
    const outcome = resolveCombat({
      attackerTroops,
      defenderTroops,
      sharedBorderLength,
      terrain: "hills",
    });
    expect(outcome.attackerWins).toBe(false);
  });

  it("Case D: defenderTroops=0, neutral tile, attacker always wins with zero defender losses", () => {
    const outcome = resolveCombat({
      attackerTroops: 7,
      defenderTroops: 0,
      sharedBorderLength: 1,
      terrain: "plains",
    });
    expect(outcome.attackerWins).toBe(true);
    expect(outcome.defenderLosses).toBe(0);
  });
});
