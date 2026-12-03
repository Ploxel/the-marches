// Windows of the left menu rail (v0.3 UI rework, see .planning/UI-PLAN.md).
// Built in CK3's look inside the side panel: Realm, Character, Economy (a
// Victoria-like budget in gold), Military, Vassals, Ledger, and placeholder
// windows for systems still to come, each saying what it will hold.
import { countyTitlesOf } from "../sim/game/titles";
import type { GameState } from "../sim/game/types";
import { armiesOf, availableLevies, maxArmies } from "../sim/game/armies";
import { regimentFull, manpowerOf, maxManpower, regimentCap, regimentCapParts, regimentsOfRealm } from "../sim/game/actions";
import { ADULT, ageOf, charactersOf, childrenOf, heirOf, rulerOf } from "../sim/game/characters";
import { countiesOf, countyName, levyCap } from "../sim/game/counties";
import { countyTax, domainLimit, incomeParts, upkeepParts, TAX_SHARE } from "../sim/game/economy";
import { MAX_INFLATION, MINT_GAIN, MINT_INFLATION, inflationCost, mintInflation } from "../sim/game/mines";
import { DAYS_PER_WEEK, formatDate } from "../sim/game/calendar";
import { harvestFactors } from "../sim/game/climate";
import { titlesOf } from "../sim/game/duchies";
import { blocArea, blocPopulation, vassalsOf } from "../sim/game/territory";
import { OBLIGATION_TEXT, WITHHOLD_BELOW, feastBlocker, feastCost, liegeOpinion, loyaltyLevyShare, loyaltyTributeShare } from "../sim/game/vassals";
import { TRAITS, UNITS } from "../sim/game/units";
import { SKY_NAMES } from "../sim/world/weather";
import { formatCount } from "../render/labels";
import { marketsWindow, topBarGoods } from "./foodUi";
import { foodStored } from "../sim/game/food";
import { partsTip, tipAttr } from "./tooltip";
import { bigStat, legend, meter, sparkline, stackBar } from "./charts";
import { history } from "./history";
import { fold } from "./fold";
import { TIER_ICONS, icon } from "./icon";
import { RANK_REALM, RANK_TITLE, empiresOf, kingdomsOf, realmRank } from "../sim/game/highTitles";
import { FEAST_GOODWILL, FEAST_YEARS, warsOf } from "../sim/game/diplomacy";
import { DEMAND_AT, FACTION_TEXT, factionOf, factionPower, factionsOf, liegeDefense } from "../sim/game/factions";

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
/** The market the Markets window shows (−1: the player's own). Set by a click in the Markets map mode. */
let marketFocus = -1;
export const setMarketFocus = (m: number) => (marketFocus = m);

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
    <button class="spClose" data-act="close" title="Close (Esc)"><img src="${import.meta.env.BASE_URL}icons/ui/close.png" alt="✕" /></button></div>`;
}
const row = (label: string, value: string, tip = "") => `<div class="spRow"${tip ? tipAttr(tip) : ""}><span>${label}</span><b>${value}</b></div>`;
const section = (t: string) => `<div class="spSection">${t}</div>`;
const soonBox = (text: string) => `<div class="soonBox"><span class="soonTag">Coming</span>${text}</div>`;

export function renderWindow(state: GameState, id: string): string {
  const p = state.realms[state.playerId]!;
  const def = WINDOWS.find((w) => w.id === id);
  switch (id) {
    case "realm": {
      // v0.5 design pass: the numbers first, their change, reasons in tooltips, actions at the bottom.
      const ruler = rulerOf(state, p.id);
      const held = countiesOf(state, p.id).reduce((s, c) => s + c.holdings.filter((x) => x.kind !== "castle").length, 0);
      const lim = domainLimit(state, p);
      const rank = realmRank(state, p.id);
      const hist = history();
      const people = blocPopulation(state, p.id);
      const prev = hist.length >= 2 ? hist[hist.length - 2]!.people : people;
      let h = head(p.name, `${RANK_TITLE[rank]}${ruler ? ` ${ruler.name}` : ""} · ${RANK_REALM[rank]} · ${p.counties} cells`, p.color);
      h += `<div class="statGrid">`;
      h += bigStat("People", formatCount(people), `${people >= prev ? "+" : ""}${formatCount(people - prev)} last month${people > p.population ? ` · domain ${formatCount(p.population)}` : ""}`, people >= prev, sparkline(hist.map((x) => x.people), "#7fb069", 70, 26));
      h += bigStat("Land", `${((blocArea(state, p.id) / state.world.landArea) * 100).toFixed(1)}%`, "of Sundermark", null);
      h += `</div>`;
      h += `<div class="meterRow"${tipAttr(partsTip("Domain limit", [], lim, "settlements", "Settlements you hold yourself. Above the limit, income falls 4 % per settlement. Stewardship and titles raise it."))}><span>Domain</span>${meter(held, lim, held > lim ? "#d0573f" : "#d9a441")}<b>${held} / ${lim}</b></div>`;
      h += row("Capital", p.capital >= 0 ? countyName(state, p.capital) : "—");
      const emp = empiresOf(state, p.id), kin = kingdomsOf(state, p.id), duc = titlesOf(state, p.id), ct = countyTitlesOf(state, p.id);
      const tline = (tier: string, list: { name: string }[]) => list.map((t) => `<div class="spRow"><span>${icon(TIER_ICONS[tier.toLowerCase()]!, "tierIcon")}${t.name}</span><b class="spSub">${tier}</b></div>`).join("");
      h += fold("realmTitles", "Titles", tline("Empire", emp) + tline("Kingdom", kin) + tline("Duchy", duc) + (ct.length ? `<div class="spSub">${ct.length} county titles: ${ct.slice(0, 8).map((t) => t.name.replace("County of ", "")).join(", ")}${ct.length > 8 ? "…" : ""}</div>` : ""), true, `${emp.length + kin.length + duc.length + ct.length}`);
      h += fold("realmSucc", "Succession and dynasty", successionHtml(state, p.id), false, ruler?.house ? `House ${ruler.house}` : "");
      h += `<div class="actions"><button class="spBtn" data-act="rename" data-arg="realm:${p.id}">✎ Rename realm</button><button class="spBtn" data-act="openWin" data-arg="vassals">Vassals</button></div>`;
      return h;
    }
    case "character": {
      const ruler = rulerOf(state, p.id);
      const age = ruler ? ageOf(state, ruler) : 0;
      let h = head(ruler?.name ?? "Your ruler", `Ruler of ${p.name}${ruler ? ` · ${age} years · House ${ruler.house ?? "?"}` : ""}`, p.color);
      h += `<div class="portraitBig framed" aria-hidden="true">${PORTRAIT_SVG}${icon("characters/portrait_frame", "pFrame")}</div>`;
      const traitIcon = (t: string) => icon(`characters/${t.toLowerCase().replace(/ /g, "_")}`, "tierIcon");
      if (ruler) {
        h += row(`${icon("characters/martial", "tierIcon")}Martial`, String(ruler.martial), "Leads armies: each point is a point of battle advantage.");
        h += row(`${icon("characters/stewardship", "tierIcon")}Stewardship`, String(ruler.stewardship), "Raises the domain limit (one settlement per 3 points).");
        h += row(`${traitIcon(ruler.trait)}Trait`, ruler.trait, TRAITS[ruler.trait]);
        if (age < ADULT) h += row("Regency", `until ${ADULT}`, "A child rules through a regent: stewardship counts as 6, and vassals doubt a child.");
      }
      h += section("Family");
      h += successionHtml(state, p.id);
      const knights = charactersOf(state, p.id).filter((c) => c.role === "knight" && c.alive);
      h += section(`Knights and commanders (${knights.length})`);
      h += knights.slice(0, 12).map((k) => row(`${icon("characters/knight", "tierIcon")}${k.name}`, `${traitIcon(k.trait)}martial ${k.martial}`, `<div class="tipTitle">${k.trait}</div>${TRAITS[k.trait]}`)).join("") || `<div class="spSub">None yet.</div>`;
      h += section("Portrait, health, lifestyle");
      h += soonBox("A portrait you choose, health, lifestyle and education, stress, marriages. In multiplayer, the character sheet others see when they click you.");
      return h;
    }
    case "economy": {
      // v0.5 design pass: treasury and its monthly change on top, then where the gold comes from and goes.
      const inc = incomeParts(state, p);
      const up = upkeepParts(state, p);
      const income = inc.reduce((s, x) => s + x.value, 0);
      const upkeep = up.reduce((s, x) => s + x.value, 0);
      const net = income - upkeep;
      const toPay = (DAYS_PER_WEEK - (state.tick % DAYS_PER_WEEK)) % DAYS_PER_WEEK || DAYS_PER_WEEK;
      const hist = history();
      let h = head("Economy", formatDate(state.tick));
      h += bigStat("Treasury", `${formatCount(Math.floor(p.gold))}`, `${net >= 0 ? "+" : ""}${g1(net)} gold / month`, net >= 0, sparkline(hist.map((x) => x.gold), net >= 0 ? "#d9a441" : "#d0573f"),
        tipAttr(`<div class="tipTitle">Treasury</div>Paid once a week, seven days of the month's balance at a time (next payday in ${toPay} day${toPay === 1 ? "" : "s"}). The line shows the last ${hist.length} months.`));
      const gains = inc.filter((x) => x.value > 0);
      const costs = [...up, ...inc.filter((x) => x.value < 0).map((x) => ({ label: x.label, value: -x.value }))];
      const gainSum = gains.reduce((s, x) => s + x.value, 0);
      const costSum = costs.reduce((s, x) => s + x.value, 0);
      const scale = Math.max(gainSum, costSum, 1);
      const RED = ["#d0573f", "#e07b39", "#c46a8e", "#a8742a", "#9b5d4a", "#b04a5a", "#7a5a40"];
      const costParts = costs.map((x, i) => ({ ...x, color: RED[i % RED.length] }));
      h += section(`Income <span class="spSub">+${g1(gainSum)} / month</span>`) + stackBar(gains, scale) + fold("ecoIncome", "Income by source", legend(gains, (v) => `+${g1(v)}`), false);
      h += section(`Expenses <span class="spSub">−${g1(costSum)} / month</span>`) + stackBar(costParts, scale) + (costs.length ? fold("ecoCosts", "Expenses by kind", legend(costParts, (v) => `−${g1(v)}`), false) : `<div class="spSub">No expenses.</div>`);
      // v0.5 coin: bullion from copper, silver and gold — mint it (more gold, inflation) or sell it.
      const bull = p.bullion ?? 0;
      const infl = p.inflation ?? 0;
      if (bull > 0.5 || infl > 0.001) {
        h += section(`${icon("economy/mint")} Coin`);
        h += bigStat("Bullion", formatCount(bull), `worth ${formatCount(bull * MINT_GAIN)} minted · ${formatCount(bull)} sold`, null, "",
          tipAttr(`<div class="tipTitle">Bullion</div>Copper, silver and gold from your mines are not sold with your other goods: they pile up here. <b>Mint</b> them into coin for ×${MINT_GAIN} their worth — but every minting stokes inflation. <b>Sell</b> them at the market for their worth, with no inflation.`));
        h += `<div class="spRow"${tipAttr(`<div class="tipTitle">Inflation</div>Each month it eats this share of your income (−${g1(inflationCost(p))} gold now). It fades by itself, slowly: about a third gone each year and a half. Minting a month's income worth of coin adds about ${Math.round(MINT_INFLATION * 100)} %.`)}><span>${icon("economy/inflation")} Inflation</span>${meter(infl, MAX_INFLATION, infl > 0.15 ? "#d0573f" : "#d9a441")}<b>${(infl * 100).toFixed(1)} %</b></div>`;
        if (bull > 0.5) {
          const add = mintInflation(p);
          h += `<div class="actions"><button class="spBtn primary" data-act="mint"${tipAttr(`Mint ${formatCount(bull)} of bullion: +${formatCount(bull * MINT_GAIN)} gold, inflation +${(add * 100).toFixed(1)} %.`)}>${icon("economy/mint")}Mint<small>+${formatCount(bull * MINT_GAIN)}g · +${(add * 100).toFixed(1)} % infl.</small></button><button class="spBtn" data-act="sellBullion"${tipAttr(`Sell it at the market: +${formatCount(bull)} gold, no inflation.`)}>${icon("economy/trade")}Sell<small>+${formatCount(bull)}g</small></button></div>`;
        }
      }
      // Food.
      const acc = p.foodAcc;
      const fnet = acc ? acc.grown - acc.eaten : 0;
      h += section("Food");
      h += bigStat("In store", formatCount(foodStored(state, p.id)), `${fnet >= 0 ? "+" : ""}${formatCount(fnet)} / month${acc?.missing ? " · famine" : ""}`, fnet >= 0 && !acc?.missing, sparkline(hist.map((x) => x.food), "#7fb069"), tipAttr(topBarGoods(state, p.id).foodTip));
      const counties = countiesOf(state, p.id).map((c) => ({ c, tax: countyTax(state, c) })).sort((a, b) => b.tax - a.tax).slice(0, 8);
      h += fold("ecoRich", "Richest cells", counties.map(({ c, tax }) => {
        const hv = harvestFactors(state, c.id);
        return row(countyName(state, c.id), `${g1(tax)} <span class="dim">· harvest ×${(hv.season * hv.weather).toFixed(2)} · ${SKY_NAMES[hv.w.sky].toLowerCase()}</span>`);
      }).join(""), false);
      h += fold("ecoSoon", "Coming", soonBox("A budget with tax and spending levels."), false);
      h += `<div class="actions"><button class="spBtn" data-act="openWin" data-arg="markets">Markets and prices</button></div>`;
      return h;
    }
    case "markets": {
      let h = head("Markets", "Trade, influence and prices");
      h += marketsWindow(state, p.id, row, section, marketFocus);
      return h;
    }
    case "military": {
      // v0.5 design pass: what you can field, as meters; armies; actions at the bottom.
      const mine = armiesOf(state, p.id);
      const levyTotal = countiesOf(state, p.id).reduce((s, c) => s + levyCap(state, c), 0);
      const ready = availableLevies(state, p.id);
      const inField = mine.reduce((s, a) => s + a.size, 0);
      const regs = regimentsOfRealm(state, p.id);
      const cap = regimentCap(state, p);
      let h = head("Military", `${mine.length} / ${maxArmies(p)} armies in the field`);
      h += bigStat("Men in the field", formatCount(inField), `${mine.length} arm${mine.length === 1 ? "y" : "ies"} · ${warsOf(state, p.id).length} war${warsOf(state, p.id).length === 1 ? "" : "s"}`, null);
      h += `<div class="meterRow"${tipAttr(partsTip("Levies", [], levyTotal, "men", "Peasants called to arms from your cells; they refill over about four months. While away, their fields yield less."))}><span>Levies ready</span>${meter(ready, levyTotal, "#d9a441")}<b>${formatCount(ready)}</b></div>`;
      h += `<div class="meterRow"${tipAttr(partsTip("Manpower", [], maxManpower(state, p), "trained men", "Three in ten of your people, less the men already serving. It grows with your population; regiments fill from it.", 0))}><span>Manpower</span>${meter(manpowerOf(state, p), maxManpower(state, p), "#7fb069")}<b>${formatCount(manpowerOf(state, p))}</b></div>`;
      h += `<div class="meterRow"${tipAttr(partsTip("Regiment limit", regimentCapParts(state, p), cap, "regiments", "Expandable: more cells, barracks and duchy titles.", 0))}><span>Regiments</span>${meter(regs.length, cap, "#5b9bd5")}<b>${regs.length} / ${cap}</b></div>`;
      h += section("Armies");
      h += mine.length
        ? mine.map((a) => `<button class="spBtn wide listBtn" data-act="selectArmy" data-arg="${a.id}">${formatCount(a.size)} men · ${countyName(state, a.county)}<small>${a.state}${a.path.length ? ` → ${countyName(state, a.path[a.path.length - 1]!)}` : ""}</small></button>`).join("")
        : `<div class="spSub">No army in the field.</div>`;
      if (regs.length) h += fold("milRegs", "Regiments", regs.map((r) => row(`${UNITS[r.type].label} <span class="spSub">level ${r.level ?? 1}</span>`, `${Math.round(r.size)}/${regimentFull(r)} men · exp ${Math.round((r.experience ?? 0) * 100)} %${r.army ? " · in the field" : " · at home"}`)).join(""), false, `${regs.length}`);
      h += fold("milSoon", "Coming", soonBox("Siege engines, breaches and assaults; food carried by armies and supply depots."), false);
      h += `<div class="actions"><button class="spBtn primary" data-act="winRaise" ${mine.length >= maxArmies(p) ? "disabled" : ""}>Raise army</button><button class="spBtn" data-act="winMaa">Men-at-arms</button></div>`;
      return h;
    }
    case "vassals": {
      // v0.6: loyalty first — who is sour, what they withhold, and the court's tools (feast, gifts).
      const vs = vassalsOf(state, p.id).map((v) => ({ v: state.realms[v]!, op: Math.round(liegeOpinion(state, state.realms[v]!)) })).sort((a, b) => a.op - b.op);
      let h = head("Vassals", `${vs.length} vassal realm${vs.length === 1 ? "" : "s"}`);
      if (!vs.length) {
        h += `<div class="spSub">No vassals yet. Grant a county to a knight (county window), or offer vassalage to a minor realm (Diplomacy).</div>`;
        return h;
      }
      const loyal = vs.filter((x) => x.op >= 20).length, sour = vs.filter((x) => x.op < 0).length, bitter = vs.filter((x) => x.op <= WITHHOLD_BELOW).length;
      const avg = Math.round(vs.reduce((s, x) => s + x.op, 0) / vs.length);
      h += `<div class="statGrid">`;
      h += bigStat("Average opinion", `<i style="font-style:normal;color:${avg >= 0 ? "var(--green)" : "var(--red)"}">${avg >= 0 ? "+" : ""}${avg}</i>`, `${loyal} loyal · ${sour} sour${bitter ? ` · ${bitter} withholding` : ""}`, avg >= 0);
      const tribute = vs.reduce((s, x) => s + countiesOf(state, x.v.id).reduce((t, c) => t + countyTax(state, c), 0) * TAX_SHARE[x.v.obligation] * loyaltyTributeShare(x.op), 0);
      h += bigStat("Tribute", `${g1(tribute)}`, "gold a month", null);
      h += `</div>`;
      const fWhy = feastBlocker(state, p);
      h += `<div class="actions"><button class="spBtn primary" data-act="feast" ${fWhy ? "disabled" : ""}${tipAttr(`<div class="tipTitle">Hold a feast</div>Every vassal +${FEAST_GOODWILL} opinion, fading over ${FEAST_YEARS} years. Costs two months of income; once every two years.${fWhy ? `<div class="tipNote">${fWhy}</div>` : ""}`)}>Hold a feast<small>${fWhy ?? `${feastCost(state, p)} gold`}</small></button></div>`;
      h += `<div class="spSub">Opinion sets what they send: at 0 all levies owed, at −50 half; at ${WITHHOLD_BELOW} or below they pay half their tribute. Sour vassals band into factions.</div>`;
      // v0.6 (R3): factions and how close they are to an ultimatum.
      const fs = factionsOf(state, p.id);
      h += section(`Factions${fs.length ? ` (${fs.length})` : ""}`);
      if (!fs.length) h += `<div class="spSub">No faction stirs against you.</div>`;
      const def = liegeDefense(state, p.id);
      for (const f of fs) {
        const pw = factionPower(state, f, def);
        const tip = `<div class="tipTitle">${FACTION_TEXT[f.kind].name}</div>They want ${FACTION_TEXT[f.kind].demand}. Their might against yours and your loyal vassals': at ${Math.round(DEMAND_AT * 100)} % they send an ultimatum.<br>${f.members.map((m) => state.realms[m]!.name).slice(0, 12).join(", ")}${f.members.length > 12 ? "…" : ""}`;
        h += `<div class="meterRow"${tipAttr(tip)}><span>${FACTION_TEXT[f.kind].name} · ${f.members.length}</span>${meter(Math.min(pw, 1.5), 1.5, pw >= DEMAND_AT ? "#d0573f" : pw >= 0.5 ? "#d9a441" : "#7fb069")}<b>${Math.round(pw * 100)} %${f.ultimatum !== undefined ? " ⚑" : ""}</b></div>`;
      }
      h += section("Vassals, the sourest first");
      for (const { v, op } of vs.slice(0, 40)) {
        const col = op >= 20 ? "var(--green)" : op < 0 ? "var(--red)" : "";
        const fac = factionOf(state, v.id);
        h += `<button class="spBtn vasRow" data-act="realm" data-arg="${v.id}"><span class="swatch" style="background:${hex(v.color)}"></span><span class="vasName">${v.name}</span><span class="vasOp" style="color:${col}">${op >= 0 ? "+" : ""}${op}</span>`
          + `<small>${fac ? `<span style="color:var(--red)">${fac.kind === "independence" ? "wants independence" : "wants lighter duties"}</span> · ` : ""}${v.counties} cells · ${OBLIGATION_TEXT[v.obligation]} duties · levies ×${loyaltyLevyShare(op).toFixed(2)}</small></button>`;
      }
      if (vs.length > 40) h += `<div class="spSub">… and ${vs.length - 40} more.</div>`;
      return h;
    }
    case "ledger": {
      const size = (rid: number) => blocArea(state, rid);
      const all = state.realms.filter((r) => r && r.id !== 0 && r.alive && !r.liege).sort((a, b) => size(b.id) - size(a.id));
      let h = head("Ledger", "Every independent realm");
      h += `<table class="ledger"><tr><th>#</th><th>Realm</th><th>Land</th><th>People</th></tr>` +
        all.slice(0, 40).map((r, k) => `<tr class="${r.id === p.id ? "me" : ""}"><td>${k + 1}</td><td><span class="swatch" style="background:${hex(r.color)}"></span>${r.name}</td><td>${((size(r.id) / state.world.landArea) * 100).toFixed(1)}%</td><td>${formatCount(blocPopulation(state, r.id))}</td></tr>`).join("") + "</table>";
      return h;
    }
    default:
      return head(def?.label ?? "Window", def?.soon ? "In development" : "") + soonBox(def?.blurb ?? "Not available yet.");
  }
}

/** v0.6: the house, the heir and the ruler's children (primogeniture). */
function successionHtml(state: GameState, realm: number): string {
  const ruler = rulerOf(state, realm);
  if (!ruler) return `<div class="spSub">No ruler.</div>`;
  const heir = heirOf(state, realm);
  const kids = childrenOf(state, ruler.id);
  let h = row("Law", "Primogeniture", "The eldest child inherits everything. Without children, a brother or sister; without them, the ablest knight.");
  h += row("Heir", heir ? `${heir.name} (${ageOf(state, heir)})` : "none", heir ? "A child heir would rule through a regent until 16." : "Without an heir the throne passes to a sibling or a knight — and the vassals doubt the newcomer.");
  if (kids.length > 1) h += `<div class="spSub">Children: ${kids.map((k) => `${k.name.split(" ")[0]} (${ageOf(state, k)})`).join(", ")}</div>`;
  const reign = Math.max(0, Math.floor((state.tick - (state.realms[realm]?.reignStart ?? 0)) / 365));
  h += row("Reign", `${reign} year${reign === 1 ? "" : "s"}`, "A new reign is fragile: vassals judge a new ruler for about five years.");
  return h;
}

/** A plain silhouette until portraits exist. */
export const PORTRAIT_SVG = `<svg viewBox="0 0 40 40" aria-hidden="true"><defs><linearGradient id="pg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a3f2f"/><stop offset="1" stop-color="#2a231a"/></linearGradient></defs><rect width="40" height="40" fill="url(#pg)"/><circle cx="20" cy="15" r="7" fill="#8c7a5c"/><path d="M6 40c1-9 7-14 14-14s13 5 14 14z" fill="#8c7a5c"/><path d="M12 9l3 3 5-5 5 5 3-3v5H12z" fill="#e2b04a"/></svg>`;
