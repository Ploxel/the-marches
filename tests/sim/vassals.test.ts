import { describe, expect, test } from "vitest";
import { step } from "../../src/sim/game/step";
import { availableLevies } from "../../src/sim/game/armies";
import { grossIncome, vassalTribute } from "../../src/sim/game/economy";
import { createTitle, duchyHeld, duchyOf, titleBlocker, TITLE_COST } from "../../src/sim/game/duchies";
import { atWar, canEnter, casusBelli, declareBlocker, declareWar, endWar, makeVassal, opinion, sideOf } from "../../src/sim/game/diplomacy";
import { absorbBlocker, absorbVassal, grantCounty, offerVassalage, offerVassalageBlocker, revokeCounty, setObligation } from "../../src/sim/game/vassals";
import { blocArea, setCountyOwner, topLiege } from "../../src/sim/game/territory";
import { forceWar, started } from "./helpers";
import { seedRealmPopulation } from "../../src/sim/game/counties";
import type { GameState } from "../../src/sim/game/types";

/** Give the player a couple of extra counties around its capital. */
function grow(state: GameState, extra: number): number[] {
  const p = state.realms[state.playerId]!;
  const got: number[] = [];
  const frontier = [...state.geo.counties[p.capital]!.neighbors];
  while (got.length < extra && frontier.length) {
    const c = frontier.shift()!;
    if (state.countyOwner[c]) continue;
    setCountyOwner(state, c, p.id);
    got.push(c);
    frontier.push(...state.geo.counties[c]!.neighbors);
  }
  return got;
}

/** An independent minor that borders the player (granting it a free county next to it). */
function minorNeighbour(state: GameState): number {
  for (let c = 0; c < state.geo.count; c++) {
    const o = state.countyOwner[c]!;
    if (!o || state.realms[o]!.kind !== "minor" || state.realms[o]!.liege) continue;
    const free = state.geo.counties[c]!.neighbors.find((nb) => !state.countyOwner[nb]);
    if (free === undefined) continue;
    setCountyOwner(state, free, state.playerId);
    return o;
  }
  return 0;
}

describe("duchies", () => {
  test("every county belongs to exactly one duchy of sensible size", () => {
    const state = started(51, true);
    const seen = new Int32Array(state.geo.count);
    for (const d of state.duchies) for (const c of d.counties) seen[c]!++;
    expect([...seen].every((n) => n === 1)).toBe(true);
    // v0.5: duchies group ~6 county titles of ~5 casillas each.
    const sizes = state.duchies.map((d) => d.titles!.length).sort((a, b) => a - b);
    expect(sizes[Math.floor(sizes.length / 2)]!).toBeGreaterThanOrEqual(4);
    expect(sizes[Math.floor(sizes.length / 2)]!).toBeLessThanOrEqual(9);
    const tseen = new Int32Array(state.geo.count);
    for (const t of state.countyTitles) for (const c of t.counties) tseen[c]!++;
    expect([...tseen].every((n) => n === 1)).toBe(true);
    const tsizes = state.countyTitles.map((t) => t.counties.length).sort((a, b) => a - b);
    expect(tsizes[Math.floor(tsizes.length / 2)]!).toBeGreaterThanOrEqual(3);
    expect(tsizes[Math.floor(tsizes.length / 2)]!).toBeLessThanOrEqual(7);
    expect(tsizes[tsizes.length - 1]!).toBeLessThanOrEqual(13);
    expect(state.duchies[0]!.name).toMatch(/^Duchy of /);
  });

  test("holding half a duchy lets you create its title, which raises tax there", () => {
    const state = started(51, true);
    const p = state.realms[state.playerId]!;
    const d = duchyOf(state, p.capital);
    expect(titleBlocker(state, p, d)).not.toBeNull();
    for (const c of d.counties) if (!state.countyOwner[c]) setCountyOwner(state, c, p.id);
    p.gold = 1000;
    expect(duchyHeld(state, d, p.id) * 2).toBeGreaterThanOrEqual(d.counties.length);
    const before = grossIncome(state, p);
    expect(createTitle(state, p, d)).toBe(true);
    expect(p.gold).toBe(1000 - TITLE_COST);
    expect(d.holder).toBe(p.id);
    expect(grossIncome(state, p)).toBeGreaterThan(before);
  });
});

describe("vassals", () => {
  test("a weak minor swears fealty; it pays tribute, gives levies and shares access", () => {
    const state = started(51, true);
    const p = state.realms[state.playerId]!;
    const m = state.realms[minorNeighbour(state)]!;
    seedRealmPopulation(state, p.id, p.population * 20); // overwhelming might
    for (const c of state.counties) c.levies = 0;
    const theirCounty = state.countyOwner.findIndex((o) => o === m.id);
    state.counties[theirCounty]!.levies = 1000;
    expect(canEnter(state, p.id, theirCounty)).toBe(false);
    expect(offerVassalageBlocker(state, p, m)).toBeNull();
    expect(offerVassalage(state, p, m)).toBe(true);
    expect(m.liege).toBe(p.id);
    expect(topLiege(state, m.id)).toBe(p.id);
    expect(canEnter(state, p.id, theirCounty)).toBe(true);
    expect(vassalTribute(state, p)).toBeGreaterThan(0);
    expect(availableLevies(state, p.id)).toBeCloseTo(300, 0); // normal obligation: 30 %
    expect(blocArea(state, p.id)).toBeGreaterThan(p.area);
    // A vassal can't be attacked on its own: its liege is the target.
    const k = state.realms.find((r) => r?.kind === "kingdom")!;
    expect(declareBlocker(state, k.id, m.id)).toMatch(/vassal of/);
  });

  test("vassals fight on their liege's side", () => {
    const state = started(51, true);
    const p = state.realms[state.playerId]!;
    const m = state.realms[minorNeighbour(state)]!;
    makeVassal(state, m, p.id);
    const k = state.realms.find((r) => r?.kind === "kingdom")!;
    const war = forceWar(state, k.id, p.id);
    expect(sideOf(war, m.id)).toBe(1);
    expect(atWar(state, k.id, m.id)).toBe(true);
  });

  test("winning a subjugation makes the minor a vassal instead of annexing it", () => {
    const state = started(51, true);
    const p = state.realms[state.playerId]!;
    const m = state.realms[minorNeighbour(state)]!;
    const counties = m.counties;
    const war = declareWar(state, p.id, m.id, casusBelli(state, p.id, m.id).find((c) => c.kind === "subjugate") ?? { kind: "subjugate" });
    expect(war).not.toBeNull();
    endWar(state, war!, 0);
    expect(m.alive).toBe(true);
    expect(m.liege).toBe(p.id);
    expect(m.counties).toBe(counties);
  });

  test("granting a county creates a vassal; revoking it is tyranny", () => {
    const state = started(51, true);
    const p = state.realms[state.playerId]!;
    const [c1, c2] = grow(state, 3);
    const knights = state.characters.filter((c) => c.realm === p.id && c.role === "knight");
    const lord = grantCounty(state, p, c1!, knights[0]!.id)!;
    expect(lord).not.toBeNull();
    expect(lord.liege).toBe(p.id);
    expect(state.countyOwner[c1!]).toBe(lord.id);
    expect(knights[0]!.realm).toBe(lord.id);
    const lord2 = grantCounty(state, p, c2!, knights[1]!.id)!;
    const before = opinion(state, lord2.id, p.id);
    expect(revokeCounty(state, p, c1!)).toBe(true);
    expect(state.countyOwner[c1!]).toBe(p.id);
    expect(opinion(state, lord2.id, p.id)).toBeLessThan(before - 30);
    expect(opinionLabels(state, lord2.id, p.id)).toContain("Tyranny");
  });

  test("heavy obligations and tyranny drive a vassal to revolt; losing the revolt ends it", () => {
    const state = started(51, true);
    const p = state.realms[state.playerId]!;
    const m = state.realms[minorNeighbour(state)]!;
    makeVassal(state, m, p.id);
    setObligation(state, p, m, 2);
    m.tyranny = 80;
    for (let t = 0; t < 400 && !state.wars.some((w) => w.cb.kind === "independence"); t++) step(state);
    const war = state.wars.find((w) => w.cb.kind === "independence")!;
    expect(war).toBeDefined();
    expect(war.attacker).toBe(m.id);
    expect(atWar(state, p.id, m.id)).toBe(true);
    endWar(state, war, 1);
    expect(m.alive).toBe(false);
  });

  test("a loyal vassal of ten years can be absorbed", () => {
    const state = started(51, true);
    const p = state.realms[state.playerId]!;
    const m = state.realms[minorNeighbour(state)]!;
    makeVassal(state, m, p.id);
    setObligation(state, p, m, 0);
    p.gold = 5000;
    expect(absorbBlocker(state, p, m)).toMatch(/serve/);
    m.vassalSince = state.tick - 3651;
    expect(absorbBlocker(state, p, m)).toBeNull();
    const before = p.counties;
    expect(absorbVassal(state, p, m)).toBe(true);
    expect(p.counties).toBeGreaterThan(before);
    expect(m.alive).toBe(false);
  });
});

function opinionLabels(state: GameState, of: number, toward: number): string[] {
  return opinionFactorsLabels(state, of, toward);
}
import { opinionFactors } from "../../src/sim/game/diplomacy";
const opinionFactorsLabels = (state: GameState, of: number, toward: number) => opinionFactors(state, of, toward).map((f) => f.label);
