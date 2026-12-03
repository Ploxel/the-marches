// v0.6 Realm Life R3: factions (CK3). Sour vassals band together against their liege — for independence
// or for lighter obligations. When the faction's might nears the liege's, it sends an ultimatum: give in,
// buy off its leader, or fight a civil war. The player sees the pressure build in the Vassals window.
import { defineEvent, raiseChoice, type Choice } from "./choices";
import { countiesOfRealm } from "./territory";
import { countyTax } from "./economy";
import { atWar, liegeOpinion, realmStrength, startWar, warsOf } from "./diplomacy";
import type { Faction, GameState, Realm } from "./types";

/** Power (members' might over the liege's) at which the faction sends its ultimatum… */
export const DEMAND_AT = 0.8;
/** …and below which it loses heart and disbands its demand. */
const BACK_DOWN_BELOW = 0.55;
/** Monthly chance that a sour vassal (opinion < 0) joins a faction, and that a content one (≥ LEAVE_AT) leaves. */
const JOIN_CHANCE = 0.35;
const LEAVE_AT = 10;
/** An outmatched AI liege gives in above this power. */
const AI_GIVES_IN_AT = 1.4;
const DEMAND_DAYS = 60;
/** A faction gathers this long before it may send an ultimatum (the liege sees it coming). */
export const GATHER_DAYS = 180;
/** After a liege crushes a faction, its vassals dare not band again for this long. */
export const CRUSHED_YEARS = 2;

export const FACTION_TEXT: Record<Faction["kind"], { name: string; demand: string }> = {
  independence: { name: "Independence faction", demand: "independence for every member" },
  liberty: { name: "Liberty faction", demand: "light obligations for every member" },
};

export function factionsOf(state: GameState, liege: number): Faction[] {
  return (state.factions ?? []).filter((f) => f.target === liege);
}

export function factionOf(state: GameState, vassal: number): Faction | undefined {
  return (state.factions ?? []).find((f) => f.members.includes(vassal));
}

/** The liege's might against a faction: its own, plus half that of its vassals who are not in any faction and like it. */
export function liegeDefense(state: GameState, liege: number): number {
  let d = realmStrength(state, liege);
  for (const v of state.realms) {
    if (!v?.alive || v.liege !== liege || factionOf(state, v.id)) continue;
    if (liegeOpinion(state, v) >= 0) d += realmStrength(state, v.id) * 0.5;
  }
  return Math.max(1, d);
}

/** Members' might over the liege's defense (≥ 0.8: ultimatum). */
export function factionPower(state: GameState, f: Faction, defense = liegeDefense(state, f.target)): number {
  return f.members.reduce((s, m) => s + realmStrength(state, m), 0) / defense;
}

/** The member who speaks for the faction: the strongest. */
function leaderOf(state: GameState, f: Faction): number {
  return [...f.members].sort((a, b) => realmStrength(state, b) - realmStrength(state, a))[0]!;
}

/** Monthly (after opinions are taken): vassals join and leave; strong factions send ultimatums. */
export function factionsTick(state: GameState): void {
  const list = (state.factions ??= []);
  // Members who left the realm, died or now love their liege drop out.
  for (const f of list) {
    f.members = f.members.filter((m) => {
      const v = state.realms[m];
      if (!v?.alive || v.liege !== f.target) return false;
      return !(liegeOpinion(state, v) >= LEAVE_AT && state.rng() < 0.5);
    });
  }
  state.factions = list.filter((f) => f.members.length && state.realms[f.target]?.alive);
  // Sour vassals join (one faction per liege and kind).
  for (const v of state.realms) {
    if (!v?.alive || !v.liege || factionOf(state, v.id)) continue;
    const liege = state.realms[v.liege]!;
    if (!liege.alive || atWar(state, v.id, liege.id)) continue;
    if (liege.crushedTick !== undefined && state.tick - liege.crushedTick < CRUSHED_YEARS * 365) continue;
    const op = liegeOpinion(state, v);
    if (op >= 0 || state.rng() >= JOIN_CHANCE) continue;
    const kind: Faction["kind"] = op <= -20 || v.obligation === 0 ? "independence" : "liberty";
    let f = state.factions.find((x) => x.target === liege.id && x.kind === kind);
    if (!f) {
      f = { id: (state.nextFactionId = (state.nextFactionId ?? 0) + 1), kind, target: liege.id, members: [], since: state.tick };
      state.factions.push(f);
    }
    f.members.push(v.id);
    if (liege.id === state.playerId) {
      state.events.push({ tick: state.tick, kind: "info", text: `${v.name} joins the ${FACTION_TEXT[kind].name.toLowerCase()} against you.`, realm: v.id, about: [liege.id] });
    }
  }
  // Ultimatums.
  const defense = new Map<number, number>();
  for (const f of [...state.factions]) {
    const d = defense.get(f.target) ?? liegeDefense(state, f.target);
    defense.set(f.target, d);
    const power = factionPower(state, f, d);
    if (f.ultimatum !== undefined) {
      if (power < BACK_DOWN_BELOW) f.ultimatum = undefined; // they lost heart (the pending choice goes stale)
      continue;
    }
    if (power < DEMAND_AT || state.tick - f.since < GATHER_DAYS || warsOf(state, f.target).some((w) => f.members.some((m) => w.attackers.includes(m)))) continue;
    f.ultimatum = state.tick;
    const liege = state.realms[f.target]!;
    state.events.push({
      tick: state.tick,
      kind: f.target === state.playerId ? "attacked" : "info",
      text: `The ${FACTION_TEXT[f.kind].name.toLowerCase()} of ${liege.name} (${f.members.length} vassals) demands ${FACTION_TEXT[f.kind].demand}.`,
      realm: leaderOf(state, f),
      about: [f.target],
      great: f.target !== state.playerId && liege.kind === "kingdom",
    });
    raiseChoice(state, "factionDemand", f.target, { faction: f.id, power: Math.round(power * 100) }, DEMAND_DAYS);
  }
}

const factionById = (state: GameState, ch: Choice) => (state.factions ?? []).find((f) => f.id === ch.data.faction);

/** Bribing the leader out of the faction: a year of its own taxes (at least 150 gold). */
export function bribeCost(state: GameState, leader: Realm): number {
  let tax = 0;
  for (const c of countiesOfRealm(state, leader.id)) tax += countyTax(state, state.counties[c]!);
  return Math.max(150, Math.round(tax * 12));
}

function grant(state: GameState, f: Faction): void {
  const liege = state.realms[f.target]!;
  for (const m of f.members) {
    const v = state.realms[m]!;
    v.tyranny = 0;
    if (f.kind === "independence") {
      v.liege = 0;
      state.changed.push(...countiesOfRealm(state, m));
    } else {
      v.obligation = 0;
      v.favor = Math.min(40, (v.favor ?? 0) + 10);
    }
  }
  if (f.kind === "independence") for (const m of f.members) state.truces.push({ a: m, b: liege.id, until: state.tick + 365 * 5 });
  state.factions = (state.factions ?? []).filter((x) => x !== f);
  liege.crushedTick = undefined;
  state.events.push({
    tick: state.tick,
    kind: f.target === state.playerId ? "attacked" : "info",
    text: f.kind === "independence" ? `${liege.name} lets ${f.members.length} vassals go free.` : `${liege.name} lightens the obligations of ${f.members.length} vassals.`,
    realm: f.target,
    great: f.target !== state.playerId && liege.kind === "kingdom" && f.kind === "independence",
  });
}

/** Civil war: every member against the liege, led by the strongest. */
export function factionWar(state: GameState, f: Faction): void {
  const leader = leaderOf(state, f);
  const war = startWar(state, leader, f.target, { kind: f.kind });
  war.attackers = [leader, ...f.members.filter((m) => m !== leader)];
  state.factions = (state.factions ?? []).filter((x) => x !== f);
  for (const m of f.members) state.changed.push(...countiesOfRealm(state, m));
}

defineEvent({
  id: "factionDemand",
  icon: "diplomacy/grudge",
  title: (state, ch) => `${FACTION_TEXT[factionById(state, ch)?.kind ?? "liberty"].name}`,
  text: (state, ch) => {
    const f = factionById(state, ch);
    if (!f) return "The faction has broken up.";
    const names = f.members.slice(0, 5).map((m) => state.realms[m]!.name).join(", ") + (f.members.length > 5 ? ` and ${f.members.length - 5} more` : "");
    const pct = Math.round(factionPower(state, f) * 100);
    return `${names} demand ${FACTION_TEXT[f.kind].demand}. Their might is ${pct} % of yours and your loyal vassals' together. Refuse, and they take up arms.`;
  },
  stale: (state, ch) => {
    const f = factionById(state, ch);
    return !f || f.ultimatum === undefined;
  },
  fallback: 2,
  options: [
    {
      label: "Grant their demands",
      tip: (state, ch) => (factionById(state, ch)?.kind === "independence" ? "Every member leaves your realm, with its land." : "Every member's obligations fall to Low (10 % tribute)."),
      ai: (state, ch) => {
        const f = factionById(state, ch);
        return f && factionPower(state, f) >= AI_GIVES_IN_AT ? 10 : 0;
      },
      apply: (state, ch) => {
        const f = factionById(state, ch);
        if (f) grant(state, f);
      },
    },
    {
      label: "Buy off their leader",
      tip: (state, ch) => {
        const f = factionById(state, ch);
        if (!f) return "";
        const l = state.realms[leaderOf(state, f)]!;
        return `${bribeCost(state, l)} gold: ${l.name} leaves the faction, grateful (+20 opinion). The rest may lose heart.`;
      },
      blocked: (state, ch) => {
        const f = factionById(state, ch);
        if (!f) return "The faction is gone.";
        const cost = bribeCost(state, state.realms[leaderOf(state, f)]!);
        return state.realms[ch.realm]!.gold < cost ? `Needs ${cost} gold.` : null;
      },
      ai: (state, ch) => {
        const f = factionById(state, ch);
        if (!f) return 0;
        const liege = state.realms[ch.realm]!;
        return liege.gold > bribeCost(state, state.realms[leaderOf(state, f)]!) * 2 ? 6 : 0;
      },
      apply: (state, ch) => {
        const f = factionById(state, ch);
        if (!f) return;
        const leader = state.realms[leaderOf(state, f)]!;
        const liege = state.realms[ch.realm]!;
        liege.gold -= bribeCost(state, leader);
        leader.favor = Math.min(40, (leader.favor ?? 0) + 20);
        f.members = f.members.filter((m) => m !== leader.id);
        f.ultimatum = undefined;
        if (!f.members.length) state.factions = (state.factions ?? []).filter((x) => x !== f);
        if (liege.id === state.playerId) state.events.push({ tick: state.tick, kind: "info", text: `${leader.name} takes your gold and leaves the faction.`, realm: liege.id });
      },
    },
    {
      label: "Refuse — let them come",
      tip: () => "Civil war: every member against you. Win, and the leader loses its lands; the rest serve on heavy terms and fear you for years.",
      ai: (state, ch) => {
        const f = factionById(state, ch);
        return f && factionPower(state, f) < AI_GIVES_IN_AT ? 10 : 1;
      },
      apply: (state, ch) => {
        const f = factionById(state, ch);
        if (f) factionWar(state, f);
      },
    },
  ],
});
