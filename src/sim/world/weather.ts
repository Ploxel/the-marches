// Climate and weather (v0.3). Pure functions of place and time — no stored
// state, so every client computes the same sky (lockstep-safe) and the map,
// the economy and the armies all read one source.
//
// Temperature: each biome has a yearly mean and swing (Azgaar's biomes already
// encode its temperature map: taiga in the north, rainforest in the south),
// lowered with altitude, following the seasons (coldest mid-Deepfrost,
// warmest mid-Haymonth), plus slow anomalies — cold snaps, warm spells.
// Precipitation: fronts of smooth noise drifting west to east (~60 km a day)
// and slowly changing shape; a biome's wetness (and its wet season, in the
// tropics) sets how much of a front turns to rain there. Together they give
// the weather of the day: clear, fog, rain, storm, snow, blizzard or heat.
import { valueNoise } from "./subcells";

export const enum Sky {
  Clear = 0,
  Fog = 1,
  Rain = 2,
  Storm = 3,
  Snow = 4,
  Blizzard = 5,
  Heat = 6,
}
export const SKY_NAMES = ["Clear", "Fog", "Rain", "Storm", "Snow", "Blizzard", "Heat"] as const;

/** Broad climates: what a biome's farms, armies and people are used to. */
export const enum Climate {
  Temperate = 0,
  Cold = 1,
  Arid = 2,
  Tropical = 3,
  Wetland = 4,
}
export const CLIMATE_NAMES = ["Temperate", "Cold", "Arid", "Tropical", "Wetland"] as const;

interface BiomeClimate {
  climate: Climate;
  /** Yearly mean (°C) and half the summer–winter swing. */
  mean: number;
  swing: number;
  /** Share of fronts that bring rain or snow (0..1), and extra in the wet season (tropics: summer). */
  wet: number;
  wetSeason: number;
}

// Index = Azgaar biome id.
const BIOMES: BiomeClimate[] = [
  { climate: Climate.Temperate, mean: 13, swing: 6, wet: 0.5, wetSeason: 0 }, // marine
  { climate: Climate.Arid, mean: 27, swing: 9, wet: 0.1, wetSeason: 0 }, // hot desert
  { climate: Climate.Arid, mean: 7, swing: 15, wet: 0.16, wetSeason: 0 }, // cold desert
  { climate: Climate.Arid, mean: 26, swing: 5, wet: 0.22, wetSeason: 0.3 }, // savanna
  { climate: Climate.Temperate, mean: 11, swing: 13, wet: 0.36, wetSeason: 0 }, // grassland
  { climate: Climate.Tropical, mean: 24, swing: 3, wet: 0.36, wetSeason: 0.28 }, // tropical seasonal forest
  { climate: Climate.Temperate, mean: 10, swing: 10, wet: 0.48, wetSeason: 0 }, // temperate deciduous forest
  { climate: Climate.Tropical, mean: 26, swing: 2, wet: 0.58, wetSeason: 0.12 }, // tropical rainforest
  { climate: Climate.Temperate, mean: 9, swing: 8, wet: 0.62, wetSeason: 0 }, // temperate rainforest
  { climate: Climate.Cold, mean: 2, swing: 15, wet: 0.42, wetSeason: 0 }, // taiga
  { climate: Climate.Cold, mean: -3, swing: 13, wet: 0.32, wetSeason: 0 }, // tundra
  { climate: Climate.Cold, mean: -2, swing: 9, wet: 0.35, wetSeason: 0 }, // glacier
  { climate: Climate.Wetland, mean: 12, swing: 9, wet: 0.6, wetSeason: 0 }, // wetland
];
const biomeOf = (b: number): BiomeClimate => BIOMES[b] ?? BIOMES[4]!;
export const climateOf = (biome: number): Climate => biomeOf(biome).climate;

/** Front speed and size (tiles: 4 km). */
const FRONT_TILES_PER_DAY = 15;
const FRONT_SCALE = 70;
const DAYS_PER_YEAR = 365;

/** -1 in mid-Deepfrost (day 15) .. +1 in mid-Haymonth. */
export function seasonWave(day: number): number {
  return -Math.cos((((day % DAYS_PER_YEAR) - 15) / DAYS_PER_YEAR) * Math.PI * 2);
}

/** Temperature (°C) at a map point; `height` is Azgaar's 0..100 (20 = sea level), `day` may be fractional. */
export function temperatureAt(x: number, y: number, biome: number, height: number, day: number): number {
  const c = biomeOf(biome);
  const lapse = Math.max(0, height - 20) * 0.12; // biomes already follow altitude; this sharpens snowlines
  const anomaly = (valueNoise(x / 110 - day / 9, y / 110 + day / 23) - 0.5) * 10; // spells lasting about a week
  return c.mean + c.swing * seasonWave(day) - lapse + anomaly;
}

/** Rain threshold a front must pass here today (lower = wetter land, wetter season). */
function rainThreshold(biome: number, day: number): number {
  const c = biomeOf(biome);
  const summer = Math.max(0, seasonWave(day));
  const wet = Math.min(0.92, c.wet + c.wetSeason * summer - (c.wetSeason ? c.wetSeason * 0.5 * Math.max(0, -seasonWave(day)) : 0));
  return 1 - wet * 0.62 - 0.2;
}

/** The weather fronts: smooth noise drifting east and slowly changing shape (0..1). */
export function frontAt(x: number, y: number, day: number): number {
  const t = day;
  return valueNoise((x - FRONT_TILES_PER_DAY * t) / FRONT_SCALE, (y + 2.5 * t) / (FRONT_SCALE * 0.7)) * 0.65 +
    valueNoise((x - 26 * t) / 24 + 97, (y - 4 * t) / 24 + 31) * 0.35;
}

/**
 * v0.5.0 droughts: some years a broad region gets little rain through the growing season (0 none .. 1 severe).
 * A slow noise field picked by year, strongest from late spring to early autumn; wetlands and rainforests
 * are spared, dry lands suffer most. Fronts there bring less rain (precipitationAt), and harvests fall.
 */
export function droughtAt(x: number, y: number, biome: number, day: number): number {
  const c = biomeOf(biome);
  if (c.climate === Climate.Wetland || c.wet >= 0.58) return 0;
  const year = Math.floor(day / DAYS_PER_YEAR);
  const doy = ((day % DAYS_PER_YEAR) + DAYS_PER_YEAR) % DAYS_PER_YEAR;
  const season = Math.max(0, 1 - ((doy - 195) / 85) ** 2); // spring to autumn, peak in high summer
  if (season <= 0) return 0;
  const v = valueNoise(x / DROUGHT_SCALE + year * 13.17, y / DROUGHT_SCALE - year * 7.71);
  const cut = c.climate === Climate.Arid ? DROUGHT_CUT - 0.06 : DROUGHT_CUT;
  return v > cut ? Math.min(1, ((v - cut) / (1 - cut)) * 1.6) * season : 0;
}
const DROUGHT_SCALE = 240;
const DROUGHT_CUT = 0.74;

/** How hard a front is raining or snowing here (0 none .. 1 the worst of storms). */
export function precipitationAt(x: number, y: number, biome: number, day: number): number {
  const threshold = rainThreshold(biome, day);
  const p = Math.max(0, Math.min(1, (frontAt(x, y, day) - threshold) / Math.max(0.12, 1 - threshold)));
  return p * (1 - droughtAt(x, y, biome, day)); // v0.5.0: little rain in a drought
}

/** Cloud cover for the map (0..1): clouds gather a little before the rain starts. */
export function cloudAt(x: number, y: number, biome: number, day: number): number {
  const threshold = rainThreshold(biome, day) - 0.12;
  return Math.max(0, Math.min(1, (frontAt(x, y, day) - threshold) / 0.3));
}

/** The weather from temperature and precipitation. */
export function skyOf(temp: number, precip: number, fogChance: number): Sky {
  if (precip > 0) {
    const heavy = precip > 0.55;
    if (temp <= 0) return heavy ? Sky.Blizzard : Sky.Snow;
    return heavy ? Sky.Storm : Sky.Rain;
  }
  if (temp >= 32) return Sky.Heat;
  if (fogChance > 0.82 && temp > -4 && temp < 14) return Sky.Fog;
  return Sky.Clear;
}

export interface Weather {
  sky: Sky;
  temp: number;
  precip: number;
  climate: Climate;
}

export function weatherAt(x: number, y: number, biome: number, height: number, day: number): Weather {
  const temp = temperatureAt(x, y, biome, height, day);
  const precip = precipitationAt(x, y, biome, day);
  const fog = valueNoise(x / 30 + 400, y / 30 - day / 2);
  return { sky: skyOf(temp, precip, fog), temp, precip, climate: climateOf(biome) };
}

// ---------- seasons ----------

export const SEASON_NAMES = ["Winter", "Spring", "Summer", "Autumn"] as const;

/** Season index (0 winter .. 3 autumn) from the 0-based month: winter is Longnight, Deepfrost, Thawing. */
export const seasonOfMonth = (month: number): number => Math.floor(((month + 1) % 12) / 3);

/** What people call the season there: the tropics have wet and dry seasons instead. */
export function seasonLabel(month: number, climate: Climate): string {
  if (climate === Climate.Tropical || climate === Climate.Arid) {
    const s = seasonOfMonth(month);
    if (climate === Climate.Tropical) return s === 2 || s === 1 ? "Wet season" : "Dry season";
  }
  return SEASON_NAMES[seasonOfMonth(month)]!;
}
