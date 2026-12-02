// v0.5 food and markets in the interface: the top bar's Food, Materials and Mana, a town's
// granary, and the Markets window.
import type { FoodAccount } from "../sim/game/food";
import { FAMINE_DEATHS, foodStored, granaryCap, realmStoreCap } from "../sim/game/food";
import { CENTRE_INFLUENCE, FOOD_PRICE, MARKET_PROFIT, marketHolder, marketOf, type Market } from "../sim/game/markets";
import { routesOfMarket } from "../sim/game/caravans";
import { GROUP_COLORS, GROUP_NAMES, RESOURCES, casillaOutput, resourceOf } from "../sim/game/resources";
import type { GameState } from "../sim/game/types";
import { formatCount } from "../render/labels";
import { partsTip, tipAttr } from "./tooltip";

const BASE = import.meta.env.BASE_URL;
export const resIcon = (id: string, cls = "resIcon") => `<img class="${cls}" src="${BASE}icons/resources/${id}.png" alt="" />`;

/** The parts of a month's food account, for tooltips. */
export function foodParts(a: FoodAccount): { label: string; value: number }[] {
  return [
    { label: "Grown", value: a.grown },
    { label: "Eaten", value: -a.eaten },
    { label: a.stores >= 0 ? "Taken from stores" : "Put into stores", value: a.stores },
    { label: a.traded >= 0 ? "Bought at the market" : "Sold at the market", value: a.traded },
    { label: "Missing (famine)", value: -a.missing },
  ];
}

/** Monthly output of a realm's cells by resource, for the top bar and the Markets window. */
export function realmOutput(state: GameState, realm: number): Map<string, number> {
  const out = new Map<string, number>();
  const o = state.countyOwner;
  for (let c = 0; c < o.length; c++) {
    if (o[c] !== realm) continue;
    const units = casillaOutput(state, c);
    if (units) {
      const id = resourceOf(state, c)!.id;
      out.set(id, (out.get(id) ?? 0) + units);
    }
  }
  return out;
}

const MANA_SOURCES: Record<string, number> = { mana_crystals: 1, runestone: 0.5, spirit_herbs: 0.5, elderwood: 0.25 };

/** Top bar: Food (stores and last month's net), Materials and Mana (monthly output). */
export function topBarGoods(state: GameState, realm: number): { food: number; foodNet: number; foodTip: string; famine: boolean; materials: number; materialsTip: string; mana: number; manaTip: string } {
  const r = state.realms[realm]!;
  const acc = r.foodAcc;
  const stored = foodStored(state, realm);
  let granaries = 0, granaryRoom = 0;
  for (let c = 0; c < state.geo.count; c++) {
    const k = state.counties[c]!;
    if (state.countyOwner[c] !== realm || !k.foodAcc) continue;
    granaries += k.food ?? 0;
    granaryRoom += granaryCap(k, k.foodAcc.eaten);
  }
  const net = acc ? acc.grown - acc.eaten : 0;
  const m = r.capital >= 0 ? marketOf(state, r.capital) : undefined;
  const note = `Stored: ${formatCount(granaries)} / ${formatCount(granaryRoom)} in your towns' granaries, ${formatCount(r.food ?? 0)} / ${formatCount(realmStoreCap(state, realm))} in the realm's stores. A unit feeds one person for a month.<br>`
    + `Surplus fills the granaries, then the realm's stores, then is sold at the market${m ? ` (${m.name}, ×${(m.foodPrice / FOOD_PRICE).toFixed(2)} price)` : ""}. Shortfalls are taken back the same way, then bought while you have gold. What is still missing is famine: ${Math.round(FAMINE_DEATHS * 100)} % of the unfed die each month.`;
  const foodTip = partsTip("Food last month", acc ? foodParts(acc) : [], net, "net", note, 0);
  const out = realmOutput(state, realm);
  const mats = RESOURCES.filter((x) => x.group === "materials" && out.get(x.id));
  const materials = mats.reduce((s, x) => s + out.get(x.id)!, 0);
  const materialsTip = partsTip("Materials a month", mats.map((x) => ({ label: x.name, value: out.get(x.id)! })), materials, "units",
    "Timber, stone, clay, iron and the rest, from worked cells. Sold at your market for now; buildings will use them later.");
  const manaParts = Object.entries(MANA_SOURCES).filter(([id]) => out.get(id)).map(([id, w]) => ({ label: RESOURCES.find((x) => x.id === id)!.name, value: out.get(id)! * w }));
  const mana = manaParts.reduce((s, p) => s + p.value, 0);
  const manaTip = partsTip("Mana a month", manaParts, mana, "", "Drawn from mana crystals, runestones, spirit herbs and elderwood. What mana does is still to be designed.");
  return { food: stored, foodNet: net, foodTip, famine: (acc?.missing ?? 0) > 0, materials, materialsTip, mana, manaTip };
}

/** The Markets window body: your market, its prices, and your goods. */
export function marketsWindow(state: GameState, realm: number, row: (l: string, v: string, tip?: string) => string, section: (t: string) => string, focus = -1): string {
  const r = state.realms[realm]!;
  // A market clicked on the map (Markets map mode), else your own.
  const m = focus >= 0 ? state.markets?.[focus] : r.capital >= 0 ? marketOf(state, r.capital) : undefined;
  if (!m) return `<div class="spSub">Your realm has no market yet: found a town first.</div>`;
  const holder = state.realms[marketHolder(state, m)];
  const who = holder?.alive ? holder.name : "nobody";
  const info = (html: string) => `<i class="infoTip"${tipAttr(html)}>i</i>`;
  let h = row(`${r.capital >= 0 && marketOf(state, r.capital) === m ? "Your market" : "Market"}${info(`<div class="tipTitle">${m.name}</div>Markets are drawn around the greatest towns, by distance over land and sea. Every member sells its goods and food here.`)}`, m.name);
  h += row("Market town held by", who + (holder?.id === realm ? " (you)" : ""));
  h += row("Trade last month", `${formatCount(m.trade)} gold`);
  h += row("Food price", `×${(m.foodPrice / FOOD_PRICE).toFixed(2)}`, `<div class="tipTitle">Food price</div>Dear when the region eats more than it grows (averaged over half a year), cheap when it has plenty. ${formatCount(m.stock)} in the traders' stores, which spoil a little each month.`);
  // Influence: who takes what share of the market's profit (a pie, CK3/EU5 style).
  const inf = Object.entries(m.influence ?? {}).map(([id, s]) => ({ r: state.realms[Number(id)]!, s })).filter((x) => x.r?.alive).sort((a, b) => b.s - a.s);
  const mine = m.influence?.[realm] ?? 0;
  const top = inf.slice(0, 6);
  const rest = inf.slice(6).reduce((s, x) => s + x.s, 0);
  const slices = [...top.map((x) => ({ name: x.r.name, s: x.s, color: hex(x.r.color), me: x.r.id === realm, star: x.r.id === marketHolder(state, m) })), ...(rest > 0.001 ? [{ name: "Others", s: rest, color: "#4a4236", me: false, star: false }] : [])];
  const profit = m.trade * MARKET_PROFIT;
  h += section(`Influence${info(`<div class="tipTitle">Market influence</div>${Math.round(MARKET_PROFIT * 100)} % of the trade is profit, split by influence: 80 % influence takes 80 % of it. Influence comes from your people in the region (towns count double) and development; whoever holds the market town (★) gets +${Math.round(CENTRE_INFLUENCE * 100)} % of everyone else's.`)}`);
  h += `<div class="infPie">${pie(slices)}<div class="infLegend">${slices.map((x) => `<div class="${x.me ? "me" : ""}"><span><i class="swatch" style="background:${x.color}"></i>${x.name}${x.star ? " ★" : ""}</span><b>${Math.round(x.s * 100)} %</b></div>`).join("")}</div></div>`;
  h += row("Your share of the profit", `${Math.round(mine * 100)} % · ${formatCount(profit * mine)} gold/mo`);
  // v0.5 caravans: the routes from this market, what they carry and whether war has closed them.
  const routes = routesOfMarket(state, m.id);
  if (routes.length) {
    const name = (id: string) => RESOURCES.find((x) => x.id === id)?.name ?? id;
    const rows = routes.map((r) => {
      const other = state.markets![r.a === m.id ? r.b : r.a]!;
      const bySea = r.kind === "sea";
      const out = r.goods.filter((g) => g.from === m.id).sort((a, b) => b.amount - a.amount).slice(0, 3).map((g) => resIcon(g.id, "tinyRes")).join("");
      const inn = r.goods.filter((g) => g.from !== m.id).sort((a, b) => b.amount - a.amount).slice(0, 3).map((g) => resIcon(g.id, "tinyRes")).join("");
      const food = r.food > 0 ? (r.foodFrom === m.id ? " · grain out" : " · grain in") : "";
      const tip = `<div class="tipTitle">${m.name} ⇄ ${other.name}</div>${bySea ? "By sea, port to port" : "By land"} · ${Math.round(r.km)} km.<br>`
        + (r.open ? `Last month: ${formatCount(r.value)} gold of trade.<br>Sent: ${r.goods.filter((g) => g.from === m.id).map((g) => name(g.id)).join(", ") || "nothing"}<br>Brought: ${r.goods.filter((g) => g.from !== m.id).map((g) => name(g.id)).join(", ") || "nothing"}${r.food ? `<br>Grain: ${formatCount(r.food)} ${r.foodFrom === m.id ? "sent" : "brought"}` : ""}` : (r.closed === "relations" ? "<b>Closed</b>: the rulers of the two market towns have no dealings — a trade agreement (or any pact) opens it." : "<b>Closed</b>: occupied land or an army at war stands on the way."));
      return `<div class="spRow routeRow"${tipAttr(tip)}><span><img class="tinyRes" src="${BASE}icons/${bySea ? "holdings/port" : "units/supply_wagon"}.png" alt="" /> ${other.name.replace(" market", "")}</span><b>${r.open ? `<span class="rOut">${out}</span><span class="rArrow">⇄</span><span class="rIn">${inn}</span> ${formatCount(r.value)}g${food}` : `<span style="color:var(--red)">${r.closed === "relations" ? "no trade agreement" : "closed by war"}</span>`}</b></div>`;
    }).join("");
    h += section(`Caravans${`<i class="infoTip"${tipAttr(`<div class="tipTitle">Caravans</div>Each month, wagons and ships carry goods from the market where they are cheap to the one where they are dear (evening out prices), and grain to where food is short. Their trade adds to both markets' profit. A route between realms needs dealings between their rulers (a trade agreement or any pact); war on the way closes it. Trade wears its own tracks: each month a stretch of road appears along a busy way, and caravans travel once the road runs all the way. Left of ⇄: what leaves for there; right: what comes here.`)}>i</i>`}`) + rows;
  }
  const out = realmOutput(state, realm);
  h += section(`Prices here${`<i class="infoTip"${tipAttr(`<div class="tipTitle">Prices</div>×1 is the usual price. A good the region lacks is dear here (later: bring it in by caravan); a good it has plenty of is cheap. Food is sold as one good, at the food price.`)}>i</i>`}`);
  const rows = RESOURCES.filter((x) => x.group !== "food").map((x) => ({ x, p: m.prices[x.id] ?? 1, mine: out.get(x.id) ?? 0 })).sort((a, b) => (b.mine ? 1 : 0) - (a.mine ? 1 : 0) || b.p - a.p);
  h += `<table class="spTable priceTable"><tr><th></th><th>Good</th><th>Price</th><th>You make</th></tr>` + rows.map(({ x, p, mine }) => {
    const [cr, cg, cb] = GROUP_COLORS[x.group];
    const arrow = p > 1.15 ? `<img class="tiny" src="${BASE}icons/economy/price_up.png" alt="up" />` : p < 0.87 ? `<img class="tiny" src="${BASE}icons/economy/price_down.png" alt="down" />` : "";
    return `<tr class="${mine ? "me" : ""}" title="${GROUP_NAMES[x.group]} · base ${x.price} gold"><td>${resIcon(x.id)}</td><td style="color:rgb(${cr},${cg},${cb})">${x.name}</td><td>×${p.toFixed(2)} ${arrow}</td><td>${mine ? `${mine.toFixed(1)}/mo` : "—"}</td></tr>`;
  }).join("") + `</table>`;
  return h;
}

const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;

/** A donut chart of shares (SVG). */
function pie(slices: { s: number; color: string; me: boolean; name: string }[]): string {
  const R = 50, r = 28, cx = 56, cy = 56;
  let a0 = -Math.PI / 2;
  const total = slices.reduce((t, x) => t + x.s, 0) || 1;
  const pt = (rad: number, a: number) => `${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`;
  const paths = slices.map((x) => {
    const sweep = Math.min(Math.PI * 2 - 1e-4, (x.s / total) * Math.PI * 2);
    const a1 = a0 + sweep;
    const big = sweep > Math.PI ? 1 : 0;
    const d = `M${pt(R, a0)} A${R} ${R} 0 ${big} 1 ${pt(R, a1)} L${pt(r, a1)} A${r} ${r} 0 ${big} 0 ${pt(r, a0)}Z`;
    a0 = a1;
    return `<path d="${d}" fill="${x.color}"${x.me ? ' class="me"' : ""}><title>${x.name} ${Math.round(x.s * 100)} %</title></path>`;
  }).join("");
  const mine = slices.find((x) => x.me)?.s ?? 0;
  return `<svg viewBox="0 0 112 112" aria-label="Market influence">${paths}<text x="56" y="54" text-anchor="middle" font-size="15" fill="#efe6d2" font-weight="700">${Math.round(mine * 100)}%</text><text x="56" y="68" text-anchor="middle" font-size="8.5" fill="#a89a80">yours</text></svg>`;
}

/** Name and colour hue of a market, for the map mode legend. */
export const marketLabel = (m: Market) => m.name;
