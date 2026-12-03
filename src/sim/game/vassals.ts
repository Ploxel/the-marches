// Vassalage (D-65..D-67): fealty, contracts, grants, revocation and revolts.
// Vassals are ordinary realms with a liege; side membership in wars, access
// and tribute are derived from that link (see diplomacy.ts and economy.ts).
import { characterById, charactersOf } from "./characters";
import { countyName } from "./counties";
import { makeRealm } from "./createGame";
import { atWar, makeVassal, opinion, realmStrength, startWar, warsOf } from "./diplomacy";
export { WITHHOLD_BELOW, liegeOpinion, loyaltyLevyShare, loyaltyTributeShare } from "./diplomacy";
import { blocOf, countiesOfRealm, eliminate, setCountyOwner, vassalsOf } from "./territory";
import { countyTax } from "./economy";
import type { GameState, Realm } from "./types";

export const ABSORB_AFTER_DAYS = 365 * 10;
export const ABSORB_GOLD_PER_COUNTY = 15; // per casilla (v0.5)
const TYRANNY = 40;
const TYRANNY_DECAY = TYRANNY / (12 * 10); // per month: gone after 10 years
const REVOLT_BELOW = -25;
export const VASSAL_ACCEPT = 45;
export const OBLIGATION_TEXT = ["Low", "Normal", "High"] as const;

/** Would `target` accept becoming `liege`'s vassal? Score = opinion + 20·log2(strength ratio) ≥ 45. */
export function vassalageScore(state: GameState, liege: number, target: number): number {
  const ratio = Math.max(0.1, realmStrength(state, liege)) / Math.max(1, realmStrength(state, target));
  return opinion(state, target, liege) + 20 * Math.log2(ratio);
}

export function offerVassalageBlocker(state: GameState, liege: Realm, target: Realm): string | null {
  if (!target.alive || target.id === liege.id) return "There is no such realm.";
  if (liege.liege) return "A vassal can't take vassals of its own here.";
  if (target.kind !== "minor") return "Only minor polities swear fealty (for now).";
  if (target.liege) return `${target.name} already serves ${state.realms[target.liege]!.name}.`;
  if (atWar(state, liege.id, target.id)) return "Make peace first — or win the war.";
  const score = Math.round(vassalageScore(state, liege.id, target.id));
  if (score < VASSAL_ACCEPT) return `They refuse (willingness ${score}, needs ${VASSAL_ACCEPT}): be stronger or better liked.`;
  return null;
}

export function offerVassalage(state: GameState, liege: Realm, target: Realm): boolean {
  if (offerVassalageBlocker(state, liege, target)) return false;
  makeVassal(state, target, liege.id);
  if (liege.id === state.playerId || target.id === state.playerId || liege.kind === "kingdom") {
    state.events.push({ tick: state.tick, kind: "info", text: `${target.name} swears fealty to ${liege.name}.`, realm: liege.id, about: [target.id] });
  }
  return true;
}

export function grantBlocker(state: GameState, realm: Realm, county: number, knight: number): string | null {
  if (state.countyOwner[county] !== realm.id) return "You can only grant your own counties.";
  if (realm.capital === county) return "You can't give away your capital.";
  if (realm.counties < 2) return "You have nothing else to rule.";
  if (state.counties[county]!.occupier) return "The county is occupied.";
  if (state.armies.some((a) => a.county === county && a.owner === realm.id)) return "Move your armies out first.";
  const k = characterById(state, knight);
  if (!k || !k.alive || k.realm !== realm.id || k.role !== "knight") return "Choose one of your knights.";
  if (k.army) return `${k.name} is commanding an army.`;
  return null;
}

/** D-66: grant a county to a knight, who becomes the ruler of a new vassal realm. */
export function grantCounty(state: GameState, realm: Realm, county: number, knight: number): Realm | null {
  if (grantBlocker(state, realm, county, knight)) return null;
  const k = characterById(state, knight)!;
  const id = state.realms.length;
  const lord = makeRealm(id, `${countyName(state, county)}`, tint(realm.color, id), "minor");
  lord.gold = 0;
  lord.population = 0; // the county's people come with it (setCountyOwner)
  state.realms.push(lord);
  setCountyOwner(state, county, id);
  lord.capital = county;
  k.realm = id;
  k.role = "ruler";
  lord.reignStart = state.tick;
  makeVassal(state, lord, realm.id);
  lord.obligation = 1;
  // The grantee is grateful.
  lord.tyranny = -10;
  state.events.push({ tick: state.tick, kind: "info", text: `${k.name} is granted ${countyName(state, county)} and swears fealty to ${realm.name}.`, realm: realm.id, about: [id] });
  return lord;
}

/**
 * A vassal's colour (v0.2): the liege's hue turned 30-50° and lightened, so it
 * reads as kin to the liege yet clearly its own; neighbours alternate direction.
 */
export function tint(color: number, seed: number): number {
  const r = ((color >> 16) & 255) / 255, g = ((color >> 8) & 255) / 255, b = (color & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0;
  const l = (max + min) / 2;
  const d = max - min;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + (seed % 2 ? 1 : -1) * (30 + (seed % 5) * 5) + 360) % 360;
  const L = Math.min(0.72, l + 0.12);
  const S = Math.max(0.45, sat);
  const c = (1 - Math.abs(2 * L - 1)) * S;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = L - c / 2;
  const [r1, g1, b1] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (v: number) => Math.round((v + m) * 255);
  return (to(r1) << 16) | (to(g1) << 8) | to(b1);
}

export function revokeBlocker(state: GameState, liege: Realm, county: number): string | null {
  const owner = state.realms[state.countyOwner[county]!];
  if (!owner || owner.liege !== liege.id) return "Only your direct vassals' counties can be revoked.";
  if (atWar(state, liege.id, owner.id)) return "You are at war with them.";
  return null;
}

/** D-67: take a county back. Breaks the contract: tyranny with every vassal. */
export function revokeCounty(state: GameState, liege: Realm, county: number): boolean {
  if (revokeBlocker(state, liege, county)) return false;
  const vassal = state.realms[state.countyOwner[county]!]!;
  setCountyOwner(state, county, liege.id);
  for (const v of vassalsOf(state, liege.id)) state.realms[v]!.tyranny += TYRANNY;
  vassal.tyranny += TYRANNY / 2; // the victim feels it twice
  if (vassal.counties === 0) eliminate(state, vassal, liege.id);
  state.events.push({ tick: state.tick, kind: "attacked", text: `${liege.name} revokes ${countyName(state, county)} from ${vassal.name}. The vassals cry tyranny.`, realm: liege.id, about: [vassal.id] });
  return true;
}

export function setObligation(_state: GameState, liege: Realm, vassal: Realm, level: 0 | 1 | 2): boolean {
  if (vassal.liege !== liege.id || vassal.obligation === level) return false;
  // Raising obligations is resented on top of the contract malus.
  if (level > vassal.obligation) vassal.tyranny += 10 * (level - vassal.obligation);
  vassal.obligation = level;
  return true;
}

export function absorbBlocker(state: GameState, liege: Realm, vassal: Realm): string | null {
  if (vassal.liege !== liege.id) return "Not your vassal.";
  const left = ABSORB_AFTER_DAYS - (state.tick - vassal.vassalSince);
  if (left > 0) return `They must serve ${Math.ceil(left / 365)} more years first.`;
  const op = opinion(state, vassal.id, liege.id);
  if (op < 0) return `Their opinion of you is too low (${op}).`;
  const cost = vassal.counties * ABSORB_GOLD_PER_COUNTY;
  if (liege.gold < cost) return `Needs ${cost} gold.`;
  return null;
}

/** D-66: peacefully integrate a loyal old vassal. */
export function absorbVassal(state: GameState, liege: Realm, vassal: Realm): boolean {
  if (absorbBlocker(state, liege, vassal)) return false;
  liege.gold -= vassal.counties * ABSORB_GOLD_PER_COUNTY;
  for (const v of vassalsOf(state, vassal.id)) state.realms[v]!.liege = liege.id;
  for (const c of countiesOfRealm(state, vassal.id)) setCountyOwner(state, c, liege.id);
  for (const ch of charactersOf(state, vassal.id)) {
    // v0.6: the old lord and his knights join the court; his children go with their own house.
    if (ch.role === "family") ch.alive = false;
    ch.realm = liege.id;
    ch.role = "knight";
  }
  vassal.alive = false;
  vassal.liege = 0;
  state.events.push({ tick: state.tick, kind: "info", text: `${liege.name} absorbs its vassal ${vassal.name}.`, realm: liege.id, about: [vassal.id] });
  return true;
}

// ---------- v0.6: loyalty that matters, gifts and feasts ----------

export const GIFT_FAVOR = 15;
const FAVOR_CAP = 40;
const FAVOR_DECAY = 0.5; // per month: a gift is remembered about two and a half years
/** A gift worth two months of the vassal's own taxes (at least 30 gold). */
export function giftCost(state: GameState, vassal: Realm): number {
  let tax = 0;
  for (const c of countiesOfRealm(state, vassal.id)) tax += countyTax(state, state.counties[c]!);
  return Math.max(30, Math.round(tax * 2));
}
export function giftBlocker(state: GameState, liege: Realm, vassal: Realm): string | null {
  if (vassal.liege !== liege.id) return "Not your vassal.";
  if (atWar(state, liege.id, vassal.id)) return "They are at war with you.";
  if ((vassal.favor ?? 0) + GIFT_FAVOR > FAVOR_CAP) return "They still remember your last gifts.";
  const cost = giftCost(state, vassal);
  if (liege.gold < cost) return `Needs ${cost} gold.`;
  return null;
}
export function sendGift(state: GameState, liege: Realm, vassal: Realm): boolean {
  if (giftBlocker(state, liege, vassal)) return false;
  liege.gold -= giftCost(state, vassal);
  vassal.favor = (vassal.favor ?? 0) + GIFT_FAVOR;
  vassal.liegeOpinion = opinion(state, vassal.id, liege.id);
  return true;
}

/** A feast for the whole court: two months of the crown's income (at least 100 gold), once every two years. */
export function feastCost(_state: GameState, liege: Realm): number {
  return Math.max(100, Math.round(Math.max(0, liege.income) * 2));
}
const FEAST_EVERY = 365 * 2;
export function feastBlocker(state: GameState, liege: Realm): string | null {
  if (!vassalsOf(state, liege.id).length) return "You have no vassals to feast.";
  if (liege.feastTick !== undefined && state.tick - liege.feastTick < FEAST_EVERY) {
    return `Your last feast was too recent (again in ${Math.ceil((FEAST_EVERY - (state.tick - liege.feastTick)) / 30)} months).`;
  }
  const cost = feastCost(state, liege);
  if (liege.gold < cost) return `Needs ${cost} gold.`;
  return null;
}
export function holdFeast(state: GameState, liege: Realm): boolean {
  if (feastBlocker(state, liege)) return false;
  liege.gold -= feastCost(state, liege);
  liege.feastTick = state.tick;
  for (const v of vassalsOf(state, liege.id)) state.realms[v]!.liegeOpinion = opinion(state, v, liege.id);
  state.events.push({ tick: state.tick, kind: "info", text: `${liege.name} holds a great feast; its vassals drink to their liege.`, realm: liege.id, great: liege.kind === "kingdom" });
  return true;
}

/** AI lieges keep their vassals sweet when they can afford it: a feast when many are sour, gifts to the sourest. */
function aiCourt(state: GameState, liege: Realm): void {
  if (liege.id === state.playerId) return;
  const vs = vassalsOf(state, liege.id).map((v) => state.realms[v]!);
  if (!vs.length) return;
  const reserve = 200 + Math.max(0, liege.income) * 2;
  const sour = vs.filter((v) => (v.liegeOpinion ?? 0) < 0);
  if (sour.length >= Math.max(2, vs.length / 4) && liege.gold > feastCost(state, liege) + reserve && !feastBlocker(state, liege)) holdFeast(state, liege);
  for (const v of sour.sort((a, b) => (a.liegeOpinion ?? 0) - (b.liegeOpinion ?? 0)).slice(0, 3)) {
    if (liege.gold > giftCost(state, v) + reserve && !giftBlocker(state, liege, v)) sendGift(state, liege, v);
  }
}

/** Monthly: tyranny and favour fade; opinions are taken; AI courts; bitter vassals rise for independence. */
export function vassalsTick(state: GameState): void {
  if (state.tick % 30 !== 20) return;
  const lieges = new Set<number>();
  for (const v of state.realms) {
    if (!v?.alive || !v.liege) continue;
    v.tyranny = v.tyranny > 0 ? Math.max(0, v.tyranny - TYRANNY_DECAY) : Math.min(0, v.tyranny + TYRANNY_DECAY);
    if (v.favor) v.favor = Math.max(0, v.favor - FAVOR_DECAY);
    const liege = state.realms[v.liege]!;
    if (!liege.alive) {
      v.liege = 0;
      continue;
    }
    lieges.add(liege.id);
    v.liegeOpinion = opinion(state, v.id, liege.id);
    if (warsOf(state, v.id).some((w) => w.attacker === v.id)) continue;
    if (v.liegeOpinion < REVOLT_BELOW && state.rng() < 0.15) {
      startWar(state, v.id, liege.id, { kind: "independence" });
      state.events.push({
        tick: state.tick,
        kind: liege.id === state.playerId ? "attacked" : "info",
        text: `${v.name} rises against ${liege.name} for its independence!`,
        realm: v.id,
        about: [liege.id],
      });
      for (const id of blocOf(state, v.id)) state.changed.push(...countiesOfRealm(state, id));
    }
  }
  for (const id of lieges) aiCourt(state, state.realms[id]!);
}
