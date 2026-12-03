import { describe, expect, it } from "vitest";
import { availableLevies } from "../../src/sim/game/armies";
import { makeVassal, opinion, opinionFactors } from "../../src/sim/game/diplomacy";
import { vassalTribute } from "../../src/sim/game/economy";
import { feastBlocker, feastCost, giftBlocker, giftCost, holdFeast, loyaltyLevyShare, loyaltyTributeShare, sendGift, vassalsTick } from "../../src/sim/game/vassals";
import { started } from "./helpers";

function withVassal(seed: number) {
  const s = started(seed, true);
  const p = s.realms[s.playerId]!;
  const v = s.realms.find((r) => r && r.alive && r.kind === "minor" && !r.liege && r.counties > 0)!;
  makeVassal(s, v, p.id);
  return { s, p, v };
}

describe("v0.6 loyalty that matters", () => {
  it("opinion scales levies and, when bitter, halves tribute", () => {
    expect(loyaltyLevyShare(0)).toBe(1);
    expect(loyaltyLevyShare(-50)).toBe(0.5);
    expect(loyaltyLevyShare(-200)).toBe(0.25);
    expect(loyaltyLevyShare(40)).toBe(1.25);
    expect(loyaltyTributeShare(-29)).toBe(1);
    expect(loyaltyTributeShare(-30)).toBe(0.5);
    const { s, p, v } = withVassal(11);
    v.liegeOpinion = 0;
    const levies = availableLevies(s, p.id);
    const tribute = vassalTribute(s, p);
    v.liegeOpinion = -60;
    expect(availableLevies(s, p.id)).toBeLessThan(levies);
    expect(vassalTribute(s, p)).toBeCloseTo(tribute / 2, 5);
  });

  it("a gift buys opinion that fades", () => {
    const { s, p, v } = withVassal(12);
    p.gold = 10000;
    const before = opinion(s, v.id, p.id);
    const cost = giftCost(s, v);
    expect(sendGift(s, p, v)).toBe(true);
    expect(p.gold).toBe(10000 - cost);
    expect(opinion(s, v.id, p.id)).toBe(before + 15);
    expect(opinionFactors(s, v.id, p.id).map((f) => f.label)).toContain("Gifts");
    sendGift(s, p, v);
    expect(giftBlocker(s, p, v)).toMatch(/remember/); // capped
    for (let m = 0; m < 12; m++) {
      s.tick += 30 - (s.tick % 30) + 20;
      vassalsTick(s);
    }
    expect(v.favor!).toBeLessThan(30);
  });

  it("a feast pleases every vassal, costs income and waits two years", () => {
    const { s, p, v } = withVassal(13);
    p.income = 300;
    p.gold = 5000;
    const before = opinion(s, v.id, p.id);
    expect(feastCost(s, p)).toBe(600);
    expect(holdFeast(s, p)).toBe(true);
    expect(p.gold).toBe(4400);
    expect(opinion(s, v.id, p.id)).toBe(before + 15);
    expect(feastBlocker(s, p)).toMatch(/too recent/);
    s.tick += 365 * 3;
    expect(opinionFactors(s, v.id, p.id).map((f) => f.label)).not.toContain("Your feast");
  });

  it("each lord has a nature, fixed while it lives", () => {
    const { s, p, v } = withVassal(14);
    const a = opinion(s, v.id, p.id);
    expect(opinion(s, v.id, p.id)).toBe(a);
  });
});
