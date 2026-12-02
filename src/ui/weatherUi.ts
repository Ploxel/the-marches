// Weather in the UI (v0.3): one-line summary and a tooltip of what today's
// weather does in a county (harvest, marches, sieges, supply, exposure).
import { countyWeather, exposureLoss, harvestFactors, homeClimate, marchWeather, siegeWeather, supplyWeather } from "../sim/game/climate";
import { dateOf } from "../sim/game/calendar";
import type { GameState } from "../sim/game/types";
import { SKY_ICONS, icon } from "./icon";
import { CLIMATE_NAMES, SKY_NAMES, seasonLabel } from "../sim/world/weather";

export function weatherLine(state: GameState, county: number): string {
  const w = countyWeather(state, county);
  return `${icon(`weather/${SKY_ICONS[w.sky]}`, "skyIcon")}${SKY_NAMES[w.sky]} · ${Math.round(w.temp)} °C`;
}

const pct = (f: number) => (Math.abs(f - 1) < 0.005 ? "—" : `×${f.toFixed(2)}`);

export function weatherTip(state: GameState, county: number, realmId: number): string {
  const w = countyWeather(state, county);
  const h = harvestFactors(state, county);
  const month = dateOf(state.tick).month;
  const exposure = exposureLoss(state, { owner: realmId, county } as never);
  const home = homeClimate(state, realmId);
  const rows: [string, string][] = [
    ["Climate", CLIMATE_NAMES[w.climate]],
    ["Season", seasonLabel(month, w.climate)],
    ["Harvest (season)", pct(h.season)],
    ["Harvest (weather)", pct(h.weather)],
    ["March time", pct(marchWeather(state, county, 0, false))],
    ["Siege progress", pct(siegeWeather(state, county))],
    ["Supply", pct(supplyWeather(state, county))],
    ["Exposure losses", exposure ? `${(exposure * 100).toFixed(2)} %/day` : "—"],
  ];
  return `<div class="tipTitle">${SKY_NAMES[w.sky]}, ${Math.round(w.temp)} °C</div><table>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</table>` +
    `<div class="tipNote">Your armies are used to the ${CLIMATE_NAMES[home].toLowerCase()} climate of your capital: familiar cold or heat is half as cruel. Roads soften foul weather on the march.</div>`;
}
