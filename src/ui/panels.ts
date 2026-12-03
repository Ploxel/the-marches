// Side panels (D-37..D-46, Phase 01.35): county view (with settling for
// unclaimed land), raise-army dialog, men-at-arms roster. One panel open at a
// time on the right. Static markup is rebuilt only when it changes so
// buttons and inputs stay usable.
import { availableLevies, armiesOf, countyTerrain, fortLevel, garrison, maxArmies, siegeDaysNeeded, supplyLimit } from "../sim/game/armies";
import { FUTURE_DISTRICTS, HOLDING_LEVEL_NAMES, HOLDING_UPGRADE, MAX_LEVEL, districtCost, districtSlots, districtsOf, holdingTier, levelOf, levelWeight } from "../sim/game/districts";
import { EMPTY_ICON, LOCK_ICON, holdingScene } from "./holdingArt";
import { MERC_UPKEEP_FACTOR, bandById, bandUpkeep, hireBlocker, hireCost, mercBands } from "../sim/game/mercs";
import { MAX_REGIMENT_LEVEL, regimentFull, upgradeRegimentBlocker, upgradeRegimentCost } from "../sim/game/actions";
import { HOLDING_DAYS, MAX_HOLDINGS_PER_COUNTY, TOWN_SPACING, buildBlocker, holdingBlocker, upgradeBlocker, buyBlocker, holdingCost, knightCap, manpowerOf, maxManpower, regimentCap, regimentCapParts, regimentsOfRealm, ownRegiments } from "../sim/game/actions";
import { charactersOf, commandersOf } from "../sim/game/characters";
import { LAND_USE_TEXT, countiesOf, countyName, countyPopCap, countyPopCapParts, countyPopGrowth, holdingStats, landUse, levyCap } from "../sim/game/counties";
import { SITE_TAGS, isSite, siteTags } from "../sim/game/sites";
import { Terrain } from "../sim/world/terrain";
import { FOOD_IMPROVEMENT, IMPROVEMENTS, IMPROVEMENT_UPKEEP, SECOND_OUTPUT, WORK_BOOST, foodBoost, improveBlocker, improvementEffect, improvementOptions, secondOutput, type ImprovementId } from "../sim/game/improvements";
import { PROSPECT_CHANCE, PROSPECT_COST, PROSPECT_DAYS, prospectBlocker, veinPeek } from "../sim/game/mines";
import { DERIVED, FOOD_RESOURCE_BONUS, GROUP_COLORS, GROUP_NAMES, SALE_SHARE, casillaOutput, resourceKnown, resourceOf } from "../sim/game/resources";
import { CASTLE_COST, CASTLE_RANGE, CASTLE_UPKEEP, castleCover } from "../sim/game/castles";
import { PEOPLE_PER_HOUSEHOLD, TIER_POP, tierName, townPopulations, townProfile, townSite } from "../sim/game/towns";
import { MAX_ROAD, ROAD_NAMES, ROAD_SPEED, roadBetween, roadBlocker, roadCost } from "../sim/game/roads";

const GUILD_LABEL: Record<string, string> = {
  market: "Market", food: "Food", textile: "Cloth", leather: "Leather", metal: "Metal", building: "Builders", brewing: "Brewing",
  pottery: "Pottery", inn: "Inns", luxury: "Luxury", learning: "Learning", religion: "Faith", military: "Watch", waterfront: "Waterfront",
  governance: "Halls", milling: "Mills",
};
import { atWar as realmAtWar, countyTax, countyTaxParts } from "../sim/game/economy";
import { partsTip, tipAttr } from "./tooltip";
import { SHIPS, SHIP_TYPES, isPort, shipBlocker } from "../sim/game/navy";
import { leviesAway } from "../sim/game/levies";
import { PORTRAIT_SVG, renderWindow, setMarketFocus } from "./windows";
import { weatherLine, weatherTip } from "./weatherUi";
import { DAYS_PER_MONTH } from "../sim/game/calendar";
import { CLAIM_DAYS, TOWN_REACH, claimBlocker, claimCost } from "../sim/game/territory";
import { BUILDINGS, BUILDING_IDS, CONVERT_COST, HOLDINGS, LEVY, REGIMENT_TYPES, UNITS } from "../sim/game/units";
import { titlesOf } from "../sim/game/duchies";
import { COUNTY_RADIUS, DUCHY_COST, DUCHY_MAX_COUNTIES, claimDuchyBlocker, countyTitleOf, duchyBlocker, duchyCandidates, duchyCountiesHeld, duchyOf, titleHeld } from "../sim/game/titles";
import { askName } from "./nameDialog";
import { TIER_ICONS, icon } from "./icon";
import { fold, initFolds } from "./fold";
import { FAMINE_DEATHS, GRANARY_MONTHS, granaryCap } from "../sim/game/food";
import { FOOD_PRICE, MARKET_PROFIT, marketHolder, marketOf } from "../sim/game/markets";
import { foodParts } from "./foodUi";
import { EMPIRE_COST, KINGDOM_COST, RANK_TITLE, claimHighBlocker, empireOf, highBlocker, highCandidates, highPartsHeld, highTitleList, kingdomOf, realmRank, type HighTier } from "../sim/game/highTitles";
import { FIELD_COST, FIELD_DAYS, fieldBlocker, fieldTown, fieldsAllowed, fieldsOf } from "../sim/game/fields";
import { LEVY_SHARE, TAX_SHARE, vassalTribute } from "../sim/game/economy";
import { GIFT_FAVOR, OBLIGATION_TEXT, WITHHOLD_BELOW, absorbBlocker, giftBlocker, giftCost, liegeOpinion, loyaltyLevyShare, loyaltyTributeShare, grantBlocker, offerVassalageBlocker, revokeBlocker, vassalageScore, VASSAL_ACCEPT, ABSORB_GOLD_PER_COUNTY } from "../sim/game/vassals";
import { blocArea, topLiege, vassalsOf } from "../sim/game/territory";
import type { BuildingId, CasusBelli, Command, GameState, HoldingKind, PactKind, PeaceKind, ShipType, War } from "../sim/game/types";
import {
  allies,
  casusBelli,
  cbGoal,
  cbLabel,
  declareBlocker,
  opinionFactors,
  pactBetween,
  pactBlocker,
  peaceBlocker,
  realmStrength,
  sideOf,
  truceBetween,
  warBetween,
  warsOf,
  warscore,
  warscoreParts,
} from "../sim/game/diplomacy";
import { bigStat, donut, legend, meter, sparkline, stackBar } from "./charts";
import { SUPPLY_LINE_STEPS } from "../sim/game/supply";
import { formatCount } from "../render/labels";
import { advantageTotal, battleOf, sideArmies, sideMen, sideMorale } from "../sim/game/battles";

type Issue = (cmd: Command) => void;
type Mode =
  | { kind: "county"; county: number }
  | { kind: "raise"; rally: number }
  | { kind: "maa" }
  | { kind: "battle"; battle: number }
  | { kind: "realm"; realm: number }
  | { kind: "war"; war: number }
  | { kind: "diplomacy" }
  | { kind: "window"; id: string }
  | null;

const TERRAIN_TEXT = ["Deep sea", "Coastal waters", "Desert", "Plains", "Grassland", "Forest", "Hills", "Mountains"];
const $ = (id: string) => document.getElementById(id)!;
let mode: Mode = null;
let built = "";
let issue: Issue = () => undefined;
let stateRef: GameState | null = null;
/** Settlement window: the holding tab shown (0 = the principal, −1 = found a new one) and the district picker. */
let holdingTab = 0;
let picking = false;

let onPlace: (county: number, kind: HoldingKind) => void = () => undefined;

export function initPanels(issueCommand: Issue, placeHolding: (county: number, kind: HoldingKind) => void): void {
  issue = issueCommand;
  onPlace = placeHolding;
  // pointerdown, not click: the panel may re-render between press and release.
  initFolds($("sidePanel"));
  $("sidePanel").addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!btn || (btn as HTMLButtonElement).disabled) return;
    onAction(btn.dataset.act!, btn.dataset.arg ?? "");
  });
}

export function openCounty(county: number, tab?: string): void {
  if (mode?.kind !== "county" || mode.county !== county) {
    holdingTab = 0;
    picking = false;
  }
  if (tab) countyTab = tab as CountyTab;
  mode = { kind: "county", county };
  built = "";
}
export function openRaise(rally: number): void {
  mode = { kind: "raise", rally };
  built = "";
}
export function openBattle(battle: number): void {
  mode = { kind: "battle", battle };
  built = "";
}
export function openMenAtArms(): void {
  mode = mode?.kind === "maa" ? null : { kind: "maa" };
  built = "";
}
export function openRealm(realm: number): void {
  mode = { kind: "realm", realm };
  built = "";
}
export function openWar(war: number): void {
  mode = { kind: "war", war };
  built = "";
}
export function openDiplomacy(): void {
  mode = mode?.kind === "diplomacy" ? null : { kind: "diplomacy" };
  built = "";
}
/** v0.5: the Markets window on a given market (clicked in the Markets map mode). */
export function openMarket(m: number): void {
  setMarketFocus(m);
  mode = { kind: "window", id: "markets" };
  built = "";
}
/** v0.3: a window of the left rail (windows.ts); clicking its button again closes it. */
export function openWindow(id: string): void {
  if (id === "diplomacy") return openDiplomacy();
  if (id === "markets") setMarketFocus(-1);
  mode = mode?.kind === "window" && mode.id === id ? null : { kind: "window", id };
}
/** Which rail window is open ("diplomacy" included), if any. */
/** The casilla whose window is open, or −1 (the map outlines its county title). */
export function openCountyId(): number {
  return mode?.kind === "county" ? mode.county : -1;
}

export function activeWindow(): string | null {
  return mode?.kind === "window" ? mode.id : mode?.kind === "diplomacy" ? "diplomacy" : null;
}
let selectArmyHook: (id: number) => void = () => undefined;
export function onSelectArmy(f: (id: number) => void): void {
  selectArmyHook = f;
}

export function closePanel(): void {
  mode = null;
  built = "";
}

function onAction(act: string, arg: string): void {
  if (!stateRef) return;
  switch (act) {
    case "close":
      closePanel();
      break;
    case "claim":
      if (mode?.kind === "county") issue({ kind: "claim", county: mode.county });
      break;
    case "build":
      if (mode?.kind === "county") {
        const [b, h] = arg.split(":");
        issue({ kind: "build", county: mode.county, building: b as never, holding: Number(h) });
        picking = false;
      }
      break;
    case "upgrade":
      if (mode?.kind === "county") issue({ kind: "upgradeHolding", county: mode.county, holding: Number(arg) });
      break;
    case "htab":
      holdingTab = arg === "new" ? -1 : Number(arg);
      picking = false;
      built = "";
      return;
    case "picker":
      picking = !picking;
      built = "";
      return;
    case "road":
      if (mode?.kind === "county") issue({ kind: "buildRoad", a: mode.county, b: Number(arg) });
      break;
    case "ship":
      if (mode?.kind === "county") issue({ kind: "buildShip", county: mode.county, ship: arg as ShipType });
      break;
    case "convert":
      if (mode?.kind === "county") issue({ kind: "convert", county: mode.county, holding: arg as HoldingKind });
      break;
    case "place":
      // v0.5 casillas: a casilla is one cell, so the settlement goes straight onto it.
      if (mode?.kind === "county") issue({ kind: "foundHolding", county: mode.county, cell: stateRef.geo.counties[mode.county]!.seat, holding: arg as HoldingKind });
      void onPlace;
      return;
    case "clearFields":
      if (mode?.kind === "county") issue({ kind: "clearFields", county: mode.county });
      break;
    case "abandonFields":
      if (mode?.kind === "county") issue({ kind: "abandonFields", county: mode.county });
      break;
    case "formDuchy": {
      const t = stateRef.countyTitles[Number(arg)];
      if (t) askName("Form a duchy", `Duchy of ${stateRef.realms[stateRef.playerId]!.name}`, "Name your new duchy. You can rename it later while you hold it.", (name) => issue({ kind: "createDuchy", title: t.id, name }));
      return;
    }
    case "formHigh": {
      const tier = arg as HighTier;
      const p = stateRef.realms[stateRef.playerId]!;
      const where = p.name;
      askName(tier === "kingdom" ? "Proclaim a kingdom" : "Proclaim an empire", `${tier === "kingdom" ? "Kingdom" : "Empire"} of ${where}`, "Name your new title. You can rename it later while you hold it.", (name) => issue({ kind: "createHighTitle", tier, name }));
      return;
    }
    case "claimHigh": {
      const [tier, id] = arg.split(":") as [HighTier, string];
      issue({ kind: "claimHighTitle", tier, id: Number(id) });
      break;
    }
    case "rename": {
      const [tier, id] = arg.split(":") as ["county" | "duchy" | "kingdom" | "empire" | "realm", string];
      const n = Number(id);
      const cur = tier === "realm" ? stateRef.realms[n]!.name : tier === "county" ? stateRef.countyTitles[n]!.name : tier === "duchy" ? stateRef.duchies[n]!.name : highTitleList(stateRef, tier)[n]!.name;
      askName(tier === "realm" ? "Rename your realm" : "Rename the title", cur, "Titles keep their names while you hold them; if you lose one, its new holder may rename it.", (name) => issue({ kind: "renameTitle", tier, id: Number(id), name }));
      return;
    }
    case "raiseHere":
      if (mode?.kind === "county") openRaise(mode.county);
      return;
    case "realm":
      openRealm(Number(arg));
      return;
    case "winRaise": {
      const cap = stateRef.realms[stateRef.playerId]!.capital;
      if (cap >= 0) openRaise(cap);
      return;
    }
    case "winMaa":
      openMenAtArms();
      return;
    case "mint":
      issue({ kind: "mint" });
      break;
    case "sellBullion":
      issue({ kind: "sellBullion" });
      break;
    case "improve":
      if (mode?.kind === "county") issue({ kind: "improve", casilla: mode.county, improvement: arg as ImprovementId });
      break;
    case "prospect":
      if (mode?.kind === "county") issue({ kind: "prospect", casilla: mode.county });
      break;
    case "openWin":
      openWindow(arg);
      return;
    case "ctab":
      countyTab = arg as CountyTab;
      break;
    case "selectArmy":
      selectArmyHook(Number(arg));
      return;
    case "war":
      openWar(Number(arg));
      return;
    case "declare":
      if (mode?.kind === "realm") {
        const cb: CasusBelli = arg === "subjugate" ? { kind: "subjugate" } : arg.startsWith("duchy:") ? { kind: "duchy", duchy: Number(arg.slice(6)) } : arg.startsWith("march:") ? { kind: "march", casilla: Number(arg.slice(6)) } : { kind: "county", title: Number(arg) };
        issue({ kind: "declareWar", target: mode.realm, cb });
      }
      break;
    case "pact":
      if (mode?.kind === "realm") issue({ kind: "proposePact", target: mode.realm, pact: arg as PactKind });
      break;
    case "breakPact":
      if (mode?.kind === "realm") issue({ kind: "breakPact", target: mode.realm });
      break;
    case "peace":
      if (mode?.kind === "war") issue({ kind: "peace", war: mode.war, offer: arg as PeaceKind });
      break;
    case "title":
      issue({ kind: "createTitle", duchy: Number(arg) });
      break;
    case "grant":
      if (mode?.kind === "county") issue({ kind: "grantCounty", county: mode.county, knight: Number(arg) });
      break;
    case "revoke":
      if (mode?.kind === "county") issue({ kind: "revokeCounty", county: mode.county });
      break;
    case "offerVassal":
      if (mode?.kind === "realm") issue({ kind: "offerVassalage", target: mode.realm });
      break;
    case "oblig":
      if (mode?.kind === "realm") issue({ kind: "setObligation", vassal: mode.realm, level: Number(arg) as 0 | 1 | 2 });
      break;
    case "gift":
      issue({ kind: "giftVassal", vassal: Number(arg) });
      break;
    case "feast":
      issue({ kind: "holdFeast" });
      break;
    case "absorb":
      if (mode?.kind === "realm") issue({ kind: "absorbVassal", vassal: mode.realm });
      break;
    case "buy":
      issue({ kind: "buyRegiment", type: arg as never });
      break;
    case "hireMerc":
      issue({ kind: "hireMercs", band: Number(arg) });
      break;
    case "dismissMerc":
      issue({ kind: "dismissMercs", band: Number(arg) });
      break;
    case "upgradeReg":
      issue({ kind: "upgradeRegiment", regiment: Number(arg) });
      break;
    case "raise": {
      if (mode?.kind !== "raise") return;
      const share = Number((document.getElementById("raiseLevy") as HTMLInputElement).value) / 100;
      const regiments = [...document.querySelectorAll<HTMLInputElement>("#raiseRegs input:checked")].map((i) => Number(i.value));
      const commander = Number((document.getElementById("raiseCmd") as HTMLSelectElement).value);
      issue({ kind: "raise", county: mode.rally, levyShare: share, regiments, commander });
      closePanel();
      return;
    }
  }
  built = "";
}

const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
const bar = (pct: number, color: string) =>
  `<div class="bar small"><div class="barFill" style="width:${Math.max(0, Math.min(100, pct))}%;background:${color}"></div></div>`;

function header(title: string, sub: string, color?: number): string {
  return `<div class="spHead">${color !== undefined ? `<div class="banner" style="background:${hex(color)}"></div>` : ""}
    <div><div class="spTitle serif">${title}</div><div class="spSub">${sub}</div></div>
    <button class="spClose" data-act="close" title="Close (Esc)"><img src="${import.meta.env.BASE_URL}icons/ui/close.png" alt="✕" /></button></div>`;
}

function renderCounty(state: GameState, id: number): string {
  const geo = state.geo.counties[id]!;
  const county = state.counties[id]!;
  const ownerId = state.countyOwner[id]!;
  const owner = ownerId ? state.realms[ownerId]! : null;
  const player = state.realms[state.playerId]!;
  const mine = ownerId === state.playerId;
  const holding = holdingStats(county, state);
  const terrain = TERRAIN_TEXT[countyTerrain(state, id)] ?? "";
  const km2 = Math.round(geo.area * state.world.kmPerTile ** 2);
  if (!owner) {
    const claim = state.claims.find((c) => c.county === id);
    let html = header(geo.name, `Unclaimed cell · ${terrain} · ${formatCount(km2)} km²`);
    html += resourceRow(state, id);
    html += siteRow(state, id);
    html += duchySection(state, id);
    html += `<div class="spRow"><span>Development</span><b>${county.development.toFixed(1)}</b></div>`;
    html += `<div class="spRow"><span>Fertility</span><b>${geo.fertility.toFixed(1)}</b></div>`;
    // v0.5: a town drawing this cell in (passive spread).
    for (let t = 0; t < state.counties.length; t++) {
      const sp = state.counties[t]!.spread;
      if (!sp || sp.cell !== id) continue;
      const by = state.realms[state.countyOwner[t]!]!;
      html += `<div class="spRow"${tipAttr(`<div class="tipTitle">Spreading</div>Towns draw in the free land within three cells of them, one cell at a time — faster for bigger, higher-level towns. On the map: a green dot with a filling ring; yellow dots are free land your towns could take next.`)}><span>${countyName(state, t)} (${by.name}) spreads here</span>${bar(sp.progress * 100, "#6fbf4a")}<b>${Math.round(sp.progress * 100)}%</b></div>`;
    }
    if (claim) {
      const by = state.realms[claim.realm]!;
      html += `<div class="spRow"><span>Settlers of ${by.name}</span>${bar(100 - (claim.daysLeft / CLAIM_DAYS) * 100, hex(by.color))}<b>${claim.daysLeft}d</b></div>`;
    } else {
      const why = claimBlocker(state, player, id);
      html += `<button class="spBtn wide primary" data-act="claim" ${why ? "disabled" : ""} title="${why ?? ""}">Send settlers<small>${claimCost(player)} gold · ${CLAIM_DAYS} days</small></button>`;
      if (why) html += `<div class="spSub">${why}</div>`;
    }
    return html;
  }
  const capital = owner.capital === id;
  // v0.5 design pass: the essentials up top; the rest in sections that fold (remembered).
  let html = header(geo.name, `${county.holdings.length ? holding.label : LAND_USE_TEXT[landUse(state, county)]}${capital ? " · Capital" : ""} · ${owner.name} · ${terrain}`, owner.color);
  if (county.occupier) {
    const occ = state.realms[county.occupier]!;
    html += `<div class="spWarn" style="border-color:${hex(occ.color)}">Occupied by ${occ.name} — yields nothing to its owner until peace.</div>`;
  }
  if (!mine) html += `<button class="spBtn wide" data-act="realm" data-arg="${ownerId}">${owner.liege === state.playerId ? "Your vassal" : "Diplomacy with"} ${owner.name}</button>`;
  html += holderStrip(state, id);
  const cap = countyPopCap(state, county);
  const growth = countyPopGrowth(state, county, owner.kind !== "minor" && realmAtWar(state, owner)) * DAYS_PER_MONTH;
  const moved = (county.moved ?? 0) * (DAYS_PER_MONTH / 7);
  const total = growth + moved;
  const sign = (x: number) => `${x >= 0 ? "+" : ""}${formatCount(x)}`;
  const why = [
    `<b>Births over deaths</b> ${sign(growth)}/month${county.population > cap ? " (hunger: more people than the land feeds)" : ""}`,
    `<b>Migration and refugees</b> ${sign(moved)}/month (last week)`,
    county.devastation ? `<b>War damage</b> ${Math.round((county.devastation ?? 0) * 100)} % — burned fields and stores; heals in about a year of peace` : "",
  ].filter(Boolean).join("<br>");
  const popTip = partsTip("People the land feeds", countyPopCapParts(state, county), cap, "people",
    `Now ${formatCount(county.population)}.<br>${why}<br>Growth is slow (a few % a year at most); new towns fill mostly by migration from towns connected to them.`, 0);
  html += `<div class="spRow"${tipAttr(popTip)}><span>Population <span class="rate">${sign(total)}/mo</span></span><b>${formatCount(county.population)} / ${formatCount(cap)}</b></div>`;
  html += granaryRow(state, id);
  // v0.5: the town's passive spread — what it is drawing in, or why it isn't growing.
  if (county.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle")) {
    const sp = county.spread;
    const tip = `<div class="tipTitle">Passive spread</div>A town draws in the free land within ${TOWN_REACH} cells of it, one cell at a time (two to three months each, faster for bigger, higher-level towns). On the map, zoomed in: a green dot with a filling ring for the cell being drawn in, small yellow dots for the free land your towns can still take. Beyond their reach, found new towns or send settlers.`;
    html += sp
      ? `<div class="spRow"${tipAttr(tip)}><span>Spreading to ${countyName(state, sp.cell)}</span>${bar(sp.progress * 100, "#6fbf4a")}<b>${Math.round(sp.progress * 100)}%</b></div>`
      : `<div class="spRow"${tipAttr(tip)}><span>Spreading</span><b class="spSub">no free land within ${TOWN_REACH} cells</b></div>`;
  }
  let land = resourceRow(state, id) + improvementRow(state, id) + siteRow(state, id) + landRow(state, id, mine);
  land += `<div class="spRow"${tipAttr(weatherTip(state, id, state.playerId))}><span>Weather</span><b>${weatherLine(state, id)}</b></div>`;
  if (county.devastation && county.devastation > 0.02) land += `<div class="spRow"><span>War damage</span>${bar(county.devastation * 100, "#d0573f")}<b>${Math.round(county.devastation * 100)}%</b></div>`;
  land += `<div class="spRow"><span>Area</span><b>${formatCount(km2)} km²</b></div>`;
  html += fold("land", "Land", land, true);
  // v0.2 living towns: who lives here and what they do (from the population alone).
  let life = "";
  if (county.population > 0) {
    const pops = townPopulations(county);
    const built = county.holdings.filter((h) => h.daysLeft <= 0);
    if (!built.length) life += `<div class="spSub">Farmsteads across the land; a hamlet of ${formatCount(pops[0]!)} at ${countyName(state, id)}.</div>`;
    built.forEach((h, k) => {
      const site = townSite(state, h.cell);
      const p = townProfile(pops[k]!, h.id * 13 + 5, county.kind, site); // same seed, kind and site as the map (markers.ts)
      const where = [site.coast ? "coast" : "", site.river ? "river" : "", site.climate !== "temperate" ? site.climate : ""].filter(Boolean).join(" · ");
      life += `<div class="spRow"><span>${h.name}${where ? ` <span class="spSub">${where}</span>` : ""}</span><b>${tierName(p.tier)} · ${formatCount(p.population)}</b></div>`;
      life += `<div class="spSub">Clergy ${p.clergy} · watchmen ${p.watch} · noble households ${p.nobles}</div>`;
      // Trades by guild, the most numerous first.
      const byGuild = new Map<string, string[]>();
      for (const t of p.trades) byGuild.set(t.guild, [...(byGuild.get(t.guild) ?? []), `${t.name} ${t.count}`]);
      const lines = [...byGuild.entries()].map(([g, list]) => `<b>${GUILD_LABEL[g] ?? g}</b> ${list.join(", ")}`);
      if (lines.length) life += `<div class="spSub" style="line-height:1.45">${lines.slice(0, 7).join("<br>")}${lines.length > 7 ? `<br>+${lines.length - 7} more guilds` : ""}</div>`;
      const away = leviesAway(state).get(id) ?? 0;
      if (k === 0 && away >= 1) life += `<div class="spSub">${formatCount(away)} men are away at war; their fields yield less until they come home.</div>`;
      else if (k === 0 && county.peak > county.population * 1.05) life += `<div class="spSub" style="color:var(--red)">Empty homes of ${formatCount(county.peak - county.population)} people stand in ruins.</div>`;
    });
  }
  html += fold("life", "Life", life, false, `${formatCount(county.population / PEOPLE_PER_HOUSEHOLD)} households`);
  // v0.5 design pass (user): the cell window in tabs — overview, settlement, titles, orders.
  const overview = html;
  // Roads and the shipyard, then orders: each in its own fold.
  let mark = html.length;
  // Roads (v0.2): one per neighbouring county; they carry bridges, speed armies and bring trade.
  if (mine) {
    // v0.4 navy: a port's shipyard.
    if (isPort(state, id)) {
      const yard = county.shipyard;
      html += `<div class="spSection">Shipyard <span class="spSub">— ${yard ? `${SHIPS[yard.type].label} on the slipway, ${yard.daysLeft} days` : "a port on the sea routes"}</span></div>`;
      html += `<div class="spGrid">` + SHIP_TYPES.map((t) => {
        const why = shipBlocker(state, player, id, t);
        const st = SHIPS[t];
        const tip = `<div class="tipTitle">${st.label}</div>${st.blurb}<table><tr><td>Attack</td><td>${st.attack}</td></tr><tr><td>Hull</td><td>${st.hull}</td></tr><tr><td>Speed</td><td>${st.speed} km/day</td></tr><tr><td>Carries</td><td>${st.capacity} men</td></tr><tr><td>Upkeep</td><td>${st.upkeep}/mo</td></tr></table>`;
        return `<button class="spBtn" data-act="ship" data-arg="${t}" ${why ? "disabled" : ""}${tipAttr(tip + (why ? `<div class="tipNote">${why}</div>` : ""))}>${icon(`navy/${t}`, "shipIcon")}${st.label}<small>${st.cost}g · ${st.days}d</small></button>`;
      }).join("") + `</div>`;
    }
    const land = state.links[id]!.filter((l) => !l.sea);
    if (land.length) {
      html += `<div class="spSection">Roads <span class="spSub">— to the neighbouring cells</span></div>`;
      for (const l of land) {
        const road = roadBetween(state, id, l.to);
        const level = road?.level ?? 0;
        const cross = l.river === 3 ? "great river" : l.river === 2 ? "river" : l.river === 1 ? "ford" : l.water ? "shallows" : "";
        const crossTip = l.river === 3 ? "Impassable without a road: every road carries its bridge." : cross ? "Slows armies unless a road bridges it." : "";
        const now = road?.building ? `${ROAD_NAMES[road.building.level]} · ${road.building.daysLeft}d` : level ? ROAD_NAMES[level] : "No road";
        const why = roadBlocker(state, player, id, l.to);
        const next = Math.min(MAX_ROAD, level + 1);
        const cost = roadCost(state, l, id, next);
        const label = level >= MAX_ROAD ? "Royal road" : level ? `Raise to ${ROAD_NAMES[next]}` : `Build ${ROAD_NAMES[1]}`;
        html += `<div class="spRow" title="${crossTip}"><span>${countyName(state, l.to)}${cross ? ` <span class="spSub" style="color:${l.river === 3 ? "var(--red)" : "inherit"}">${cross}</span>` : ""}</span><b>${now}</b></div>`;
        if (!road?.building && level < MAX_ROAD) {
          html += `<button class="spBtn wide" data-act="road" data-arg="${l.to}" ${why ? "disabled" : ""} title="${why ?? `${Math.round(l.km)} km · armies ×${ROAD_SPEED[next]} speed · +trade`}">${label}<small>${cost.gold}g · ${cost.days}d</small></button>`;
        }
      }
    }
  }
  html = html.slice(0, mark) + fold("roads", "Roads and shipyard", html.slice(mark), false);
  mark = html.length;
  if (mine) {
    if (county.holdings.some((h) => h.daysLeft <= 0)) {
    html += `<div class="spSection">Convert principal settlement</div><div class="spGrid">`;
    for (const k of Object.keys(HOLDINGS) as HoldingKind[]) {
      if (k === county.kind) continue;
      const h = HOLDINGS[k];
      html += `<button class="spBtn" data-act="convert" data-arg="${k}" ${player.gold < CONVERT_COST ? "disabled" : ""} title="Tax ×${h.tax} · Levies ×${h.levy} · Defence ×${h.defence}">To ${h.label}<small>${CONVERT_COST}g</small></button>`;
    }
    html += `</div>`;
    }
    // v0.5.0: improve the land.
    const opts = improvementOptions(state, id);
    if (opts.length && !county.improvement) {
      html += `<div class="spSection">Improve the land <span class="spSub">— one per cell</span></div><div class="spGrid">`;
      for (const imp of opts) {
        const def = IMPROVEMENTS[imp];
        const why = improveBlocker(state, player, id, imp);
        const effect = improvementEffect(state, id, imp) === "boost" ? `Works the ${resourceOf(state, id)!.name.toLowerCase()} here ${Math.round((WORK_BOOST - 1) * 100)} % harder.` : `Adds ${def.adds} as a second output (${SECOND_OUTPUT}/month).`;
        html += `<button class="spBtn" data-act="improve" data-arg="${imp}" ${why ? "disabled" : ""}${tipAttr(`<div class="tipTitle">${def.label}</div>${def.blurb}<br>${effect} Upkeep ${IMPROVEMENT_UPKEEP}/month.${why ? `<div class="tipNote">${why}</div>` : ""}`)}>${icon(`buildings/${imp}`)}${def.label}<small>${def.cost}g · ${def.days}d</small></button>`;
      }
      html += `</div>`;
    }
    html += `<button class="spBtn wide" data-act="raiseHere">Raise army here</button>`;
    // v0.5 mines: send prospectors into hills and mountains with nothing found yet.
    const t = state.world.terrain[state.geo.counties[id]!.seat]!;
    const busy = (state.prospects ?? []).find((p) => p.casilla === id);
    if ((t === Terrain.Hills || t === Terrain.Mountains) && !resourceOf(state, id)) {
      const why = prospectBlocker(state, player, id);
      html += busy
        ? `<div class="spRow"><span>${icon("buildings/prospect")} Prospectors at work</span><b>${Math.max(0, busy.done - state.tick)} days</b></div>`
        : `<button class="spBtn wide" data-act="prospect" ${why ? "disabled" : ""}${tipAttr(`<div class="tipTitle">Prospect</div>Send prospectors into the rock for ${PROSPECT_DAYS} days. About ${Math.round(PROSPECT_CHANCE * 100)} % of the time they strike a vein — iron, tin, copper, silver, gold or rarer, by what the rock here holds.${why ? `<div class="tipNote">${why}</div>` : ""}`)}>${icon("buildings/prospect")}Prospect for ore<small>${PROSPECT_COST}g · ${PROSPECT_DAYS}d</small></button>`;
    }
    // D-66: grant the county to a knight, who becomes your vassal.
    if (!capital) {
      const knights = charactersOf(state, player.id).filter((c) => c.role === "knight");
      if (knights.length) {
        html += `<div class="spSection">Grant to a knight <span class="spSub">— they rule it as your vassal</span></div><div class="spGrid">`;
        for (const k of knights) {
          const why = grantBlocker(state, player, id, k.id);
          html += `<button class="spBtn" data-act="grant" data-arg="${k.id}" ${why ? "disabled" : ""} title="${why ?? "Frees a domain slot; they pay tribute and send levies."}">${k.name.split(" ")[0]}<small>Martial ${k.martial}</small></button>`;
        }
        html += `</div>`;
      }
    }
  } else if (owner.liege === state.playerId) {
    const why = revokeBlocker(state, player, id);
    html += `<button class="spBtn wide danger" data-act="revoke" ${why ? "disabled" : ""} title="${why ?? "Every vassal will resent it (tyranny −40)."}">Revoke this county<small>tyranny with all your vassals</small></button>`;
  }
  html = html.slice(0, mark) + fold("orders", "Orders", html.slice(mark), true);
  const orders = html.slice(overview.length);
  const tabs: [CountyTab, string][] = [["overview", "Overview"], ["settlement", "Settlement"], ["titles", "Titles"], ["orders", "Orders"]];
  const bodies: Record<CountyTab, string> = {
    overview: overview.slice(headerEnd(overview)),
    settlement: holdingView(state, id, mine || owner.kind !== "minor"),
    titles: duchySection(state, id),
    orders: orders || `<div class="spSub">Nothing to order here.</div>`,
  };
  return overview.slice(0, headerEnd(overview))
    + `<div class="cTabs">${tabs.map(([k, label]) => `<button class="cTab${k === countyTab ? " on" : ""}" data-act="ctab" data-arg="${k}">${label}</button>`).join("")}</div>`
    + bodies[countyTab];
}

type CountyTab = "overview" | "settlement" | "titles" | "orders";
let countyTab: CountyTab = "overview";
/** End of the window's header block (the tabs go right under it). */
function headerEnd(html: string): number {
  const i = html.indexOf('<button class="spClose"');
  const j = html.indexOf("</div>", i);
  return j < 0 ? 0 : j + 6;
}

const DISTRICT_EFFECT: Record<BuildingId, (w: number, level: number) => string> = {
  farms: (w) => `+${formatCount(1500 * w)} room for people · +${Math.round(30 * w)} % development`,
  barracks: (w) => `+${Math.round(50 * w)} % levies · +1 regiment cap`,
  walls: (w, l) => `Fort +${1 + l} · garrison +${Math.round(80 * w)} %`,
  market: (w) => `+${Math.round(35 * w)} % tax`,
  stables: () => `−30 % cavalry upkeep across the realm`,
};

const stat = (label: string, value: string, tip: string) => `<div class="hStat"${tipAttr(`<div class="tipTitle">${label}</div>${tip}`)}><span>${label}</span><b>${value}</b></div>`;

/** v0.5: is this land worked, and by which town — and the button to clear or abandon fields. */
function landRow(state: GameState, id: number, mine: boolean): string {
  const c = state.counties[id]!;
  const p = state.realms[state.playerId]!;
  if (c.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle")) {
    const n = fieldsOf(state, id).length;
    return `<div class="spRow"${tipAttr(`<div class="tipTitle">Worked fields</div>A town grows on the land it works. Clear fields on your land within two cells of it; more with each level of the town.`)}><span>Land</span><b>works ${n}/${fieldsAllowed(state, id)} fields</b></div>`;
  }
  if (c.holdings.length) return "";
  const town = fieldTown(state, id);
  let html = "";
  if (c.worked) html += `<div class="spRow"><span>Land</span><b>Fields of ${town >= 0 ? countyName(state, town) : "—"}</b></div>`;
  else if (c.fieldWorks) html += `<div class="spRow"><span>Land</span><b>Clearing fields · ${c.fieldWorks.daysLeft}d</b></div>`;
  else html += `<div class="spRow"${tipAttr(`<div class="tipTitle">Unworked land</div>Yours, but nobody lives or farms here. Found a town, or clear fields for a town of yours within two cells.`)}><span>Land</span><b class="spSub">unworked</b></div>`;
  if (!mine) return html;
  if (c.worked || c.fieldWorks) return html + `<button class="spBtn wide" data-act="abandonFields">Let the fields go wild<small>the town loses them</small></button>`;
  const why = fieldBlocker(state, p, id);
  return html + `<button class="spBtn wide" data-act="clearFields" ${why ? "disabled" : ""} title="${why ?? `Feeds ${town >= 0 ? countyName(state, town) : "the nearest town"}: more people and tax there.`}">Clear fields<small>${why ?? `${FIELD_COST} gold · ${FIELD_DAYS} days`}</small></button>`;
}

/** v0.5: one of the user's painted icons. */
const iconImg = (group: string, id: string) => `<img src="${import.meta.env.BASE_URL}icons/${group}/${id}.png" alt="" />`;

/** v0.5: the casilla's natural resource — what it is, what it is worth, and whether it is worked. */
function resourceRow(state: GameState, id: number): string {
  const r = resourceOf(state, id);
  if (!r) return `<div class="spRow"><span>Resource</span><b class="spSub">none</b></div>`;
  if (!resourceKnown(state, id)) return `<div class="spRow"${tipAttr(`<div class="tipTitle">Unknown</div>Something may lie here. Settle the cell to find out.`)}><span>Resource</span><b class="spSub">unknown</b></div>`;
  const units = casillaOutput(state, id);
  const derived = Object.values(DERIVED).filter((d) => d.from === r.id).map((d) => d.name.toLowerCase());
  const use = r.group === "food" ? `Food: worked, it feeds its town ${Math.round((FOOD_RESOURCE_BONUS - 1) * 100)} % more.` : `Sold to traders at ${Math.round(SALE_SHARE * 100)} % of its price until markets exist.`;
  const vein = r.work === "mine" ? veinPeek(state, id) : 0;
  const veinNote = vein ? `<br>The vein holds about ${Math.round(vein)} more units${units ? ` — ${Math.round(vein / units / 12)} years at this pace` : ""}. When it runs out, the mine is gone.` : "";
  const tip = `<div class="tipTitle">${r.name}</div>${GROUP_NAMES[r.group]} · base price ${r.price} gold${derived.length ? ` · also gives ${derived.join(", ")}` : ""}<br>${r.group === "coin" ? `Coin metal: it piles up as bullion, to mint or sell (Economy window).` : use}<br>${units ? `Yields ${units.toFixed(2)} a month.` : "Not worked yet: found a town here or work the land."}${veinNote}`;
  const [cr, cg, cb] = GROUP_COLORS[r.group];
  return `<div class="spRow resRow"${tipAttr(tip)}><span>Resource</span><b><img class="resIcon" src="${import.meta.env.BASE_URL}icons/resources/${r.id}.png" alt="" style="border-color:rgb(${cr},${cg},${cb})" />${r.name}${units ? ` <span class="spSub">${units.toFixed(1)}/mo</span>` : ""}${vein && units && vein / units < 36 ? ` <span class="spSub" style="color:var(--red)">vein ${Math.round(vein / units)} mo</span>` : ""}</b></div>`;
}

/** v0.5.0: the improvement on the cell, built or being built, and what it gives. */
function improvementRow(state: GameState, id: number): string {
  const im = state.counties[id]!.improvement;
  if (!im) return "";
  const def = IMPROVEMENTS[im.id];
  if (im.daysLeft > 0) return `<div class="spRow"><span>${icon(`buildings/${im.id}`)} ${def.label}</span>${bar((1 - im.daysLeft / def.days) * 100, "#c9a55a")}<b>${im.daysLeft} d</b></div>`;
  const effect = improvementEffect(state, id, im.id);
  const second = secondOutput(state, id);
  const what = effect === "boost" ? `works the ${resourceOf(state, id)!.name.toLowerCase()} ${Math.round((WORK_BOOST - 1) * 100)} % harder` : second ? `adds ${second.name.toLowerCase()} (${SECOND_OUTPUT}/mo)` : "gives nothing here";
  return `<div class="spRow"${tipAttr(`<div class="tipTitle">${def.label}</div>${def.blurb}<br>Here it ${what}.${foodBoost(state, id) > 1 ? ` Its town is fed ${Math.round((FOOD_IMPROVEMENT - 1) * 100)} % more from this land.` : ""} Upkeep ${IMPROVEMENT_UPKEEP} gold/month. War can burn it.`)}><span>${icon(`buildings/${im.id}`)} ${def.label}</span><b class="spSub">${what}</b></div>`;
}

/** v0.5: a settlement's granary and last month's food, and its market. */
function granaryRow(state: GameState, id: number): string {
  const c = state.counties[id]!;
  const m = marketOf(state, id);
  let out = "";
  if (c.foodAcc) {
    const a = c.foodAcc;
    const cap = granaryCap(c, a.eaten);
    const net = a.grown - a.eaten;
    const hungry = (c.hunger ?? 0) > 0.01;
    const note = `This town feeds on its own cell and the fields it works. Its granary holds ${GRANARY_MONTHS} months of food, +1 per settlement level. A surplus fills it, then the realm's stores, then is sold; a shortfall is taken back the same way.${hungry ? `<br><b>Famine:</b> ${Math.round((c.hunger ?? 0) * 100)} % of its people went unfed last month; ${Math.round(FAMINE_DEATHS * 100)} % of them die and the town stops growing.` : ""}`;
    out += `<div class="spRow"${tipAttr(partsTip("Food last month", foodParts(a), net, "net", note, 0))}><span>Granary <span class="rate" style="${net < 0 ? "color:var(--red)" : ""}">${net >= 0 ? "+" : ""}${formatCount(net)}/mo</span></span>${bar(((c.food ?? 0) / Math.max(1, cap)) * 100, hungry ? "#d0573f" : "#c9a55a")}<b>${formatCount(c.food ?? 0)} / ${formatCount(cap)}</b></div>`;
  }
  if (m && (c.foodAcc || m.centre === id)) {
    const holder = state.realms[marketHolder(state, m)];
    out += `<div class="spRow"${tipAttr(`<div class="tipTitle">${m.name}</div>Food ×${(m.foodPrice / FOOD_PRICE).toFixed(2)} price · trade ${formatCount(m.trade)} gold last month. ${Math.round(MARKET_PROFIT * 100)} % of the trade is profit, shared by influence; the market town is held by ${holder?.alive ? holder.name : "nobody"}, whose influence is boosted. Influence and prices in the Markets window.`)}><span>Market</span><b>${m.centre === id ? "★ " : ""}${m.name}</b></div>`;
  }
  return out;
}

/** v0.5: what draws (or doesn't draw) settlers to this casilla. */
function siteRow(state: GameState, id: number): string {
  const tags = siteTags(state, id);
  if (!isSite(state, id)) {
    return `<div class="spRow"${tipAttr(`<div class="tipTitle">Ordinary land</div>A town can still be founded here, but towns on a site (the best spot around with a river, a harbour, rich soil or ore) grow bigger.`)}><span>Site</span><b class="spSub">ordinary${tags.length ? ` · ${tags.join(" · ")}` : ""}</b></div>`;
  }
  const notes = SITE_TAGS.filter((t) => (state.sites[id]! & t.bit)).map((t) => `<b>${t.label}</b>: ${t.note}`).join("<br>");
  return `<div class="spRow"${tipAttr(`<div class="tipTitle">Good site</div>A town here grows bigger.<br>${notes}`)}><span>Site</span><b style="color:var(--gold)">◈ ${tags.join(" · ")}</b></div>`;
}

/** CK3 holder strip: who holds the county and how it is doing. */
function holderStrip(state: GameState, id: number): string {
  const county = state.counties[id]!;
  const owner = state.realms[state.countyOwner[id]!]!;
  const ctl = Math.round(county.control);
  let h = `<div class="hHolder"><div class="hPortrait" style="border-color:${hex(owner.color)}">${PORTRAIT_SVG}</div><div class="hStats">`;
  h += stat("Control", `<span style="color:${ctl < 60 ? "var(--red)" : "inherit"}">${ctl}%</span>`, "Below 100 % the county pays less tax and gives fewer levies. Grows each week; faster with your army here and with a temple.");
  h += stat("Development", county.development.toFixed(1), "Raises tax, levies and room for people. Grows slowly in peace; farmland and temples speed it up.");
  h += stat("Opinion", "—", "Popular opinion — coming with the laws and estates.");
  h += stat("Culture", "—", "Culture — coming with cultures and races.");
  h += stat("Faith", "—", "Faith — coming with the faith system.");
  return h + `</div></div>`;
}

/** v0.4 CK3 settlement view: tabs per holding, its picture, numbers, level and district slots. */
function holdingView(state: GameState, id: number, numbers: boolean): string {
  const county = state.counties[id]!;
  const ownerId = state.countyOwner[id]!;
  const owner = state.realms[ownerId]!;
  const player = state.realms[state.playerId]!;
  const mine = ownerId === state.playerId;
  const list = county.holdings;
  const canFound = mine && list.length < MAX_HOLDINGS_PER_COUNTY;
  const sel = holdingTab === -1 && canFound ? undefined : list.find((h) => h.id === holdingTab) ?? list.find((h) => h.daysLeft <= 0) ?? list[0];
  let html = `<div class="hTabs">`;
  for (const h of list) html += `<button class="hTab${h === sel ? " on" : ""}" data-act="htab" data-arg="${h.id}" title="${h.name}">${iconImg("holdings", `${h.kind}_lv${h.daysLeft > 0 ? 1 : levelOf(h)}`)}<span>${h.name}</span></button>`;
  if (canFound) html += `<button class="hTab${!sel ? " on" : ""}" data-act="htab" data-arg="new" title="Found a settlement">${EMPTY_ICON}<span>Found</span></button>`;
  for (let k = list.length + (canFound ? 1 : 0); k < MAX_HOLDINGS_PER_COUNTY; k++) html += `<span class="hTab empty">${EMPTY_ICON}</span>`;
  html += `</div>`;
  if (!sel) {
    html += `<div class="spSub">${list.length ? "" : "Rural land — no town, castle or temple yet. It yields little until you found one. "}Towns and temples keep two cells apart; a castle can stand anywhere but next to another castle.</div>`;
    if (canFound) {
      html += `<div class="spGrid three">`;
      const seat = state.geo.counties[id]!.seat;
      for (const k of ["city", "temple", "castle"] as HoldingKind[]) {
        const cost = holdingCost(state, player, k);
        const why = holdingBlocker(state, player, id, seat, k);
        const what = k === "castle"
          ? `A fortress, not a town: ${CASTLE_COST} gold and ${CASTLE_UPKEEP} gold/month upkeep. Few people live there, but enemies can't take your cells within ${CASTLE_RANGE} steps (3 from level 3) until it falls — and when it falls, they go with it. Not next to another castle; doesn't count toward the domain limit.`
          : `A town: people settle and trade here (tax ×${HOLDINGS[k].tax}, levies ×${HOLDINGS[k].levy}). Keeps ${TOWN_SPACING} cells from other towns and temples; each one costs more and counts toward the domain limit.`;
        html += `<button class="spBtn" data-act="place" data-arg="${k}" ${why ? "disabled" : ""}${tipAttr(`<div class="tipTitle">${HOLDINGS[k].label}</div>${what}${why ? `<div class="tipNote">${why}</div>` : ""}`)}>${iconImg("holdings", k)}${HOLDINGS[k].label}<small>${cost}g · ${HOLDING_DAYS}d</small></button>`;
      }
      html += `</div>`;
      const whyTown = holdingBlocker(state, player, id, seat, "city");
      const whyCastle = holdingBlocker(state, player, id, seat, "castle");
      if (whyTown) html += `<div class="spSub" style="color:var(--red)">Town: ${whyTown}</div>`;
      if (whyCastle && whyCastle !== whyTown) html += `<div class="spSub" style="color:var(--red)">Castle: ${whyCastle}</div>`;
      const cover = castleCover(state, id);
      if (cover >= 0) html += `<div class="spSub">Shielded by the castle at ${countyName(state, cover)}.</div>`;
    }
    return html;
  }
  const lvl = levelOf(sel);
  const founding = sel.daysLeft > 0;
  const kindLabel = HOLDINGS[sel.kind].label;
  html += `<div class="hTitle"><div class="hName serif">${sel.name}</div><div class="spSub">${founding ? `Being founded · ${sel.daysLeft} days` : `${mine ? "Your " : ""}${kindLabel} holding · level ${lvl}, ${HOLDING_LEVEL_NAMES[sel.kind][lvl]}`}</div></div>`;
  html += `<div class="hBody"><div class="hArt">${holdingScene(sel.kind, founding ? 1 : lvl, hex(owner.color), founding || !!sel.works, true)}<img class="hArtIcon" src="${import.meta.env.BASE_URL}icons/holdings/${founding ? "found_settlement" : `${sel.kind}_lv${lvl}`}.png" alt="" /></div><div class="hCol">`;
  if (numbers) {
    const parts = countyTaxParts(state, county);
    const tax = countyTax(state, county);
    const tip = parts ? partsTip("County tax", parts, tax, "gold/mo", "People and land, then each multiplier.") : partsTip("County tax", [], 0, "gold/mo", "Occupied: the enemy takes it.");
    html += `<div class="hNum"${tipAttr(tip)}><span>Tax</span><b>${tax.toFixed(1)}</b></div>`;
    html += `<div class="hNum"${tipAttr(`<div class="tipTitle">Levies</div>Men ready to raise in the county, of its cap.`)}><span>Levies</span><b>${formatCount(county.levies)}<small>/${formatCount(levyCap(state, county))}</small></b></div>`;
  }
  html += `<div class="hNum"${tipAttr(`<div class="tipTitle">Loot</div>What raiders carry off — coming with raiding.`)}><span>Loot</span><b>—</b></div>`;
  html += `<div class="hNum"${tipAttr(`<div class="tipTitle">Supply limit</div>Men an army can keep here without attrition.`)}><span>Supply</span><b>${formatCount(supplyLimit(state, id, ownerId))}</b></div>`;
  html += `<div class="hNum"${tipAttr(`<div class="tipTitle">Garrison</div>Defenders who hold the walls in a siege.`)}><span>Garrison</span><b>${formatCount(garrison(state, id))}</b></div>`;
  html += `<div class="hNum"${tipAttr(`<div class="tipTitle">Fort level</div>Siege takes about ${Math.round(siegeDaysNeeded(state, id))} days. Castles add their level; walls add theirs.`)}><span>Fort</span><b>${fortLevel(state, id)}</b></div>`;
  html += `</div></div>`;
  if (founding) return html;
  const works = sel.works;
  // The holding's own level (CK3 holding district).
  if (works?.what === "holding") {
    html += `<div class="spRow"><span>Rising to level ${works.level}</span>${bar(100 - (works.daysLeft / works.days) * 100, "#e2b04a")}<b>${Math.max(0, works.daysLeft)}d</b></div>`;
  } else if (mine && lvl < MAX_LEVEL) {
    const why = upgradeBlocker(state, player, id, sel.id);
    const up = HOLDING_UPGRADE[lvl + 1]!;
    html += `<button class="spBtn wide" data-act="upgrade" data-arg="${sel.id}" ${why ? "disabled" : ""}${tipAttr(`<div class="tipTitle">${HOLDING_LEVEL_NAMES[sel.kind][lvl + 1]}</div>+15 % tax and levies in the county${sel.kind === "castle" ? ", fort +1" : ""}; districts here may rise to level ${lvl + 1}.${why ? `<div class="tipNote">${why}</div>` : ""}`)}>Raise to level ${lvl + 1} — ${HOLDING_LEVEL_NAMES[sel.kind][lvl + 1]}<small>${up.cost}g · ${Math.round(up.days / 30)} months</small></button>`;
  }
  // District slots.
  const ds = districtsOf(sel);
  const slots = districtSlots(state, county, sel);
  const newWorks = works && works.what !== "holding" && !ds.some((d) => d.id === works.what) ? works : null;
  const used = ds.length + (newWorks ? 1 : 0);
  html += `<div class="spSection">Districts <span class="spSub">${used}/${slots}</span></div><div class="hSlots">`;
  const pips = (n: number, of: number) => `<i class="pips">${Array.from({ length: of }, (_, k) => `<i class="${k < n ? "on" : ""}"></i>`).join("")}</i>`;
  const tile = (bid: BuildingId, level: number, buildingNow: boolean) => {
    const st = BUILDINGS[bid];
    const why = mine ? buildBlocker(state, player, id, bid, sel.id) : "Not yours.";
    const next = Math.min(MAX_LEVEL, level + 1);
    const c = districtCost(bid, next);
    const prog = buildingNow ? `<b class="slotProg" style="height:${Math.round((1 - works!.daysLeft / works!.days) * 100)}%"></b>` : "";
    const tip = `<div class="tipTitle">${st.label}${level ? ` · level ${level}` : ""}</div>${level ? DISTRICT_EFFECT[bid](levelWeight(level), level) : ""}${level < MAX_LEVEL ? `<div class="tipNote">Level ${next}: ${DISTRICT_EFFECT[bid](levelWeight(next), next)} — ${c.cost} gold, ${c.days} days</div>` : ""}${buildingNow ? `<div class="tipNote">Building level ${works!.level}: ${Math.max(0, works!.daysLeft)} days</div>` : why && mine ? `<div class="tipNote">${why}</div>` : ""}`;
    return `<button class="hSlot${buildingNow ? " busy" : ""}" data-act="build" data-arg="${bid}:${sel.id}" ${why || buildingNow ? "disabled" : ""}${tipAttr(tip)}>${prog}${iconImg("buildings", bid)}<span>${st.label}</span>${pips(level, MAX_LEVEL)}</button>`;
  };
  for (const d of ds) html += tile(d.id, d.level, works?.what === d.id);
  if (newWorks) html += tile(newWorks.what as BuildingId, 0, true);
  for (let k = used; k < slots; k++) html += mine ? `<button class="hSlot free${picking ? " on" : ""}" data-act="picker" title="Build a district">${EMPTY_ICON}<span>Empty</span></button>` : `<span class="hSlot free">${EMPTY_ICON}<span>Empty</span></span>`;
  const capBonus = slots - Math.min(6, 1 + Math.ceil(holdingTier(county, sel) / 2));
  for (let k = slots; k < 6 + capBonus; k++) {
    const need = 2 * (k - capBonus) - 1;
    html += `<span class="hSlot locked"${tipAttr(`<div class="tipTitle">Locked slot</div>Opens when ${sel.name} grows into a ${tierName(need).toLowerCase()} (${formatCount(TIER_POP[need - 1] ?? 0)}+ people).`)}>${LOCK_ICON}<span>Locked</span></span>`;
  }
  html += `</div>`;
  if (picking && mine && used < slots) {
    html += `<div class="hPicker">`;
    for (const bid of BUILDING_IDS) {
      if (ds.some((d) => d.id === bid)) continue;
      const why = buildBlocker(state, player, id, bid, sel.id);
      const c = districtCost(bid, 1);
      html += `<button class="spBtn hPick" data-act="build" data-arg="${bid}:${sel.id}" ${why ? "disabled" : ""}${tipAttr(`<div class="tipTitle">${BUILDINGS[bid].label}</div>${DISTRICT_EFFECT[bid](1, 1)}${why ? `<div class="tipNote">${why}</div>` : ""}`)}>${iconImg("buildings", bid)}<span>${BUILDINGS[bid].label}<em>${DISTRICT_EFFECT[bid](1, 1)}</em></span><small>${c.cost}g · ${c.days}d</small></button>`;
    }
    for (const f of FUTURE_DISTRICTS) html += `<button class="spBtn hPick" disabled title="${f.note}">${LOCK_ICON}<span>${f.label}<em>${f.note}</em></span><small>soon</small></button>`;
    html += `</div>`;
  }
  return html;
}

/** D-63/D-64 + v0.5: the casilla's county title and duchy, their holders and the player's share. */
function duchySection(state: GameState, county: number): string {
  const p = state.realms[state.playerId]!;
  const t = countyTitleOf(state, county);
  const who = (id: number) => (id ? `<span style="color:${readable(state.realms[id]!.color)}">${state.realms[id]!.name}</span>` : "untitled");
  const pen = (tier: string, id: number) => `<button class="penBtn" data-act="rename" data-arg="${tier}:${id}" title="Rename this title"><img src="${import.meta.env.BASE_URL}icons/diplomacy/rename.png" alt="✎" /></button>`;
  if (!t) {
    return `<div class="titleBox"><div class="spRow"${tipAttr(`<div class="tipTitle">Frontier</div>No county reaches this cell yet. A county is born when a town or temple stands: it takes the cells within ${COUNTY_RADIUS} steps that no other county holds.`)}><span>Frontier — no county</span><b class="spSub">unorganised</b></div></div>`;
  }
  const tHeld = p.alive ? titleHeld(state, t, p.id) : 0;
  let out = `<div class="titleBox"><div class="spRow"${tipAttr(`<div class="tipTitle">${t.name}</div>Born with the town of ${countyName(state, t.seat)}: ${t.counties.length} cells. Its holder is whoever holds the town (+5 % tax in the cells they hold). A war for this county takes every cell of it the enemy holds. On the map the county is outlined; cells you don't hold have a red outline.`)}><span>${icon(TIER_ICONS.county!, "tierIcon")}${t.name}${t.holder === p.id ? pen("county", t.id) : ""}</span><b>${who(t.holder)}</b></div>`;
  out += `<div class="casPips">${t.counties.map((c) => `<i class="${state.countyOwner[c] === p.id ? "mine" : state.countyOwner[c] ? "theirs" : ""}${c === county ? " here" : ""}" title="${countyName(state, c)}${c === t.seat ? " (seat)" : ""}"></i>`).join("")}<span class="spSub">you hold ${tHeld}/${t.counties.length}</span></div>`;
  out += `</div>`;
  const d = duchyOf(state, county);
  if (d) {
    out += `<div class="spRow"${tipAttr(`<div class="tipTitle">${d.name}</div>${(d.titles ?? []).length} counties. Kept while its holder holds most of them: +10 % tax, +1 domain limit and a claim on the rest.`)}><span>${icon(TIER_ICONS.duchy!, "tierIcon")}${d.name}${d.holder === p.id ? pen("duchy", d.id) : ""}</span><b>${who(d.holder)}</b></div>`;
    if (d.holder !== p.id && p.alive && duchyCountiesHeld(state, d, p.id) > 0) {
      const why = claimDuchyBlocker(state, p, d);
      out += `<button class="spBtn wide" data-act="title" data-arg="${d.id}" ${why ? "disabled" : ""} title="${why ?? ""}">Take the title: ${d.name}<small>${why ?? `${DUCHY_COST} gold`}</small></button>`;
    }
    out += highSection(state, county);
  } else if (t.holder === p.id) {
    const why = duchyBlocker(state, p, t.id);
    const n = duchyCandidates(state, p.id, t.id).length;
    out += `<button class="spBtn wide" data-act="formDuchy" data-arg="${t.id}" ${why ? "disabled" : ""}${tipAttr(`<div class="tipTitle">Form a duchy</div>Groups this county with your neighbouring counties outside any duchy (up to ${DUCHY_MAX_COUNTIES}), under a name you choose: +10 % tax, +1 domain limit.${why ? `<div class="tipNote">${why}</div>` : ""}`)}>Form a duchy<small>${why ?? `${n} counties · ${DUCHY_COST} gold`}</small></button>`;
  }
  return out;
}

/** v0.5: the kingdom and empire over a casilla, and proclaiming or taking them up. */
function highSection(state: GameState, county: number): string {
  const p = state.realms[state.playerId]!;
  const who = (id: number) => (id ? `<span style="color:${readable(state.realms[id]!.color)}">${state.realms[id]!.name}</span>` : "vacant");
  const pen = (tier: string, id: number) => `<button class="penBtn" data-act="rename" data-arg="${tier}:${id}" title="Rename this title"><img src="${import.meta.env.BASE_URL}icons/diplomacy/rename.png" alt="✎" /></button>`;
  let out = "";
  const rows: [HighTier, ReturnType<typeof kingdomOf>][] = [["kingdom", kingdomOf(state, county)], ["empire", empireOf(state, county)]];
  for (const [tier, t] of rows) {
    if (t) {
      const n = (t.titles ?? []).length;
      const word = tier === "kingdom" ? "duchies" : "kingdoms";
      out += `<div class="spRow"${tipAttr(`<div class="tipTitle">${t.name}</div>${n} ${word}. Kept while its holder and their vassals hold most of them: +${tier === "kingdom" ? 5 : 10} % tax on the holder's own land.`)}><span>${icon(TIER_ICONS[tier]!, "tierIcon")}${t.name}${t.holder === p.id ? pen(tier, t.id) : ""}</span><b>${who(t.holder)}</b></div>`;
      if (t.holder !== p.id && p.alive && highPartsHeld(state, tier, t, p.id) > 0) {
        const why = claimHighBlocker(state, p, tier, t);
        out += `<button class="spBtn wide" data-act="claimHigh" data-arg="${tier}:${t.id}" ${why ? "disabled" : ""} title="${why ?? ""}">Take up the title: ${t.name}<small>${why ?? `${tier === "kingdom" ? KINGDOM_COST : EMPIRE_COST} gold`}</small></button>`;
      }
      continue;
    }
    // No title of this tier here: the player may proclaim one if this land is theirs.
    if (!p.alive || topLiege(state, state.countyOwner[county]!) !== p.id) break;
    const why = highBlocker(state, p, tier);
    const n = highCandidates(state, p.id, tier).length;
    const word = tier === "kingdom" ? "duchies" : "kingdoms";
    out += `<button class="spBtn wide" data-act="formHigh" data-arg="${tier}" ${why ? "disabled" : ""}${tipAttr(`<div class="tipTitle">Proclaim ${tier === "kingdom" ? "a kingdom" : "an empire"}</div>Unites every ${tier === "kingdom" ? "duchy" : "kingdom"} held by you or your vassals that is in no ${tier} yet, under a name you choose. Your rank rises to ${tier === "kingdom" ? "King" : "Emperor"}; +${tier === "kingdom" ? 5 : 10} % tax on your own land.${why ? `<div class="tipNote">${why}</div>` : ""}`)}>Proclaim ${tier === "kingdom" ? "a kingdom" : "an empire"}<small>${why ?? `${n} ${word} · ${tier === "kingdom" ? KINGDOM_COST : EMPIRE_COST} gold`}</small></button>`;
    break;
  }
  return out;
}

function renderRaise(state: GameState, rally: number): string {
  const p = state.realms[state.playerId]!;
  const levies = availableLevies(state, p.id);
  const regs = regimentsOfRealm(state, p.id).filter((r) => !r.army);
  const chars = commandersOf(state, p.id).filter((c) => !c.army).sort((a, b) => b.martial - a.martial);
  const nCounties = countiesOf(state, p.id).length;
  let html = header("Raise army", `Rally at ${countyName(state, rally)} · ${armiesOf(state, p.id).length}/${maxArmies(p)} armies`);
  html += `<div class="spSection">Levies — <span id="raiseLevyText"></span></div>`;
  html += `<input id="raiseLevy" type="range" min="0" max="100" step="5" value="100" />`;
  html += `<div class="spSub">${formatCount(levies)} available from ${nCounties} ${nCounties === 1 ? "county" : "counties"}. Levies are peasants: weak per man, and while they are away their counties lose them and 20 % of their harvest. Distant levies take longer to gather.</div>`;
  html += `<div class="spSection">Men-at-arms</div><div id="raiseRegs">`;
  html += regs.length
    ? regs.map((r) => `<label class="spCheck"><input type="checkbox" value="${r.id}" checked /> ${UNITS[r.type].label}${r.merc ? " (sellswords)" : ""} <span class="spSub">${Math.round(r.size)} men · exp ${Math.round((r.experience ?? 0) * 100)} %</span></label>`).join("")
    : `<div class="spSub">No regiments at home — buy some under Men-at-arms.</div>`;
  html += `</div><div class="spSection">Commander</div><select id="raiseCmd"><option value="0">None</option>`;
  html += chars.map((c, k) => `<option value="${c.id}" ${k === 0 ? "selected" : ""}>${c.name} — Martial ${c.martial}, ${c.trait}</option>`).join("");
  html += `</select><button class="spBtn wide primary" data-act="raise">Raise army</button>`;
  return html;
}

function renderMaa(state: GameState): string {
  const p = state.realms[state.playerId]!;
  const owned = ownRegiments(state, p.id);
  const cap = regimentCap(state, p);
  const mp = manpowerOf(state, p), mpMax = maxManpower(state, p);
  let html = header("Men-at-arms", `Trained, permanent troops · ${owned.length}/${cap} regiments`);
  html += `<div class="spRow"${tipAttr(partsTip("Regiment limit", regimentCapParts(state, p), cap, "regiments", "Expandable: more counties, barracks and duchy titles each allow more regiments.", 0))}><span>Regiments</span><b>${owned.length} / ${cap}</b></div>`;
  html += `<div class="spRow"${tipAttr(partsTip("Manpower", [{ label: "Three in ten of your people", value: mpMax }, { label: "Already serving in regiments", value: -(mpMax - mp) }], mp, "in reserve", `The men who could serve but are not yet in a regiment. It grows with your population. New and upgraded regiments fill from it over a few weeks (already paid for); losses are replaced from it too, at a cost in gold.`, 0))}><span>Manpower</span>${bar((mp / Math.max(1, mpMax)) * 100, "#86b46c")}<b>${formatCount(mp)} / ${formatCount(mpMax)}</b></div>`;
  html += `<div class="spRow"><span>Knights</span><b>${owned.filter((r) => r.type === "knights").length} / ${knightCap(state, p)} lances</b><span class="spSub">one per castle</span></div>`;
  html += `<table class="spTable"><tr><th>Type</th><th title="Damage per man">Dmg</th><th title="Toughness per man">Tgh</th><th title="Discipline">Disc</th><th title="km per day">Spd</th><th>Own</th><th></th></tr>`;
  html += `<tr class="dim"><td>${LEVY.label}</td><td>${LEVY.damage}</td><td>${LEVY.toughness}</td><td>${LEVY.discipline}</td><td>${LEVY.speed}</td><td>—</td><td class="spSub">75 % eff.</td></tr>`;
  for (const t of REGIMENT_TYPES) {
    const u = UNITS[t];
    const why = buyBlocker(state, p, t);
    const n = owned.filter((r) => r.type === t).length;
    const tip = `<div class="tipTitle">${u.label}</div>${u.blurb}<table><tr><td>Men per regiment</td><td>${u.size}</td></tr><tr><td>Counters</td><td>${u.counters.map((c) => UNITS[c].label).join(", ") || "—"}</td></tr><tr><td>Charge shock</td><td>${u.shock || "—"}</td></tr><tr><td>Ranged</td><td>${u.ranged ? "shoots over the line" : "—"}</td></tr><tr><td>Upkeep</td><td>${u.upkeep}/mo raised, half at home</td></tr></table>`;
    html += `<tr${tipAttr(tip)}><td>${u.label}</td><td>${u.damage}</td><td>${u.toughness}</td><td>${u.discipline}</td><td>${u.speed}</td><td>${n}</td>
      <td><button class="spBtn" data-act="buy" data-arg="${t}" ${why ? "disabled" : ""} title="${why ?? `${u.cost} gold; its ${u.size} men come from manpower over a few weeks`}">Buy<small>${u.cost}g</small></button></td></tr>`;
  }
  html += `</table><div class="spSub">Only as many men fight at once as the field is wide: quality beats numbers. Counters strike harder at what they counter. Regiments gain experience in battle.</div>`;
  if (owned.length) {
    html += `<div class="spSection">Your regiments</div>`;
    html += owned.map((r) => {
      const why = upgradeRegimentBlocker(state, p, r);
      const lvl = r.level ?? 1;
      const full = regimentFull(r);
      return `<div class="regRow"><span><b>${UNITS[r.type].label}</b> <span class="spSub">${r.merc ? bandById(state, r.merc)?.name ?? "sellswords" : `level ${lvl}`}</span></span>${bar((r.size / full) * 100, r.size >= full ? "#86b46c" : "#c9a55a")}<b>${Math.round(r.size)}/${full}</b>`
        + `<button class="spBtn" data-act="upgradeReg" data-arg="${r.id}" ${why ? "disabled" : ""} title="${why ?? `Level ${lvl + 1}: room for ${UNITS[r.type].size} more men (from manpower)`}">${lvl >= MAX_REGIMENT_LEVEL ? "Max" : `↑ ${upgradeRegimentCost(r)}g`}</button>`
        + `<span class="spSub">exp ${Math.round((r.experience ?? 0) * 100)} % · ${r.army ? "in the field" : "at home"}${r.size < full ? " · filling" : ""}</span></div>`;
    }).join("");
  }
  html += renderMercs(state);
  return html;
}

/** v0.6 R5: the world's free companies — hire for gold, no manpower, outside the regiment cap. */
function renderMercs(state: GameState): string {
  const p = state.realms[state.playerId]!;
  let html = `<div class="spSection">Free companies</div>`;
  html += `<div class="spSub">Sellswords muster at your capital at once and march with the next army you raise. They are seasoned, need no manpower and don't count against your regiment limit — but cost ${MERC_UPKEEP_FACTOR}× the upkeep of your own men, even in camp, and walk away if the pay stops. Losses stay lost until they leave.</div>`;
  for (const b of mercBands(state)) {
    const mine = b.hiredBy === p.id;
    const why = mine ? null : hireBlocker(state, p, b);
    const who = mine ? "in your pay" : b.hiredBy ? `serving ${state.realms[b.hiredBy]!.name}` : b.men < b.full ? "rebuilding" : "free";
    const men = mine ? state.regiments.filter((r) => r.merc === b.id).reduce((s, r) => s + r.size, 0) : b.men;
    html += `<div class="regRow"><span><b>${b.name}</b> <span class="spSub">${who}</span></span>${bar((men / b.full) * 100, mine ? "#86b46c" : "#c9a55a")}<b>${formatCount(men)}</b>`;
    html += mine
      ? `<button class="spBtn" data-act="dismissMerc" data-arg="${b.id}" title="Let them go. Their pay stops; the men leave your armies.">Dismiss</button>`
      : `<button class="spBtn" data-act="hireMerc" data-arg="${b.id}" ${why ? "disabled" : ""} title="${why ?? `${hireCost(b)} gold now, then about ${Math.round(bandUpkeep(b))} a month`}">Hire<small>${hireCost(b)}g</small></button>`;
    html += `<span class="spSub">${Math.round(bandUpkeep(b))}/mo · ${[...new Set(b.mix)].map((t) => UNITS[t].label).join(", ")}</span></div>`;
  }
  return html;
}

const PHASE_TEXT = { maneuver: "Manoeuvre", main: "Main battle", pursuit: "Pursuit" } as const;

/** D-48..D-50: both sides, phase, losses and the advantage breakdown. */
function renderBattle(state: GameState, id: number): string {
  const b = battleOf(state, id);
  if (!b) return header("Battle over", "The field is quiet.");
  let html = header(`Battle of ${countyName(state, b.county)}`, `${PHASE_TEXT[b.phase]} · hour ${b.days}`);
  const totals: [number, number] = [advantageTotal(b.advantage[0]), advantageTotal(b.advantage[1])];
  for (const side of [0, 1] as const) {
    const realm = state.realms[b.owners[side]]!;
    const armies = sideArmies(state, b, side);
    const men = sideMen(armies);
    const morale = sideMorale(armies);
    const won = b.loser !== -1 && b.loser !== side;
    html += `<div class="spSection" style="color:${hex(realm.color)}">${side === 0 ? "Attacker" : "Defender"} · ${realm.name}${won ? " · winning" : b.loser === side ? " · broken" : ""}</div>`;
    html += `<div class="spRow"><span>Men</span><b>${formatCount(men)} / ${formatCount(b.startMen[side])}</b></div>`;
    html += `<div class="spRow"><span>Losses</span><b>${formatCount(b.losses[side])}</b></div>`;
    html += `<div class="spRow"><span>Morale</span>${bar(morale * 100, "#e2b04a")}</div>`;
    html += `<div class="spRow"><span>Advantage</span><b>${totals[side] >= 0 ? "+" : ""}${totals[side]}</b></div>`;
    html += b.advantage[side].map((f) => `<div class="spRow"><span class="spSub">${f.label}</span><span class="spSub">${f.value >= 0 ? "+" : ""}${f.value}</span></div>`).join("");
  }
  const diff = totals[0] - totals[1];
  html += `<div class="spSub">Each point of advantage over the enemy is +3 % damage. ${diff === 0 ? "Evenly matched." : `${state.realms[b.owners[diff > 0 ? 0 : 1]]!.name} has the edge (+${Math.abs(diff)}).`}</div>`;
  return html;
}

// ---------- diplomacy (Phase 1.5) ----------

const KIND_TEXT = { player: "Your kingdom", kingdom: "Kingdom", minor: "Minor polity" } as const;
const sign = (v: number) => `${v >= 0 ? "+" : ""}${Math.round(v)}`;
const opColor = (v: number) => (v >= 20 ? "#86b46c" : v <= -20 ? "#d0573f" : "#c9a55a");

/** Relation of the player to `realm` in a few words. */
export function relationText(state: GameState, realm: number): string {
  const p = state.playerId;
  const r = state.realms[realm];
  if (r?.liege === p) return "Your vassal";
  if (warBetween(state, p, realm)) return "At war";
  if (r?.liege) return `Vassal of ${state.realms[topLiege(state, realm)]!.name}`;
  if (pactBetween(state, p, realm, "alliance")) return "Allied";
  if (pactBetween(state, p, realm, "nap")) return "Non-aggression pact";
  if (pactBetween(state, p, realm, "trade")) return "Trade agreement";
  const truce = truceBetween(state, p, realm);
  if (truce) return `Truce · ${Math.ceil((truce.until - state.tick) / 365)}y`;
  return "At peace";
}

const ws = (v: number) => {
  // Centre-anchored bar: right (gold) favours the attacker, left (red) the defender.
  const w = Math.min(50, Math.abs(v) / 2);
  return `<div class="wsBar"><div class="wsFill" style="${v >= 0 ? `left:50%;width:${w}%;background:#e2b04a` : `left:${50 - w}%;width:${w}%;background:#d0573f`}"></div><div class="wsMid"></div></div>`;
};

/** Realm colour lifted toward parchment so dark banners stay readable on the panel. */
const readable = (c: number) => {
  const ch = (s: number) => Math.round(((c >> s) & 255) * 0.55 + 235 * 0.45);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
};

function sideNames(state: GameState, ids: number[]): string {
  return ids.map((id) => `<span style="color:${readable(state.realms[id]!.color)}">${state.realms[id]!.name}</span>`).join(", ");
}

function warTitle(state: GameState, war: War): string {
  return `${state.realms[war.attacker]!.name} vs ${state.realms[war.defender]!.name}`;
}

function renderRealm(state: GameState, id: number): string {
  // v0.5 design pass: opinion as the big number, what makes it, strength side by side; actions at the bottom.
  const realm = state.realms[id];
  if (!realm?.alive) return header("Fallen realm", "This realm is no more.");
  const p = state.playerId;
  let html = header(realm.name, `${RANK_TITLE[realmRank(state, id)]} · ${KIND_TEXT[realm.kind]} · ${realm.counties} cells`, realm.color);
  const factors = opinionFactors(state, id, p);
  const total = factors.reduce((s, f) => s + f.value, 0);
  const rel = relationText(state, id);
  const relIcon = warBetween(state, p, id) ? "war/battle" : pactBetween(state, p, id, "alliance") ? "diplomacy/alliance" : pactBetween(state, p, id, "nap") ? "diplomacy/non_aggression_pact" : realm.liege === p ? "diplomacy/vassal" : total >= 0 ? "diplomacy/opinion_up" : "diplomacy/opinion_down";
  const opTip = `<div class="tipTitle">Opinion of you</div>${factors.length ? factors.map((f) => `${f.label}: <b style="color:${opColor(f.value * 2)}">${sign(f.value)}</b>`).join("<br>") : "No dealings yet."}<div class="tipNote">Above +20 they may ally; below −20 they may attack. Pacts need goodwill.</div>`;
  html += bigStat("Opinion of you", `<i style="font-style:normal;color:${opColor(total)}">${sign(total)}</i>`, rel, total >= 0, `<img class="bigIcon" src="${import.meta.env.BASE_URL}icons/${relIcon}.png" alt="" />`, tipAttr(opTip));
  // What makes the opinion: green against red.
  if (factors.length) {
    const pos = factors.filter((f) => f.value > 0).map((f) => ({ label: f.label, value: f.value, color: "#7fb069" }));
    const neg = factors.filter((f) => f.value < 0).map((f) => ({ label: f.label, value: -f.value, color: "#d0573f" }));
    const scale = Math.max(1, pos.reduce((s, f) => s + f.value, 0) + neg.reduce((s, f) => s + f.value, 0));
    html += stackBar([...pos, ...neg], scale) + fold("opFactors", "Why", legend([...pos, ...neg], (v: number) => String(Math.round(v))), false);
  }
  // Strength side by side.
  const theirs = realmStrength(state, id), mine = realmStrength(state, p);
  const top = Math.max(theirs, mine, 1);
  const strTip = `<div class="tipTitle">Strength</div>Men they can field — levies and men-at-arms — against yours. Their allies would join a war against them.`;
  html += `<div class="spSection">Strength</div>`;
  html += `<div class="meterRow"${tipAttr(strTip)}><span><span class="swatch" style="background:${hex(realm.color)}"></span>${realm.name}</span>${meter(theirs, top, "#c9a55a")}<b>${formatCount(theirs)}</b></div>`;
  html += `<div class="meterRow"${tipAttr(strTip)}><span><span class="swatch" style="background:${hex(state.realms[p]!.color)}"></span>You</span>${meter(mine, top, "#7fb069")}<b>${formatCount(mine)}</b></div>`;
  const al = allies(state, id);
  const vs = vassalsOf(state, id);
  if (al.length || vs.length) {
    let rel2 = "";
    if (al.length) rel2 += `<div class="spRow"><span>${icon("diplomacy/alliance")} Allies</span><b>${sideNames(state, al)}</b></div>`;
    if (vs.length) rel2 += `<div class="spRow"><span>${icon("diplomacy/vassal")} Vassals</span><b>${sideNames(state, vs.slice(0, 6))}${vs.length > 6 ? ` +${vs.length - 6}` : ""}</b></div>`;
    html += rel2;
  }
  const atWarWith = warsOf(state, id).flatMap((w) => (sideOf(w, id) === 0 ? w.defenders : w.attackers)).filter((x, i, arr) => arr.indexOf(x) === i && x !== p);
  if (atWarWith.length) html += `<div class="spRow"><span>${icon("war/battle")} At war with</span><b>${sideNames(state, atWarWith.slice(0, 4))}</b></div>`;
  if (realm.liege === p) return html + vassalContract(state, realm.id);
  if (realm.liege) {
    const lord = topLiege(state, id);
    return html + `<div class="spSub">A vassal of ${state.realms[lord]!.name}: its liege makes war and peace for it.</div><div class="actions"><button class="spBtn" data-act="realm" data-arg="${lord}">${icon("diplomacy/liege")}Diplomacy with ${state.realms[lord]!.name}</button></div>`;
  }
  const war = warBetween(state, p, id);
  if (war) {
    const sc = warscore(state, war);
    html += `<div class="spSection">War</div>${ws(sc)}`;
    return html + `<div class="actions"><button class="spBtn primary" data-act="war" data-arg="${war.id}">${icon("war/battle")}${cbLabel(state, war.cb)}<small>warscore ${sign(sc)}</small></button></div>`;
  }
  // Actions: pacts, fealty, war.
  html += `<div class="spSection">Pacts</div><div class="spGrid three">`;
  const PACT: Record<PactKind, [string, string, string]> = {
    trade: ["Trade", "economy/trade", "Caravans may run between your markets and theirs, and their tracks become roads. 10 years."],
    nap: ["Non-aggression", "diplomacy/non_aggression_pact", "Neither attacks the other (also allows trade). 10 years."],
    alliance: ["Alliance", "diplomacy/alliance", "Called to each other's wars (also allows trade). 10 years."],
  };
  for (const kind of ["trade", "nap", "alliance"] as PactKind[]) {
    const have = !!pactBetween(state, p, id, kind);
    const why = have ? null : pactBlocker(state, p, id, kind);
    html += `<button class="spBtn ${have ? "on" : ""}" data-act="pact" data-arg="${kind}" ${why || have ? "disabled" : ""}${tipAttr(`<div class="tipTitle">${PACT[kind][0]}</div>${PACT[kind][2]}${why ? `<div class="tipNote">${why}</div>` : ""}`)}>${icon(PACT[kind][1])}${PACT[kind][0]}<small>${have ? "signed" : why ? "refused" : "propose"}</small></button>`;
  }
  html += `</div>`;
  const acts: string[] = [];
  if (pactBetween(state, p, id)) acts.push(`<button class="spBtn" data-act="breakPact"${tipAttr("Break every pact with them. They — and others — will remember it.")}>${icon("diplomacy/grudge")}Break pacts</button>`);
  if (realm.kind === "minor") {
    const why = offerVassalageBlocker(state, state.realms[p]!, realm);
    const score = Math.round(vassalageScore(state, p, id));
    acts.push(`<button class="spBtn" data-act="offerVassal" ${why ? "disabled" : ""}${tipAttr(`<div class="tipTitle">Offer vassalage</div>They keep their land and pay you tribute and levies. Willingness ${score} of ${VASSAL_ACCEPT} needed.${why ? `<div class="tipNote">${why}</div>` : ""}`)}>${icon("diplomacy/offer_vassalage")}Offer vassalage<small>${score} / ${VASSAL_ACCEPT}</small></button>`);
  }
  if (acts.length) html += `<div class="actions">${acts.join("")}</div>`;
  // War: the casus belli, folded — a decision, not a default.
  const blocked = declareBlocker(state, p, id);
  let warHtml = "";
  if (blocked) warHtml = `<div class="spSub">${blocked}</div>`;
  else {
    const cbs = casusBelli(state, p, id);
    warHtml = cbs.slice(0, 6).map((cb) => {
      const arg = cb.kind === "county" ? String(cb.title) : cb.kind === "duchy" ? `duchy:${cb.duchy}` : cb.kind === "march" ? `march:${cb.casilla}` : cb.kind;
      const goal = cb.kind === "subjugate" ? "they become your vassal" : cb.kind === "duchy" ? "their cells in the duchy" : `${cbGoal(state, id, cb).length} cells`;
      return `<button class="spBtn wide danger" data-act="declare" data-arg="${arg}"${tipAttr(`<div class="tipTitle">${cbLabel(state, cb)}</div>Goal: ${goal}. Aggression costs opinion with everyone. Armies far from your land live off their wagons beyond ${SUPPLY_LINE_STEPS} cells.`)}>${icon("war/battle")}${cbLabel(state, cb)}<small>goal: ${goal}</small></button>`;
    }).join("");
    if (cbs.length > 6) warHtml += `<div class="spSub">+${cbs.length - 6} more claims.</div>`;
    const ally = al.filter((a) => a !== p);
    if (ally.length) warHtml += `<div class="spSub">Their allies ${sideNames(state, ally)} will join the war.</div>`;
  }
  html += fold("declareWar", `${icon("war/battle")} Declare war`, warHtml, false);
  return html;
}

/** D-65..D-67: the contract with one of the player's vassals. */
function vassalContract(state: GameState, id: number): string {
  const v = state.realms[id]!;
  const p = state.realms[state.playerId]!;
  const op = liegeOpinion(state, v);
  const tShare = loyaltyTributeShare(op), lShare = loyaltyLevyShare(op);
  let tribute = 0;
  for (const c of state.counties) if (state.countyOwner[c.id] === id) tribute += countyTax(state, c) * TAX_SHARE[v.obligation] * tShare;
  const years = Math.floor((state.tick - v.vassalSince) / 365);
  let html = `<div class="spSection">Vassal contract</div>`;
  html += `<div class="spRow"${tipAttr(`<div class="tipTitle">Tribute</div>${Math.round(TAX_SHARE[v.obligation] * 100)} % of their taxes.${tShare < 1 ? `<div class="tipNote">Withheld: below ${WITHHOLD_BELOW} opinion they pay only half.</div>` : ""}`)}><span>Tribute</span><b${tShare < 1 ? ' style="color:var(--red)"' : ""}>${tribute.toFixed(1)} gold/mo</b><span class="spSub">${Math.round(TAX_SHARE[v.obligation] * tShare * 100)}% of tax</span></div>`;
  html += `<div class="spRow"${tipAttr(`<div class="tipTitle">Levies sent</div>${Math.round(LEVY_SHARE[v.obligation] * 100)} % owed by contract, × ${lShare.toFixed(2)} for their opinion of you (last month: ${sign(Math.round(op))}). Loyal vassals send more, bitter ones less.`)}><span>Levies sent</span><b>${Math.round(LEVY_SHARE[v.obligation] * lShare * 100)}%</b><span class="spSub">raised with yours</span></div>`;
  html += `<div class="spRow"><span>Service</span><b>${years} years</b></div>`;
  html += `<div class="spSub">Obligations — heavier pays more but breeds resentment (raising them costs opinion).</div><div class="spGrid three">`;
  for (const lvl of [0, 1, 2] as const) {
    html += `<button class="spBtn ${v.obligation === lvl ? "on" : ""}" data-act="oblig" data-arg="${lvl}">${OBLIGATION_TEXT[lvl]}<small>${Math.round(TAX_SHARE[lvl] * 100)}% · ${Math.round(LEVY_SHARE[lvl] * 100)}%</small></button>`;
  }
  html += `</div>`;
  const gWhy = giftBlocker(state, p, v);
  html += `<button class="spBtn wide" data-act="gift" data-arg="${v.id}" ${gWhy ? "disabled" : ""}${tipAttr(`<div class="tipTitle">Send a gift</div>+${GIFT_FAVOR} opinion, remembered for about two and a half years.${gWhy ? `<div class="tipNote">${gWhy}</div>` : ""}`)}>${icon("economy/gold")}Send a gift<small>${gWhy ?? `${giftCost(state, v)} gold · +${GIFT_FAVOR} opinion`}</small></button>`;
  const why = absorbBlocker(state, p, v);
  html += `<button class="spBtn wide" data-act="absorb" ${why ? "disabled" : ""} title="${why ?? ""}">Absorb into your domain<small>${why ?? `${v.counties * ABSORB_GOLD_PER_COUNTY} gold`}</small></button>`;
  html += `<div class="spSub">Sour vassals band into factions; a faction as strong as you sends an ultimatum.</div>`;
  return html;
}

/** Men in the field for a side of a war. */
function warSideMen(state: GameState, side: number[]): number {
  const set = new Set(side);
  return state.armies.reduce((s, a) => s + (set.has(a.owner) ? a.size : 0), 0);
}

function renderWar(state: GameState, id: number): string {
  // v0.5 design pass: warscore as the big number with its line over the months; sides; goal; peace at the bottom.
  const war = state.wars.find((w) => w.id === id);
  if (!war) return header("Peace", "This war has ended.");
  const p = state.playerId;
  const score = warscore(state, war);
  const days = state.tick - war.startTick;
  const mySide = war.attackers.includes(p) ? 0 : war.defenders.includes(p) ? 1 : -1;
  let html = header(cbLabel(state, war.cb), `${warTitle(state, war)} · ${Math.floor(days / 365)}y ${Math.floor((days % 365) / 30)}m`);
  const mine = mySide < 0 ? null : mySide === 0 ? score : -score;
  const parts = warscoreParts(state, war);
  const wsTip = `<div class="tipTitle">Warscore</div>${parts.map((f) => `${f.label}: <b>${sign(f.value)}</b>`).join("<br>")}<div class="tipNote">+ favours the attacker. At ±100 the war ends at once.</div>`;
  const hist = [...(war.hist ?? []), Math.round(score)];
  html += bigStat("Warscore", `${sign(score)}`, mine === null ? "between others" : mine >= 0 ? "in your favour" : "against you", mine === null ? null : mine >= 0,
    sparkline(hist, mine === null ? "#c9a55a" : mine >= 0 ? "#7fb069" : "#d0573f", 90, 28), tipAttr(wsTip));
  html += ws(score);
  // Where the score comes from.
  const RED = "#d0573f", GOLD = "#e2b04a";
  const pp = parts.map((f) => ({ label: f.label, value: Math.abs(f.value), color: f.value >= 0 ? GOLD : RED }));
  if (pp.length) html += fold("wsParts", "Where the score comes from", legend(pp, (v: number) => String(Math.round(v))), false);
  // Sides.
  const sideRow = (label: string, ids: number[], ic: string) => {
    const men = warSideMen(state, ids), str = ids.reduce((s, r) => s + realmStrength(state, r), 0);
    return { men, str, html: `<div class="spRow"><span>${icon(ic)} ${label}</span><b>${sideNames(state, ids)}</b></div>` };
  };
  const att = sideRow("Attackers", war.attackers, "diplomacy/banner");
  const def = sideRow("Defenders", war.defenders, "war/shielded");
  const top = Math.max(att.str, def.str, 1);
  html += `<div class="spSection">Sides</div>` + att.html + def.html;
  const strTip = "Strength: men each side can field. In the field: men in its armies now.";
  html += `<div class="meterRow"${tipAttr(strTip)}><span>Attackers</span>${meter(att.str, top, GOLD)}<b>${formatCount(att.str)} <span class="spSub">${formatCount(att.men)} out</span></b></div>`;
  html += `<div class="meterRow"${tipAttr(strTip)}><span>Defenders</span>${meter(def.str, top, RED)}<b>${formatCount(def.str)} <span class="spSub">${formatCount(def.men)} out</span></b></div>`;
  // Goal: how much of it the attackers hold.
  const held = war.goal.filter((c) => { const o = state.counties[c]!.occupier; return (o && war.attackers.includes(o)) || war.attackers.includes(state.countyOwner[c]!); }).length;
  const goalNames = war.goal.slice(0, 4).map((c) => countyName(state, c)).join(", ") + (war.goal.length > 4 ? ` +${war.goal.length - 4}` : "");
  if (war.goal.length) {
    html += `<div class="spSection">${icon("war/occupation")} War goal</div>`;
    html += `<div class="meterRow"${tipAttr(`<div class="tipTitle">War goal</div>${goalNames}<br>Win: it passes to the attacker. Lose: the attacker pays reparations.`)}><span>Occupied</span>${meter(held, war.goal.length, GOLD)}<b>${held} / ${war.goal.length}</b></div>`;
  } else html += `<div class="spSub">${cbLabel(state, war.cb)}: win and they become a vassal; lose and the attacker pays reparations.</div>`;
  // Peace, at the bottom.
  if (p === war.attacker || p === war.defender) {
    html += `<div class="spSection">Peace</div><div class="spGrid three">`;
    const offers: [PeaceKind, string, string, string][] = [
      ["enforce", "Enforce", p === war.attacker ? "take the goal" : "reparations", "war/victory"],
      ["white", "White peace", "nothing changes", "diplomacy/embassy"],
      ["surrender", "Surrender", p === war.attacker ? "pay reparations" : "cede the goal", "war/defeat"],
    ];
    for (const [kind, label, sub, ic] of offers) {
      const why = peaceBlocker(state, war, p, kind);
      html += `<button class="spBtn ${kind === "surrender" ? "danger" : kind === "enforce" ? "primary" : ""}" data-act="peace" data-arg="${kind}" ${why ? "disabled" : ""}${tipAttr(`<div class="tipTitle">${label}</div>${sub}.${why ? `<div class="tipNote">${why}</div>` : ""}`)}>${icon(ic)}${label}<small>${why ? "refused" : sub}</small></button>`;
    }
    html += `</div>`;
  } else if (mySide >= 0) html += `<div class="spSub">You fight as an ally; the war leaders make peace.</div>`;
  return html;
}

function renderDiplomacy(state: GameState): string {
  // v0.5 design pass: standing at a glance (wars, pacts, vassals, share of the land), then lists; actions at the bottom.
  const p = state.playerId;
  let html = header("Diplomacy", "Wars, pacts and your neighbours");
  const wars = warsOf(state, p);
  const myPacts = state.pacts.filter((x) => x.a === p || x.b === p);
  const count = (k: PactKind) => myPacts.filter((x) => x.kind === k).length;
  const vs = vassalsOf(state, p);
  const best = wars.length ? Math.max(...wars.map((w) => (sideOf(w, p) === 0 ? 1 : -1) * warscore(state, w))) : 0;
  html += `<div class="statGrid">`;
  html += bigStat("Wars", String(wars.length), wars.length ? `best ${sign(best)}` : "at peace", wars.length ? best >= 0 : null, `<img class="bigIcon" src="${import.meta.env.BASE_URL}icons/war/battle.png" alt="" />`,
    tipAttr(`<div class="tipTitle">Wars</div>${wars.length ? wars.map((w) => `${warTitle(state, w)}: ${sign((sideOf(w, p) === 0 ? 1 : -1) * warscore(state, w))}`).join("<br>") : "You are at peace."}`));
  html += bigStat("Vassals", String(vs.length), vs.length ? `${vassalTribute(state, state.realms[p]!).toFixed(1)} gold/mo` : "none yet", null, `<img class="bigIcon" src="${import.meta.env.BASE_URL}icons/diplomacy/vassal.png" alt="" />`,
    tipAttr(`<div class="tipTitle">Vassals</div>They pay tribute and send levies. Grant counties to knights, offer vassalage to minors, or win a subjugation war.`));
  html += `</div>`;
  html += `<div class="pactStrip"${tipAttr(`<div class="tipTitle">Your pacts</div>Alliances call each other to war; non-aggression pacts forbid attack; trade agreements open caravans. All allow trade and last 10 years.`)}>`
    + `<span>${icon("diplomacy/alliance")}<b>${count("alliance")}</b> alliances</span><span>${icon("diplomacy/non_aggression_pact")}<b>${count("nap")}</b> non-aggression</span><span>${icon("economy/trade")}<b>${count("trade")}</b> trade</span></div>`;
  // Share of the settled land, by realm bloc.
  const blocs = state.realms.filter((r) => r?.alive && r.id && !r.liege).map((r) => ({ r: r!, a: blocArea(state, r!.id) })).filter((x) => x.a > 0).sort((x, y) => y.a - x.a);
  const settled = blocs.reduce((s, x) => s + x.a, 0) || 1;
  const topN = blocs.slice(0, 7);
  if (!topN.some((x) => x.r.id === p)) { const me = blocs.find((x) => x.r.id === p); if (me) topN.push(me); }
  const rest = settled - topN.reduce((s, x) => s + x.a, 0);
  const slices = [...topN.map((x) => ({ s: x.a / settled, color: hex(x.r.color), me: x.r.id === p, name: x.r.name })), ...(rest > 0 ? [{ s: rest / settled, color: "#4a4234", me: false, name: "Others" }] : [])];
  html += `<div class="spSection">Settled land <span class="spSub">— ${((settled / state.world.landArea) * 100).toFixed(1)} % of Sundermark</span></div>`;
  html += `<div class="infPie">${donut(slices, "yours")}<div class="infLegend">${slices.map((x) => `<div class="${x.me ? "me" : ""}"><span><i class="swatch" style="background:${x.color}"></i>${x.name}</span><b>${Math.round(x.s * 100)} %</b></div>`).join("")}</div></div>`;
  // Wars.
  if (wars.length) {
    html += `<div class="spSection">${icon("war/battle")} Your wars</div>`;
    html += wars.map((w) => {
      const sc = (sideOf(w, p) === 0 ? 1 : -1) * warscore(state, w);
      return `<button class="spBtn wide listBtn" data-act="war" data-arg="${w.id}">${warTitle(state, w)}<small>${cbLabel(state, w.cb)} · <span style="color:${sc >= 0 ? "var(--green)" : "var(--red)"}">${sign(sc)}</span></small></button>`;
    }).join("");
  }
  // Vassals.
  if (vs.length) {
    let vh = "";
    for (const v of vs) {
      const r = state.realms[v]!;
      const op = opinionFactors(state, v, p).reduce((s, f) => s + f.value, 0);
      vh += `<button class="spBtn wide realmRow" data-act="realm" data-arg="${v}"><span><span class="swatch" style="background:${hex(r.color)}"></span>${r.name}</span><small>${OBLIGATION_TEXT[r.obligation]} · opinion <span style="color:${opColor(op)}">${sign(op)}</span> · ${r.counties} cells${op < -25 ? " · <span style=\"color:var(--red)\">restless</span>" : ""}</small></button>`;
    }
    html += fold("dipVassals", `${icon("diplomacy/vassal")} Your vassals`, vh, true);
  }
  const titles = titlesOf(state, p);
  if (titles.length) html += `<div class="spRow"><span>${icon("diplomacy/duchy_coronet")} Titles</span><b>${titles.map((d) => d.name).join(" · ")}</b></div>`;
  // Realms: those you deal with, by size, with opinion and relation.
  const rows = state.realms
    .filter((r) => r && r.alive && r.id !== p && r.id !== 0 && !r.liege && (r.kind === "kingdom" || pactBetween(state, p, r.id) || warBetween(state, p, r.id) || casusBelli(state, p, r.id).length))
    .map((r) => ({ r: r!, op: opinionFactors(state, r!.id, p).reduce((s, f) => s + f.value, 0) }))
    .sort((a, b) => blocArea(state, b.r.id) - blocArea(state, a.r.id));
  const relIc = (id: number) => warBetween(state, p, id) ? icon("war/battle") : pactBetween(state, p, id, "alliance") ? icon("diplomacy/alliance") : pactBetween(state, p, id, "nap") ? icon("diplomacy/non_aggression_pact") : pactBetween(state, p, id, "trade") ? icon("economy/trade") : "";
  html += fold("dipRealms", "Realms", rows.map(({ r, op }) =>
    `<button class="spBtn wide realmRow" data-act="realm" data-arg="${r.id}"><span><span class="swatch" style="background:${hex(r.color)}"></span>${r.name} ${relIc(r.id)}</span><small>${relationText(state, r.id)} · opinion <span style="color:${opColor(op)}">${sign(op)}</span> · ${r.counties} cells</small></button>`).join("") || `<div class="spSub">No realm within reach yet.</div>`, true);
  const others = state.wars.filter((w) => !wars.includes(w));
  if (others.length) {
    html += fold("dipElsewhere", `Wars elsewhere <span class="spSub">${others.length}</span>`, others.slice(0, 10).map((w) =>
      `<button class="spBtn wide" data-act="war" data-arg="${w.id}">${warTitle(state, w)}<small>${cbLabel(state, w.cb)} · ${sign(warscore(state, w))}</small></button>`).join(""), false);
  }
  html += `<div class="actions"><button class="spBtn" data-act="openWin" data-arg="vassals">${icon("windows/vassals")}Vassals</button><button class="spBtn" data-act="openWin" data-arg="military">${icon("windows/military")}Military</button></div>`;
  return html;
}

/** Called a few times a second. */
export function renderPanels(state: GameState): void {
  stateRef = state;
  const el = $("sidePanel");
  if (!mode || state.phase !== "play") {
    el.classList.add("hidden");
    return;
  }
  el.classList.remove("hidden");
  el.classList.toggle("holdingP", mode.kind === "county");
  if (mode.kind === "raise") {
    if (built !== "raise") {
      el.innerHTML = renderRaise(state, mode.rally);
      built = "raise";
    }
    const share = Number((document.getElementById("raiseLevy") as HTMLInputElement).value) / 100;
    $("raiseLevyText").textContent = `${Math.round(share * 100)}% · ${formatCount(availableLevies(state, state.playerId) * share)} men`;
    return;
  }
  const html =
    mode.kind === "county" ? renderCounty(state, mode.county)
    : mode.kind === "battle" ? renderBattle(state, mode.battle)
    : mode.kind === "realm" ? renderRealm(state, mode.realm)
    : mode.kind === "war" ? renderWar(state, mode.war)
    : mode.kind === "diplomacy" ? renderDiplomacy(state)
    : mode.kind === "window" ? renderWindow(state, mode.id)
    : renderMaa(state);
  if (html !== built) {
    el.innerHTML = html;
    built = html;
  }
}
