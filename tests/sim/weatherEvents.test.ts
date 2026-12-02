// v0.5.0: droughts, closed passes and floods.
import { describe, expect, test } from "vitest";
import { countyDrought, countyWeather, crossingClosed, harvestFactors, passShut } from "../../src/sim/game/climate";
import { droughtAt, Sky } from "../../src/sim/world/weather";
import { Terrain } from "../../src/sim/world/terrain";
import { started } from "./helpers";

describe("weather events", () => {
  test("droughts come in some summers over broad regions, and take part of the harvest", () => {
    const s = started(5, true);
    const { world, geo } = s;
    let dryCells = 0, summerDays = 0;
    for (let day = 0; day < 365 * 6; day += 15) {
      const doy = day % 365;
      if (doy < 150 || doy > 240) continue;
      summerDays++;
      for (let c = 0; c < geo.count; c += 37) {
        const seat = geo.counties[c]!.seat;
        if (droughtAt(world.cx[seat]!, world.cy[seat]!, world.biome[seat]!, day) > 0.25) dryCells++;
      }
    }
    expect(summerDays).toBeGreaterThan(0);
    expect(dryCells).toBeGreaterThan(0);
    // No drought in deep winter.
    for (let c = 0; c < geo.count; c += 101) {
      const seat = geo.counties[c]!.seat;
      expect(droughtAt(world.cx[seat]!, world.cy[seat]!, world.biome[seat]!, 365 * 2 + 10)).toBe(0);
    }
    // A dry county harvests less than the weather alone would give.
    for (let t = 0; t < 365 * 4; t += 5) {
      s.tick = t;
      for (let c = 0; c < geo.count; c += 23) {
        if (countyDrought(s, c) > 0.4) {
          expect(harvestFactors(s, c).weather).toBeLessThan(1);
          return;
        }
      }
    }
    throw new Error("no drought found in four years");
  });

  test("a blizzard shuts a mountain pass; roads don't open it", () => {
    const s = started(5, true);
    for (let t = 0; t < 365 * 3; t++) {
      s.tick = t;
      for (let c = 0; c < s.geo.count; c += 7) {
        if (s.world.terrain[s.geo.counties[c]!.seat] !== Terrain.Mountains) continue;
        if (countyWeather(s, c).sky !== Sky.Blizzard) continue;
        expect(passShut(s, c)).toBe(true);
        const link = s.links[c]!.find((l) => !l.sea)!;
        expect(crossingClosed(s, link.to, c, link, 3)).toBe("pass");
        return;
      }
    }
    throw new Error("no mountain blizzard in three years");
  });

  test("a storm floods an unbridged river crossing; a road's bridge crosses it", () => {
    const s = started(5, true);
    for (let t = 0; t < 365 * 3; t++) {
      s.tick = t;
      for (let c = 0; c < s.geo.count; c += 5) {
        const w = countyWeather(s, c);
        if (w.sky !== Sky.Storm) continue;
        const link = s.links[c]!.find((l) => !l.sea && l.river >= 1);
        if (!link || s.world.terrain[s.geo.counties[link.to]!.seat] === Terrain.Mountains || s.world.terrain[s.geo.counties[c]!.seat] === Terrain.Mountains) continue;
        expect(crossingClosed(s, c, link.to, link, 0)).toBe("flood");
        expect(crossingClosed(s, c, link.to, link, 1)).toBeNull();
        return;
      }
    }
    throw new Error("no storm at a river in three years");
  });
});
