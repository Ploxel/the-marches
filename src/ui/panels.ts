// Side panels (D-37..D-46, Phase 01.35): county view (with settling for
// unclaimed land), raise-army dialog, men-at-arms roster. One panel open at a
// time on the right. Static markup is rebuilt only when it changes so
// buttons and inputs stay usable.
import { availableLevies, armiesOf, countyTerrain, maxArmies, siegeDaysNeeded } from "../sim/game/armies";
import { HOLDING_DAYS, MAX_HOLDINGS_PER_COUNTY, buildBlocker, buyBlocker, holdingCost, regimentCap, regimentsOfRealm } from "../sim/game/actions";
import { charactersOf } from "../sim/game/characters";
import { countiesOf, countyName, countyPopulation, holdingStats, levyCap } from "../sim/game/counties";
import { countyTax, domainLimit } from "../sim/game/economy";
import { CLAIM_DAYS, claimBlocker, claimCost } from "../sim/game/territory";
import { BUILDINGS, BUILDING_IDS, BUILDING_SLOTS, CONVERT_COST, HOLDINGS, LEVY, REGIMENT_TYPES, UNITS } from "../sim/game/units";
import type { Command, GameState, HoldingKind } from "../sim/game/types";
import { formatCount } from "../render/labels";
import { advantageTotal, battleOf, sideArmies, sideMen, sideMorale } from "../sim/game/battles";

type Issue = (cmd: Command) => void;
type Mode = { kind: "county"; county: number } | { kind: "raise"; rally: number } | { kind: "maa" } | { kind: "battle"; battle: number } | null;

const TERRAIN_TEXT = ["Deep sea", "Coastal waters", "Desert", "Plains", "Grassland", "Forest", "Hills", "Mountains"];
const $ = (id: string) => document.getElementById(id)!;
let mode: Mode = null;
let built = "";
let issue: Issue = () => undefined;
let stateRef: GameState | null = null;

let onPlace: (county: number, kind: HoldingKind) => void = () => undefined;

export function initPanels(issueCommand: Issue, placeHolding: (county: number, kind: HoldingKind) => void): void {
  issue = issueCommand;
  onPlace = placeHolding;
  // pointerdown, not click: the panel may re-render between press and release.
  $("sidePanel").addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!btn || (btn as HTMLButtonElement).disabled) return;
    onAction(btn.dataset.act!, btn.dataset.arg ?? "");
  });
}

export function openCounty(county: number): void {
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
      if (mode?.kind === "county") issue({ kind: "build", county: mode.county, building: arg as never });
      break;
    case "convert":
      if (mode?.kind === "county") issue({ kind: "convert", county: mode.county, holding: arg as HoldingKind });
      break;
    case "place":
      if (mode?.kind === "county") onPlace(mode.county, arg as HoldingKind);
      return;
    case "raiseHere":
      if (mode?.kind === "county") openRaise(mode.county);
      return;
    case "buy":
      issue({ kind: "buyRegiment", type: arg as never });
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
    <button class="spClose" data-act="close" title="Close (Esc)">✕</button></div>`;
}

function renderCounty(state: GameState, id: number): string {
  const geo = state.geo.counties[id]!;
  const county = state.counties[id]!;
  const ownerId = state.countyOwner[id]!;
  const owner = ownerId ? state.realms[ownerId]! : null;
  const player = state.realms[state.playerId]!;
  const mine = ownerId === state.playerId;
  const holding = holdingStats(county);
  const terrain = TERRAIN_TEXT[countyTerrain(state, id)] ?? "";
  const km2 = Math.round(geo.area * state.world.kmPerTile ** 2);
  if (!owner) {
    const claim = state.claims.find((c) => c.county === id);
    let html = header(geo.name, `Unclaimed · ${terrain} · ${formatCount(km2)} km²`);
    html += `<div class="spRow"><span>Development</span><b>${county.development.toFixed(1)}</b></div>`;
    html += `<div class="spRow"><span>Fertility</span><b>${geo.fertility.toFixed(1)}</b></div>`;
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
  let html = header(geo.name, `${holding.label}${capital ? " · Capital" : ""} · ${owner.name} · ${terrain}`, owner.color);
  html += `<div class="spRow"><span>Development</span><b>${county.development.toFixed(1)}</b></div>`;
  html += `<div class="spRow"><span>Control</span>${bar(county.control, county.control < 60 ? "#d0573f" : "#86b46c")}<b>${Math.round(county.control)}%</b></div>`;
  html += `<div class="spRow"><span>Population</span><b>${formatCount(countyPopulation(state, county))}</b></div>`;
  html += `<div class="spRow"><span>Area</span><b>${formatCount(km2)} km²</b></div>`;
  html += `<div class="spRow"><span>Siege time</span><b>${Math.round(siegeDaysNeeded(state, id))} days</b></div>`;
  if (mine || owner.kind !== "minor") {
    html += `<div class="spRow"><span>Levies</span><b>${formatCount(county.levies)} / ${formatCount(levyCap(state, county))}</b></div>`;
    html += `<div class="spRow"><span>Tax</span><b>${countyTax(state, county).toFixed(1)} gold/mo</b></div>`;
  }
  // Settlements: founded by hand at a chosen spot.
  html += `<div class="spSection">Settlements ${county.holdings.length}/${MAX_HOLDINGS_PER_COUNTY}</div>`;
  html += county.holdings.length
    ? county.holdings.map((h) => `<div class="spRow"><span>${h.name}</span><b>${h.daysLeft > 0 ? `building · ${h.daysLeft}d` : HOLDINGS[h.kind].label}</b></div>`).join("")
    : `<div class="spSub">Rural land — no town, castle or temple yet. It yields little until you found one.</div>`;
  if (mine && county.holdings.length < MAX_HOLDINGS_PER_COUNTY) {
    const cost = holdingCost(state, player);
    html += `<div class="spGrid">`;
    for (const k of ["city", "castle", "temple"] as HoldingKind[]) {
      html += `<button class="spBtn" data-act="place" data-arg="${k}" ${player.gold < cost ? "disabled" : ""} title="Choose the spot on the map. Tax ×${HOLDINGS[k].tax} · Levies ×${HOLDINGS[k].levy} · Defence ×${HOLDINGS[k].defence}">Found ${HOLDINGS[k].label}<small>${cost}g · ${HOLDING_DAYS}d</small></button>`;
    }
    html += `</div>`;
  }
  html += `<div class="spSection">Buildings ${county.buildings.length}/${BUILDING_SLOTS}</div>`;
  html += `<div class="spTags">${county.buildings.map((b) => `<span class="tag" title="${BUILDINGS[b].effect}">${BUILDINGS[b].label}</span>`).join("") || `<span class="spSub">None yet</span>`}</div>`;
  if (county.construction) {
    const b = BUILDINGS[county.construction.id];
    html += `<div class="spRow"><span>Building ${b.label}</span>${bar(100 - (county.construction.daysLeft / b.days) * 100, "#e2b04a")}<b>${county.construction.daysLeft}d</b></div>`;
  }
  if (mine) {
    if (!county.construction && county.buildings.length < BUILDING_SLOTS) {
      html += `<div class="spGrid">`;
      for (const b of BUILDING_IDS) {
        if (county.buildings.includes(b)) continue;
        const why = buildBlocker(state, player, id, b);
        const s = BUILDINGS[b];
        html += `<button class="spBtn" data-act="build" data-arg="${b}" ${why ? "disabled" : ""} title="${s.effect}${why ? "\n" + why : ""}">${s.label}<small>${s.cost}g · ${s.days}d</small></button>`;
      }
      html += `</div>`;
    }
    if (county.holdings.some((h) => h.daysLeft <= 0)) {
    html += `<div class="spSection">Convert principal settlement</div><div class="spGrid">`;
    for (const k of Object.keys(HOLDINGS) as HoldingKind[]) {
      if (k === county.kind) continue;
      const h = HOLDINGS[k];
      html += `<button class="spBtn" data-act="convert" data-arg="${k}" ${player.gold < CONVERT_COST ? "disabled" : ""} title="Tax ×${h.tax} · Levies ×${h.levy} · Defence ×${h.defence}">To ${h.label}<small>${CONVERT_COST}g</small></button>`;
    }
    html += `</div>`;
    }
    html += `<button class="spBtn wide" data-act="raiseHere">Raise army here</button>`;
  }
  return html;
}

function renderRaise(state: GameState, rally: number): string {
  const p = state.realms[state.playerId]!;
  const levies = availableLevies(state, p.id);
  const regs = regimentsOfRealm(state, p.id).filter((r) => !r.army);
  const chars = charactersOf(state, p.id).filter((c) => !c.army).sort((a, b) => b.martial - a.martial);
  const nCounties = countiesOf(state, p.id).length;
  let html = header("Raise army", `Rally at ${countyName(state, rally)} · ${armiesOf(state, p.id).length}/${maxArmies(p)} armies`);
  html += `<div class="spSection">Levies — <span id="raiseLevyText"></span></div>`;
  html += `<input id="raiseLevy" type="range" min="0" max="100" step="5" value="100" />`;
  html += `<div class="spSub">${formatCount(levies)} available from ${nCounties} ${nCounties === 1 ? "county" : "counties"}. Levies are cheap but weak (dmg ${LEVY.damage}, tough ${LEVY.toughness}). Distant levies take longer to gather.</div>`;
  html += `<div class="spSection">Men-at-arms</div><div id="raiseRegs">`;
  html += regs.length
    ? regs.map((r) => `<label class="spCheck"><input type="checkbox" value="${r.id}" checked /> ${UNITS[r.type].label} <span class="spSub">${Math.round(r.size)} men</span></label>`).join("")
    : `<div class="spSub">No regiments at home — buy some under Men-at-arms.</div>`;
  html += `</div><div class="spSection">Commander</div><select id="raiseCmd"><option value="0">None</option>`;
  html += chars.map((c, k) => `<option value="${c.id}" ${k === 0 ? "selected" : ""}>${c.name} — Martial ${c.martial}, ${c.trait}</option>`).join("");
  html += `</select><button class="spBtn wide primary" data-act="raise">Raise army</button>`;
  return html;
}

function renderMaa(state: GameState): string {
  const p = state.realms[state.playerId]!;
  const owned = regimentsOfRealm(state, p.id);
  let html = header("Men-at-arms", `${owned.length}/${regimentCap(state, p)} regiments · 100 men each · domain ${countiesOf(state, p.id).length}/${domainLimit(state, p)}`);
  html += `<table class="spTable"><tr><th>Type</th><th>Dmg</th><th>Tough</th><th>Counters</th><th>Own</th><th></th></tr>`;
  for (const t of REGIMENT_TYPES) {
    const u = UNITS[t];
    const why = buyBlocker(state, p, t);
    const n = owned.filter((r) => r.type === t).length;
    html += `<tr><td>${u.label}</td><td>${u.damage}</td><td>${u.toughness}</td><td class="spSub">${u.counters.map((c) => UNITS[c].label).join(", ") || "—"}</td><td>${n}</td>
      <td><button class="spBtn" data-act="buy" data-arg="${t}" ${why ? "disabled" : ""} title="${why ?? `Upkeep ${u.upkeep}/mo raised, half at home`}">Buy<small>${u.cost}g</small></button></td></tr>`;
  }
  html += `</table><div class="spSub">Counters halve the damage of the units they counter. Regiments at home refill and cost half upkeep.</div>`;
  return html;
}

const PHASE_TEXT = { maneuver: "Manoeuvre", main: "Main battle", pursuit: "Pursuit" } as const;

/** D-48..D-50: both sides, phase, losses and the advantage breakdown. */
function renderBattle(state: GameState, id: number): string {
  const b = battleOf(state, id);
  if (!b) return header("Battle over", "The field is quiet.");
  let html = header(`Battle of ${countyName(state, b.county)}`, `${PHASE_TEXT[b.phase]} · day ${b.days}`);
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

/** Called a few times a second. */
export function renderPanels(state: GameState): void {
  stateRef = state;
  const el = $("sidePanel");
  if (!mode || state.phase !== "play") {
    el.classList.add("hidden");
    return;
  }
  el.classList.remove("hidden");
  if (mode.kind === "raise") {
    if (built !== "raise") {
      el.innerHTML = renderRaise(state, mode.rally);
      built = "raise";
    }
    const share = Number((document.getElementById("raiseLevy") as HTMLInputElement).value) / 100;
    $("raiseLevyText").textContent = `${Math.round(share * 100)}% · ${formatCount(availableLevies(state, state.playerId) * share)} men`;
    return;
  }
  const html = mode.kind === "county" ? renderCounty(state, mode.county) : mode.kind === "battle" ? renderBattle(state, mode.battle) : renderMaa(state);
  if (html !== built) {
    el.innerHTML = html;
    built = html;
  }
}
