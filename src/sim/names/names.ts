// Name generators (v0.5): given names, houses, places, epithets and mottos from a language's own rules
// (languages.ts). Deterministic: the same seed and key always give the same name, so a save never needs
// to store a name it can make again. Pure functions, no DOM.
import { AVOID_DEFAULT, type Gender, type Language, languageById } from "./languages";

/** A small seeded generator (mulberry32) for one name. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash a key (string or numbers) with a seed. */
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

/** Join two pieces without awkward clusters: drop a doubled letter, a vowel clash or a 3-consonant run at the seam. */
function join(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  const x = a[a.length - 1]!, y = b[0]!;
  if (x === y) return a + b.slice(1);
  if (isVowel(x) && isVowel(y)) return a + b.slice(1);
  const tail = (a.match(/[^aeiouy]+$/i)?.[0] ?? "").length;
  const head = (b.match(/^[^aeiouy]+/i)?.[0] ?? "").length;
  if (tail + head >= 3) return a.slice(0, a.length - (tail - 1)) + b;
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

/** Doubled vowels a language allows (those in its vowel list, like halfling "ee"). */
const doubles = (lang: Language) => new Set(lang.vowels.filter((v) => v.length === 2 && v[0] === v[1]));
function ok(lang: Language, w: string, min = 4, max = lang.syllables[1] >= 3 ? 10 : 9): boolean {
  if (w.length < min || w.length > max || AVOID_DEFAULT.test(w) || lang.avoid?.test(w) || BAD.test(w) || WORDS.has(w.toLowerCase())) return false;
  const allowed = doubles(lang);
  for (const m of w.toLowerCase().matchAll(/([aeiouy])\1/g)) if (!allowed.has(m[0])) return false;
  return true;
}
/** Plain English words that read wrong as names. */
const WORDS = new Set(["third", "can", "too", "moo", "pat", "het", "wan", "hon", "kok", "kik", "bone", "door", "dead", "head", "here", "there", "were", "hate", "hide", "mild", "meal", "real", "seal", "deal", "lord", "word", "ward", "wild", "gold", "cold", "bold", "told", "sold", "rare", "care", "dare", "mare", "more", "sore", "tore", "wore", "rain", "pain", "main", "sale", "tale", "male", "pale", "fail", "mail", "nail", "tail", "sail", "dome", "home", "come", "some", "none", "gone", "done", "lone", "tone", "fine", "line", "mine", "nine", "pine", "wine", "dine", "tide", "side", "ride", "wide", "bride", "pride", "wolf", "bear", "lion", "rose", "nose", "pose", "hose", "dose", "mole", "pole", "role", "sole", "hole", "dole"]);
/** A few real words no generated name should spell. */
const BAD = /fuck|shit|cunt|nig|fag|rape|piss|cock|dick|anal|anus|tit[s]?$|^ass|slut|whore|nazi|hitler/i;

/** A given name. */
export function givenName(langId: string, gender: Gender, seed: number): string {
  const lang = languageById(langId);
  for (let t = 0; t < 40; t++) {
    const r = rng(seed + t * 7919);
    const [lo, hi] = lang.syllables;
    const syl = lo + Math.floor(r() * (hi - lo + 1)) - 1; // the ending is the last syllable
    const w = join(word(lang, r, Math.max(1, syl)), pick(r, lang.endings[gender]));
    if (ok(lang, w)) return cap(w);
  }
  return cap(pick(rng(seed), lang.endings[gender]) + "a");
}

/** A place name, with what it means. */
export function placeName(langId: string, seed: number): { name: string; meaning: string } {
  const lang = languageById(langId);
  for (let t = 0; t < 40; t++) {
    const r = rng(seed + t * 104729);
    const root = r() < 0.55 ? pick(r, lang.placeRoots) : cap(word(lang, r, 1));
    const [suf, meaning] = pick(r, lang.placeSuffixes);
    if (root.toLowerCase().endsWith(suf) || suf.startsWith(root.toLowerCase())) continue; // no "Skarskar"
    const name = cap(join(root.toLowerCase(), suf));
    if (ok(lang, name, 4, 13)) return { name, meaning };
  }
  const [suf, meaning] = lang.placeSuffixes[0]!;
  return { name: cap(lang.placeRoots[0]!.toLowerCase() + suf), meaning };
}

/** A house, clan or dynasty name. */
export function houseName(langId: string, seed: number): string {
  const lang = languageById(langId);
  const r = rng(seed);
  switch (lang.house.style) {
    case "compound":
      return `${pick(r, lang.house.first!)}${pick(r, lang.house.second!)}`;
    case "clan":
      return `Clan ${givenName(langId, "male", seed ^ 0x55)}`;
    case "house":
      return `House ${givenName(langId, r() < 0.5 ? "male" : "female", seed ^ 0xaa)}`;
    default:
      return `of ${placeName(langId, seed).name}`;
  }
}

/** A full name as people say it: "Edric of Ashford", "Bjornulf Greymane", "Grak of the Broken Tusk". */
export function fullName(langId: string, gender: Gender, seed: number): string {
  const lang = languageById(langId);
  const given = givenName(langId, gender, seed);
  const house = houseName(langId, nameSeed(seed, "house"));
  if (lang.house.style === "of") return `${given} ${house}`;
  if (lang.race === "orc") return `${given} of the ${house.replace(/([a-z])([A-Z])/, "$1 $2")}`;
  if (lang.house.style === "compound") return `${given} ${house}`;
  return `${given} of ${house}`;
}

export function epithet(langId: string, seed: number): string {
  return pick(rng(seed), languageById(langId).epithets);
}

/** A motto from the language's templates and words. */
export function motto(langId: string, seed: number): string {
  const lang = languageById(langId);
  const r = rng(seed);
  const used = new Set<string>();
  const text = pick(r, lang.mottos).replace(/\{(\w+)\}/g, (_m, slot: string) => {
    const list = lang.words[slot] ?? lang.words[slot.toLowerCase()] ?? ["honour"];
    let w = pick(r, list);
    for (let t = 0; t < 4 && used.has(w) && list.length > 1; t++) w = pick(r, list);
    used.add(w);
    return w;
  });
  return cap(text);
}

/** Names without repeats: keeps drawing until a fresh one comes (or gives a numbered one). */
export function uniqueNames(make: (seed: number) => string, seed: number, count: number, taken = new Set<string>()): string[] {
  const out: string[] = [];
  for (let i = 0, t = 0; out.length < count && t < count * 20; t++) {
    const n = make(nameSeed(seed, t));
    if (taken.has(n)) continue;
    taken.add(n);
    out.push(n);
    i++;
  }
  return out;
}
