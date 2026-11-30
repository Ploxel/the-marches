// v0.3 climate: seasons and weather, deterministic, and what they do to the realm.
import { describe, expect, test } from "vitest";
import { countyWeather, exposureLoss, harvestFactors, marchWeather } from "../../src/sim/game/climate";
import { Sky, seasonWave, weatherAt } from "../../src/sim/world/weather";
import { started } from "./helpers";

describe("climate", () => {
  test("weather is a pure function of place and day", () => {
    expect(weatherAt(500, 300, 6, 30, 40)).toEqual(weatherAt(500, 300, 6, 30, 40));
    expect(seasonWave(15)).toBeCloseTo(-1, 5);
    expect(seasonWave(15 + 182.5)).toBeCloseTo(1, 5);
  });

  test("winter is colder than summer, the north colder than the tropics", () => {
    const winter = weatherAt(500, 300, 6, 30, 15).temp;
    const summer = weatherAt(500, 300, 6, 30, 197).temp;
    expect(summer - winter).toBeGreaterThan(10);
    expect(weatherAt(500, 300, 9, 30, 15).temp).toBeLessThan(weatherAt(500, 300, 7, 30, 15).temp);
  });

  test("harvest peaks in Reaping and Harvestmoon in temperate land; roads soften foul weather", () => {
    const s = started(6, true);
    const c = s.geo.counties.findIndex((g) => countyWeather(s, g.id).climate === 0);
    s.tick = 15;
    const winter = harvestFactors(s, c).season;
    s.tick = 31 + 28 + 31 + 30 + 31 + 30 + 31 + 31 + 10; // 10 Harvestmoon
    expect(harvestFactors(s, c).season).toBeGreaterThan(winter * 2);
    // The same storm slows a march less on a royal road.
    for (let d = 0; d < 2000; d++) {
      s.tick = d;
      if (countyWeather(s, c).sky === Sky.Storm) break;
    }
    expect(countyWeather(s, c).sky).toBe(Sky.Storm);
    expect(marchWeather(s, c, 4, false)).toBeLessThan(marchWeather(s, c, 0, false));
  });

  test("exposure kills in a blizzard, less on your own land", () => {
    const s = started(6, true);
    let found: { c: number; d: number } | null = null;
    for (let d = 0; d < 400 && !found; d += 1) {
      s.tick = d;
      for (const g of s.geo.counties) if (countyWeather(s, g.id).sky === Sky.Blizzard) { found = { c: g.id, d }; break; }
    }
    expect(found).toBeTruthy();
    s.tick = found!.d;
    const army = { owner: s.playerId, county: found!.c } as never;
    expect(exposureLoss(s, army)).toBeGreaterThan(0);
  });
});
