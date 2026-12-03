import { describe, expect, it } from "vitest";
import { bandUpkeep, bandsOf, dismissBand, hireBand, hireBlocker, hireCost, mercBands, mercsTick } from "../../src/sim/game/mercs";
import { manpowerOf, ownRegiments, regimentCap } from "../../src/sim/game/actions";
import { upkeepParts } from "../../src/sim/game/economy";
import { raiseArmy } from "../../src/sim/game/armies";
import { step } from "../../src/sim/game/step";
import { started } from "./helpers";

describe("v0.6 R5 free companies", () => {
  it("a crown hires a band: gold up front, no manpower, outside the cap, double upkeep", () => {
    const s = started(41, true);
    const p = s.realms[s.playerId]!;
    p.kind = "kingdom";
    p.gold = 5000;
    const band = mercBands(s)[0]!;
    expect(mercBands(s).length).toBeGreaterThanOrEqual(4);
    const cost = hireCost(band);
    const mp = manpowerOf(s, p);
    const own = ownRegiments(s, p.id).length;
    const regs = hireBand(s, p, band);
    expect(regs.length).toBeGreaterThan(5);
    expect(p.gold).toBe(5000 - cost);
    expect(manpowerOf(s, p)).toBe(mp);
    expect(ownRegiments(s, p.id).length).toBe(own);
    expect(regimentCap(s, p)).toBeGreaterThan(0);
    const part = upkeepParts(s, p).find((x) => x.label.startsWith("Free companies"));
    expect(part!.value).toBeCloseTo(bandUpkeep(band), 3);
    expect(hireBlocker(s, p, band)).toMatch(/Already/);
    // they march with a raised army
    const army = raiseArmy(s, p.id, p.capital, { levyShare: 0, regiments: regs.map((r) => r.id), commander: 0 })!;
    expect(army.size).toBeGreaterThan(900);
    dismissBand(s, band);
    expect(s.regiments.some((r) => r.merc === band.id)).toBe(false);
    expect(army.size).toBe(0);
    expect(band.hiredBy).toBe(0);
  });

  it("an unpaid band walks away; a free band refills", () => {
    const s = started(42, true);
    const p = s.realms[s.playerId]!;
    p.kind = "kingdom";
    p.gold = 5000;
    const band = mercBands(s)[1]!;
    hireBand(s, p, band);
    for (const r of s.regiments) if (r.merc === band.id) r.size *= 0.5; // a bloody battle
    p.gold = -10;
    mercsTick(s);
    expect(bandsOf(s, p.id).length).toBe(0);
    const left = band.men;
    expect(left).toBeLessThan(band.full);
    mercsTick(s);
    expect(band.men).toBeGreaterThan(left);
    step(s);
  });
});
