// Outliner (v0.3, after Victoria 3's and CK3's): the right-hand list of what
// needs watching — your armies, wars, works under way, settlers, roads being
// laid. Sections fold; clicking an entry selects or opens it.
import type { GameState } from "../sim/game/types";
import { isMinimized } from "./minimize";
import { armiesOf } from "../sim/game/armies";
import { countyName } from "../sim/game/counties";
import { cbLabel, sideOf, warscore, warsOf } from "../sim/game/diplomacy";
import { worksLabel, worksOf } from "../sim/game/districts";
import { ROAD_NAMES } from "../sim/game/roads";
import { formatCount } from "../render/labels";
import { carriedMen, fleetsOf, shipCount } from "../sim/game/navy";

export interface OutlinerHooks {
  selectArmy(id: number): void;
  openWar(id: number): void;
  openCounty(id: number): void;
  selectFleet(id: number): void;
  selectedFleet(): number;
}

const I = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
/** Section icons (same line style as the rail). */
const ICON: Record<string, string> = {
  armies: I("M4 4l10 10M4 4v3l9 9M4 4h3l9 9M20 4L10 14M20 4v3l-9 9M20 4h-3l-9 9"),
  wars: I("M5 3v18M5 4h12l-3 4 3 4H5"),
  works: I("M4 20h16M6 20V10l6-5 6 5v10M10 20v-5h4v5"),
  fleets: I("M3 15h18l-3 4H6zM12 15V4M12 5l6 7h-6"),
};
const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
const folded = new Set<string>();
let hooks: OutlinerHooks;
let last = "";

export function initOutliner(h: OutlinerHooks): void {
  hooks = h;
  const el = document.getElementById("outliner")!;
  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-min]")) {
      last = "";
      return;
    }
    const sec = t.closest<HTMLElement>("[data-fold]");
    if (sec) {
      const k = sec.dataset.fold!;
      if (folded.has(k)) folded.delete(k);
      else folded.add(k);
      last = "";
      return;
    }
    const item = t.closest<HTMLElement>("[data-go]");
    if (!item) return;
    const [kind, id] = item.dataset.go!.split(":");
    if (kind === "army") hooks.selectArmy(Number(id));
    else if (kind === "fleet") hooks.selectFleet(Number(id));
    else if (kind === "war") hooks.openWar(Number(id));
    else hooks.openCounty(Number(id));
  });
}

export function renderOutliner(state: GameState, selected: number): void {
  const p = state.realms[state.playerId]!;
  const el = document.getElementById("outliner")!;
  if (state.phase !== "play" || !p.alive) {
    el.classList.add("hidden");
    return;
  }
  el.classList.remove("hidden");
  const sections: [string, string, string[]][] = [];
  sections.push(["armies", "Armies", armiesOf(state, p.id).map((a) =>
    `<button type="button" class="olItem${a.id === selected ? " on" : ""}" data-go="army:${a.id}"><b>${formatCount(a.size)}</b> ${countyName(state, a.county)}<span>${a.battle ? "in battle" : a.state}${a.path.length ? " →" : ""}</span></button>`)]);
  sections.push(["fleets", "Fleets", fleetsOf(state, p.id).map((f) =>
    `<button type="button" class="olItem${f.id === hooks.selectedFleet() ? " on" : ""}" data-go="fleet:${f.id}"><b>${shipCount(f)}</b> ships · ${countyName(state, f.county)}<span>${f.fighting ? "fighting" : f.path.length ? "sailing" : carriedMen(state, f) ? `${formatCount(carriedMen(state, f))} aboard` : "in port"}</span></button>`)]);
  sections.push(["wars", "Wars", warsOf(state, p.id).map((w) => {
    const mine = sideOf(w, p.id) === 0;
    const s = Math.round(warscore(state, w) * (mine ? 1 : -1));
    const foe = state.realms[mine ? w.defender : w.attacker]!;
    const fill = Math.min(50, Math.abs(s) / 2);
    const bar = `<i class="olWs"><i style="${s >= 0 ? `left:50%;width:${fill}%;background:var(--green)` : `left:${50 - fill}%;width:${fill}%;background:var(--red)`}"></i></i>`;
    return `<button type="button" class="olItem olWar" data-go="war:${w.id}" title="${cbLabel(state, w.cb)}"><span class="swatch" style="background:${hex(foe.color)}"></span>${foe.name}${bar}<span style="color:${s >= 0 ? "var(--green)" : "var(--red)"}">${s >= 0 ? "+" : ""}${s}</span></button>`;
  })]);
  const works: string[] = [];
  for (const c of state.counties) {
    if (state.countyOwner[c.id] !== p.id) continue;
    for (const h of worksOf(c)) works.push(`<button type="button" class="olItem" data-go="county:${c.id}">${worksLabel(h)}<span>${Math.max(0, h.works!.daysLeft)}d</span></button>`);
    for (const h of c.holdings) if (h.daysLeft > 0) works.push(`<button type="button" class="olItem" data-go="county:${c.id}">${h.name}<span>${h.daysLeft}d</span></button>`);
  }
  for (const r of Object.values(state.roads)) {
    if (r.owner === p.id && r.building) works.push(`<button type="button" class="olItem" data-go="county:${r.a}">${ROAD_NAMES[r.building.level]}<span>${r.building.daysLeft}d</span></button>`);
  }
  for (const c of state.claims) if (c.realm === p.id) works.push(`<button type="button" class="olItem" data-go="county:${c.county}">Settlers → ${countyName(state, c.county)}<span>${c.daysLeft}d</span></button>`);
  sections.push(["works", "Works and settlers", works]);
  const html = `<button type="button" class="olTop" data-min="outliner"><span>OUTLINER</span><span class="minGlyph">${isMinimized("outliner") ? "+" : "–"}</span></button>` + sections
    .map(([k, title, items]) => `<div class="olSec"><button type="button" class="olHead" data-fold="${k}">${ICON[k] ?? ""}<em>${title}</em><span class="olCount">${items.length}</span><span class="olArrow">${folded.has(k) ? "▸" : "▾"}</span></button>${folded.has(k) ? "" : items.join("") || `<div class="olEmpty">None</div>`}</div>`)
    .join("");
  if (html !== last) {
    el.innerHTML = html;
    last = html;
  }
}
