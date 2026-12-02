// v0.5: the user's painted icons in the interface. `path` is under public/icons, without ".png".
const BASE = import.meta.env.BASE_URL;
export const icon = (path: string, cls = "uiIcon", alt = "") => `<img class="${cls}" src="${BASE}icons/${path}.png" alt="${alt}" />`;
/** Weather icon by sky (Clear, Fog, Rain, Storm, Snow, Blizzard, Heat). */
export const SKY_ICONS = ["clear", "fog", "rain", "storm", "snow", "blizzard", "heat"] as const;
export const SEASON_ICONS = ["season_winter", "season_spring", "season_summer", "season_autumn"] as const;
export const MOON_ICONS = ["moon_new", "moon_waxing_crescent", "moon_first_quarter", "moon_waxing_gibbous", "moon_full", "moon_waning_gibbous", "moon_last_quarter", "moon_waning_crescent"] as const;
/** Crowns by title tier. */
export const TIER_ICONS: Record<string, string> = { county: "diplomacy/county_coronet", duchy: "diplomacy/duchy_coronet", kingdom: "diplomacy/kingdom_crown", empire: "diplomacy/empire_crown" };
