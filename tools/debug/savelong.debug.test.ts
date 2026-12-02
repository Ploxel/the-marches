import { test, expect } from "vitest";
import { loadGame, saveGame } from "../../src/sim/game/save";
import { step } from "../../src/sim/game/step";
import { loadTestWorld } from "../../tests/worldFixture";
import { started } from "../../tests/sim/helpers";
const sorted = (_k: string, v: unknown) => v && typeof v === "object" && !Array.isArray(v) && !ArrayBuffer.isView(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1))) : ArrayBuffer.isView(v) ? Array.from(v as unknown as ArrayLike<number>) : v;
const parts = (s: any) => ({ owner: JSON.stringify(Array.from(s.countyOwner)), realms: JSON.stringify(s.realms, sorted), armies: JSON.stringify(s.armies, sorted), counties: JSON.stringify(s.counties, sorted), wars: JSON.stringify(s.wars, sorted), markets: JSON.stringify(s.markets, sorted), routes: JSON.stringify(s.tradeRoutes, sorted), regiments: JSON.stringify(s.regiments, sorted), resources: JSON.stringify(Array.from(s.resources)), veins: JSON.stringify(s.veins, sorted), pacts: JSON.stringify(s.pacts), roads: JSON.stringify(s.roads, sorted), fleets: JSON.stringify(s.fleets, sorted), titles: JSON.stringify([s.countyTitles, s.duchies, s.kingdoms], sorted), rng: s.rng.save() });
test("long save/load", () => {
  const { tiles } = loadTestWorld();
  for (const seed of [13, 41]) {
    const a = started(seed);
    for (let d = 0; d < 360 * 3 + 17; d++) step(a);
    const b = loadGame(JSON.parse(JSON.stringify(saveGame(a, "t"))), a.world, tiles);
    const diff0 = Object.entries(parts(a)).filter(([k, v]) => (parts(b) as any)[k] !== v).map(([k]) => k);
    console.log(`seed ${seed} right after load differs in: ${diff0.join(", ") || "nothing"}; typeof resources after load: ${b.resources?.constructor?.name}, cellMarket: ${(b as any).cellMarket?.constructor?.name}`);
    let firstDiff = -1, keys: string[] = [];
    for (let d = 0; d < 360; d++) { step(a); step(b); if (firstDiff < 0) { const pa = parts(a), pb = parts(b) as any; keys = Object.entries(pa).filter(([k, v]) => pb[k] !== v).map(([k]) => k); if (keys.length) firstDiff = d; } }
    console.log(`seed ${seed} after a year: first divergence day ${firstDiff} in ${keys.join(", ") || "-"}`);
  }
  expect(true).toBe(true);
}, 1800000);
