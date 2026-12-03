// Rulers and knights (D-44). Light version: martial and stewardship skills
// plus one trait; full characters/dynasties come in Phase 6.
import { TRAIT_LIST } from "./units";
import type { Character, GameState, Realm } from "./types";

const FIRST = [
  "Aldric", "Bertran", "Cedric", "Dunstan", "Edmund", "Fulk", "Godric", "Hamon", "Ivo", "Jocelin",
  "Leofric", "Merek", "Odo", "Percival", "Ranulf", "Roderic", "Sigeric", "Tancred", "Walter", "Wystan",
  "Adela", "Brienne", "Cecily", "Edith", "Isolde", "Matilda", "Rohesia", "Sybil",
];
const EPITHET = [
  "the Bold", "the Grim", "of the Marches", "the Younger", "the Elder", "Ironhand", "the Wise",
  "Redbeard", "the Lame", "Oathkeeper", "the Fair", "Stormborn",
];
export const MAX_KNIGHTS = 3;
/** v0.6: a minor lord keeps one knight (450 vassals × 3 knights would crowd the roll). */
const MINOR_KNIGHTS = 1;
const KNIGHT_RECRUIT_DAYS = 365;

function rollSkill(state: GameState, base: number): number {
  return Math.max(1, Math.min(20, Math.round(base + (state.rng() + state.rng() + state.rng() - 1.5) * 6)));
}

const HOUSES = [
  "Ashford", "Blackmoor", "Corwen", "Dunmere", "Everard", "Falkenrath", "Greymane", "Harrow", "Ironwood", "Kestrel",
  "Lindqvist", "Marrow", "Northam", "Orlaith", "Penhallow", "Ravensworth", "Saltmarsh", "Thorne", "Underhill", "Valcourt",
  "Westerholt", "Ylvane", "Brandt", "Caradoc", "Draycott", "Esterlin", "Fenwick", "Garrow", "Hollis", "Jaskar",
];

const YEAR = 365;
/** v0.6 lives: a person's age in whole years (old saves: 35). */
export function ageOf(state: GameState, c: Character): number {
  return c.born === undefined ? 35 : Math.floor((state.tick - c.born) / YEAR);
}

export interface NewCharacter {
  age?: number;
  house?: string;
  parent?: number;
}

export function createCharacter(state: GameState, realm: number, role: Character["role"], opts: NewCharacter = {}): Character {
  const name = `${FIRST[Math.floor(state.rng() * FIRST.length)]} ${EPITHET[Math.floor(state.rng() * EPITHET.length)]}`;
  const age = opts.age ?? (role === "ruler" ? 20 + Math.floor(state.rng() * 40) : role === "knight" ? 18 + Math.floor(state.rng() * 27) : 0);
  const c: Character = {
    id: state.nextCharacterId++,
    name,
    realm,
    role,
    martial: rollSkill(state, role === "knight" ? 10 : 8),
    stewardship: rollSkill(state, 8),
    trait: TRAIT_LIST[Math.floor(state.rng() * TRAIT_LIST.length)]!,
    alive: true,
    army: 0,
    born: state.tick - age * YEAR - Math.floor(state.rng() * YEAR),
    house: opts.house ?? HOUSES[Math.floor(state.rng() * HOUSES.length)]!,
  };
  if (opts.parent) c.parent = opts.parent;
  state.characters.push(c);
  return c;
}

export function charactersOf(state: GameState, realm: number): Character[] {
  return state.characters.filter((c) => c.alive && c.realm === realm);
}

/** Grown men and women who can lead armies: the ruler (if of age) and knights — not the children. */
export function commandersOf(state: GameState, realm: number): Character[] {
  return state.characters.filter((c) => c.alive && c.realm === realm && c.role !== "family" && ageOf(state, c) >= ADULT);
}

export function rulerOf(state: GameState, realm: number): Character | undefined {
  return state.characters.find((c) => c.alive && c.realm === realm && c.role === "ruler");
}

/** The ruler's children, eldest first (the first is the heir, primogeniture). */
export function childrenOf(state: GameState, parent: number): Character[] {
  return state.characters.filter((c) => c.alive && c.parent === parent && c.role === "family").sort((a, b) => (a.born ?? 0) - (b.born ?? 0));
}

export function heirOf(state: GameState, realm: number): Character | undefined {
  const ruler = rulerOf(state, realm);
  return ruler ? childrenOf(state, ruler.id)[0] : undefined;
}

export const ADULT = 16;
/** A child ruler's realm is run by a regent: stewardship counts as this. */
const REGENT_STEWARDSHIP = 6;
export function rulerStewardship(state: GameState, realm: number): number {
  const r = rulerOf(state, realm);
  if (!r) return 8;
  return ageOf(state, r) < ADULT ? REGENT_STEWARDSHIP : r.stewardship;
}

export function characterById(state: GameState, id: number): Character | undefined {
  return id ? state.characters.find((c) => c.id === id) : undefined;
}

/** Best free commander for a new army (highest martial), or 0. */
export function bestFreeCommander(state: GameState, realm: number): number {
  const free = commandersOf(state, realm).filter((c) => !c.army).sort((a, b) => b.martial - a.martial);
  return free[0]?.id ?? 0;
}

export function setupCharacters(state: GameState, realm: number, knights: number): void {
  const ruler = createCharacter(state, realm, "ruler");
  // v0.6: the ruler's children, the eldest being the heir.
  const age = ageOf(state, ruler);
  const kids = age < 20 ? 0 : Math.floor(state.rng() * 4);
  for (let k = 0; k < kids; k++) {
    const kidAge = Math.max(0, age - 18 - Math.floor(state.rng() * Math.max(1, Math.min(25, age - 18))));
    createCharacter(state, realm, "family", { age: kidAge, house: ruler.house, parent: ruler.id });
  }
  const r = state.realms[realm];
  if (r) r.reignStart = state.tick - Math.floor((2 + state.rng() * 18) * YEAR);
  for (let k = 0; k < knights; k++) createCharacter(state, realm, "knight");
}

/** Yearly odds of dying at `age` (a CK3-like curve: ~0.4 % at 30, 5 % at 60, 18 % at 75; children are frail). */
export function deathChance(age: number): number {
  if (age < 5) return 0.03;
  return Math.min(0.6, 0.004 * Math.exp((age - 30) * 0.085));
}
const BIRTH_PER_YEAR = 0.22;
const MAX_CHILDREN = 4;

/**
 * v0.6: `realm` has lost its ruler — the eldest child takes the throne (primogeniture), else a sibling, else the
 * ablest knight, else someone new. A child heir reigns under a regent. Every vassal will weigh the new ruler.
 */
export function succeed(state: GameState, realm: Realm, dead?: Character): Character {
  const pool = charactersOf(state, realm.id);
  const byAge = (a: Character, b: Character) => (a.born ?? 0) - (b.born ?? 0);
  const heir =
    (dead && pool.filter((c) => c.role === "family" && c.parent === dead.id).sort(byAge)[0]) ||
    (dead?.parent !== undefined && pool.filter((c) => c.role === "family" && c.parent === dead.parent).sort(byAge)[0]) ||
    pool.filter((c) => c.role === "family").sort(byAge)[0] ||
    pool.filter((c) => c.role === "knight").sort((a, b) => b.stewardship - a.stewardship)[0] ||
    createCharacter(state, realm.id, "ruler", { age: 25 + Math.floor(state.rng() * 20) });
  heir.role = "ruler";
  realm.reignStart = state.tick;
  if (dead) dead.realm = 0; // the dead leave the court (and the save)
  const top = topLiegeOf(state, realm.id);
  const mine = top === topLiegeOf(state, state.playerId);
  const great = realm.kind === "kingdom" || realm.kind === "player";
  if (dead && (mine || great)) {
    const age = ageOf(state, heir);
    const child = age < ADULT ? ` — a child of ${age}; a regent rules until ${heir.name.split(" ")[0]} comes of age` : "";
    state.events.push({
      tick: state.tick,
      kind: "info",
      text: `${dead.name} of ${realm.name} has died at ${ageOf(state, dead)}. ${heir.name} of House ${heir.house ?? "?"} succeeds${child}.`,
      realm: realm.id,
      great: great && realm.id !== state.playerId,
    });
  }
  return heir;
}

const topLiegeOf = (state: GameState, id: number): number => {
  let r = state.realms[id];
  for (let i = 0; r?.liege && i < 8; i++) r = state.realms[r.liege];
  return r?.id ?? id;
};

/** Monthly: people age, fall ill and die; rulers have children. */
function lifeTick(state: GameState): void {
  const kids = new Map<number, number>();
  for (const c of state.characters) if (c.alive && c.parent !== undefined && c.role === "family") kids.set(c.parent, (kids.get(c.parent) ?? 0) + 1);
  const born: Character[] = [];
  for (const c of state.characters) {
    if (!c.alive || c.born === undefined || !c.realm) continue;
    const realm = state.realms[c.realm];
    if (!realm?.alive) continue;
    const age = ageOf(state, c);
    if (state.rng() < deathChance(age) / 12) {
      c.alive = false;
      if (c.army) {
        const a = state.armies.find((x) => x.id === c.army);
        if (a) a.commander = 0;
        c.army = 0;
      }
      if (c.role === "ruler") succeed(state, realm, c);
      else if (c.role === "family" && realm.id === state.playerId) {
        state.events.push({ tick: state.tick, kind: "info", text: `${c.name}, child of your house, has died at ${age}.`, realm: realm.id });
      }
      continue;
    }
    // A child of age joins the court as a knight-in-waiting? No: heirs stay heirs; only younger children of a
    // new ruler's siblings are kept as family. Births: rulers of child-bearing age.
    if (c.role === "ruler" && age >= 18 && age <= 50 && (kids.get(c.id) ?? 0) < MAX_CHILDREN && state.rng() < BIRTH_PER_YEAR / 12) {
      const kid = createCharacter(state, realm.id, "family", { age: 0, house: c.house, parent: c.id });
      kid.born = state.tick;
      born.push(kid);
      if (realm.id === state.playerId) {
        state.events.push({ tick: state.tick, kind: "info", text: `A child is born to House ${c.house}: ${kid.name.split(" ")[0]}.`, realm: realm.id });
      }
    }
  }
  // The dead are forgotten (kept out of the save and the lookups).
  state.characters = state.characters.filter((c) => c.alive);
}

/** Daily: a realm without a ruler gets one; knights are recruited; monthly, lives go on. */
export function charactersTick(state: GameState): void {
  const ruled = new Uint8Array(state.realms.length);
  for (const c of state.characters) if (c.alive && c.role === "ruler") ruled[c.realm] = 1;
  for (const realm of state.realms) {
    if (!realm?.alive || realm.id === 0) continue;
    if (!ruled[realm.id]) {
      const dead = state.characters.find((c) => !c.alive && c.realm === realm.id && c.role === "ruler");
      succeed(state, realm, dead);
    }
    if ((state.tick + realm.id * 37) % KNIGHT_RECRUIT_DAYS === 0) {
      const knights = charactersOf(state, realm.id).filter((c) => c.role === "knight").length;
      if (knights < (realm.kind === "minor" ? MINOR_KNIGHTS : MAX_KNIGHTS)) createCharacter(state, realm.id, "knight");
    }
  }
  if (state.tick % 30 === 5) lifeTick(state);
}

/** When an army breaks its commander may fall (killed) or be taken. */
export function commanderFate(state: GameState, commanderId: number, destroyed: boolean): string | null {
  const c = characterById(state, commanderId);
  if (!c || !c.alive) return null;
  c.army = 0;
  const roll = state.rng();
  if (roll < (destroyed ? 0.35 : 0.08)) {
    c.alive = false;
    return `${c.name} fell in battle.`;
  }
  return null;
}
