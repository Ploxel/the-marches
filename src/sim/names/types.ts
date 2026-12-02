// Types of the naming languages (v0.5 names). Data lives in lang/*.ts, shared words in vocab.ts.

export type Race = "human" | "elf" | "dwarf" | "orc" | "goblin" | "halfling" | "drow";
export type Gender = "male" | "female";

/** Kinds of geography a language names. */
export type GeoKind = "river" | "lake" | "mountain" | "range" | "hills" | "forest" | "marsh" | "sea" | "bay" | "island" | "region" | "pass" | "plain" | "desert" | "cave";

/**
 * How a people names its families:
 * - of: "of Ashford" (a place)            - compound: Greymane, Ironfist
 * - clan: "Clan Tikdar"                    - house: "House Quella"
 * - patronymic: "Bjornsson / Bjornsdottir" - surname: a word with family endings (Harwick, Pellery)
 * - particle: "ter Hoven", "di Valera" (particle + place)
 */
export type HouseStyle = "of" | "compound" | "clan" | "house" | "patronymic" | "surname" | "particle";

export interface Language {
  id: string;
  race: Race;
  /** Working name until the lore gives one. */
  label: string;
  blurb: string;
  /** Sounds: a word is syllables of onset + vowel (+ coda). */
  onsets: string[];
  vowels: string[];
  codas: string[];
  /** Syllables before the ending: [min, max]. */
  syllables: [number, number];
  codaChance: number;
  endings: Record<Gender, string[]>;
  /** Short familiar forms some cultures use (Wat, Bel, Tam) — chosen sometimes instead of a built name. */
  classic?: Record<Gender, string[]>;
  place: {
    roots: string[];
    /** [suffix, meaning]. */
    suffixes: [string, string][];
    /** Words before a town's name: Upper, Saint, Old… */
    prefixes?: string[];
    /** Roots for geography when the place roots are themselves prefixes (Glen-, Loch-, Inver-). */
    geoRoots?: string[];
  };
  /**
   * Geography templates: {Root} a place root or built word, {Adj}/{Colour}/{Beast}/{Tree}… from vocab.ts,
   * {Name} a person's name of this culture.
   */
  geo: Partial<Record<GeoKind, string[]>>;
  house: {
    style: HouseStyle;
    first?: string[];
    second?: string[];
    particle?: string;
    patro?: Record<Gender, string>;
    /** Endings for "surname" style. */
    endings?: string[];
  };
  /** Rank titles: count, duke, king, emperor (male / female). */
  ranks?: { male: [string, string, string, string]; female: [string, string, string, string] };
  /** How this culture names a realm of each tier: templates with {Root}/{Name}/{Adj}. */
  realms?: string[];
  epithets: string[];
  mottos: string[];
  words: Record<string, string[]>;
  /** Divine names and domains particular to this people. */
  gods?: { endings: string[]; titles: string[] };
  avoid?: RegExp;
}
