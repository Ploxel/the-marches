// What the weather does to the realm (v0.3). Reads src/sim/world/weather.ts
// (one source of climate) at each county's seat, once per day, and turns it
// into game effects:
//   - harvest: the land's yield follows the farming year of each climate
//     (cold lands crowd it into a short summer, the tropics barely change)
//     and the day's weather, which helps or hurts by climate — rain is
//     welcome on dry land and floods a wetland, heat withers temperate fields;
//   - people: cold-climate counties grow slowly in winter;
//   - armies: bad weather slows marches (roads less so), slows sieges,
//     shrinks supply, costs attackers advantage, and exposure kills men in
//     blizzards, deep cold and heat — unless they come from such a climate
//     (the realm's home climate, its capital's): familiar weather is half
//     as cruel and gives an edge in battle.
// Economy note: gold is the only good for now; the resource rework will hang
// each resource off this same module (todo economy-resources-weather).
import { Climate, Sky, SKY_NAMES, droughtAt, weatherAt, type Weather } from "../world/weather";
import { Terrain } from "../world/terrain";
import type { Link } from "./routes";
import { dateOf } from "./calendar";
import type { AdvantageFactor, Army, GameState } from "./types";

const cache = new WeakMap<GameState, { tick: number; w: (Weather | undefined)[] }>();

/** Today's weather at a county's seat (cached for the day). */
export function countyWeather(state: GameState, county: number): Weather {
  let c = cache.get(state);
  if (!c || c.tick !== state.tick) {
    c = { tick: state.tick, w: [] };
    cache.set(state, c);
  }
  let w = c.w[county];
  if (!w) {
    const seat = state.geo.counties[county]!.seat;
    const { world } = state;
    w = weatherAt(world.cx[seat]!, world.cy[seat]!, world.biome[seat]!, world.h[seat]!, state.tick + 0.5);
    c.w[county] = w;
  }
  return w;
}

// ---------- harvest ----------

/** Yield of the land by month (Deepfrost..Longnight), per climate; each row averages 1 over the year. */
const RAW_HARVEST: Record<Climate, number[]> = {
  [Climate.Temperate]: [0.5, 0.5, 0.75, 0.9, 1, 1.05, 1.1, 1.5, 1.6, 1.15, 0.8, 0.55],
  [Climate.Cold]: [0.2, 0.2, 0.35, 0.7, 1.1, 1.45, 1.65, 1.8, 1.5, 0.85, 0.4, 0.2],
  [Climate.Arid]: [1, 1, 1.1, 1.15, 1.05, 0.9, 0.85, 0.9, 1, 1.1, 1.05, 1],
  [Climate.Tropical]: [0.95, 0.95, 1, 1, 1.05, 1.05, 1.05, 1.05, 1, 1, 0.95, 0.95],
  [Climate.Wetland]: [0.6, 0.6, 0.8, 0.95, 1.05, 1.1, 1.15, 1.4, 1.45, 1.1, 0.8, 0.6],
};
const HARVEST: Record<number, number[]> = {};
for (const [k, row] of Object.entries(RAW_HARVEST)) {
  const mean = row.reduce((a, b) => a + b, 0) / row.length;
  HARVEST[+k] = row.map((v) => v / mean);
}

/** The day's weather on the fields, by climate: what helps, what hurts. */
const WEATHER_YIELD: Record<Climate, Partial<Record<Sky, number>>> = {
  [Climate.Temperate]: { [Sky.Storm]: 0.8, [Sky.Blizzard]: 0.8, [Sky.Heat]: 0.85 },
  [Climate.Cold]: { [Sky.Storm]: 0.85, [Sky.Blizzard]: 0.7, [Sky.Heat]: 0.95 },
  [Climate.Arid]: { [Sky.Rain]: 1.25, [Sky.Storm]: 1.05, [Sky.Heat]: 0.85, [Sky.Snow]: 0.9 },
  [Climate.Tropical]: { [Sky.Storm]: 0.8, [Sky.Heat]: 0.9 },
  [Climate.Wetland]: { [Sky.Rain]: 0.95, [Sky.Storm]: 0.7, [Sky.Heat]: 1.05, [Sky.Blizzard]: 0.8 },
};

export function harvestFactors(state: GameState, county: number): { season: number; weather: number; w: Weather; drought: number } {
  const w = countyWeather(state, county);
  const drought = countyDrought(state, county);
  // v0.5.0: a drought takes up to half the harvest.
  return { season: HARVEST[w.climate]![dateOf(state.tick).month]!, weather: (WEATHER_YIELD[w.climate][w.sky] ?? 1) * (1 - DROUGHT_HARVEST_LOSS * drought), w, drought };
}

// ---------- v0.5.0: weather events — droughts, closed passes, floods ----------

/** Share of the harvest a severe drought takes. */
export const DROUGHT_HARVEST_LOSS = 0.5;
/** A drought this strong is worth a warning. */
export const DROUGHT_WARN = 0.25;

const droughtCache = new WeakMap<GameState, { tick: number; d: Float32Array }>();
/** How dry a county is today (0..1), at its seat. */
export function countyDrought(state: GameState, county: number): number {
  let c = droughtCache.get(state);
  if (!c || c.tick !== state.tick) {
    c = { tick: state.tick, d: new Float32Array(state.geo.count).fill(-1) };
    droughtCache.set(state, c);
  }
  let v = c.d[county]!;
  if (v < 0) {
    const seat = state.geo.counties[county]!.seat;
    const { world } = state;
    v = droughtAt(world.cx[seat]!, world.cy[seat]!, world.biome[seat]!, state.tick + 0.5);
    c.d[county] = v;
  }
  return v;
}

/** A mountain pass is shut by a blizzard, or by deep snow in bitter cold, at its mountain end. */
export function passShut(state: GameState, cell: number): boolean {
  if (state.world.terrain[state.geo.counties[cell]!.seat] !== Terrain.Mountains) return false;
  const w = countyWeather(state, cell);
  return w.sky === Sky.Blizzard || (w.sky === Sky.Snow && w.temp <= -6);
}

/** A river in flood: a storm (or heavy rain) at either bank, above freezing. */
export function inFlood(state: GameState, cell: number): boolean {
  const w = countyWeather(state, cell);
  return w.temp > 0 && (w.sky === Sky.Storm || w.precip > 0.75);
}

/** Why an army can't cross from `from` to `to` today, or null. Roads bring bridges over floods, not over passes. */
export function crossingClosed(state: GameState, from: number, to: number, link: Link | undefined, roadLevel: number): "pass" | "flood" | null {
  if (!link || link.sea) return null;
  if (passShut(state, to) || passShut(state, from)) return "pass";
  if (link.river >= 1 && !roadLevel && (inFlood(state, from) || inFlood(state, to))) return "flood";
  return null;
}

/** People grow slower in a cold land's winter. */
export function growthWeather(state: GameState, county: number): number {
  const w = countyWeather(state, county);
  if (w.temp < -10) return 0.4;
  if (w.temp < 0) return 0.75;
  return 1;
}

// ---------- armies ----------

/** The realm's home climate: its capital's. */
export function homeClimate(state: GameState, realmId: number): Climate {
  const cap = state.realms[realmId]?.capital ?? -1;
  return cap >= 0 ? countyWeather(state, cap).climate : Climate.Temperate;
}

/** Is this weather harsh, and is it the kind this realm's people know? */
function harsh(w: Weather): "cold" | "heat" | null {
  if (w.sky === Sky.Blizzard || w.temp < -8) return "cold";
  if (w.sky === Sky.Heat || w.temp > 32) return "heat";
  return null;
}
function familiar(kind: "cold" | "heat", home: Climate): boolean {
  return kind === "cold" ? home === Climate.Cold : home === Climate.Arid || home === Climate.Tropical;
}

const MARCH_SLOW: Partial<Record<Sky, number>> = {
  [Sky.Fog]: 1.1, [Sky.Rain]: 1.25, [Sky.Storm]: 1.6, [Sky.Snow]: 1.5, [Sky.Blizzard]: 2.5, [Sky.Heat]: 1.15,
};

/**
 * Days a march takes are multiplied by this today (destination's weather).
 * Rain in the thaw (Thawing, Sowmonth) turns unpaved ways to mud. Roads keep
 * 20 % of the delay off per level; at sea, storms and blizzards double the passage.
 */
export function marchWeather(state: GameState, to: number, roadLevel: number, sea: boolean): number {
  const w = countyWeather(state, to);
  if (sea) return w.sky === Sky.Storm || w.sky === Sky.Blizzard ? 2 : 1;
  let f = MARCH_SLOW[w.sky] ?? 1;
  const month = dateOf(state.tick).month;
  if ((month === 1 || month === 2) && (w.sky === Sky.Rain || w.sky === Sky.Storm) && roadLevel < 3) f *= 1.3;
  return 1 + (f - 1) * Math.max(0.2, 1 - 0.2 * roadLevel);
}

const SIEGE_SLOW: Partial<Record<Sky, number>> = { [Sky.Rain]: 0.85, [Sky.Storm]: 0.6, [Sky.Snow]: 0.6, [Sky.Blizzard]: 0.3, [Sky.Heat]: 0.85 };
export const siegeWeather = (state: GameState, county: number): number => SIEGE_SLOW[countyWeather(state, county).sky] ?? 1;

/** Supply limit factor: snow and winter leave little to forage. */
export function supplyWeather(state: GameState, county: number): number {
  const w = countyWeather(state, county);
  if (w.sky === Sky.Blizzard) return 0.5;
  if (w.temp < 0 || w.sky === Sky.Snow) return 0.7;
  if (w.sky === Sky.Heat) return 0.85;
  return 1;
}

/** Share of an army lost to exposure today (cold or heat), halved on its own land and for those used to it. */
export function exposureLoss(state: GameState, army: Army): number {
  const w = countyWeather(state, army.county);
  const kind = harsh(w);
  if (!kind) return 0;
  let loss = kind === "cold" ? (w.sky === Sky.Blizzard ? 0.006 : 0.0025) : 0.002;
  if (familiar(kind, homeClimate(state, army.owner))) loss *= 0.5;
  if (state.countyOwner[army.county] === army.owner) loss *= 0.5;
  return loss;
}

/** Battle advantage from the weather (D-50 factors): attackers suffer foul weather, fog favours them; harsh weather favours natives. */
export function battleWeatherFactors(state: GameState, county: number, owner: number, defending: boolean): AdvantageFactor[] {
  const w = countyWeather(state, county);
  const out: AdvantageFactor[] = [];
  const name = SKY_NAMES[w.sky];
  if (!defending) {
    const v = { [Sky.Rain]: -3, [Sky.Storm]: -6, [Sky.Snow]: -5, [Sky.Blizzard]: -10, [Sky.Fog]: 4 }[w.sky as number];
    if (v) out.push({ label: `${name} (attacking)`, value: v });
  }
  const kind = harsh(w);
  if (kind) {
    out.push(familiar(kind, homeClimate(state, owner))
      ? { label: kind === "cold" ? "Used to the cold" : "Used to the heat", value: 3 }
      : { label: kind === "cold" ? "Unused to the cold" : "Unused to the heat", value: -6 });
  }
  return out;
}
