import { describe, expect, test } from "vitest";
import { MINT_GAIN, minesTick, mintBullion, prospect, prospectBlocker, sellBullion, veinLeft } from "../../src/sim/game/mines";
import { RESOURCES } from "../../src/sim/game/resources";
import { setCountyOwner } from "../../src/sim/game/territory";
import { realmUpkeep } from "../../src/sim/game/economy";
import { Terrain } from "../../src/sim/world/terrain";
import { started } from "./helpers";

describe("coin and mines", () => {
  test("minting pays more than selling but stokes inflation, which costs gold", () => {
    const s = started(5, true);
    const p = s.realms[s.playerId]!;
    p.income = 50;
    p.bullion = 100;
    const g0 = p.gold;
    expect(mintBullion(s, p)).toBeCloseTo(100 * MINT_GAIN);
    expect(p.gold - g0).toBeCloseTo(150);
    expect(p.inflation!).toBeGreaterThan(0);
    const up = realmUpkeep(s, p);
    p.inflation = 0;
    expect(realmUpkeep(s, p)).toBeLessThan(up);
    p.bullion = 100;
    const g1 = p.gold;
    sellBullion(s, p);
    expect(p.gold - g1).toBeCloseTo(100);
    expect(p.inflation).toBe(0);
  });

  test("a mine's vein runs out and the resource is gone", () => {
    const s = started(5, true);
    const iron = RESOURCES.findIndex((r) => r.id === "iron") + 1;
    const p = s.realms[s.playerId]!;
    const c = p.capital;
    s.resources[c] = iron;
    expect(veinLeft(s, c)).toBeGreaterThan(0);
    s.veins![c] = 0.5;
    s.mineMonth = -1;
    minesTick(s);
    expect(s.resources[c]).toBe(0);
  });

  test("prospecting hills costs gold and may strike a vein", () => {
    const s = started(5, true);
    const p = s.realms[s.playerId]!;
    let hill = -1;
    for (let c = 0; c < s.geo.count && hill < 0; c++) {
      if (s.countyOwner[c] || s.resources[c]) continue;
      if (s.world.terrain[s.geo.counties[c]!.seat] !== Terrain.Hills) continue;
      hill = c;
    }
    expect(hill).toBeGreaterThanOrEqual(0);
    setCountyOwner(s, hill, p.id);
    p.gold = 1000;
    expect(prospectBlocker(s, p, hill)).toBeNull();
    expect(prospect(s, p, hill)).toBe(true);
    expect(p.gold).toBeLessThan(1000);
    expect(prospectBlocker(s, p, hill)).not.toBeNull(); // already at work
    s.tick += 100;
    s.mineMonth = -1;
    minesTick(s);
    expect(s.prospects!.length).toBe(0);
  });
});
