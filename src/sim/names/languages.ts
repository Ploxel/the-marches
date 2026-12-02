// Naming languages of Astrenne (v0.5; user 2026-12-02): our own sound rules per culture and race, not
// copied lists. Data in lang/*.ts; races follow .planning/ECONOMY-RACES-PLAN.md (no gnomes, beastfolk,
// lizardfolk, merfolk). Cultures are working names until the lore names them.
import { ELVES } from "./lang/elves";
import { HUMANS } from "./lang/humans";
import { OTHERS } from "./lang/others";
import type { Language, Race } from "./types";

export type { Gender, GeoKind, Language, Race } from "./types";

export const LANGUAGES: Language[] = [...HUMANS, ...ELVES, ...OTHERS];

export const languageById = (id: string): Language => LANGUAGES.find((l) => l.id === id) ?? LANGUAGES[0]!;
export const languagesOf = (race: Race): Language[] => LANGUAGES.filter((l) => l.race === race);

/** Letter runs no language allows: a triple letter, four consonants, three vowels. */
export const AVOID_DEFAULT = /(.)\1\1|[^aeiouy]{4}|[aeiou]{3}/i;
