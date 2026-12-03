// v0.6 Realm Life R4: events with choices. Each month a realm may meet one: sickness, brigands, a fat
// harvest, a loan, a tournament, a quarrel between vassals, a tutor for the heir, illness, a beast…
// The player answers in a modal; AI realms pick by the same options. Costs scale with the realm's
// income, so a rich empire pays a rich man's price — events are also where idle gold goes.
import { ADULT, ageOf, charactersOf, createCharacter, heirOf, MAX_KNIGHTS, rulerOf } from "./characters";
import { defineEvent, raiseChoice, randomEventDefs, type Choice } from "./choices";
import { addCountyPop, countyName } from "./counties";
import { countyTax } from "./economy";
import { realmStoreCap } from "./food";
import { maxManpower } from "./actions";
import { countiesOfRealm, countyDistance, vassalsOf } from "./territory";
import type { GameState, Realm } from "./types";

const YEAR = 365;
/** Monthly chance a realm meets an event: the player's realm, and AI crowns. Minor AI lords don't. */
const PLAYER_CHANCE = 0.3;
const AI_CHANCE = 0.12;

const realmOf = (state: GameState, ch: Choice) => state.realms[ch.realm]!;
/** A price that scales with the realm: `months` of income, at least `min` gold. */
const price = (realm: Realm, months: number, min: number) => Math.max(min, Math.round(Math.max(0, realm.income) * months));
const towns = (state: GameState, id: number) => countiesOfRealm(state, id).filter((c) => state.counties[c]!.holdings.some((h) => h.kind !== "castle" && h.daysLeft <= 0));
const pickOne = <T>(state: GameState, list: T[]): T | undefined => (list.length ? list[Math.floor(state.rng() * list.length)] : undefined);
const say = (state: GameState, ch: Choice, text: string) => {
  if (ch.realm === state.playerId) state.events.push({ tick: state.tick, kind: "info", text, realm: ch.realm });
};
const canPay = (realm: Realm, cost: number) => (realm.gold < cost ? `Needs ${cost} gold.` : null);

/** Monthly: some realms meet an event (at most one each, each kind rarely twice). */
export function eventsTick(state: GameState): void {
  if (state.tick % 30 !== 12 || state.phase !== "play" || state.eventsOff) return;
  const defs = randomEventDefs();
  for (const realm of state.realms) {
    if (!realm?.alive || realm.id === 0) continue;
    const player = realm.id === state.playerId;
    if (!player && realm.kind !== "kingdom") continue;
    if (state.rng() >= (player ? PLAYER_CHANCE : AI_CHANCE)) continue;
    if (player && (state.choices ?? []).some((c) => c.realm === realm.id)) continue; // one at a time
    const seen = (realm.eventsSeen ??= {});
    const ready: { id: string; data: Record<string, number>; w: number }[] = [];
    for (const d of defs) {
      if (seen[d.id] !== undefined && state.tick - seen[d.id]! < (d.cooldownYears ?? 3) * YEAR) continue;
      const data = d.when!(state, realm);
      if (data) ready.push({ id: d.id, data, w: d.weight ?? 1 });
    }
    const total = ready.reduce((s, e) => s + e.w, 0);
    if (!total) continue;
    let roll = state.rng() * total;
    const pick = ready.find((e) => (roll -= e.w) < 0) ?? ready[ready.length - 1]!;
    seen[pick.id] = state.tick;
    raiseChoice(state, pick.id, realm.id, pick.data, 45);
  }
}

// ---------- the catalogue ----------

defineEvent({
  id: "plague",
  icon: "economy/population",
  weight: 3,
  cooldownYears: 4,
  when: (state, r) => {
    const t = pickOne(state, towns(state, r.id).filter((c) => state.counties[c]!.population > 600));
    return t === undefined ? null : { county: t };
  },
  title: () => "Sickness in the town",
  text: (state, ch) => `A fever spreads through ${countyName(state, ch.data.county!)}. The healers say closing the gates would hold it there — at a price, and at a cost to trade.`,
  fallback: 1,
  options: [
    {
      label: "Close the gates",
      tip: (state, ch) => `${price(realmOf(state, ch), 0.5, 40)} gold. The town loses about 4 % of its people; the sickness goes no further.`,
      blocked: (state, ch) => canPay(realmOf(state, ch), price(realmOf(state, ch), 0.5, 40)),
      ai: () => 3,
      apply: (state, ch) => {
        realmOf(state, ch).gold -= price(realmOf(state, ch), 0.5, 40);
        const c = ch.data.county!;
        addCountyPop(state, c, -state.counties[c]!.population * 0.04);
        say(state, ch, `The gates of ${countyName(state, c)} close; the fever burns out inside.`);
      },
    },
    {
      label: "Let it run its course",
      tip: () => "The town loses about 12 % of its people, and nearby towns of yours 5 %.",
      ai: () => 1,
      apply: (state, ch) => {
        const c = ch.data.county!;
        addCountyPop(state, c, -state.counties[c]!.population * 0.12);
        const near = towns(state, ch.realm).filter((t) => t !== c && countyDistance(state, t, c) < 40);
        for (const t of near) addCountyPop(state, t, -state.counties[t]!.population * 0.05);
        say(state, ch, `The fever runs through ${countyName(state, c)}${near.length ? ` and ${near.length} nearby towns` : ""}.`);
      },
    },
  ],
});

defineEvent({
  id: "bandits",
  icon: "war/battle",
  weight: 3,
  cooldownYears: 3,
  when: (state, r) => {
    const t = pickOne(state, towns(state, r.id).filter((c) => c !== r.capital));
    return t === undefined ? null : { county: t };
  },
  title: () => "Brigands on the roads",
  text: (state, ch) => `Brigands raid the farms and caravans around ${countyName(state, ch.data.county!)}. The reeve begs for men.`,
  fallback: 1,
  options: [
    {
      label: "Hunt them down",
      tip: (state, ch) => `${price(realmOf(state, ch), 0.3, 30)} gold for the hunt. The roads are safe again.`,
      blocked: (state, ch) => canPay(realmOf(state, ch), price(realmOf(state, ch), 0.3, 30)),
      ai: () => 3,
      apply: (state, ch) => {
        realmOf(state, ch).gold -= price(realmOf(state, ch), 0.3, 30);
        say(state, ch, `Your men hang the brigands of ${countyName(state, ch.data.county!)} at the crossroads.`);
      },
    },
    {
      label: "Let the locals deal with it",
      tip: (state, ch) => `They rob ${Math.round(countyTax(state, state.counties[ch.data.county!]!) * 4)} gold of taxes, and the town's development falls by 2.`,
      ai: () => 1,
      apply: (state, ch) => {
        const c = state.counties[ch.data.county!]!;
        realmOf(state, ch).gold -= countyTax(state, c) * 4;
        c.development = Math.max(0, c.development - 2);
      },
    },
  ],
});

defineEvent({
  id: "harvest",
  icon: "economy/granary",
  weight: 2,
  cooldownYears: 3,
  when: (_state, r) => (r.population > 500 ? {} : null),
  title: () => "A golden harvest",
  text: () => "The sheaves stand tall from one end of the realm to the other. The stewards ask what to do with the surplus.",
  fallback: 0,
  options: [
    {
      label: "Fill the granaries",
      tip: (state, ch) => `Your stores gain ${Math.round(realmOf(state, ch).population * 0.4)} food.`,
      ai: (state, ch) => ((realmOf(state, ch).food ?? 0) < realmStoreCap(state, ch.realm) * 0.6 ? 3 : 1),
      apply: (state, ch) => {
        const r = realmOf(state, ch);
        r.food = Math.min(realmStoreCap(state, r.id) * 1.5, (r.food ?? 0) + r.population * 0.4);
      },
    },
    {
      label: "Sell the surplus",
      tip: (state, ch) => `${price(realmOf(state, ch), 0.8, 40)} gold.`,
      ai: () => 2,
      apply: (state, ch) => {
        realmOf(state, ch).gold += price(realmOf(state, ch), 0.8, 40);
      },
    },
  ],
});

defineEvent({
  id: "comet",
  icon: "weather/clear",
  weight: 1,
  cooldownYears: 10,
  when: () => ({}),
  title: () => "A star with a tail",
  text: () => "A comet hangs over Sundermark for nine nights. The priests argue: a blessing on your house, or a call to arms?",
  fallback: 0,
  options: [
    {
      label: "A blessing on our house",
      tip: () => "Every vassal +5 opinion (as a gift, fading).",
      ai: (state, ch) => (vassalsOf(state, ch.realm).length ? 2 : 0),
      apply: (state, ch) => {
        for (const v of vassalsOf(state, ch.realm)) state.realms[v]!.favor = Math.min(40, (state.realms[v]!.favor ?? 0) + 5);
      },
    },
    {
      label: "A call to arms",
      tip: (state, ch) => `+${Math.round(maxManpower(state, realmOf(state, ch)) * 0.1)} manpower as men take up the spear.`,
      ai: () => 1,
      apply: (state, ch) => {
        const r = realmOf(state, ch);
        r.manpower = (r.manpower ?? 0) + maxManpower(state, r) * 0.1;
      },
    },
  ],
});

defineEvent({
  id: "loan",
  icon: "economy/loan",
  weight: 2,
  cooldownYears: 6,
  when: (_state, r) => (r.income > 20 && !r.loan && r.gold < r.income * 3 ? {} : null),
  title: () => "The guild offers a loan",
  text: (state, ch) => `The merchant guild offers ${price(realmOf(state, ch), 6, 120)} gold now, to be repaid with a third more over three years.`,
  fallback: 1,
  options: [
    {
      label: "Take the loan",
      tip: (state, ch) => {
        const a = price(realmOf(state, ch), 6, 120);
        return `+${a} gold now; ${Math.round((a * 1.33) / 36)} gold a month for three years.`;
      },
      ai: (state, ch) => (realmOf(state, ch).gold < 0 ? 4 : 0.5),
      apply: (state, ch) => {
        const r = realmOf(state, ch);
        const a = price(r, 6, 120);
        r.gold += a;
        r.loan = { payment: (a * 1.33) / 36, until: state.tick + 36 * 30 };
      },
    },
    { label: "Decline", ai: () => 2, apply: () => undefined },
  ],
});

defineEvent({
  id: "tournament",
  icon: "characters/knight",
  weight: 2,
  cooldownYears: 4,
  when: (_state, r) => (r.income > 30 && r.gold > r.income * 4 ? {} : null),
  title: () => "A tournament?",
  text: () => "Your knights are restless and the court is bored. A tournament would draw lords from every corner of the realm.",
  fallback: 1,
  options: [
    {
      label: "Hold a great tournament",
      tip: (state, ch) => `${price(realmOf(state, ch), 2, 80)} gold. Every vassal +5 opinion; your ruler's martial +1; a new knight joins your court if there is room.`,
      blocked: (state, ch) => canPay(realmOf(state, ch), price(realmOf(state, ch), 2, 80)),
      ai: (state, ch) => (realmOf(state, ch).gold > price(realmOf(state, ch), 2, 80) * 3 ? 3 : 0),
      apply: (state, ch) => {
        const r = realmOf(state, ch);
        r.gold -= price(r, 2, 80);
        for (const v of vassalsOf(state, r.id)) state.realms[v]!.favor = Math.min(40, (state.realms[v]!.favor ?? 0) + 5);
        const ruler = rulerOf(state, r.id);
        if (ruler) ruler.martial = Math.min(20, ruler.martial + 1);
        if (charactersOf(state, r.id).filter((c) => c.role === "knight").length < MAX_KNIGHTS) createCharacter(state, r.id, "knight");
        say(state, ch, `Lances shatter for a week at your tournament; the lords go home pleased.`);
      },
    },
    { label: "Not this year", ai: () => 1, apply: () => undefined },
  ],
});

defineEvent({
  id: "dispute",
  icon: "diplomacy/grudge",
  weight: 2,
  cooldownYears: 3,
  when: (state, r) => {
    const vs = vassalsOf(state, r.id);
    if (vs.length < 2) return null;
    const a = pickOne(state, vs)!;
    const b = pickOne(state, vs.filter((v) => v !== a))!;
    return { a, b };
  },
  title: () => "A quarrel between vassals",
  text: (state, ch) => `${state.realms[ch.data.a!]!.name} and ${state.realms[ch.data.b!]!.name} both claim a mill, a ford and three villages between their lands. Both look to you.`,
  fallback: 2,
  stale: (state, ch) => state.realms[ch.data.a!]?.liege !== ch.realm || state.realms[ch.data.b!]?.liege !== ch.realm,
  options: [
    {
      label: "Side with the first",
      tip: (state, ch) => `${state.realms[ch.data.a!]!.name} +15 opinion; ${state.realms[ch.data.b!]!.name} feels wronged (−12).`,
      ai: () => 1,
      apply: (state, ch) => {
        state.realms[ch.data.a!]!.favor = Math.min(40, (state.realms[ch.data.a!]!.favor ?? 0) + 15);
        state.realms[ch.data.b!]!.tyranny += 12;
      },
    },
    {
      label: "Side with the second",
      tip: (state, ch) => `${state.realms[ch.data.b!]!.name} +15 opinion; ${state.realms[ch.data.a!]!.name} feels wronged (−12).`,
      ai: () => 1,
      apply: (state, ch) => {
        state.realms[ch.data.b!]!.favor = Math.min(40, (state.realms[ch.data.b!]!.favor ?? 0) + 15);
        state.realms[ch.data.a!]!.tyranny += 12;
      },
    },
    {
      label: "Let them settle it",
      tip: () => "Both think less of a liege who won't judge (−6 each).",
      ai: () => 0.5,
      apply: (state, ch) => {
        state.realms[ch.data.a!]!.tyranny += 6;
        state.realms[ch.data.b!]!.tyranny += 6;
      },
    },
  ],
});

defineEvent({
  id: "tutor",
  icon: "characters/heir",
  weight: 2,
  cooldownYears: 5,
  when: (state, r) => {
    const h = heirOf(state, r.id);
    return h && ageOf(state, h) >= 6 && ageOf(state, h) < ADULT ? { heir: h.id } : null;
  },
  title: () => "A tutor for the heir",
  text: (state, ch) => `${state.characters.find((c) => c.id === ch.data.heir)?.name ?? "Your heir"} is of an age to learn. Two tutors offer their service.`,
  fallback: 2,
  stale: (state, ch) => !state.characters.some((c) => c.id === ch.data.heir && c.alive),
  options: [
    {
      label: "A veteran captain",
      tip: (state, ch) => `${price(realmOf(state, ch), 0.5, 40)} gold. The heir's martial +3.`,
      blocked: (state, ch) => canPay(realmOf(state, ch), price(realmOf(state, ch), 0.5, 40)),
      ai: () => 2,
      apply: (state, ch) => {
        realmOf(state, ch).gold -= price(realmOf(state, ch), 0.5, 40);
        const h = state.characters.find((c) => c.id === ch.data.heir);
        if (h) h.martial = Math.min(20, h.martial + 3);
      },
    },
    {
      label: "A learned steward",
      tip: (state, ch) => `${price(realmOf(state, ch), 0.5, 40)} gold. The heir's stewardship +3 (a higher domain limit when they rule).`,
      blocked: (state, ch) => canPay(realmOf(state, ch), price(realmOf(state, ch), 0.5, 40)),
      ai: () => 2,
      apply: (state, ch) => {
        realmOf(state, ch).gold -= price(realmOf(state, ch), 0.5, 40);
        const h = state.characters.find((c) => c.id === ch.data.heir);
        if (h) h.stewardship = Math.min(20, h.stewardship + 3);
      },
    },
    { label: "The court will teach them", ai: () => 1, apply: () => undefined },
  ],
});

defineEvent({
  id: "illness",
  icon: "characters/death",
  weight: 1.5,
  cooldownYears: 5,
  when: (state, r) => {
    const ruler = rulerOf(state, r.id);
    return ruler && ageOf(state, ruler) >= 40 ? { ruler: ruler.id } : null;
  },
  title: () => "The ruler falls ill",
  text: (state, ch) => `${state.characters.find((c) => c.id === ch.data.ruler)?.name ?? "Your ruler"} burns with fever and cannot rise from bed.`,
  fallback: 1,
  stale: (state, ch) => !state.characters.some((c) => c.id === ch.data.ruler && c.alive),
  options: [
    {
      label: "Summon the best physicians",
      tip: (state, ch) => `${price(realmOf(state, ch), 0.8, 60)} gold. One chance in twenty of death.`,
      blocked: (state, ch) => canPay(realmOf(state, ch), price(realmOf(state, ch), 0.8, 60)),
      ai: () => 3,
      apply: (state, ch) => {
        realmOf(state, ch).gold -= price(realmOf(state, ch), 0.8, 60);
        sickbed(state, ch, 0.05);
      },
    },
    {
      label: "Trust in prayer",
      tip: () => "One chance in five of death.",
      ai: () => 1,
      apply: (state, ch) => sickbed(state, ch, 0.2),
    },
  ],
});

function sickbed(state: GameState, ch: Choice, risk: number): void {
  const c = state.characters.find((x) => x.id === ch.data.ruler && x.alive);
  if (!c) return;
  if (state.rng() < risk) {
    c.alive = false; // the throne passes the next day (charactersTick)
    say(state, ch, `${c.name} does not recover.`);
  } else say(state, ch, `${c.name} recovers.`);
}

defineEvent({
  id: "beast",
  icon: "war/battle",
  weight: 1.5,
  cooldownYears: 5,
  when: (state, r) => {
    const t = pickOne(state, towns(state, r.id));
    return t === undefined ? null : { county: t };
  },
  title: () => "A beast in the wilds",
  text: (state, ch) => `Shepherds near ${countyName(state, ch.data.county!)} speak of a great beast — wolves torn apart, a cart overturned, tracks as wide as a shield.`,
  fallback: 1,
  options: [
    {
      label: "Send a knight to slay it",
      tip: () => "Three chances in ten the knight dies. If it is slain, every vassal +5 opinion.",
      blocked: (state, ch) => (charactersOf(state, ch.realm).some((c) => c.role === "knight" && !c.army) ? null : "No free knight at court."),
      ai: () => 2,
      apply: (state, ch) => {
        const k = charactersOf(state, ch.realm).find((c) => c.role === "knight" && !c.army);
        if (!k) return;
        if (state.rng() < 0.3) {
          k.alive = false;
          say(state, ch, `${k.name} rode into the wilds near ${countyName(state, ch.data.county!)} and did not return.`);
        } else {
          for (const v of vassalsOf(state, ch.realm)) state.realms[v]!.favor = Math.min(40, (state.realms[v]!.favor ?? 0) + 5);
          say(state, ch, `${k.name} returns with the beast's head; songs are already being sung.`);
        }
      },
    },
    {
      label: "Leave it to the shepherds",
      tip: () => "The town loses about 6 % of its people.",
      ai: () => 1,
      apply: (state, ch) => {
        const c = ch.data.county!;
        addCountyPop(state, c, -state.counties[c]!.population * 0.06);
      },
    },
  ],
});

defineEvent({
  id: "fire",
  icon: "holdings/city",
  weight: 2,
  cooldownYears: 3,
  when: (state, r) => {
    const t = pickOne(state, towns(state, r.id));
    return t === undefined ? null : { county: t };
  },
  title: () => "Fire!",
  text: (state, ch) => `A fire has gutted a quarter of ${countyName(state, ch.data.county!)}. The burghers ask for help to rebuild.`,
  fallback: 1,
  options: [
    {
      label: "Pay to rebuild at once",
      tip: (state, ch) => `${price(realmOf(state, ch), 0.4, 30)} gold. The town is as it was.`,
      blocked: (state, ch) => canPay(realmOf(state, ch), price(realmOf(state, ch), 0.4, 30)),
      ai: () => 2,
      apply: (state, ch) => {
        realmOf(state, ch).gold -= price(realmOf(state, ch), 0.4, 30);
      },
    },
    {
      label: "They will rebuild themselves",
      tip: () => "The town's development falls by 3.",
      ai: () => 1,
      apply: (state, ch) => {
        const c = state.counties[ch.data.county!]!;
        c.development = Math.max(0, c.development - 3);
      },
    },
  ],
});

defineEvent({
  id: "scholar",
  icon: "windows/innovations",
  weight: 1.5,
  cooldownYears: 5,
  when: (_state, r) => (r.capital >= 0 && r.income > 20 ? {} : null),
  title: () => "A wandering scholar",
  text: () => "A scholar from the south seeks a patron. He speaks of new ploughs, better ledgers and the stars.",
  fallback: 1,
  options: [
    {
      label: "Take him into your service",
      tip: (state, ch) => `${price(realmOf(state, ch), 1, 50)} gold. Your capital's development +3.`,
      blocked: (state, ch) => canPay(realmOf(state, ch), price(realmOf(state, ch), 1, 50)),
      ai: (state, ch) => (realmOf(state, ch).gold > price(realmOf(state, ch), 1, 50) * 3 ? 2 : 0),
      apply: (state, ch) => {
        const r = realmOf(state, ch);
        r.gold -= price(r, 1, 50);
        const c = state.counties[r.capital];
        if (c) c.development = Math.min(100, c.development + 3);
      },
    },
    { label: "Send him on his way", ai: () => 1, apply: () => undefined },
  ],
});

defineEvent({
  id: "riot",
  icon: "economy/food",
  weight: 4,
  cooldownYears: 2,
  when: (state, r) => {
    const t = towns(state, r.id).find((c) => (state.counties[c]!.hunger ?? 0) > 0.15);
    return t === undefined ? null : { county: t };
  },
  title: () => "Hungry mobs",
  text: (state, ch) => `The granary of ${countyName(state, ch.data.county!)} is empty and the people riot in the market square.`,
  fallback: 1,
  options: [
    {
      label: "Buy grain for them",
      tip: (state, ch) => `${price(realmOf(state, ch), 0.6, 40)} gold. The town's granary is refilled for a while.`,
      blocked: (state, ch) => canPay(realmOf(state, ch), price(realmOf(state, ch), 0.6, 40)),
      ai: () => 2,
      apply: (state, ch) => {
        const r = realmOf(state, ch);
        r.gold -= price(r, 0.6, 40);
        const c = state.counties[ch.data.county!]!;
        c.food = (c.food ?? 0) + c.population * 1.5;
      },
    },
    {
      label: "Crush the riot",
      tip: () => "The town loses about 5 % of its people and 2 development.",
      ai: () => 1,
      apply: (state, ch) => {
        const c = state.counties[ch.data.county!]!;
        addCountyPop(state, c.id, -c.population * 0.05);
        c.development = Math.max(0, c.development - 2);
      },
    },
  ],
});

export const EVENT_COUNT = () => randomEventDefs().length;
