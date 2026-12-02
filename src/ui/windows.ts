// Windows of the left menu rail (v0.3 UI rework, see .planning/UI-PLAN.md).
// Built in CK3's look inside the side panel: Realm, Character, Economy (a
// Victoria-like budget in gold), Military, Vassals, Ledger, and placeholder
// windows for systems still to come, each saying what it will hold.
import { countyTitlesOf } from "../sim/game/titles";
import type { GameState } from "../sim/game/types";
import { armiesOf, availableLevies, maxArmies } from "../sim/game/armies";
import { manpowerOf, maxManpower, regimentCap, regimentCapParts, regimentsOfRealm } from "../sim/game/actions";
import { charactersOf, rulerOf } from "../sim/game/characters";
import { countiesOf, countyName, levyCap } from "../sim/game/counties";
import { countyTax, domainLimit, incomeParts, upkeepParts, vassalTribute, TAX_SHARE } from "../sim/game/economy";
import { DAYS_PER_WEEK, formatDate } from "../sim/game/calendar";
import { harvestFactors } from "../sim/game/climate";
import { titlesOf } from "../sim/game/duchies";
import { blocArea, vassalsOf } from "../sim/game/territory";
import { OBLIGATION_TEXT } from "../sim/game/vassals";
import { TRAITS, UNITS } from "../sim/game/units";
import { SKY_NAMES } from "../sim/world/weather";
import { formatCount } from "../render/labels";
import { marketsWindow, topBarGoods } from "./foodUi";
import { foodStored } from "../sim/game/food";
import { partsTip, tipAttr } from "./tooltip";

const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;
const g1 = (n: number) => (Math.abs(n) >= 100 ? Math.round(n).toLocaleString("en-US") : n.toFixed(1));

export interface WindowDef {
  id: string;
  label: string;
  /** One line under the label; placeholders say what they will hold. */
  blurb: string;
  soon?: boolean;
  key?: string;
}

/** The rail, top to bottom (Victoria 3's left menu, CK3's windows). */
export const WINDOWS: WindowDef[] = [
  { id: "realm", label: "Realm", blurb: "Your kingdom, its titles and laws", key: "F1" },
  { id: "economy", label: "Economy", blurb: "Treasury, income and expenses", key: "F2" },
  { id: "markets", label: "Markets", blurb: "Your market: prices by scarcity, food and goods" },
  { id: "military", label: "Military", blurb: "Levies, armies and men-at-arms", key: "F3" },
  { id: "diplomacy", label: "Diplomacy", blurb: "Realms, pacts, wars and peace", key: "F4" },
  { id: "vassals", label: "Vassals", blurb: "Those who hold land of you", key: "F5" },
  { id: "council", label: "Council", blurb: "Chancellor, steward, marshal, spymaster and chaplain: each with a task.", soon: true },
  { id: "court", label: "Court", blurb: "Courtiers, guests, your dynasty and its renown.", soon: true },
  { id: "laws", label: "Laws", blurb: "Crown authority, succession and realm laws.", soon: true },
  { id: "faith", label: "Faith", blurb: "Your faith, its holy sites, clergy and piety.", soon: true },
  { id: "culture", label: "Culture", blurb: "Your people's culture and traditions; later, the races of the world.", soon: true },
  { id: "innovations", label: "Innovations", blurb: "Knowledge your culture gathers over the eras.", soon: true },
  { id: "decisions", label: "Decisions", blurb: "Great undertakings: found a kingdom, call a council, hold a feast.", soon: true },
  { id: "intrigue", label: "Intrigue", blurb: "Schemes, secrets and hooks.", soon: true },
  { id: "ledger", label: "Ledger", blurb: "Every realm in numbers", key: "F6" },
];

function head(title: string, sub: string, color?: number): string {
  return `<div class="spHead">${color !== undefined ? `<div class="banner" style="background:${hex(color)}"></div>` : ""}
    <div><div class="spTitle serif">${title}</div><div class="spSub">${sub}</div></div>
    <button class="spClose" data-act="close" title="Close (Esc)">✕</button></div>`;
}
const row = (label: string, value: string, tip = "") => `<div class="spRow"${tip ? tipAttr(tip) : ""}><span>${label}</span><b>${value}</b></div>`;
const section = (t: string) => `<div class="spSection">${t}</div>`;
const soonBox = (text: string) => `<div class="soonBox"><span class="soonTag">Coming</span>${text}</div>`;

export function renderWindow(state: GameState, id: string): string {
  const p = state.realms[state.playerId]!;
  const def = WINDOWS.find((w) => w.id === id);
  switch (id) {
    case "realm": {
      const ruler = rulerOf(state, p.id);
      const titles = titlesOf(state, p.id);
      const held = countiesOf(state, p.id).reduce((s, c) => s + c.holdings.length, 0);
      let h = head(p.name, `Kingdom · ${p.counties} cells`, p.color);
      h += `<button class="spBtn wide" data-act="rename" data-arg="realm:${p.id}">✎ Rename your realm</button>`;
      h += row("Ruler", ruler ? ruler.name : "—");
      h += row("Capital", p.capital >= 0 ? countyName(state, p.capital) : "—");
      h += row("Land", `${((blocArea(state, p.id) / state.world.landArea) * 100).toFixed(1)}% of Sundermark`);
      h += row("People", formatCount(p.population));
      h += row("Domain", `${held} / ${domainLimit(state, p)} settlements`, partsTip("Domain limit", [], domainLimit(state, p), "settlements", "Settlements you hold yourself. Above the limit, income falls 4 % per settlement. Stewardship and titles raise it."));
      h += section(`Titles (${titles.length})`);
      const ct = countyTitlesOf(state, p.id);
      if (ct.length) h += `<div class="spSub">${ct.length} county titles: ${ct.slice(0, 6).map((t) => t.name.replace("County of ", "")).join(", ")}${ct.length > 6 ? "…" : ""}</div>`;
      h += titles.length ? titles.map((d) => row(d.name, "Duchy")).join("") : `<div class="spSub">No duchy titles yet: hold most of a duchy's cells to create one (cell window).</div>`;
      h += section("Laws and succession");
      h += soonBox("Crown authority, succession (partition, primogeniture, elective) and realm laws.");
      h += section("Dynasty");
      h += soonBox("House, heirs, marriages and dynasty legacies.");
      return h;
    }
    case "character": {
      const ruler = rulerOf(state, p.id);
      let h = head(ruler?.name ?? "Your ruler", `Ruler of ${p.name}`, p.color);
      h += `<div class="portraitBig" aria-hidden="true">${PORTRAIT_SVG}</div>`;
      if (ruler) {
        h += row("Martial", String(ruler.martial), "Leads armies: each point is a point of battle advantage.");
        h += row("Stewardship", String(ruler.stewardship), "Raises the domain limit (one settlement per 3 points).");
        h += row("Trait", ruler.trait, TRAITS[ruler.trait]);
      }
      const knights = charactersOf(state, p.id).filter((c) => c.role === "knight" && c.alive);
      h += section(`Knights and commanders (${knights.length})`);
      h += knights.slice(0, 12).map((k) => row(k.name, `martial ${k.martial} · ${k.trait}`, TRAITS[k.trait])).join("") || `<div class="spSub">None yet.</div>`;
      h += section("Portrait, age, health, lifestyle");
      h += soonBox("A portrait you choose, age and health, lifestyle and education, stress. In multiplayer, the character sheet others see when they click you.");
      return h;
    }
    case "economy": {
      const inc = incomeParts(state, p);
      const up = upkeepParts(state, p);
      const income = inc.reduce((s, x) => s + x.value, 0);
      const upkeep = up.reduce((s, x) => s + x.value, 0);
      const net = income - upkeep;
      const toPay = (DAYS_PER_WEEK - (state.tick % DAYS_PER_WEEK)) % DAYS_PER_WEEK || DAYS_PER_WEEK;
      let h = head("Economy", `Treasury and budget · ${formatDate(state.tick)}`);
      h += row("Treasury", `${formatCount(Math.floor(p.gold))} gold`);
      h += row("Balance", `<span style="color:${net < 0 ? "var(--red)" : "var(--green)"}">${net >= 0 ? "+" : ""}${g1(net)}</span> gold/month`);
      h += row("Next payday", `in ${toPay} day${toPay === 1 ? "" : "s"} (weekly)`, partsTip("Weekly payday", [], (net * DAYS_PER_WEEK) / 30, "gold", "The treasury is paid once a week, seven days of the month's balance at a time."));
      h += section("Income");
      h += inc.map((x) => row(x.label, `${x.value >= 0 ? "+" : "−"}${g1(Math.abs(x.value))}`)).join("");
      h += section("Expenses");
      h += up.length ? up.map((x) => row(x.label, `−${g1(x.value)}`)).join("") : `<div class="spSub">No expenses.</div>`;
      h += section("Richest counties");
      const counties = countiesOf(state, p.id).map((c) => ({ c, tax: countyTax(state, c) })).sort((a, b) => b.tax - a.tax).slice(0, 8);
      h += counties.map(({ c, tax }) => {
        const hv = harvestFactors(state, c.id);
        return row(countyName(state, c.id), `${g1(tax)} <span class="dim">· harvest ×${(hv.season * hv.weather).toFixed(2)} · ${SKY_NAMES[hv.w.sky].toLowerCase()}</span>`);
      }).join("");
      if (vassalsOf(state, p.id).length) h += row("Vassal tribute", `+${g1(vassalTribute(state, p))}`);
      // v0.5: food and goods.
      const acc = p.foodAcc;
      h += section("Food");
      h += row("In store", `${formatCount(foodStored(state, p.id))}`, topBarGoods(state, p.id).foodTip);
      if (acc) h += row("Last month", `grown ${formatCount(acc.grown)} · eaten ${formatCount(acc.eaten)}${acc.missing ? ` · <span style="color:var(--red)">missing ${formatCount(acc.missing)}</span>` : ""}`);
      h += `<button class="spBtn wide" data-act="openWin" data-arg="markets">Markets and prices</button>`;
      h += section("Later");
      h += soonBox("Caravans between markets, minting coin from copper, silver and gold (with inflation), mines that run out, and a Victoria-style budget.");
      return h;
    }
    case "markets": {
      let h = head("Markets", "Prices by scarcity · EU5 style");
      h += marketsWindow(state, p.id, row, section);
      return h;
    }
    case "military": {
      const mine = armiesOf(state, p.id);
      let h = head("Military", `${mine.length} / ${maxArmies(p)} armies in the field`);
      const levyTotal = countiesOf(state, p.id).reduce((s, c) => s + levyCap(state, c), 0);
      h += row("Levies ready", `${formatCount(availableLevies(state, p.id))} / ${formatCount(levyTotal)}`, partsTip("Levies", [], levyTotal, "men", "Peasants called to arms from your counties; they refill over about four months."));
      h += row("Men-at-arms", `${regimentsOfRealm(state, p.id).length} / ${regimentCap(state, p)} regiments`, partsTip("Regiment limit", regimentCapParts(state, p), regimentCap(state, p), "regiments", "Expandable: more counties, barracks and duchy titles.", 0));
      h += row("Manpower", `${formatCount(manpowerOf(state, p))} / ${formatCount(maxManpower(state, p))}`, partsTip("Manpower", [], maxManpower(state, p), "trained men", "3 % of your people. Recruiting and reinforcing men-at-arms draws on it; it refills over about two years.", 0));
      h += `<div class="row2"><button class="spBtn" data-act="winRaise" ${mine.length >= maxArmies(p) ? "disabled" : ""}>Raise army</button><button class="spBtn" data-act="winMaa">Men-at-arms</button></div>`;
      h += section("Armies");
      h += mine.length
        ? mine.map((a) => `<button class="spBtn wide listBtn" data-act="selectArmy" data-arg="${a.id}">${formatCount(a.size)} men · ${countyName(state, a.county)}<small>${a.state}${a.path.length ? ` → ${countyName(state, a.path[a.path.length - 1]!)}` : ""}</small></button>`).join("")
        : `<div class="spSub">No army in the field.</div>`;
      const regs = regimentsOfRealm(state, p.id);
      if (regs.length) {
        h += section("Regiments");
        h += regs.map((r) => row(UNITS[r.type].label, `${Math.round(r.size)} men · exp ${Math.round((r.experience ?? 0) * 100)} %${r.army ? " · in the field" : " · at home"}`)).join("");
      }
      h += section("Sieges and supply");
      h += soonBox("Siege engines, breaches and assaults (CK3), food carried by armies and supply depots (EU5).");
      return h;
    }
    case "vassals": {
      const vs = vassalsOf(state, p.id).map((v) => state.realms[v]!);
      let h = head("Vassals", `${vs.length} vassal realm${vs.length === 1 ? "" : "s"}`);
      if (!vs.length) h += `<div class="spSub">No vassals yet. Grant a county to a knight (county window), or offer vassalage to a minor realm (Diplomacy).</div>`;
      for (const v of vs) {
        const tribute = countiesOf(state, v.id).reduce((s, c) => s + countyTax(state, c), 0) * TAX_SHARE[v.obligation];
        h += `<button class="spBtn wide listBtn" data-act="realm" data-arg="${v.id}"><span class="swatch" style="background:${hex(v.color)}"></span>${v.name}<small>${v.counties} counties · ${OBLIGATION_TEXT[v.obligation]} obligations · ${g1(tribute)} gold/mo</small></button>`;
      }
      h += section("Contracts and factions");
      h += soonBox("Feudal contracts, vassal opinion and factions, council seats for powerful vassals.");
      return h;
    }
    case "ledger": {
      const size = (rid: number) => blocArea(state, rid);
      const all = state.realms.filter((r) => r && r.id !== 0 && r.alive && !r.liege).sort((a, b) => size(b.id) - size(a.id));
      let h = head("Ledger", "Every independent realm");
      h += `<table class="ledger"><tr><th>#</th><th>Realm</th><th>Land</th><th>People</th></tr>` +
        all.slice(0, 40).map((r, k) => `<tr class="${r.id === p.id ? "me" : ""}"><td>${k + 1}</td><td><span class="swatch" style="background:${hex(r.color)}"></span>${r.name}</td><td>${((size(r.id) / state.world.landArea) * 100).toFixed(1)}%</td><td>${formatCount(r.population)}</td></tr>`).join("") + "</table>";
      return h;
    }
    default:
      return head(def?.label ?? "Window", def?.soon ? "In development" : "") + soonBox(def?.blurb ?? "Not available yet.");
  }
}

/** A plain silhouette until portraits exist. */
export const PORTRAIT_SVG = `<svg viewBox="0 0 40 40" aria-hidden="true"><defs><linearGradient id="pg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a3f2f"/><stop offset="1" stop-color="#2a231a"/></linearGradient></defs><rect width="40" height="40" fill="url(#pg)"/><circle cx="20" cy="15" r="7" fill="#8c7a5c"/><path d="M6 40c1-9 7-14 14-14s13 5 14 14z" fill="#8c7a5c"/><path d="M12 9l3 3 5-5 5 5 3-3v5H12z" fill="#e2b04a"/></svg>`;
