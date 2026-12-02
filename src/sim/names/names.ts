// Name generators (v0.5): people, families, places, geography, realms, titles, gods, saints, faiths,
// orders, companies, guilds, taverns, ships, weapons, battles, festivals, mottos and coats of arms —
// from each language's own rules (lang/*.ts) and the shared words in vocab.ts.
// Deterministic: the same seed and key always give the same name. Pure functions, no DOM.
import { AVOID_DEFAULT, languageById } from "./languages";
import type { Gender, GeoKind, Language } from "./types";
import { ELEMENTS } from "./lang/elements";
import { nativeScore, soundsNative } from "./quality";
import { SURNAMES } from "./lang/surnames";
import {
  MOTTO, MOTTO_WORDS, BATTLE, CHARGES, DIVINE_TITLES, DIVISIONS, DOMAINS, FAITH, FESTIVAL, GUILD, MERCS, ORDER, ORDINARIES, REGION, SAINT_DEEDS, SEA, SHIP, TAVERN,
  TINCTURES, VOCAB, WEAPON_KIND, WEAPON_SUFFIX,
} from "./vocab";

// ---------- randomness ----------

/** A small seeded generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash a key (strings or numbers) with a seed: nameSeed(matchSeed, "realm", id). */
export function nameSeed(seed: number, ...key: (string | number)[]): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  for (const k of key) {
    const s = String(k);
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
    h = Math.imul(h ^ 0x2f, 0x01000193) >>> 0;
  }
  return h;
}

const pick = <T>(r: () => number, list: readonly T[]): T => list[Math.floor(r() * list.length)]!;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const isVowel = (c: string) => "aeiouy".includes(c.toLowerCase());

// ---------- word building ----------

/** Join two pieces without awkward seams: a doubled letter, a vowel clash or a 3-consonant run. */
function join(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  const x = a[a.length - 1]!, y = b[0]!;
  if (x === y) return a + b.slice(1);
  if (isVowel(x) && isVowel(y)) return a + b.slice(1);
  const tail = (a.match(/[^aeiouy]+$/i)?.[0] ?? "").length;
  const head = (b.match(/^[^aeiouy]+/i)?.[0] ?? "").length;
  // At most two consonants meet at the seam: drop the first piece's last consonants (Ok+rd → Ord).
  if (tail + head >= 3) {
    const cut = Math.min(tail, tail + head - 2);
    const a2 = a.slice(0, a.length - cut);
    return a2 ? a2 + b : b;
  }
  return a + b;
}

function word(lang: Language, r: () => number, syl: number): string {
  let w = "";
  for (let i = 0; i < syl; i++) {
    const coda = r() < lang.codaChance ? pick(r, lang.codas) : "";
    w = join(w, pick(r, lang.onsets) + pick(r, lang.vowels) + coda);
  }
  return w;
}

/** Plain English words and slurs a generated name must not spell. */
const BAD = /fuck|shit|cunt|nig|fag|rape|piss|cock|dick|anal|anus|^tits?$|^ass|slut|whore|nazi|hitler|jew|kike|spic|chink|gook|coon|wank|twat|porn|sex/i;
const WORDS = new Set(["third", "can", "too", "moo", "pat", "het", "wan", "hon", "kok", "kik", "bone", "door", "dead", "head", "here", "there", "were", "hate", "hide", "mild", "meal", "real", "seal", "deal", "lord", "word", "ward", "wild", "gold", "cold", "bold", "told", "sold", "rare", "care", "dare", "mare", "more", "sore", "tore", "wore", "rain", "pain", "main", "sale", "tale", "male", "pale", "fail", "mail", "nail", "tail", "sail", "dome", "home", "come", "some", "none", "gone", "done", "lone", "tone", "fine", "line", "mine", "nine", "pine", "wine", "dine", "tide", "side", "ride", "wide", "bride", "pride", "wolf", "bear", "lion", "rose", "nose", "pose", "hose", "dose", "mole", "pole", "role", "sole", "hole", "dole", "dumb", "damn", "hell", "poop", "butt", "bum", "puke", "barf", "dork", "nerd", "geek", "loser", "idiot", "moron", "stupid", "ugly", "fat", "baby", "mama", "papa", "dada", "nana", "kaka", "caca", "doodoo", "pee", "poo", "toto", "dodo", "bobo", "lolo", "liver", "ben", "dot", "pus", "puke", "gut", "sick", "slug", "slob", "sucker", "loser", "shush", "rar", "bin", "bie", "wit"]);

function okWord(lang: Language, w: string, min = 4, max = lang.syllables[1] >= 3 ? 10 : 9): boolean {
  const low = w.toLowerCase();
  if (w.length < min || w.length > max || AVOID_DEFAULT.test(w) || lang.avoid?.test(w) || BAD.test(w) || WORDS.has(low)) return false;
  const doubles = new Set(lang.vowels.filter((v) => v.length === 2 && v[0] === v[1]));
  for (const m of low.matchAll(/([aeiouy])\1/g)) if (!doubles.has(m[0])) return false;
  return true;
}

/** A root for places and geography: one of the language's place roots, or a word of its sounds. */
function root(lang: Language, r: () => number, geo = false): string {
  if (geo && lang.place.geoRoots) {
    if (r() < 0.55) return pick(r, lang.place.geoRoots);
    for (let t = 0; t < 10; t++) {
      const w = word(lang, r, 1 + (r() < 0.5 ? 1 : 0));
      if (okWord(lang, w, 4, 8) && soundsNative(lang, w)) return cap(w);
    }
    return pick(r, lang.place.geoRoots);
  }
  if (r() < 0.6) return pick(r, lang.place.roots);
  for (let t = 0; t < 10; t++) {
    const w = word(lang, r, 1 + (r() < 0.3 ? 1 : 0));
    if (okWord(lang, w, 3, 7) && soundsNative(lang, w, 0.15)) return cap(w);
  }
  return pick(r, lang.place.roots);
}

// ---------- people ----------

/** A given name: built from the language's sounds, or now and then one of its familiar classic names. */
export function givenName(langId: string, gender: Gender, seed: number): string {
  const lang = languageById(langId);
  const r0 = rng(seed ^ 0x51ed);
  const roll = r0();
  if (lang.classic && roll < 0.08) return pick(r0, lang.classic[gender]);
  // Two-element names (Aethel+red, Vladi+mir) — the way most of these cultures really named people —
  // and hybrids: sounds + a second element (Bry+mund), or a first element + an ending (Thor+ir).
  const el = ELEMENTS[lang.id];
  // The best-sounding candidate is kept in case none passes the sound check.
  let best = "", bestScore = -Infinity;
  const consider = (w: string, check: boolean): string | null => {
    if (!okWord(lang, w, 3, 11)) return null;
    if (!check || soundsNative(lang, w)) return cap(w);
    const sc = nativeScore(lang, w);
    if (sc > bestScore) { bestScore = sc; best = cap(w); }
    return null;
  };
  if (el && roll < 0.82) {
    for (let t = 0; t < 30; t++) {
      const r = rng(seed + t * 6151);
      const mode = roll < 0.5 ? 0 : roll < 0.7 ? 1 : 2;
      const first = mode === 1 ? word(lang, r, 1) : pick(r, el.first).toLowerCase();
      const second = mode === 2 ? pick(r, lang.endings[gender]) : pick(r, el[gender]);
      // Two real elements need no check beyond the seam; hybrids must sound native.
      const ok = consider(join(first, second), mode !== 0 || /(\w{2,3})\1/.test(first + second));
      if (ok) return ok;
    }
  }
  for (let t = 0; t < 40; t++) {
    const r = rng(seed + t * 7919);
    const [lo, hi] = lang.syllables;
    const syl = lo + Math.floor(r() * (hi - lo + 1)) - 1; // the ending is the last syllable
    const ok = consider(join(word(lang, r, Math.max(1, syl)), pick(r, lang.endings[gender])), true);
    if (ok) return ok;
  }
  if (best) return best;
  return lang.classic ? pick(r0, lang.classic[gender]) : cap(pick(r0, lang.endings[gender]) + "a");
}

/** A family name in the culture's style; `parent` is used by patronymics. */
export function familyName(langId: string, gender: Gender, seed: number, parent?: string): string {
  const lang = languageById(langId);
  const r = rng(seed ^ 0xfa11);
  const rules = SURNAMES[lang.id];
  if (rules) return ruleSurname(lang, gender, seed, r, rules, parent);
  const h = lang.house;
  switch (h.style) {
    case "compound":
      return compound(lang, r);
    case "clan":
      return `Clan ${givenName(langId, "male", seed ^ 0x55)}`;
    case "house":
      return `House ${givenName(langId, r() < 0.5 ? "male" : "female", seed ^ 0xaa)}`;
    case "patronymic": {
      // Mostly "son of", sometimes a byname that sticks to the family.
      if (r() < 0.35 && h.first) return compound(lang, r);
      const p = parent ?? givenName(langId, "male", seed ^ 0x77);
      return `${p.replace(/[aeiou]$/i, "")}${h.patro![gender]}`;
    }
    case "surname": {
      for (let t = 0; t < 10; t++) {
        const w = join(word(lang, r, 1 + (r() < 0.4 ? 1 : 0)), pick(r, h.endings!));
        if (okWord(lang, w, 4, 11)) return cap(w);
      }
      return cap(pick(r, lang.place.roots).toLowerCase() + h.endings![0]);
    }
    case "particle":
      return `${h.particle} ${settlementName(langId, seed ^ 0x99, false)}`;
    default:
      return `of ${settlementName(langId, seed ^ 0x33, false)}`;
  }
}

/** A family name by one of the culture's weighted rules (surnames.ts). */
function ruleSurname(lang: Language, gender: Gender, seed: number, r: () => number, rules: import("./lang/surnames").SurnameRule[], parent?: string): string {
  let roll = r() * rules.reduce((t, x) => t + x.w, 0);
  let rule = rules[0]!;
  for (const x of rules) if ((roll -= x.w) < 0) { rule = x; break; }
  const d = rule.data ?? [];
  switch (rule.kind) {
    case "of": return `of ${settlementName(lang.id, seed ^ 0x33, false)}`;
    case "topo": {
      for (let t = 0; t < 10; t++) {
        const w = cap(join(root(lang, r).toLowerCase(), pick(r, d)));
        if (okWord(lang, w, 4, 12)) return w;
      }
      return cap(pick(r, lang.place.roots).toLowerCase() + d[0]);
    }
    case "trade": case "nick": return pick(r, d);
    case "patro": {
      const p = parent ?? givenName(lang.id, "male", seed ^ 0x77);
      // Gendered pairs (sson/sdottir, ovich/ovna): the first half for men, the second for women.
      const half = d.length >= 2 && d.length % 2 === 0 && /dottir|ovna|evna|kyzy|nic|ferch|daughter/.test(d.join(" ")) ? (gender === "male" ? d.slice(0, d.length / 2) : d.slice(d.length / 2)) : d;
      const suf = pick(r, half);
      if (suf.endsWith(" ")) return `${suf}${p}`; // mac Fergus, ap Owain
      if (suf.startsWith("-")) return `${p}${suf}`;
      // Kept whole, as people say it: Haraldsson, Ivanovich; a final vowel drops before a vowel.
      return cap(/^[aeiou]/.test(suf) ? p.toLowerCase().replace(/[aeiouy]$/, "") + suf : p.toLowerCase() + suf);
    }
    case "compound": return compound(lang, r);
    case "clan": return `Clan ${givenName(lang.id, "male", seed ^ 0x55)}`;
    case "house": return `House ${givenName(lang.id, r() < 0.5 ? "male" : "female", seed ^ 0xaa)}`;
    case "particle": return `${pick(r, d.length ? d : [lang.house.particle ?? "of"])} ${settlementName(lang.id, seed ^ 0x99, false)}`;
    case "built": {
      for (let t = 0; t < 20; t++) {
        const stem = word(lang, r, 1 + (r() < 0.45 ? 1 : 0));
        const w = cap(join(stem, pick(r, d)));
        if (okWord(lang, w, 4, 12) && soundsNative(lang, stem, 0.2)) return w;
      }
      return cap(pick(r, lang.place.roots).toLowerCase() + d[0]);
    }
  }
}

/** Compound family names: the culture's own pieces, mixed with shared words (Ironfist, Ravenhelm, Ashbrow). */
const ONE_WORD = (l: readonly string[]) => l.filter((w) => /^[A-Z][a-z]+$/.test(w) && w.length <= 7);
function compound(lang: Language, r: () => number): string {
  const h = lang.house;
  const own1 = h.first ?? VOCAB.Colour!, own2 = h.second ?? ["wood", "brook", "leaf", "song", "bow", "wind", "shade", "helm", "heart", "hand"];
  const first = r() < 0.55 ? pick(r, own1) : pick(r, ONE_WORD([...VOCAB.Colour!, ...VOCAB.Tree!, ...VOCAB.Weather!, ...own1]));
  const second = r() < 0.6 ? pick(r, own2) : pick(r, ONE_WORD([...VOCAB.Body!, ...VOCAB.Thing!])).toLowerCase();
  return first.toLowerCase().endsWith(second) ? `${first}${pick(r, own2)}` : `${first}${second}`;
}

/** Kept for older callers: the family name of a house. */
export const houseName = (langId: string, seed: number) => familyName(langId, "male", seed);

/** A full name as people say it: "Edric of Ashford", "Sigrun Haldorsdottir", "Grak of the Broken Tusk". */
export function fullName(langId: string, gender: Gender, seed: number): string {
  const lang = languageById(langId);
  const given = givenName(langId, gender, seed);
  const fam = familyName(langId, gender, nameSeed(seed, "family"));
  if (lang.race === "orc" && lang.house.style === "compound") return `${given} of the ${fam.replace(/([a-z])([A-Z])/, "$1 $2")}`;
  if (fam.startsWith("Clan ") || fam.startsWith("House ")) return `${given} of ${fam}`;
  return `${given} ${fam}`;
}

export function epithet(langId: string, seed: number): string {
  const lang = languageById(langId);
  return fill(pick(rng(seed), lang.epithets), lang, seed ^ 0xe);
}

/** A ruler's title in this culture: rank 1 count … 4 emperor. */
export function rankTitle(langId: string, rank: 1 | 2 | 3 | 4, gender: Gender): string {
  const ranks = languageById(langId).ranks ?? { male: ["Count", "Duke", "King", "Emperor"], female: ["Countess", "Duchess", "Queen", "Empress"] };
  return ranks[gender][rank - 1]!;
}

// ---------- places ----------

/** A place name, with what its ending means. */
export function placeName(langId: string, seed: number): { name: string; meaning: string } {
  const lang = languageById(langId);
  for (let t = 0; t < 40; t++) {
    const r = rng(seed + t * 104729);
    const rt = root(lang, r);
    const [suf, meaning] = pick(r, lang.place.suffixes);
    if (rt.toLowerCase().endsWith(suf) || suf.startsWith(rt.toLowerCase())) continue; // no "Skarskar"
    const name = cap(join(rt.toLowerCase(), suf));
    if (okWord(lang, name, 4, 13)) return { name, meaning };
  }
  const [suf, meaning] = lang.place.suffixes[0]!;
  return { name: cap(lang.place.roots[0]!.toLowerCase() + suf), meaning };
}

/** A settlement: a place name, sometimes with a prefix (Upper, Saint, Porto…). */
export function settlementName(langId: string, seed: number, prefixes = true): string {
  const lang = languageById(langId);
  const base = placeName(langId, seed).name;
  const r = rng(seed ^ 0x5e77);
  if (prefixes && lang.place.prefixes && r() < 0.15) {
    const pre = pick(r, lang.place.prefixes);
    return pre === "Saint" || pre === "San" || pre === "Santa" ? `${pre} ${givenName(langId, pre === "Santa" ? "female" : "male", seed ^ 0x5a)}` : `${pre} ${base}`;
  }
  return base;
}

const GEO_FALLBACK: Record<GeoKind, string[]> = {
  river: ["River {Root}", "the {Root}"], lake: ["Lake {Root}"], mountain: ["Mount {Root}"], range: ["the {Root} Mountains"], hills: ["the {Root} Hills"],
  forest: ["the {Root} Forest"], marsh: ["the {Root} Marshes"], sea: SEA, bay: ["{Root} Bay"], island: ["{Root} Island"], region: REGION,
  pass: ["the {Root} Pass"], plain: ["the {Root} Plain"], desert: ["the {Root} Desert"], cave: ["the {Root} Caves"],
};

/** A name for a river, lake, mountain, range, forest, marsh, sea, bay, island, region, pass, plain, desert or cave. */
export function geoName(langId: string, kind: GeoKind, seed: number): string {
  const lang = languageById(langId);
  const r = rng(seed ^ 0x6e0);
  const list = lang.geo[kind]?.length ? (r() < 0.85 ? lang.geo[kind]! : GEO_FALLBACK[kind]) : GEO_FALLBACK[kind];
  return fill(pick(r, list).replace(/\{Adj\}/g, "{LandAdj}"), lang, seed, true);
}

/** A realm's name in the culture's manner ("Kingdom of {Root}" takes a town's name, not a bare root). */
export function realmName(langId: string, seed: number): string {
  const lang = languageById(langId);
  const list = lang.realms ?? ["Kingdom of {Root}"];
  return fill(pick(rng(seed ^ 0x4ea1), list).replace(/ of \{Root\}/g, " of {Place}"), lang, seed);
}

export const regionName = (langId: string, seed: number) => fill(pick(rng(seed ^ 0x2e6), REGION).replace(/\{Adj\}/g, "{LandAdj}"), languageById(langId), seed, true);
export const seaName = (langId: string, seed: number) => fill(pick(rng(seed ^ 0x5ea), SEA).replace(/\{Adj\}/g, "{LandAdj}"), languageById(langId), seed, true);

// ---------- faith ----------

/** A god of this people: name, title and what they rule over. */
export function deity(langId: string, seed: number): { name: string; title: string; domain: string } {
  const lang = languageById(langId);
  const r = rng(seed ^ 0x90d);
  const ends = lang.gods?.endings ?? lang.endings.male;
  let name = "";
  for (let t = 0; t < 20 && !name; t++) {
    const w = cap(join(word(lang, r, 1 + (r() < 0.5 ? 1 : 0)), pick(r, ends)));
    if (okWord(lang, w, 3, 9) && soundsNative(lang, w, 0.2)) name = w;
  }
  name ||= cap(join(pick(r, lang.place.roots).toLowerCase(), pick(r, ends)));
  const title = r() < 0.5 && lang.gods ? pick(r, lang.gods.titles) : pick(r, DIVINE_TITLES);
  return { name, title, domain: pick(r, DOMAINS) };
}

export function saintName(langId: string, seed: number): string {
  const r = rng(seed ^ 0x5a1);
  const g: Gender = r() < 0.5 ? "male" : "female";
  return `Saint ${givenName(langId, g, seed)}${r() < 0.4 ? ` ${pick(r, SAINT_DEEDS)}` : ""}`;
}

export const faithName = (langId: string, seed: number) => fill(pick(rng(seed ^ 0xfa17), FAITH), languageById(langId), seed);

// ---------- society ----------

export const orderName = (langId: string, seed: number) => fill(pick(rng(seed ^ 0x0d3), ORDER), languageById(langId), seed);
export const companyName = (langId: string, seed: number) => fill(pick(rng(seed ^ 0xc0), MERCS), languageById(langId), seed);
export const guildName = (langId: string, seed: number) => fill(pick(rng(seed ^ 0x6d), GUILD), languageById(langId), seed);
export const tavernName = (langId: string, seed: number) => fill(pick(rng(seed ^ 0x7a), TAVERN), languageById(langId), seed);
export const shipName = (langId: string, seed: number) => fill(pick(rng(seed ^ 0x5b), SHIP), languageById(langId), seed);
export const battleName = (langId: string, seed: number) => fill(pick(rng(seed ^ 0xba), BATTLE), languageById(langId), seed);
export const festivalName = (langId: string, seed: number) => fill(pick(rng(seed ^ 0xfe), FESTIVAL), languageById(langId), seed);

/** A named weapon: "Wyrmbane, the Sword of Kings", "the Axe of Saint Edric", or a name of the culture's own sounds. */
export function weaponName(langId: string, seed: number): string {
  const lang = languageById(langId);
  const r = rng(seed ^ 0x3ea);
  const kind = pick(r, WEAPON_KIND);
  const roll = r();
  if (roll < 0.4) {
    const base = pick(r, [...VOCAB.Myth!, ...VOCAB.Beast!, ...VOCAB.Weather!, "Oath", "Dawn", "Night", "Kin", "Soul", "Heart", "King", "Troll", "Giant", "Witch"]);
    return `${cap(base.replace(/[^A-Za-z]/g, "").toLowerCase())}${pick(r, WEAPON_SUFFIX)}`;
  }
  if (roll < 0.65) return `${givenName(langId, r() < 0.6 ? "male" : "female", seed)}, the ${kind} of ${pick(r, VOCAB.Abstract!)}`;
  if (roll < 0.85) return `the ${pick(r, VOCAB.Adj!)} ${kind}`;
  for (let t = 0; t < 10; t++) {
    const w = cap(word(lang, r, 2));
    if (okWord(lang, w, 4, 9) && soundsNative(lang, w)) return w;
  }
  return `the ${kind} of ${root(lang, r)}`;
}

/** A heraldic blazon, following the rule of tincture (no colour on colour, no metal on metal). */
export function blazon(seed: number): string {
  const r = rng(seed ^ 0xb1a);
  const metalField = r() < 0.4;
  const field = r() < 0.08 ? pick(r, TINCTURES.furs) : metalField ? pick(r, TINCTURES.metals) : pick(r, TINCTURES.colours);
  const onTop = (f: string) => (TINCTURES.metals.includes(f) ? pick(r, TINCTURES.colours) : pick(r, TINCTURES.metals));
  const div = pick(r, DIVISIONS);
  // A divided field takes metal and colour; its charges are then the metal (or a second metal).
  const second = div ? (TINCTURES.metals.includes(field) ? pick(r, TINCTURES.colours) : pick(r, TINCTURES.metals)) : "";
  let out = div ? `${cap(div)} ${field} and ${second}` : field;
  const ink = () => (div ? (TINCTURES.metals.includes(second) ? pick(r, TINCTURES.metals.filter((m) => m !== second).concat(["Argent"])) : second) : onTop(field));
  const ordinary = r() < 0.4 && !div;
  if (ordinary) out += `, ${pick(r, ORDINARIES)} ${ink()}`;
  out += `${ordinary && r() < 0.5 ? " between" : ","} ${pick(r, CHARGES)} ${ink()}`;
  return out;
}

// ---------- mottos and templates ----------

/**
 * A motto: the culture's own (a third of the time), the shared grammar of mottos (half), or a saying in the
 * people's own tongue with its meaning ("Dur grom akh — Stone remembers").
 */
export function motto(langId: string, seed0: number): string {
  const lang = languageById(langId);
  const seed = nameSeed(seed0, lang.id, "motto");
  const r = rng(seed ^ 0x3077);
  const roll = r();
  if (roll < 0.33) return cap(fill(pick(r, lang.mottos), lang, seed));
  const shared = cap(fill(pick(r, MOTTO), lang, seed, false, true));
  if (roll < 0.82) return shared;
  const n = shared.split(/\s+/).length;
  const words: string[] = [];
  for (let i = 0; i < Math.min(5, Math.max(2, Math.round(n * 0.75))); i++) {
    let w = "";
    for (let t = 0; t < 16 && !w; t++) {
      const x = word(lang, r, 1 + (r() < 0.4 ? 1 : 0));
      if (x.length >= 3 && x.length <= 8 && !AVOID_DEFAULT.test(x) && !BAD.test(x) && soundsNative(lang, x, 0.3)) w = x;
    }
    words.push(w || pick(r, lang.place.roots).toLowerCase());
  }
  return `${cap(words.join(" "))} — ${shared}`;
}

/**
 * Fill a template: {Root} a root of the language, {Name}/{Male}/{Female} a given name, {Place} a settlement,
 * {Saint} a saint, {God} a god, {GeoWord} a land word; {Adj}, {Beast}, {Tree}… from vocab.ts; any other slot
 * from the language's own words (its mottos).
 */
export function fill(template: string, lang: Language, seed0: number, geo = false, shared = false): string {
  const seed = nameSeed(seed0, lang.id);
  const r = rng(seed ^ 0xf111);
  const used = new Set<string>();
  let n = 0;
  return template.replace(/\{(\w+)\}/g, (_m, slot: string, at: number) => {
    const s = seed + ++n * 977;
    let w: string;
    switch (slot) {
      case "Root": w = root(lang, r, geo); break;
      case "root": w = root(lang, r, geo).toLowerCase(); break;
      case "Name": w = givenName(lang.id, r() < 0.65 ? "male" : "female", s); break;
      case "Male": w = givenName(lang.id, "male", s); break;
      case "Female": w = givenName(lang.id, "female", s); break;
      case "Place": w = settlementName(lang.id, s, false); break;
      case "Saint": w = saintName(lang.id, s); break;
      case "God": w = deity(lang.id, s).name; break;
      case "GeoWord": w = pick(r, ["North", "South", "Marches", "Pass", "Wall", "Ford", "Deep", "Coast", "Border", "Gate", "Mountains", "Wilds"]); break;
      default: {
        // The language's own words for its mottos; shared words (capitalised) for everything else.
        const own = shared && r() < 0.6 ? undefined : lang.words[slot];
        const list = own ?? MOTTO_WORDS[slot] ?? VOCAB[slot] ?? lang.words[slot.toLowerCase()] ?? VOCAB[cap(slot)] ?? ["honour"];
        w = pick(r, list);
        for (let t = 0; t < 4 && used.has(w) && list.length > 1; t++) w = pick(r, list);
        if (slot[0] === slot[0]!.toLowerCase() && VOCAB[cap(slot)] && !lang.words[slot]) w = w.toLowerCase();
        // Inside a shared motto, words after the first read in lower case ("Like the hound, we endure").
        if (shared && at > 0) w = w.toLowerCase();
      }
    }
    used.add(w);
    return w;
  });
}

/** Names without repeats: keeps drawing until a fresh one comes. */
export function uniqueNames(make: (seed: number) => string, seed: number, count: number, taken = new Set<string>()): string[] {
  const out: string[] = [];
  for (let t = 0; out.length < count && t < count * 20; t++) {
    const n = make(nameSeed(seed, t));
    if (taken.has(n)) continue;
    taken.add(n);
    out.push(n);
  }
  return out;
}
