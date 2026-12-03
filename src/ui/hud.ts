// DOM HUD in Crownage's layout: realm card (top-left; the leaderboard moved to the game menu in v0.3), hover
// card (top-centre), clock/speed (top-right), control bar (bottom-centre),
// settlers in progress above it, event feed (bottom-right), toasts and end
// screen.
import { RANK_TITLE, realmRank } from "../sim/game/highTitles";
import { MOON_ICONS, SEASON_ICONS, icon } from "./icon";
import { seasonOfMonth } from "../sim/world/weather";
import { topBarGoods } from "./foodUi";
import { armyUpkeep, atWar, incomeParts, maxPopulation, populationGrowth, upkeepParts } from "../sim/game/economy";
import type { GameEvent, GameState } from "../sim/game/types";
import { DAYS_PER_MONTH, activeCalendar, dateOf, formatDate, formatLongDate, formatTime } from "../sim/game/calendar";
import { formatCount } from "../render/labels";
import { SUPPLY_DAYS, SUPPLY_LINE_STEPS, SUPPLY_TEXT, supplyDays, supplyMax } from "../sim/game/supply";
import { advantage, assaultBlocker, dailySiege, fortLevel, siegeDaysNeeded, assaultCost, countyTerrain, garrison, menIn, supplyLimit } from "../sim/game/armies";
import { regimentsOf } from "../sim/game/armyUnits";
import { charactersOf } from "../sim/game/characters";
import { countiesOf, countyName, countyPopCap } from "../sim/game/counties";
import { partsTip } from "./tooltip";
import { SHIPS, SHIP_TYPES, boardBlocker, carried, carriedMen, fleetCapacity, fleetSpeed } from "../sim/game/navy";
import { armyQuality, qualityLabel } from "../sim/game/quality";
import { openWindow } from "./panels";
import { PORTRAIT_SVG } from "./windows";
import { MOON_DAYS, moonPhaseName } from "../render/sunlight";
import { weatherLine, weatherTip } from "./weatherUi";
import { atSea } from "../sim/game/routes";
import { TRAITS, UNITS } from "../sim/game/units";
import { opinion } from "../sim/game/diplomacy";
import { relationText } from "./panels";
import { blocArea, blocOf, blocPopulation, topLiege, vassalsOf } from "../sim/game/territory";

export interface HudHandlers {
  onSpeed(speed: number): void;
  onRaise(): void;
  onDisband(): void;
  onMenAtArms(): void;
  onAssignCommander(army: number, character: number): void;
  onAssault(): void;
  onMerge(): void;
  onSplit(): void;
  onBattle(): void;
  onRestart(): void;
  onDiplomacy(): void;
  onOpenWar(war: number): void;
  onBoard(): void;
  onLand(army: number): void;
  onDisbandFleet(fleet: number): void;
}

const STATE_TEXT: Record<string, string> = {
  gathering: "Gathering levies…",
  idle: "Holding position",
  moving: "On the march",
  battle: "In battle!",
  siege: "Besieging",
  routed: "Routed — fleeing home",
};
const TERRAIN_TEXT = ["Deep sea", "Coastal waters", "Desert", "Plains", "Grassland", "Forest", "Hills", "Mountains"];

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
/** Chronicle (v0.3): a few lines by default, a scrolling log when expanded; own bloc or all realms. */
const FEED_SMALL = 4;
const FEED_BIG = 80;
let feedOpen = false;
let feedAll = false;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
let feedSeen = 0;

export function initHud(h: HudHandlers): void {
  document.querySelectorAll<HTMLButtonElement>(".speedBtn").forEach((b) => {
    b.addEventListener("click", () => {
      setSpeedDisplay(Number(b.dataset.speed));
      h.onSpeed(Number(b.dataset.speed));
    });
  });
  $("feedToggle").addEventListener("click", () => {
    feedOpen = !feedOpen;
    feedSeen = -1;
  });
  $("feedScope").addEventListener("click", () => {
    feedAll = !feedAll;
    feedSeen = -1;
  });
  $("disbandBtn").addEventListener("click", () => h.onDisband());
  $("assaultBtn").addEventListener("click", () => h.onAssault());
  $("mergeBtn").addEventListener("click", () => h.onMerge());
  $("splitBtn").addEventListener("click", () => h.onSplit());
  $("battleBtn").addEventListener("click", () => h.onBattle());
  $<HTMLSelectElement>("armyCmd").addEventListener("change", (e) => {
    const sel = e.target as HTMLSelectElement;
    h.onAssignCommander(Number(sel.dataset.army), Number(sel.value));
  });
  $("restartBtn").addEventListener("click", () => h.onRestart());
  fleetHandlers = h;
  $("boardBtn").addEventListener("click", () => h.onBoard());
  $("fleetAboard").addEventListener("pointerdown", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-land]");
    if (b) h.onLand(Number(b.dataset.land));
  });
  $("fleetDisband").addEventListener("click", () => {
    const id = Number($("fleetPanel").dataset.fleet);
    if (id) h.onDisbandFleet(id);
  });
  $("portraitBtn").innerHTML = PORTRAIT_SVG;
  $("realmBanner").addEventListener("click", () => openWindow("realm"));
  $("portraitBtn").addEventListener("click", () => openWindow("character"));
}

export function resetHud(): void {
  feedSeen = 0;
  $("feedList").innerHTML = "";
  $("feed").classList.add("hidden");
  $("outcome").classList.add("hidden");
  $("spawnToast").classList.remove("hidden");
}

export function setSpeedDisplay(speed: number): void {
  document.querySelectorAll<HTMLButtonElement>(".speedBtn").forEach((b) => {
    b.classList.toggle("on", Number(b.dataset.speed) === speed);
  });
}

export function showToast(message: string): void {
  const t = $("toast");
  t.textContent = message;
  t.classList.remove("hidden");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), 2400);
}

const signed = (n: number) => (n >= 0 ? `+${n.toFixed(1)}` : n.toFixed(1));
const landPct = (state: GameState, area: number) => `${((area / state.world.landArea) * 100).toFixed(1)}%`;

let lastMoon = -1;
/** Moon phase next to the clock (v0.3): lit side right while waxing. */
export function renderMoon(day: number): void {
  const p = (((day % MOON_DAYS) + MOON_DAYS) % MOON_DAYS) / MOON_DAYS;
  const step = Math.round(p * 32);
  if (step === lastMoon) return;
  lastMoon = step;
  // v0.5: the user's painted phases (eight of them).
  const el = $("moon");
  el.innerHTML = icon(`moon/${MOON_ICONS[Math.round(p * 8) % 8]}`, "", moonPhaseName(day));
  el.title = moonPhaseName(day);
}

let lastClock = "";
/** Clock (every frame, v0.3): weekday, date and era; the time minute by minute at the speeds that show day and night. */
export function renderClock(state: GameState, dayFrac: number, showTime: boolean): void {
  const text = state.phase === "spawn" ? formatLongDate(state.tick) : `${formatLongDate(state.tick)}${showTime ? ` · ${formatTime(dayFrac)}` : ""}`;
  if (text === lastClock) return;
  lastClock = text;
  $("clock").textContent = text;
  // v0.5: the season's icon (from the month).
  const season = SEASON_ICONS[seasonOfMonth(dateOf(state.tick).month)]!;
  if ($("season").dataset.s !== season) {
    $("season").dataset.s = season;
    $("season").innerHTML = icon(`weather/${season}`, "", season.replace("season_", ""));
    $("season").title = season.replace("season_", "").replace(/^./, (c) => c.toUpperCase());
  }
  $("clock").title = `Years counted ${activeCalendar().eraName} (${activeCalendar().era}).`;
}

let fleetHandlers: HudHandlers | null = null;

/** v0.4 navy: the selected fleet's panel. */
function renderFleet(state: GameState, id: number): void {
  const f = (state.fleets ?? []).find((x) => x.id === id);
  $("fleetPanel").classList.toggle("hidden", !f);
  if (!f) return;
  $("fleetPanel").dataset.fleet = String(f.id);
  void fleetHandlers;
  const owner = state.realms[f.owner]!;
  $("fleetBanner").style.background = hex(owner.color);
  $("fleetName").textContent = `Fleet of ${owner.name}`;
  $("fleetState").textContent = f.fighting ? `Fighting off ${countyName(state, f.county)}!` : f.path.length ? `Sailing to ${countyName(state, f.path[f.path.length - 1]!)}` : `In port at ${countyName(state, f.county)}`;
  const men = carriedMen(state, f);
  const html = SHIP_TYPES.filter((t) => f.ships[t] > 0).map((t) => `<span class="tag" title="${SHIPS[t].blurb}">${SHIPS[t].label} ${f.ships[t]}</span>`).join("");
  if ($("fleetShips").innerHTML !== html) $("fleetShips").innerHTML = html;
  $("fleetCapacity").textContent = `${formatCount(men)} / ${formatCount(fleetCapacity(f))} men`;
  $("fleetSpeed").textContent = `${fleetSpeed(f)} km/day`;
  const aboard = carried(state, f);
  const rows = aboard.map((a) => `<div class="armyRow"><span>Army · ${formatCount(a.size)} men</span>${f.path.length ? "" : `<button type="button" data-land="${a.id}">Land</button>`}</div>`).join("") || `<div class="armyRow dim">No troops aboard — select an army in this port and press Board.</div>`;
  if ($("fleetAboard").innerHTML !== rows) $("fleetAboard").innerHTML = rows;
  $<HTMLButtonElement>("fleetDisband").disabled = !!f.path.length || !!aboard.length || state.countyOwner[f.county] !== f.owner;
}

export function renderHud(state: GameState, selectedArmy = 0, selectedFleet = 0): void {
  renderFleet(state, selectedFleet);
  const player = state.realms[state.playerId]!;

  $("spawnToast").classList.toggle("hidden", state.phase !== "spawn");
  if (state.phase === "spawn") {
    const toast = $("spawnToast");
    const want = state.scenario ? "scenario" : "free";
    if (toast.dataset.mode !== want) {
      toast.dataset.mode = want;
      toast.innerHTML = state.scenario
        ? "Choose the realm you will rule<small>Click any land: you take up its lord — a crown, or a duke sworn to one. Scroll to zoom, drag to pan.</small>"
        : "Choose your starting county<small>Click an unclaimed county with room around it. Scroll to zoom, drag to pan.</small>";
    }
  }

  // Realm card + leaderboard
  $("realmBanner").style.background = hex(player.color);
  $("realmName").textContent = player.name;
  const size = (id: number) => blocArea(state, id);
  const ranked = state.realms.filter((r) => r && r.id !== 0 && r.alive && r.kind !== "minor" && !r.liege).sort((a, b) => size(b.id) - size(a.id));
  const rank = ranked.findIndex((r) => r.id === player.id) + 1;
  $("realmRank").textContent = player.alive
    ? `${RANK_TITLE[realmRank(state, player.id)]} · #${rank} of ${ranked.length} · ${player.counties} cells${vassalsOf(state, player.id).length ? ` · ${vassalsOf(state, player.id).length} vassals` : ""}`
    : state.phase === "spawn" ? "Unfounded" : "Fallen";

  // Control bar and the top bar's resources (v0.3)
  $("tbChips").classList.toggle("hidden", !player.alive);
  if (player.alive) {
    // v0.5: Food (stores and last month's net), Materials and Mana (monthly output). Levies live in the Military window.
    const g = topBarGoods(state, player.id);
    $("foodText").textContent = formatCount(g.food);
    $("foodRate").textContent = `${g.foodNet >= 0 ? "+" : ""}${formatCount(g.foodNet)}/mo`;
    $("foodRate").style.color = g.foodNet < 0 ? "var(--red)" : "";
    $("foodStat").classList.toggle("famine", g.famine);
    $("foodStat").dataset.tip = g.foodTip;
    $("matText").textContent = g.materials.toFixed(1);
    $("matStat").dataset.tip = g.materialsTip;
    $("manaText").textContent = g.mana.toFixed(1);
    $("manaStat").dataset.tip = g.manaTip;
  }
  const cap = maxPopulation(player, state);
  $("goldValue").textContent = formatCount(Math.floor(player.gold));
  const net = player.income - player.upkeep;
  $("goldRate").textContent = player.alive ? `${signed(net)}/mo` : "";
  $("goldRate").style.color = net < 0 ? "var(--red)" : "";
  $("goldValue").style.color = player.gold < 0 ? "var(--red)" : "";
  if (player.alive) {
    const inc = incomeParts(state, player);
    const up = upkeepParts(state, player).map((p) => ({ ...p, value: -p.value }));
    $("goldStat").dataset.tip = partsTip("Gold per month", [...inc, ...up], player.income - player.upkeep, "/mo",
      player.gold < 0 ? "In debt: armies lose morale and desert, and fight at ×0.9." : "Solvent: armies fight at ×1.1. Armies cost more far from your land, double at sea.");
  }
  $("popFill").style.width = `${Math.min(100, (player.population / cap) * 100)}%`;
  // v0.6 (user): the realm's people with its vassals; the bar is the domain's room.
  const realmPeople = player.alive ? blocPopulation(state, player.id) : 0;
  $("popText").textContent = realmPeople > player.population * 1.01 ? formatCount(realmPeople) : `${formatCount(player.population)} / ${formatCount(cap)}`;
  const war = player.alive && atWar(state, player);
  const growth = player.alive ? populationGrowth(state, player) * DAYS_PER_MONTH : 0;
  $("popRate").textContent = `${growth >= 0 ? "+" : ""}${formatCount(growth)}/mo${war ? " · war" : ""}`;
  if (player.alive) {
    const mine = countiesOf(state, player.id);
    const full = mine.filter((c) => c.population >= countyPopCap(state, c) * 0.98).length;
    $("popStat").dataset.tip = partsTip("Population", [
      { label: `Your domain (${mine.length} cells)`, value: player.population },
      ...(realmPeople > player.population ? [{ label: `Vassals (${blocOf(state, player.id).length - 1})`, value: realmPeople - player.population }] : []),
      { label: "Room left in your domain", value: Math.max(0, cap - player.population) },
    ], realmPeople + Math.max(0, cap - player.population), "realm + room", `Growth ${growth >= 0 ? "+" : ""}${formatCount(growth)}/month${war ? " (×0.7 at war)" : ""}. ${full} of ${mine.length} cells are full: develop them, build farms or take more land.`, 0);
  }

  // Selected army
  const army = state.armies.find((a) => a.id === selectedArmy);
  $("armyPanel").classList.toggle("hidden", !army);
  if (army) {
    const owner = state.realms[army.owner]!;
    $("armyBanner").style.background = hex(owner.color);
    $("armyName").textContent = `Army of ${owner.name}`;
    const dest = army.path.length ? ` → ${countyName(state, army.path[army.path.length - 1]!)}` : "";
    const doing = atSea(state, army) ? "Embarked — sailing (double upkeep)" : STATE_TEXT[army.state] ?? army.state;
    $("armyState").textContent = `${doing} · ${countyName(state, army.county)}${dest}`;
    $("armyMen").textContent = formatCount(army.size);
    const q = armyQuality(state, army);
    $("armyQuality").textContent = `${qualityLabel(q)} · ×${q.toFixed(1)}`;
    const counts = new Map<string, number>();
    for (const r of regimentsOf(state, army)) counts.set(UNITS[r.type].label, (counts.get(UNITS[r.type].label) ?? 0) + r.size);
    $("armyComp").innerHTML =
      (army.levies >= 1 ? `<span class="tag">Levies ${formatCount(army.levies)}</span>` : "") +
      [...counts].map(([k, v]) => `<span class="tag">${k} ${Math.round(v)}</span>`).join("");
    const cmdSel = $<HTMLSelectElement>("armyCmd");
    const options = charactersOf(state, army.owner).filter((c) => !c.army || c.army === army.id);
    const sig = `${army.id}:${army.commander}:${options.map((c) => c.id).join(",")}`;
    if (cmdSel.dataset.sig !== sig) {
      cmdSel.dataset.sig = sig;
      cmdSel.dataset.army = String(army.id);
      cmdSel.innerHTML = `<option value="0">None</option>` +
        options.map((c) => `<option value="${c.id}" ${c.id === army.commander ? "selected" : ""} title="${TRAITS[c.trait]}">${c.name} — Martial ${c.martial}, ${c.trait}</option>`).join("");
    }
    cmdSel.disabled = army.owner !== state.playerId;
    $("armyAdv").textContent = `+${advantage(state, army)}`;
    $("armyAdv").title = "Commander martial + terrain + traits. Each point of advantage over the enemy is +3 % damage.";
    $("armyUpkeep").textContent = `${armyUpkeep(state, army).toFixed(1)} gold/mo`;
    $("armyMorale").style.width = `${Math.round(army.morale * 100)}%`;
    // v0.5 supply: food in the wagons and how the army is fed.
    const fmax = supplyMax(army);
    const fnow = army.supplies ?? fmax;
    const days = supplyDays(army);
    const fst = army.supplyState ?? "home";
    const low = days < 15;
    $("armyFood").style.width = `${Math.round((fnow / fmax) * 100)}%`;
    $("armyFood").classList.toggle("low", low);
    $("armyFoodDays").textContent = `${Math.round(days)} days`;
    $("armyFoodState").textContent = SUPPLY_TEXT[fst];
    // v0.5.0: held up by a closed pass or a flooded river.
    $("armyBlocked").classList.toggle("hidden", !army.blocked);
    $("armyBlocked").textContent = army.blocked === "pass" ? "Pass closed by snow — waiting for it to clear" : army.blocked === "flood" ? "River in flood — waiting on the bank (a road's bridge would cross it)" : "";
    $("armyFoodState").classList.toggle("bad", fst === "starving" || fst === "cut" || low);
    $("armyFoodRow").title = `Wagons hold ${formatCount(fnow)} of ${formatCount(fmax)} food (${SUPPLY_DAYS} days when full). On your land they refill from your granaries and stores, or food bought at market. Within ${SUPPLY_LINE_STEPS} cells of your land, through land clear of enemy armies, a supply line refills them at half pace. In enemy land the army forages when low, burning the land. Empty wagons: men starve and desert.`;
    // Supply (D-51), siege (D-52), merge/split (D-53), battle (D-48).
    const men = menIn(state, army.county, army.owner);
    const limit = supplyLimit(state, army.county, army.owner);
    $("armySupply").textContent = `${formatCount(men)} / ${formatCount(limit)}${men > limit ? " · attrition!" : ""}`;
    $("armySupply").style.color = men > limit ? "var(--red)" : "";
    // v0.4 navy: board a fleet of yours in this port.
    const docked = (state.fleets ?? []).filter((f) => f.owner === army.owner && f.county === army.county && !f.path.length);
    const canBoard = docked.find((f) => !boardBlocker(state, army, f));
    const boardBtn = $<HTMLButtonElement>("boardBtn");
    boardBtn.classList.toggle("hidden", !docked.length || !!army.fleet);
    boardBtn.disabled = army.owner !== state.playerId || !canBoard;
    boardBtn.title = canBoard ? "Board the fleet in this port; it carries the army and lands it where it sails" : docked[0] ? boardBlocker(state, army, docked[0]) ?? "" : "";
    $("armyWeather").innerHTML = weatherLine(state, army.county);
    $("armyWeatherRow").dataset.tip = weatherTip(state, army.county, army.owner);
    const sieging = army.state === "siege";
    $("armySiegeRow").classList.toggle("hidden", !sieging);
    $("armySiegeInfo").classList.toggle("hidden", !sieging);
    $("armySiege").style.width = `${Math.round(army.siege * 100)}%`;
    if (sieging) {
      // v0.4: CK3-style siege state with its breakdown.
      const ds = dailySiege(state, army);
      const stage = (n: number | undefined, words: string[]) => words[Math.min(2, n ?? 0)];
      const walls = stage(army.siegeWalls, ["intact", "breached", "wide open"]);
      $("armySiegeInfo").textContent = `Fort ${fortLevel(state, army.county)} · walls ${walls}`;
      $("armySiegeRow").dataset.tip = partsTip("Siege progress per day", ds.parts, ds.rate, "/day",
        `${Math.round(army.siege * 100)} % of ${Math.round(siegeDaysNeeded(state, army.county))} needed. Walls ${walls}; defenders' supplies ${stage(army.siegeSupplies, ["full", "short", "starving"])}, sickness ${stage(army.siegeSickness, ["none", "spreading", "rife"])}. Something happens at the walls every 20 days; only siege engines can breach them.`, 2);
    }
    const mine = army.owner === state.playerId;
    const why = assaultBlocker(state, army);
    const assaultBtn = $<HTMLButtonElement>("assaultBtn");
    assaultBtn.disabled = !mine || !!why;
    assaultBtn.title = why ?? `Storm ${countyName(state, army.county)} now: costs about ${formatCount(assaultCost(state, army))} men (garrison ${formatCount(garrison(state, army.county))}).`;
    $<HTMLButtonElement>("mergeBtn").disabled = !mine || !!army.battle || !state.armies.some((o) => o !== army && o.owner === army.owner && o.county === army.county && !o.battle && o.state !== "routed");
    $<HTMLButtonElement>("splitBtn").disabled = !mine || !!army.battle || army.size < 48;
    $<HTMLButtonElement>("battleBtn").disabled = !army.battle;
  }

  // v0.3: wars and settlers are in the outliner; the bottom of the screen stays free.

  // Chronicle (newest on top)
  if (state.events.length !== feedSeen) {
    feedSeen = state.events.length;
    // v0.2: by default only what concerns the player's realm and vassals — plus the fall of a kingdom.
    const bloc = new Set(player.alive ? blocOf(state, player.id) : [player.id]);
    const mine = (e: GameEvent) =>
      feedAll || e.great || bloc.has(e.realm) || (e.about ?? []).some((r) => bloc.has(r)) || (e.kind === "eliminated" && state.realms[e.realm]?.kind === "kingdom");
    const size = feedOpen ? FEED_BIG : FEED_SMALL;
    const relevant: GameEvent[] = [];
    for (let i = state.events.length - 1; i >= 0 && relevant.length < size && i >= state.events.length - 2000; i--) {
      if (mine(state.events[i]!)) relevant.push(state.events[i]!);
    }
    $("feed").classList.toggle("hidden", !relevant.length && !feedAll);
    $("feed").classList.toggle("open", feedOpen);
    $("feedToggle").textContent = feedOpen ? "CHRONICLE ▾" : "CHRONICLE ▸";
    $("feedScope").textContent = feedAll ? "All realms" : "My realm";
    $("feedList").innerHTML = relevant
      .map((e) => {
        const date = feedOpen ? `<span class="evDate">${formatDate(e.tick)}</span>` : "";
        return `<div class="ev ${e.kind}">${date}<span class="swatch" style="background:${hex(state.realms[e.realm]?.color ?? 0x888888)}"></span>${e.text}</div>`;
      })
      .join("");
  }

  if (state.result && $("outcome").classList.contains("hidden")) {
    const winner = state.realms[state.result.winner];
    $("outcomeTitle").textContent = state.result.playerWon ? "Victory" : "Defeat";
    $("outcomeBody").textContent = state.result.playerWon
      ? state.result.reason === "dominance" ? "Your banner flies over most of the land." : "Every rival kingdom has fallen."
      : `${winner?.name ?? "A rival"} has taken your lands.`;
    $("outcome").classList.remove("hidden");
  }
}

/** Hover card: the county under the cursor and its lord. */
let reportSeen = 0;
let reportUntil = 0;

/** Battle report card for the player's latest finished battle. */
export function renderBattleReport(state: GameState): void {
  const card = $("battleReport");
  const latest = [...state.reports].reverse().find((r) => r.owners.includes(state.playerId));
  if (latest && latest.battle !== reportSeen) {
    reportSeen = latest.battle;
    reportUntil = performance.now() + 20000;
    const won = latest.winner === state.playerId;
    const row = (side: 0 | 1) => {
      const realm = state.realms[latest.owners[side]]!;
      const left = Math.max(0, latest.startMen[side] - latest.losses[side]);
      return `<div class="brRow"><span><span class="swatch" style="background:${hex(realm.color)}"></span>${realm.name} (${side === 0 ? "attacker" : "defender"})</span><b>${formatCount(latest.startMen[side])} → ${formatCount(left)}</b><span>−${formatCount(latest.losses[side])}</span></div>`;
    };
    card.innerHTML =
      `<div class="brTitle ${won ? "brWin" : "brLoss"}">${won ? "Victory" : "Defeat"} at ${countyName(state, latest.county)}</div>` +
      `<div class="spSub">${latest.days} hours of fighting</div>` + row(0) + row(1) +
      latest.notes.map((n) => `<div class="spSub">${n}</div>`).join("") +
      `<button type="button" id="brClose">Close</button>`;
    card.classList.remove("hidden");
    $("brClose").addEventListener("click", () => card.classList.add("hidden"));
  }
  if (!card.classList.contains("hidden") && performance.now() > reportUntil) card.classList.add("hidden");
}

export function renderHover(state: GameState, county: number): void {
  const card = $("hoverCard");
  if (county < 0) {
    card.classList.add("hidden");
    return;
  }
  card.classList.remove("hidden");
  const owner = state.countyOwner[county]!;
  const realm = owner ? state.realms[owner]! : null;
  $("hoverBanner").style.background = realm ? hex(realm.color) : "#6b5a3e";
  // v0.6: in the Kingdoms map every cell is named by its county title, as the map labels are.
  const title = state.scenario ? state.countyTitles[state.countyTitle[county] ?? -1] : undefined;
  $("hoverName").textContent = title ? title.name.replace(/^County of /, "") : countyName(state, county);
  const terrain = TERRAIN_TEXT[countyTerrain(state, county)] ?? "";
  const km2 = Math.round(state.geo.counties[county]!.area * state.world.kmPerTile ** 2);
  if (!realm) {
    $("hoverStats").innerHTML = `<span>Unclaimed · ${terrain} · ${weatherLine(state, county)}</span><span><b>${formatCount(km2)}</b> km²</span>`;
    return;
  }
  const kind = realm.liege ? `Vassal of ${state.realms[topLiege(state, realm.id)]!.name}` : realm.kind === "minor" ? "Minor polity" : realm.kind === "player" ? "Your kingdom" : "Kingdom";
  const occ = state.counties[county]!.occupier;
  const occText = occ ? `<span style="color:var(--red)">Occupied by ${state.realms[occ]!.name}</span>` : "";
  const att =
    owner !== state.playerId && state.realms[state.playerId]?.alive
      ? ` · <b>${relationText(state, owner)}</b> · opinion ${Math.round(opinion(state, owner, state.playerId))}`
      : "";
  $("hoverStats").innerHTML =
    `<span>${realm.name} · ${kind}${att}</span><span>${terrain} · ${weatherLine(state, county)}</span><span>Land <b>${landPct(state, realm.area)}</b></span>${occText}`;
}
