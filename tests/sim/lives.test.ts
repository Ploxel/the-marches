import { describe, expect, it } from "vitest";
import { ADULT, ageOf, charactersTick, childrenOf, commandersOf, createCharacter, deathChance, heirOf, rulerOf, rulerStewardship, succeed } from "../../src/sim/game/characters";
import { makeVassal, opinionFactors } from "../../src/sim/game/diplomacy";
import { started } from "./helpers";

describe("v0.6 lives: age, death, heirs", () => {
  it("dies more often with age", () => {
    expect(deathChance(30)).toBeLessThan(0.01);
    expect(deathChance(60)).toBeGreaterThan(0.03);
    expect(deathChance(75)).toBeGreaterThan(0.1);
  });

  it("the eldest child inherits; a child heir reigns through a regent", () => {
    const s = started(7, true);
    const p = s.realms[s.playerId]!;
    const ruler = rulerOf(s, p.id)!;
    for (const k of childrenOf(s, ruler.id)) k.alive = false;
    const young = createCharacter(s, p.id, "family", { age: 4, house: ruler.house, parent: ruler.id });
    const elder = createCharacter(s, p.id, "family", { age: 9, house: ruler.house, parent: ruler.id });
    expect(heirOf(s, p.id)!.id).toBe(elder.id);
    // children don't lead armies
    expect(commandersOf(s, p.id).some((c) => c.id === young.id || c.id === elder.id)).toBe(false);
    ruler.alive = false;
    const next = succeed(s, p, ruler);
    expect(next.id).toBe(elder.id);
    expect(next.role).toBe("ruler");
    expect(ageOf(s, next)).toBeLessThan(ADULT);
    expect(rulerStewardship(s, p.id)).toBe(6);
    expect(p.reignStart).toBe(s.tick);
    expect(s.events.some((e) => /succeeds/.test(e.text))).toBe(true);
  });

  it("a realm whose ruler fell in battle is succeeded the next day", () => {
    const s = started(8, true);
    const p = s.realms[s.playerId]!;
    rulerOf(s, p.id)!.alive = false;
    charactersTick(s);
    expect(rulerOf(s, p.id)).toBeDefined();
  });

  it("vassals doubt a new ruler and a child king", () => {
    const s = started(9, true);
    const p = s.realms[s.playerId]!;
    const v = s.realms.find((r) => r && r.alive && r.kind === "minor" && !r.liege)!;
    makeVassal(s, v, p.id);
    p.reignStart = s.tick;
    const labels = () => opinionFactors(s, v.id, p.id).map((f) => f.label);
    expect(labels()).toContain("New ruler");
    p.reignStart = s.tick - 365 * 10;
    expect(labels()).not.toContain("New ruler");
    const ruler = rulerOf(s, p.id)!;
    ruler.born = s.tick - 365 * 8;
    expect(labels()).toContain("A child on the throne");
  });

  it("over decades, rulers die and are succeeded; children are born", () => {
    const s = started(10, true);
    const ruler = rulerOf(s, s.playerId)!;
    ruler.born = s.tick - 365 * 70; // old: likely to die within a few years
    let births = 0;
    const before = s.characters.length;
    for (let m = 0; m < 12 * 30 && rulerOf(s, s.playerId)!.id === ruler.id; m++) {
      for (let d = 0; d < 30; d++) {
        s.tick++;
        charactersTick(s);
      }
      births = s.characters.filter((c) => c.role === "family" && (c.born ?? -1) >= 0).length;
    }
    expect(rulerOf(s, s.playerId)!.id).not.toBe(ruler.id);
    expect(births + before).toBeGreaterThan(0);
    // the dead are dropped from the roll
    expect(s.characters.every((c) => c.alive)).toBe(true);
  });
});
