import { describe, expect, test } from "vitest";
import { step } from "../../src/sim/game/step";
import { findPath } from "../../src/sim/game/armies";
import { countyTax } from "../../src/sim/game/economy";
import { borderingRealms, setCountyOwner } from "../../src/sim/game/territory";
import {
  atWar,
  canEnter,
  casusBelli,
  declareBlocker,
  declareWar,
  makePeace,
  opinionFactors,
  proposePact,
  warscore,
  warscoreParts,
} from "../../src/sim/game/diplomacy";
import { started } from "./helpers";
import type { GameState } from "../../src/sim/game/types";

/** Make the player border a realm (grant an unclaimed county next to it) and return that realm. */
function neighbour(state: GameState, kind: "minor" | "kingdom" = "minor"): number {
  for (let c = 0; c < state.geo.count; c++) {
    const o = state.countyOwner[c]!;
    if (!o || o === state.playerId || state.realms[o]!.kind !== kind) continue;
    const free = state.geo.counties[c]!.neighbors.find((nb) => !state.countyOwner[nb]);
    if (free === undefined) continue;
    setCountyOwner(state, free, state.playerId);
    return o;
  }
  return 0;
}

describe("diplomacy", () => {
  test("a border war needs a casus belli and can't be declared twice", () => {
    const state = started(41, true);
    const p = state.playerId;
    const n = neighbour(state);
    expect(n).toBeGreaterThan(0);
    const cbs = casusBelli(state, p, n);
    const border = cbs.find((c) => c.kind === "county")!;
    expect(border).toBeDefined();
    expect(declareBlocker(state, p, n)).toBeNull();
    const war = declareWar(state, p, n, border)!;
    // v0.5: the goal is every casilla of the county title that they hold.
    const title = border.kind === "county" ? state.countyTitles[border.title]! : null;
    expect(war.goal.length).toBeGreaterThan(0);
    expect(war.goal.every((c) => title!.counties.includes(c) && state.countyOwner[c] === n)).toBe(true);
    expect(atWar(state, p, n)).toBe(true);
    expect(declareBlocker(state, p, n)).toMatch(/Already/);
    // A realm far away has no casus belli.
    const far = state.realms.find((r) => r && r.alive && r.id !== p && r.id !== n && !borderingRealms(state, p).has(r.id))!;
    expect(casusBelli(state, p, far.id)).toEqual([]);
  });

  test("armies can't march through neutral land, only enemy land", () => {
    const state = started(41, true);
    const p = state.playerId;
    const n = neighbour(state);
    const target = state.countyOwner.findIndex((o) => o === n);
    expect(canEnter(state, p, target)).toBe(false);
    expect(findPath(state, state.realms[p]!.capital, target, p)).toBeNull();
    const cb = casusBelli(state, p, n)[0]!;
    declareWar(state, p, n, cb);
    expect(canEnter(state, p, target)).toBe(true);
  });

  test("occupation raises warscore, yields no tax, and enforcing transfers the goal", () => {
    const state = started(41, true);
    const p = state.playerId;
    const n = neighbour(state);
    const cb = casusBelli(state, p, n).find((c) => c.kind === "county")!;
    const war = declareWar(state, p, n, cb)!;
    const goal = war.goal[0]!;
    expect(warscore(state, war)).toBe(0);
    const taxBefore = countyTax(state, state.counties[goal]!);
    expect(taxBefore).toBeGreaterThan(0);
    for (const c of war.goal) state.counties[c]!.occupier = p; // the whole county is held
    expect(countyTax(state, state.counties[goal]!)).toBe(0);
    const parts = warscoreParts(state, war);
    expect(parts.some((x) => x.label === "War goal held" && x.value === 25)).toBe(true);
    expect(warscore(state, war)).toBeGreaterThan(25);
    war.battleScore = 40; // a few won battles
    expect(makePeace(state, war, p, "enforce")).toBe(true);
    expect(state.countyOwner[goal]).toBe(p);
    expect(state.counties[goal]!.occupier).toBe(0);
    expect(state.wars).not.toContain(war);
    // A five-year truce now forbids a new war — unless the county was all they had (v0.5: wars take whole counties).
    if (state.realms[n]!.alive) {
      expect(declareBlocker(state, p, n)).toMatch(/truce/i);
      expect(opinionFactors(state, n, p).some((f) => f.label === "Truce")).toBe(true);
    }
  });

  test("enforcing needs warscore; white peace is accepted when they aren't winning", () => {
    const state = started(41, true);
    const p = state.playerId;
    const n = neighbour(state);
    const war = declareWar(state, p, n, casusBelli(state, p, n)[0]!)!;
    expect(makePeace(state, war, p, "enforce")).toBe(false);
    war.battleScore = -40;
    expect(makePeace(state, war, p, "white")).toBe(false);
    war.battleScore = 0;
    expect(makePeace(state, war, p, "white")).toBe(true);
    expect(atWar(state, p, n)).toBe(false);
  });

  test("a pact forbids war and allies join defensive wars", () => {
    const state = started(41, true);
    const kingdoms = state.realms.filter((r) => r && r.alive && r.kind === "kingdom" && r.id !== state.playerId);
    const [a, b, c] = kingdoms.map((r) => r!.id);
    state.pacts.push({ a: a!, b: b!, kind: "nap", until: state.tick + 1000 });
    expect(declareBlocker(state, a!, b!)).toMatch(/non-aggression/);
    // b and c become allies; anyone attacking c drags b in.
    state.pacts.push({ a: b!, b: c!, kind: "alliance", until: state.tick + 1000 });
    const attacker = [...borderingRealms(state, c!).keys()].find((id) => id && id !== b && state.realms[id]!.alive && !declareBlocker(state, id, c!));
    if (attacker) {
      const war = declareWar(state, attacker, c!, casusBelli(state, attacker, c!)[0]!)!;
      expect(war.defenders).toContain(b);
    }
    // Pacts need opinion: a freshly met kingdom won't ally with the player.
    expect(proposePact(state, state.playerId, a!, "alliance")).toBe(false);
  });

  test("AI kingdoms declare wars, make peace and take vassals on their own", () => {
    const state = started(5); // wars are rare early and seed-dependent (0–2 in six years)
    let declared = 0;
    let peaces = 0;
    for (let t = 0; t < 365 * 6; t++) {
      const before = state.wars.length;
      const id = state.nextWarId;
      step(state);
      declared += state.nextWarId - id;
      if (state.wars.length < before + (state.nextWarId - id)) peaces++;
    }
    console.log(`6y: ${declared} wars declared, ${peaces} ended, ${state.wars.length} ongoing, ${state.pacts.length} pacts`);
    const vassals = state.realms.filter((r) => r?.alive && r.liege).length;
    console.log(`6y: ${vassals} vassals, ${state.duchies.filter((d) => d.holder).length} duchy titles`);
    expect(declared).toBeGreaterThanOrEqual(1); // v0.5: a vast world, fewer early wars
    expect(peaces).toBeGreaterThan(0);
    expect(vassals).toBeGreaterThanOrEqual(1); // v0.5: minors are met later in a vaster world
  });
});
