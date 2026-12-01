import { describe, expect, test } from "vitest";
import { step } from "../../src/sim/game/step";
import { HOLDING_DAYS, bestHoldingCell, foundHolding, holdingBlocker } from "../../src/sim/game/actions";
import { countyTax } from "../../src/sim/game/economy";
import { startClaim } from "../../src/sim/game/territory";
import { started } from "./helpers";
import { SITE, isSite } from "../../src/sim/game/sites";
import { seedRealmPopulation } from "../../src/sim/game/counties";

describe("settlements are founded, not spawned", () => {
  test("claimed counties start rural; founding takes gold, a spot and time", () => {
    const state = started(7, true);
    const p = state.realms[state.playerId]!;
    p.gold = 2000;
    seedRealmPopulation(state, p.id, 4000);
    // v0.5 casillas: settle a casilla next to our land but not next to the capital's castle.
    const owned = state.counties.filter((c) => state.countyOwner[c.id] === p.id).map((c) => c.id);
    const frontier = owned.flatMap((c) => state.geo.counties[c]!.neighbors).filter((c) => state.countyOwner[c] === 0);
    // A free site: towns are founded only where something draws people (v0.5).
    const target = frontier.find((c) => !state.geo.counties[c]!.neighbors.includes(p.capital) && isSite(state, c) && !state.geo.counties[c]!.neighbors.some((nb) => state.counties[nb]!.holdings.length))
      ?? (() => { const c = frontier.find((x) => !state.geo.counties[x]!.neighbors.includes(p.capital))!; state.sites[c]! |= SITE; return c; })();
    const near = frontier.find((c) => state.geo.counties[c]!.neighbors.includes(p.capital));
    startClaim(state, p, target);
    for (let t = 0; t < 60; t++) step(state);
    expect(state.countyOwner[target]).toBe(p.id);
    expect(state.counties[target]!.holdings.length).toBe(0); // no town appears by itself
    const ruralTax = countyTax(state, state.counties[target]!);

    // Next to the capital's castle is refused.
    const capNb = owned.find((c) => state.geo.counties[c]!.neighbors.includes(p.capital) && c !== p.capital);
    if (capNb !== undefined) expect(holdingBlocker(state, p, capNb, state.geo.counties[capNb]!.seat)).toMatch(/Too close/);
    void near;

    const cell = bestHoldingCell(state, target);
    expect(cell).toBeGreaterThanOrEqual(0);
    expect(foundHolding(state, p, target, cell, "city")).toBe(true);
    expect(state.counties[target]!.holdings[0]!.daysLeft).toBe(HOLDING_DAYS);
    for (let t = 0; t < HOLDING_DAYS + 2; t++) step(state);
    expect(state.counties[target]!.holdings[0]!.daysLeft).toBe(0);
    expect(state.counties[target]!.kind).toBe("city");
    expect(countyTax(state, state.counties[target]!)).toBeGreaterThan(ruralTax);
  });

  test("the AI founds its own settlements, always well apart", () => {
    const state = started(13);
    for (let t = 0; t < 2500 && state.phase === "play"; t++) step(state);
    const kingdomsHoldings = state.counties.filter((c, i) => {
      const o = state.countyOwner[i]!;
      return o && state.realms[o]!.kind === "kingdom" && c.holdings.length > 0;
    }).length;
    expect(kingdomsHoldings).toBeGreaterThan(15);
    // One settlement per casilla; towns keep two casillas apart; castles never side by side (v0.5).
    const town = (c: number) => state.counties[c]!.holdings.some((h) => h.kind !== "castle");
    for (const c of state.counties) {
      expect(c.holdings.length).toBeLessThanOrEqual(1);
      if (!c.holdings.length) continue;
      const ring1 = state.geo.counties[c.id]!.neighbors;
      if (town(c.id)) {
        for (const x of [...ring1, ...ring1.flatMap((n) => state.geo.counties[n]!.neighbors)]) if (x !== c.id) expect(town(x)).toBe(false);
      } else {
        for (const nb of ring1) expect(state.counties[nb]!.holdings.some((h) => h.kind === "castle")).toBe(false);
      }
    }
  });
});
