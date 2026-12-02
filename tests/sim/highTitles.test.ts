import { describe, expect, test } from "vitest";
import { adoptIntoRealm, createHighTitle, highBlocker, highTitlesTick, kingdomOf, kingdomsOf, realmRank, syncHighTitles } from "../../src/sim/game/highTitles";
import { renameTitle } from "../../src/sim/game/titles";
import { started } from "./helpers";
import type { Duchy, GameState } from "../../src/sim/game/types";

/** A duchy over a few casillas, held by `holder` (no geography needed for title rules). */
function fakeDuchy(state: GameState, holder: number, casillas: number[]): Duchy {
  const d: Duchy = { id: state.duchies.length, name: `D${state.duchies.length}`, seat: casillas[0]!, counties: [], titles: [], holder };
  state.duchies.push(d);
  // A county title per duchy carries its casillas.
  const t: Duchy = { id: state.countyTitles.length, name: "C", seat: casillas[0]!, counties: casillas, holder };
  state.countyTitles.push(t);
  d.titles = [t.id];
  d.counties = [...casillas];
  for (const c of casillas) state.countyDuchy[c] = d.id;
  return d;
}

describe("kingdoms and empires (v0.5)", () => {
  test("AI kingdoms start as kings; the player starts as a count", () => {
    const state = started(61, true);
    const kings = state.realms.filter((r) => r?.alive && r.kind === "kingdom");
    expect(kings.length).toBeGreaterThan(0);
    for (const k of kings) expect(realmRank(state, k.id)).toBe(3);
    expect(realmRank(state, state.playerId)).toBe(1);
    // The realm's first title bears its name.
    const p = state.realms[state.playerId]!;
    expect(state.countyTitles[state.countyTitle[p.capital]!]!.name).toBe(`County of ${p.name}`);
  });

  test("two duchies make a kingdom, two kingdoms an empire; ranks follow", () => {
    const state = started(62, true);
    const p = state.realms[state.playerId]!;
    p.gold = 5000;
    expect(highBlocker(state, p, "kingdom")).not.toBeNull();
    fakeDuchy(state, p.id, [10, 11]);
    expect(realmRank(state, p.id)).toBe(2);
    fakeDuchy(state, p.id, [12, 13]);
    expect(highBlocker(state, p, "kingdom")).toBeNull();
    const k1 = createHighTitle(state, p, "kingdom", "Kingdom of Tests")!;
    expect(k1.counties.sort()).toEqual([10, 11, 12, 13]);
    expect(kingdomOf(state, 12)?.id).toBe(k1.id);
    expect(realmRank(state, p.id)).toBe(3);
    expect(p.name).toBe("Tests"); // the realm takes the name of its highest title
    expect(renameTitle(state, p, "kingdom", k1.id, "Kingdom of Sundermark")).toBe(true);
    expect(k1.name).toBe("Kingdom of Sundermark");
    expect(p.name).toBe("Sundermark");
    fakeDuchy(state, p.id, [20]);
    fakeDuchy(state, p.id, [21]);
    createHighTitle(state, p, "kingdom");
    expect(kingdomsOf(state, p.id).length).toBe(2);
    expect(highBlocker(state, p, "empire")).toBeNull();
    const e = createHighTitle(state, p, "empire")!;
    expect(e.counties.length).toBe(6);
    expect(realmRank(state, p.id)).toBe(4);
  });

  test("a kingdom lapses when its duchies are lost; new duchies join the ruler's kingdom", () => {
    const state = started(63, true);
    const p = state.realms[state.playerId]!;
    p.gold = 5000;
    const a = fakeDuchy(state, p.id, [30]);
    const b = fakeDuchy(state, p.id, [31]);
    const k = createHighTitle(state, p, "kingdom")!;
    const c = fakeDuchy(state, p.id, [32]);
    adoptIntoRealm(state, "duchy", c.id, p.id);
    syncHighTitles(state);
    expect(k.titles).toContain(c.id);
    const other = state.realms.find((r) => r?.alive && r.id !== p.id && r.kind === "kingdom")!;
    a.holder = other.id;
    b.holder = other.id;
    highTitlesTick(Object.assign(state, { tick: 3 }));
    expect(k.holder).toBe(0);
    expect(realmRank(state, p.id)).toBe(2);
  });
});
