// v0.5 design pass (user 2026-12-02): alerts instead of digging. A row of round icons under
// the top bar tells you what needs you — famine, debt, enemies in your land, sieges — and
// what you could do now — a duchy or kingdom to form, fields to clear. Red = act now, amber =
// watch, green = an opportunity. Each has a tooltip and takes you there on click.
import { supplyDays } from "../sim/game/supply";
import { DROUGHT_HARVEST_LOSS, DROUGHT_WARN, countyDrought } from "../sim/game/climate";
import type { GameState } from "../sim/game/types";
import { countyName } from "../sim/game/counties";
import { domainLimit } from "../sim/game/economy";
import { FIELD_COST, fieldsAllowed, fieldsOf } from "../sim/game/fields";
import { foodStored } from "../sim/game/food";
import { highBlocker } from "../sim/game/highTitles";
import { duchyBlocker } from "../sim/game/titles";
import { warsOf } from "../sim/game/diplomacy";
import { armiesOf } from "../sim/game/armies";
import { choicesOf } from "../sim/game/choices";
import { DEMAND_AT, FACTION_TEXT, GATHER_DAYS, factionPower, factionsOf, liegeDefense } from "../sim/game/factions";
import { blocOf } from "../sim/game/territory";
import { formatCount } from "../render/labels";
import { tipAttr } from "./tooltip";

type Level = "red" | "amber" | "green";
interface Alert {
  id: string;
  level: Level;
  icon: string;
  title: string;
  text: string;
  count?: number;
  /** What a click does. */
  go: { county?: number; tab?: string; window?: string; army?: number; choice?: boolean };
}

export interface AlertHooks {
  openChoice(): void;
  openCounty(county: number, tab?: string): void;
  openWindow(id: string): void;
  selectArmy(id: number): void;
}

const BASE = import.meta.env.BASE_URL;
let hooks: AlertHooks;
let current: Alert[] = [];
let last = "";

export function initAlerts(h: AlertHooks): void {
  hooks = h;
  document.getElementById("alerts")!.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-alert]");
    const a = b && current.find((x) => x.id === b.dataset.alert);
    if (!a) return;
    if (a.go.choice) hooks.openChoice();
    else if (a.go.army) hooks.selectArmy(a.go.army);
    else if (a.go.county !== undefined) hooks.openCounty(a.go.county, a.go.tab);
    else if (a.go.window) hooks.openWindow(a.go.window);
  });
}

/** What needs the player now, most urgent first. */
export function computeAlerts(state: GameState): Alert[] {
  const p = state.realms[state.playerId]!;
  const out: Alert[] = [];
  if (state.phase !== "play" || !p.alive) return out;
  const mine: number[] = [];
  // v0.6: decisions waiting, then factions gathering strength.
  const waiting = choicesOf(state, p.id);
  if (waiting.length) out.push({ id: "choice", level: "red", icon: "windows/decisions", count: waiting.length, title: "A decision awaits",
    text: `${waiting.length} matter${waiting.length > 1 ? "s" : ""} need${waiting.length > 1 ? "" : "s"} your answer before the time runs out.`, go: { choice: true } });
  const def = liegeDefense(state, p.id);
  for (const f of factionsOf(state, p.id)) {
    const pw = factionPower(state, f, def);
    if (pw < 0.5 || f.ultimatum !== undefined) continue;
    out.push({ id: `faction${f.id}`, level: pw >= 0.7 ? "red" : "amber", icon: "diplomacy/grudge", count: f.members.length, title: `${FACTION_TEXT[f.kind].name}: ${Math.round(pw * 100)} %`,
      text: `${f.members.length} vassal${f.members.length > 1 ? "s" : ""} want ${FACTION_TEXT[f.kind].demand}. At ${Math.round(DEMAND_AT * 100)} % of your might${state.tick - f.since < GATHER_DAYS ? ` (and after ${Math.ceil((GATHER_DAYS - (state.tick - f.since)) / 30)} more months of plotting)` : ""} they send an ultimatum. Feasts, gifts or a strong army keep them down.`, go: { window: "vassals" } });
  }
  for (let c = 0; c < state.geo.count; c++) if (state.countyOwner[c] === p.id) mine.push(c);
  const bloc = new Set(blocOf(state, p.id));

  // Famine.
  const hungry = mine.filter((c) => (state.counties[c]!.hunger ?? 0) > 0.05 && state.counties[c]!.foodAcc);
  if (hungry.length) out.push({ id: "famine", level: "red", icon: "war/starvation", count: hungry.length, title: "Famine",
    text: `${hungry.map((c) => countyName(state, c)).slice(0, 4).join(", ")}${hungry.length > 4 ? "…" : ""}: granaries empty, people dying. Buy food (keep gold), lift sieges, bring levies home.`, go: { county: hungry[0]! } });
  // Sieges of our towns, and enemies on our land.
  const sieges: number[] = [], enemies: number[] = [];
  for (const a of state.armies) {
    if (bloc.has(a.owner) || !bloc.has(state.countyOwner[a.county]!)) continue;
    if (!warsOf(state, p.id).some((w) => w.attackers.includes(a.owner) || w.defenders.includes(a.owner))) continue;
    if (state.counties[a.county]!.holdings.some((h) => h.daysLeft <= 0)) sieges.push(a.county);
    else enemies.push(a.county);
  }
  if (sieges.length) out.push({ id: "siege", level: "red", icon: "war/siege", count: sieges.length, title: "Under siege",
    text: `${sieges.map((c) => countyName(state, c)).slice(0, 4).join(", ")} besieged. A besieged town lives on its granary; relieve it before it falls.`, go: { county: sieges[0]! } });
  if (enemies.length) out.push({ id: "enemies", level: "red", icon: "war/occupation", count: enemies.length, title: "Enemies in your land",
    text: `Enemy armies at ${enemies.map((c) => countyName(state, c)).slice(0, 4).join(", ")}: they burn the fields they occupy.`, go: { county: enemies[0]! } });
  // v0.5 supply: armies starving or nearly out of food.
  const hungryArmies = armiesOf(state, p.id).filter((a) => a.supplyState === "starving" || supplyDays(a) < 10);
  if (hungryArmies.length) {
    const starving = hungryArmies.some((a) => a.supplyState === "starving");
    out.push({ id: "armyfood", level: starving ? "red" : "amber", icon: "army/attrition", count: hungryArmies.length, title: starving ? "Armies starving" : "Armies low on food",
      text: starving ? "An army's wagons are empty: its men die and desert every day. Bring it within reach of your land, or forage in enemy land." : "An army has under 10 days of food. Bring it within reach of a supply line before its wagons run dry.", go: { army: hungryArmies[0]!.id } });
  }
  // v0.5.0: drought on your land; armies held up by snow or floods.
  const dry = mine.filter((c) => countyDrought(state, c) >= DROUGHT_WARN && (state.counties[c]!.holdings.length || state.counties[c]!.worked));
  if (dry.length) out.push({ id: "drought", level: "amber", icon: "weather/drought", count: dry.length, title: "Drought",
    text: `${dry.map((c) => countyName(state, c)).slice(0, 4).join(", ")}${dry.length > 4 ? "…" : ""}: little rain this season — harvests fall by up to ${Math.round(DROUGHT_HARVEST_LOSS * 100)} %. Fill the granaries, keep gold to buy food.`, go: { county: dry[0]! } });
  const stuck = armiesOf(state, p.id).filter((a) => a.blocked);
  if (stuck.length) out.push({ id: "blocked", level: "amber", icon: stuck[0]!.blocked === "pass" ? "weather/pass_closed" : "weather/flood", count: stuck.length, title: stuck.some((a) => a.blocked === "pass") ? "Passes closed" : "Rivers in flood",
    text: `${stuck.length} of your armies ${stuck.length === 1 ? "is" : "are"} held up by snow in the passes or rivers in flood. They move on when the weather clears; a road's bridge crosses a flood.`, go: { army: stuck[0]!.id } });
  // Money.
  const net = p.income - p.upkeep;
  if (p.gold < 0) out.push({ id: "debt", level: "red", icon: "economy/debt", title: "In debt",
    text: `Treasury ${formatCount(p.gold)} gold. Armies lose morale and desert, and fight worse. Cut upkeep or make peace.`, go: { window: "economy" } });
  else if (net < 0 && p.gold < -net * 6) out.push({ id: "losing", level: "amber", icon: "economy/upkeep", title: "Losing gold",
    text: `${formatCount(net)} gold a month: ${Math.max(0, Math.floor(p.gold / -net))} months until the treasury is empty.`, go: { window: "economy" } });
  // Food running short.
  const acc = p.foodAcc;
  if (!hungry.length && acc && acc.grown < acc.eaten) {
    const months = foodStored(state, p.id) / Math.max(1, acc.eaten - acc.grown);
    if (months < 3) out.push({ id: "food", level: "amber", icon: "economy/granary", title: "Food running short",
      text: `Eating ${formatCount(acc.eaten - acc.grown)} more than you grow each month; stores last about ${months.toFixed(1)} months. Keep gold to buy food at the market.`, go: { window: "markets" } });
  }
  // At war with no army in the field.
  const wars = warsOf(state, p.id);
  if (wars.length && !armiesOf(state, p.id).length) out.push({ id: "noarmy", level: "amber", icon: "army/raise_army", title: "At war without an army",
    text: `${wars.length} war${wars.length > 1 ? "s" : ""} and no army raised. Raise your levies and men-at-arms.`, go: { window: "military" } });
  // Over the domain limit.
  const held = mine.reduce((s, c) => s + state.counties[c]!.holdings.filter((h) => h.kind !== "castle").length, 0);
  const lim = domainLimit(state, p);
  if (held > lim) out.push({ id: "domain", level: "amber", icon: "holdings/locked_slot", title: "Over the domain limit",
    text: `You hold ${held} settlements yourself; the limit is ${lim}. Income falls 4 % for each one over: grant some to knights as vassals.`, go: { window: "realm" } });
  // Opportunities.
  for (const tier of ["empire", "kingdom"] as const) {
    if (!highBlocker(state, p, tier)) {
      out.push({ id: tier, level: "green", icon: tier === "kingdom" ? "diplomacy/kingdom_crown" : "diplomacy/empire_crown", title: `Proclaim ${tier === "kingdom" ? "a kingdom" : "an empire"}`,
        text: `You hold enough ${tier === "kingdom" ? "duchies" : "kingdoms"} and gold: your rank would rise.`, go: { county: p.capital, tab: "titles" } });
      break;
    }
  }
  const duchyFrom = state.countyTitles.find((t) => t.holder === p.id && !duchyBlocker(state, p, t.id));
  if (duchyFrom) out.push({ id: "duchy", level: "green", icon: "diplomacy/duchy_coronet", title: "Form a duchy",
    text: `Your counties around ${countyName(state, duchyFrom.seat)} can be united into a duchy (+10 % tax).`, go: { county: duchyFrom.seat, tab: "titles" } });
  if (p.gold >= FIELD_COST * 2) {
    const towns = mine.filter((c) => state.counties[c]!.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle") && fieldsOf(state, c, true).length < fieldsAllowed(state, c));
    if (towns.length) out.push({ id: "fields", level: "green", icon: "buildings/clear_fields", count: towns.length, title: "Fields to clear",
      text: `${towns.map((c) => countyName(state, c)).slice(0, 4).join(", ")} could work more fields (${FIELD_COST} gold each): more food and room for people.`, go: { county: towns[0]! } });
  }
  const order: Record<Level, number> = { red: 0, amber: 1, green: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

export function renderAlerts(state: GameState): void {
  current = computeAlerts(state);
  const html = current.map((a) =>
    `<button type="button" class="alert ${a.level}" data-alert="${a.id}"${tipAttr(`<div class="tipTitle">${a.title}</div>${a.text}<div class="tipNote">Click to go there.</div>`)}><img src="${BASE}icons/${a.icon}.png" alt="" />${a.count && a.count > 1 ? `<i>${a.count}</i>` : ""}</button>`).join("");
  const el = document.getElementById("alerts")!;
  if (html !== last) {
    el.innerHTML = html;
    last = html;
  }
  // Beside an open window, not under it.
  const side = document.getElementById("sidePanel")!;
  el.style.left = side.classList.contains("hidden") ? "64px" : `${Math.round(side.getBoundingClientRect().right + 10)}px`;
}
