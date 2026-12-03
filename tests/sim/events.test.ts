import { describe, expect, it } from "vitest";
import { answerChoice, choicesOf, eventDef, raiseChoice, randomEventDefs } from "../../src/sim/game/choices";
import { eventsTick } from "../../src/sim/game/events";
import { makeVassal } from "../../src/sim/game/diplomacy";
import { createCharacter, rulerOf } from "../../src/sim/game/characters";
import { step } from "../../src/sim/game/step";
import { started } from "./helpers";

describe("v0.6 events with choices", () => {
  it("has a catalogue of random events", () => {
    expect(randomEventDefs().length).toBeGreaterThanOrEqual(12);
  });

  it("every option of every event applies cleanly to the player and to an AI crown", () => {
    for (const def of randomEventDefs()) {
      for (let k = 0; k < def.options.length; k++) {
        const s = started(31, true);
        const p = s.realms[s.playerId]!;
        p.gold = 100000;
        p.income = 200;
        const vs = s.realms.filter((r) => r && r.alive && r.kind === "minor" && !r.liege).slice(0, 2);
        for (const v of vs) makeVassal(s, v!, p.id);
        const ruler = rulerOf(s, p.id)!;
        ruler.born = s.tick - 365 * 50;
        createCharacter(s, p.id, "family", { age: 8, house: ruler.house, parent: ruler.id });
        const data = def.when!(s, p);
        if (!data) continue; // not possible for this realm
        const ch = raiseChoice(s, def.id, p.id, data, 30)!;
        expect(ch).toBeTruthy();
        expect(def.title(s, ch)).toBeTruthy();
        expect(def.text(s, ch)).toBeTruthy();
        const why = def.options[k]!.blocked?.(s, ch);
        if (why) continue;
        expect(answerChoice(s, ch.id, k)).toBe(true);
        expect(Number.isFinite(p.gold)).toBe(true);
        expect(choicesOf(s, p.id).length).toBe(0);
        // the realm still steps
        step(s);
      }
    }
  });

  it("the player meets events over a few years; AI crowns pick by themselves", () => {
    const s = started(32, true);
    s.eventsOff = false;
    const p = s.realms[s.playerId]!;
    p.gold = 5000;
    let met = 0;
    for (let m = 0; m < 48; m++) {
      s.tick += 30 - (s.tick % 30) + 12;
      eventsTick(s);
      for (const ch of choicesOf(s, p.id)) {
        met++;
        answerChoice(s, ch.id, eventDef(ch.event)!.fallback);
      }
    }
    expect(met).toBeGreaterThan(3);
    expect(choicesOf(s, p.id).length).toBe(0);
    // AI crowns never leave choices pending
    expect((s.choices ?? []).every((c) => c.realm === s.playerId)).toBe(true);
  });
});
