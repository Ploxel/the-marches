// Rulers and knights (D-44). Light version: martial and stewardship skills
// plus one trait; full characters/dynasties come in Phase 6.
import { TRAIT_LIST } from "./units";
import type { Character, GameState } from "./types";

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
const KNIGHT_RECRUIT_DAYS = 365;

function rollSkill(state: GameState, base: number): number {
  return Math.max(1, Math.min(20, Math.round(base + (state.rng() + state.rng() + state.rng() - 1.5) * 6)));
}

export function createCharacter(state: GameState, realm: number, role: Character["role"]): Character {
  const name = `${FIRST[Math.floor(state.rng() * FIRST.length)]} ${EPITHET[Math.floor(state.rng() * EPITHET.length)]}`;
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
  };
  state.characters.push(c);
  return c;
}

export function charactersOf(state: GameState, realm: number): Character[] {
  return state.characters.filter((c) => c.alive && c.realm === realm);
}

export function rulerOf(state: GameState, realm: number): Character | undefined {
  return state.characters.find((c) => c.alive && c.realm === realm && c.role === "ruler");
}

export function characterById(state: GameState, id: number): Character | undefined {
  return id ? state.characters.find((c) => c.id === id) : undefined;
}

/** Best free commander for a new army (highest martial), or 0. */
export function bestFreeCommander(state: GameState, realm: number): number {
  const free = charactersOf(state, realm).filter((c) => !c.army).sort((a, b) => b.martial - a.martial);
  return free[0]?.id ?? 0;
}

export function setupCharacters(state: GameState, realm: number, knights: number): void {
  createCharacter(state, realm, "ruler");
  for (let k = 0; k < knights; k++) createCharacter(state, realm, "knight");
}

/** Yearly-ish: realms below the knight cap gain a new knight; a dead ruler is succeeded. */
export function charactersTick(state: GameState): void {
  for (const realm of state.realms) {
    if (!realm?.alive || realm.id === 0) continue;
    if (!rulerOf(state, realm.id)) {
      const heir = charactersOf(state, realm.id).filter((c) => c.role === "knight").sort((a, b) => b.stewardship - a.stewardship)[0];
      if (heir) heir.role = "ruler";
      else createCharacter(state, realm.id, "ruler");
      if (realm.id === state.playerId) {
        state.events.push({ tick: state.tick, kind: "info", text: `${rulerOf(state, realm.id)!.name} now rules ${realm.name}.`, realm: realm.id });
      }
    }
    if ((state.tick + realm.id * 37) % KNIGHT_RECRUIT_DAYS === 0) {
      const knights = charactersOf(state, realm.id).filter((c) => c.role === "knight").length;
      if (knights < MAX_KNIGHTS) createCharacter(state, realm.id, "knight");
    }
  }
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
