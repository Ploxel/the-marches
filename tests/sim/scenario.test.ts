import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { createGame, spawnBlocker, spawnPlayer } from "../../src/sim/game/createGame";
import { lordsOf, type ScenarioData } from "../../src/sim/game/scenario";
import { blocPopulation } from "../../src/sim/game/territory";
import { countyTax, countyTaxParts, domainLimit, partsTotal } from "../../src/sim/game/economy";
import { holdingsOfRealm } from "../../src/sim/game/actions";
import { step } from "../../src/sim/game/step";
import { loadGame, saveGame } from "../../src/sim/game/save";
import { loadTestWorld } from "../worldFixture";

const data = JSON.parse(readFileSync("public/world/avantrere/kingdoms-534.json", "utf8")) as ScenarioData;

function scenario() {
  const { world, tiles } = loadTestWorld();
  return createGame(world, { seed: 534, tiles, scenario: data });
}

describe("Kingdoms of 534 scenario", () => {
  it("gives every casilla of land to a realm, with fixed titles", () => {
    const s = scenario();
    expect(s.scenario).toBe("kingdoms534");
    let unowned = 0;
    for (let c = 0; c < s.geo.count; c++) if (!s.countyOwner[c]) unowned++;
    expect(unowned).toBe(0);
    expect(s.countyTitles.length).toBe(data.counties.length);
    expect(s.duchies.length).toBe(data.duchies.length);
    expect(s.kingdoms!.length).toBe(data.realms.length);
    for (let c = 0; c < s.geo.count; c++) {
      expect(s.countyTitle[c]).toBeGreaterThanOrEqual(0);
      expect(s.countyDuchy[c]).toBeGreaterThanOrEqual(0);
    }
    // every county title's seat is a town inside it
    for (const t of s.countyTitles) {
      expect(t.counties).toContain(t.seat);
      expect(s.counties[t.seat]!.holdings.length).toBeGreaterThan(0);
    }
  });

  it("has crowns with sworn dukes, each holding its duchy", () => {
    const s = scenario();
    const crowns = s.realms.filter((r) => r?.alive && r.kind === "kingdom");
    const dukes = s.realms.filter((r) => r?.alive && r.kind === "minor");
    expect(crowns.length).toBe(data.realms.length);
    expect(dukes.length).toBeGreaterThan(200);
    for (const d of dukes) {
      expect(s.realms[d.liege]!.kind).toBe("kingdom");
      expect(d.capital).toBeGreaterThanOrEqual(0);
      expect(s.countyOwner[d.capital]).toBe(d.id);
    }
    for (const k of crowns) expect(s.countyOwner[k.capital]).toBe(k.id);
    const solaria = crowns.find((r) => r.name === "Solaria")!;
    expect(s.kingdoms!.find((k) => k.holder === solaria.id)!.name).toBe("Imperium of Solaria");
  });

  it("starts every crown within its domain limit, the rest held by sworn counts", () => {
    const s = scenario();
    for (const k of s.realms.filter((r) => r?.alive && r.kind === "kingdom")) {
      expect(holdingsOfRealm(s, k.id)).toBeLessThanOrEqual(domainLimit(s, k));
      expect(s.countyOwner[k.capital]).toBe(k.id);
    }
    for (const t of s.countyTitles) expect(t.holder).toBe(s.countyOwner[t.seat]);
  });

  it("lets the player choose the crown above a duke's land (CK3 style)", () => {
    const s = scenario();
    const duke = s.realms.find((r) => r?.alive && r.kind === "minor")!;
    const lords = lordsOf(s, duke.capital);
    expect(lords.map((r) => r.id)).toEqual([duke.id, duke.liege]);
    expect(spawnPlayer(s, duke.capital, 99999)).toBe(false);
    expect(spawnPlayer(s, duke.capital, duke.liege)).toBe(true);
    expect(s.playerId).toBe(duke.liege);
    expect(blocPopulation(s, s.playerId)).toBeGreaterThan(s.realms[s.playerId]!.population * 3);
  });

  it("lets the player take up any realm or duke, then runs and saves", () => {
    const s = scenario();
    expect(s.phase).toBe("spawn");
    const duke = s.realms.find((r) => r?.alive && r.kind === "minor")!;
    expect(spawnBlocker(s, duke.capital)).toBeNull();
    expect(spawnPlayer(s, duke.capital)).toBe(true);
    expect(s.playerId).toBe(duke.id);
    expect(s.realms[s.playerId]!.kind).toBe("player");
    const t0 = performance.now();
    for (let d = 0; d < 60; d++) step(s);
    const ms = (performance.now() - t0) / 60;
    console.log(`scenario: ${ms.toFixed(1)} ms per day, ${s.realms.filter((r) => r?.alive).length} realms alive, ${s.wars.length} wars`);
    expect(s.phase).toBe("play");
    const { world, tiles } = loadTestWorld();
    const back = loadGame(JSON.parse(JSON.stringify(saveGame(s, "test"))), world, tiles);
    expect(back.scenario).toBe("kingdoms534");
    expect(back.countyTitles.length).toBe(s.countyTitles.length);
    expect(back.playerId).toBe(duke.id);
    expect(s.regiments.some((r) => r.owner === duke.id)).toBe(true);
    // The loaded game goes on exactly as the one that was saved (caches rebuilt, not carried).
    for (let d = 0; d < 21; d++) {
      step(s);
      step(back);
    }
    const sum = (g: typeof s) => g.realms.reduce((a, r) => a + (r?.alive ? r.gold * 7 + r.population : 0), 0);
    expect(sum(back)).toBe(sum(s));
    expect(Object.keys(back.roads).length).toBe(Object.keys(s.roads).length);
    // The fast county tax matches its parts.
    for (let c = 0; c < s.geo.count; c += 97) {
      const k = s.counties[c]!;
      const parts = countyTaxParts(s, k);
      expect(countyTax(s, k)).toBe(parts ? partsTotal(parts) : 0);
    }
  }, 180000);
});
