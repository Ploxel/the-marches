// Side panels (D-37..D-46): county view, raise-army dialog, men-at-arms
// roster. One panel open at a time on the right. Static markup is built when
// a panel opens; numbers refresh in place so buttons and inputs stay usable.
import { availableLevies, armiesOf, maxArmies } from "../sim/game/armies";
import { buildBlocker, buyBlocker, regimentCap, regimentsOfRealm } from "../sim/game/actions";
import { charactersOf } from "../sim/game/characters";
import { countiesOf, countyPopulation, levyCap } from "../sim/game/counties";
import { countyTax, domainLimit } from "../sim/game/economy";
import { BUILDINGS, BUILDING_IDS, BUILDING_SLOTS, CONVERT_COST, HOLDINGS, LEVY, REGIMENT_TYPES, TRAITS, UNITS } from "../sim/game/units";
import type { Command, GameState, HoldingKind } from "../sim/game/types";
import { formatCount } from "../render/labels";

type Issue = (cmd: Command) => void;
type Mode = { kind: "county"; tile: number } | { kind: "raise"; rally: number } | { kind: "maa" } | null;

const $ = (id: string) => document.getElementById(id)!;
let mode: Mode = null;
let built = "";
let issue: Issue = () => undefined;

export function initPanels(issueCommand: Issue): void {
  issue = issueCommand;
  // pointerdown, not click: the panel may re-render between press and release.
  $("sidePanel").addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!btn || (btn as HTMLButtonElement).disabled) return;
    onAction(btn.dataset.act!, btn.dataset.arg ?? "");
  });
}

let stateRef: GameState | null = null;

export function openCounty(tile: number): void {
  mode = { kind: "county", tile };
  built = "";
}
export function openRaise(rally: number): void {
  mode = { kind: "raise", rally };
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
export function panelOpen(): boolean {
  return mode !== null;
}

function onAction(act: string, arg: string): void {
  const state = stateRef;
  if (!state) return;
  switch (act) {
    case "close":
      closePanel();
      break;
    case "build":
      if (mode?.kind === "county") issue({ kind: "build", county: mode.tile, building: arg as never });
      built = "";
      break;
    case "convert":
      if (mode?.kind === "county") issue({ kind: "convert", county: mode.tile, holding: arg as HoldingKind });
      built = "";
      break;
    case "buy":
      issue({ kind: "buyRegiment", type: arg as never });
      built = "";
      break;
    case "raise": {
      if (mode?.kind !== "raise") return;
      const share = Number((document.getElementById("raiseLevy") as HTMLInputElement).value) / 100;
      const regiments = [...document.querySelectorAll<HTMLInputElement>("#raiseRegs input:checked")].map((i) => Number(i.value));
      const commander = Number((document.getElementById("raiseCmd") as HTMLSelectElement).value);
      issue({ kind: "raise", tile: mode.rally, levyShare: share, regiments, commander });
      closePanel();
      break;
    }
  }
}

const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
const bar = (pct: number, color: string) =>
  `<div class="bar small"><div class="barFill" style="width:${Math.max(0, Math.min(100, pct))}%;background:${color}"></div></div>`;

function header(title: string, sub: string, color?: number): string {
  return `<div class="spHead">${color !== undefined ? `<div class="banner" style="background:${hex(color)}"></div>` : ""}
    <div><div class="spTitle serif">${title}</div><div class="spSub">${sub}</div></div>
    <button class="spClose" data-act="close" title="Close (Esc)">✕</button></div>`;
}

function renderCounty(state: GameState, tile: number): string {
  const county = state.counties[tile];
  if (!county) return "";
  const ownerId = state.owner[tile]!;
  const owner = state.realms[ownerId]!;
  const mine = ownerId === state.playerId;
  const player = state.realms[state.playerId]!;
  const holding = HOLDINGS[county.kind];
  const capital = owner.settlements[0] === tile;
  let html = header(county.name, `${holding.label}${capital ? " · Capital" : ""} · ${owner.name}`, owner.color);
  html += `<div class="spRow"><span>Development</span><b>${county.development.toFixed(1)}</b></div>`;
  html += `<div class="spRow"><span>Control</span>${bar(county.control, county.control < 60 ? "#d0573f" : "#86b46c")}<b>${Math.round(county.control)}%</b></div>`;
  html += `<div class="spRow"><span>Population</span><b>${formatCount(countyPopulation(state, county))}</b></div>`;
  if (mine || owner.kind !== "minor") {
    html += `<div class="spRow"><span>Levies</span><b>${formatCount(county.levies)} / ${formatCount(levyCap(state, county))}</b></div>`;
    html += `<div class="spRow"><span>Tax</span><b>${countyTax(state, county).toFixed(1)} gold/mo</b></div>`;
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
      for (const id of BUILDING_IDS) {
        if (county.buildings.includes(id)) continue;
        const why = buildBlocker(state, player, tile, id);
        const b = BUILDINGS[id];
        html += `<button class="spBtn" data-act="build" data-arg="${id}" ${why ? "disabled" : ""} title="${b.effect}${why ? "\n" + why : ""}">${b.label}<small>${b.cost}g · ${b.days}d</small></button>`;
      }
      html += `</div>`;
    }
    html += `<div class="spSection">Holding</div><div class="spGrid">`;
    for (const k of Object.keys(HOLDINGS) as HoldingKind[]) {
      if (k === county.kind) continue;
      const h = HOLDINGS[k];
      html += `<button class="spBtn" data-act="convert" data-arg="${k}" ${player.gold < CONVERT_COST ? "disabled" : ""} title="Tax ×${h.tax} · Levies ×${h.levy} · Defence ×${h.defence}">To ${h.label}<small>${CONVERT_COST}g</small></button>`;
    }
    html += `</div>`;
  }
  return html;
}

function renderRaise(state: GameState, rally: number): string {
  const p = state.realms[state.playerId]!;
  const county = state.counties[rally];
  const levies = availableLevies(state, p.id);
  const regs = regimentsOfRealm(state, p.id).filter((r) => !r.army);
  const chars = charactersOf(state, p.id).filter((c) => !c.army).sort((a, b) => b.martial - a.martial);
  let html = header("Raise army", `Rally at ${county?.name ?? "capital"} · ${armiesOf(state, p.id).length}/${maxArmies(p)} armies`);
  html += `<div class="spSection">Levies — <span id="raiseLevyText"></span></div>`;
  html += `<input id="raiseLevy" type="range" min="0" max="100" step="5" value="100" />`;
  const nCounties = countiesOf(state, p.id).length;
  html += `<div class="spSub">${formatCount(levies)} available from ${nCounties} ${nCounties === 1 ? "county" : "counties"}. Levies are cheap but weak (dmg ${LEVY.damage}, tough ${LEVY.toughness}).</div>`;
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
  let html = header("Men-at-arms", `${owned.length}/${regimentCap(state, p)} regiments · 100 men each`);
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

/** Called a few times a second. */
export function renderPanels(state: GameState): void {
  stateRef = state;
  const el = $("sidePanel");
  if (!mode || state.phase !== "play") {
    el.classList.add("hidden");
    return;
  }
  if (mode.kind === "county" && !state.counties[mode.tile]) {
    closePanel();
    el.classList.add("hidden");
    return;
  }
  el.classList.remove("hidden");
  if (mode.kind === "raise") {
    if (!built) {
      el.innerHTML = renderRaise(state, mode.rally);
      built = "raise";
    }
    const share = Number((document.getElementById("raiseLevy") as HTMLInputElement).value) / 100;
    $("raiseLevyText").textContent = `${Math.round(share * 100)}% · ${formatCount(availableLevies(state, state.playerId) * share)} men`;
    return;
  }
  // County and roster panels have no inputs: rebuild only when the markup changes.
  const html = mode.kind === "county" ? renderCounty(state, mode.tile) : renderMaa(state);
  if (html !== built) {
    el.innerHTML = html;
    built = html;
  }
}

export function domainText(state: GameState): string {
  const p = state.realms[state.playerId]!;
  return `${countiesOf(state, p.id).length}/${domainLimit(state, p)}`;
}

export function traitText(trait: keyof typeof TRAITS): string {
  return TRAITS[trait];
}
