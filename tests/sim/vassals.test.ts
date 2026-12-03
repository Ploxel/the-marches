import { describe, expect, test } from "vitest";
import { countyTitleOf, createDuchy, duchyBlocker, foundCounty, renameTitle, titlesTick } from "../../src/sim/game/titles";
import { step } from "../../src/sim/game/step";
import { availableLevies } from "../../src/sim/game/armies";
import { grossIncome, vassalTribute } from "../../src/sim/game/economy";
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
  const seen = new Set(frontier);
  while (got.length < extra && frontier.length) {
    const c = frontier.shift()!;
    for (const nb of state.geo.counties[c]!.neighbors) if (!seen.has(nb)) {
      seen.add(nb);
      frontier.push(nb);
    }
    if (state.countyOwner[c]) continue;
    setCountyOwner(state, c, p.id);
    got.push(c);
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

describe("v0.5 titles: counties born with towns, duchies formed by rulers", () => {
  test("every town founds a county of the casillas within two steps that no other county had", () => {
    const state = started(51, true);
    const seen = new Int32Array(state.geo.count);
    for (const t of state.countyTitles) for (const c of t.counties) seen[c]!++;
    expect([...seen].every((n) => n <= 1)).toBe(true);
    for (const t of state.countyTitles) {
      expect(state.counties[t.seat]!.holdings.some((h) => h.kind !== "castle")).toBe(true);
      expect(t.counties).toContain(t.seat);
      expect(t.counties.length).toBeLessThanOrEqual(40); // two rings of Voronoi neighbours
    }
    expect(state.countyTitles.length).toBeGreaterThan(50); // every starting seat
    expect(state.duchies.length).toBe(0); // nothing is drawn in advance
  });

  test("four neighbouring counties of yours form a duchy under your name; you can rename it", () => {
    const state = started(51, true);
    const p = state.realms[state.playerId]!;
    // Hold the land around the capital and raise three more towns three steps out.
    const dist = new Map<number, number>([[p.capital, 0]]);
    const order = [p.capital];
    for (let i = 0; i < order.length; i++) for (const nb of state.geo.counties[order[i]!]!.neighbors) if (!dist.has(nb)) {
      dist.set(nb, dist.get(order[i]!)! + 1);
      if (dist.get(nb)! <= 6) order.push(nb);
    }
    for (const c of order) if (!state.countyOwner[c]) setCountyOwner(state, c, p.id);
    const seats = [p.capital];
    const far = (c: number, s: number) => { const q = [s]; const d = new Map([[s, 0]]); for (let i = 0; i < q.length; i++) for (const nb of state.geo.counties[q[i]!]!.neighbors) if (!d.has(nb)) { d.set(nb, d.get(q[i]!)! + 1); if (d.get(nb)! < 3) q.push(nb); } return !d.has(c); };
    for (const c of order) {
      if (seats.length >= 4) break;
      if (state.countyOwner[c] !== p.id || dist.get(c)! < 3 || !seats.every((s) => far(c, s))) continue;
      state.counties[c]!.holdings.push({ id: state.nextHoldingId++, cell: state.geo.counties[c]!.seat, kind: "city", name: "T", daysLeft: 0 });
      foundCounty(state, c);
      seats.push(c);
    }
    titlesTick(Object.assign(state, { tick: 3 }));
    const cap = countyTitleOf(state, p.capital)!;
    expect(cap.holder).toBe(p.id);
    p.gold = 1000;
    expect(duchyBlocker(state, p, cap.id)).toBeNull();
    const before = grossIncome(state, p);
    const d = createDuchy(state, p, cap.id, "Duchy of the Test")!;
    expect(d.name).toBe("Duchy of the Test");
    expect(d.holder).toBe(p.id);
    expect(grossIncome(state, p)).toBeGreaterThan(before);
    expect(renameTitle(state, p, "duchy", d.id, "March of Ice")).toBe(true);
    expect(d.name).toBe("March of Ice");
    expect(renameTitle(state, p, "realm", p.id, "New Realm")).toBe(true);
    expect(p.name).toBe("New Realm");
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
    m.liegeOpinion = 0; // v0.6: levies follow opinion; at 0, all that is owed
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
    // v0.6: a bitter vassal joins a faction; strong enough, it sends an ultimatum, and unanswered, it rises.
    seedRealmPopulation(state, m.id, p.population * 3);
    for (let t = 0; t < 400 && !state.wars.some((w) => w.cb.kind === "independence"); t++) {
      m.tyranny = Math.max(m.tyranny, 60);
      step(state);
    }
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
