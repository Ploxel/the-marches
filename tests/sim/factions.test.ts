import { describe, expect, it } from "vitest";
import { answerChoice, choicesOf, choicesTick } from "../../src/sim/game/choices";
import { endWar, makeVassal, warBetween } from "../../src/sim/game/diplomacy";
import { factionOf, factionPower, factionsOf, factionsTick } from "../../src/sim/game/factions";
import { seedRealmPopulation } from "../../src/sim/game/counties";
import type { GameState, Realm } from "../../src/sim/game/types";
import { started } from "./helpers";

/** The player with `n` minor vassals, all bitter. */
function court(seed: number, n: number, op = -40): { s: GameState; p: Realm; vs: Realm[] } {
  const s = started(seed, true);
  const p = s.realms[s.playerId]!;
  const vs = s.realms.filter((r) => r && r.alive && r.kind === "minor" && !r.liege && r.counties > 0).slice(0, n) as Realm[];
  for (const v of vs) {
    makeVassal(s, v, p.id);
    v.liegeOpinion = op;
  }
  return { s, p, vs };
}

function monthsOfFactions(s: GameState, months: number, keep: () => void): void {
  for (let m = 0; m < months; m++) {
    keep();
    factionsTick(s);
    s.tick += 30;
  }
}

describe("v0.6 factions", () => {
  it("bitter vassals band together; content ones stay out", () => {
    const { s, p, vs } = court(21, 4);
    vs[3]!.liegeOpinion = 30;
    monthsOfFactions(s, 12, () => vs[3]!.liegeOpinion = 30);
    const fs = factionsOf(s, p.id);
    expect(fs.length).toBeGreaterThan(0);
    expect(fs[0]!.kind).toBe("independence"); // −40: independence
    expect(factionOf(s, vs[3]!.id)).toBeUndefined();
    expect(vs.slice(0, 3).every((v) => factionOf(s, v.id))).toBe(true);
  });

  it("a strong faction sends the player an ultimatum; refusing is civil war", () => {
    const { s, p, vs } = court(22, 3);
    for (const v of vs) seedRealmPopulation(s, v.id, p.population * 2); // together far stronger than the crown
    monthsOfFactions(s, 12, () => undefined);
    const f = factionsOf(s, p.id)[0]!;
    expect(factionPower(s, f)).toBeGreaterThan(0.8);
    expect(f.ultimatum).toBeDefined();
    const ch = choicesOf(s, p.id)[0]!;
    expect(ch.event).toBe("factionDemand");
    expect(answerChoice(s, ch.id, 2)).toBe(true);
    const war = warBetween(s, vs[0]!.id, p.id)!;
    expect(war.cb.kind).toBe("independence");
    expect(war.attackers.length).toBe(f.members.length);
    // The crown wins: the leader forfeits its land, the rest serve on heavy terms.
    const leader = s.realms[war.attacker]!;
    endWar(s, war, 1);
    expect(leader.alive).toBe(false);
    for (const v of vs) if (v.alive) expect(v.obligation).toBe(2);
    expect(p.crushedTick).toBe(s.tick);
  });

  it("granting independence frees every member; the deadline refuses for the player", () => {
    const { s, p, vs } = court(23, 3);
    for (const v of vs) seedRealmPopulation(s, v.id, p.population * 2);
    monthsOfFactions(s, 12, () => undefined);
    const ch = choicesOf(s, p.id)[0]!;
    const members = factionsOf(s, p.id)[0]!.members;
    expect(answerChoice(s, ch.id, 0)).toBe(true);
    for (const m of members) expect(s.realms[m]!.liege).toBe(0);

    const b = court(24, 3);
    for (const v of b.vs) seedRealmPopulation(b.s, v.id, b.p.population * 2);
    monthsOfFactions(b.s, 12, () => undefined);
    expect(choicesOf(b.s, b.p.id).length).toBe(1);
    b.s.tick += 61;
    choicesTick(b.s);
    expect(choicesOf(b.s, b.p.id).length).toBe(0);
    expect(warBetween(b.s, b.vs[0]!.id, b.p.id) ?? warBetween(b.s, b.vs[1]!.id, b.p.id)).toBeDefined();
  });

  it("vassals only a little sour ask for lighter obligations", () => {
    const { s, p } = court(25, 3, -10);
    monthsOfFactions(s, 12, () => undefined);
    expect(factionsOf(s, p.id)[0]?.kind).toBe("liberty");
  });
});
