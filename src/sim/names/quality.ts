// How well a word sounds in a language: a letter-trigram model trained on the language's own good
// names (its familiar names, its two-element names, its place pieces). Built words that score low —
// "Wiyrred", "Dudot", "Osysty" — are thrown back and drawn again. Cached per language.
import { ELEMENTS } from "./lang/elements";
import type { Language } from "./types";

const A = 28; // letters + start + end

interface Model { tri: Map<string, number>; bi: Map<string, number>; floor: number }
const models = new Map<string, Model>();

function train(words: string[]): Model {
  const tri = new Map<string, number>(), bi = new Map<string, number>();
  for (const w0 of words) {
    const w = `^^${w0.toLowerCase().replace(/[^a-z]/g, "")}$`;
    for (let i = 2; i < w.length; i++) {
      const ctx = w.slice(i - 2, i);
      tri.set(ctx + w[i], (tri.get(ctx + w[i]) ?? 0) + 1);
      bi.set(ctx, (bi.get(ctx) ?? 0) + 1);
    }
  }
  return { tri, bi, floor: -Infinity };
}

/** Mean log-probability per letter (higher is more native). */
function scoreWith(m: Model, word: string): number {
  const w = `^^${word.toLowerCase().replace(/[^a-z]/g, "")}$`;
  let sum = 0;
  for (let i = 2; i < w.length; i++) {
    const ctx = w.slice(i - 2, i);
    const p = ((m.tri.get(ctx + w[i]) ?? 0) + 0.05) / ((m.bi.get(ctx) ?? 0) + 0.05 * A);
    sum += Math.log(p);
  }
  return sum / (w.length - 2);
}

/** The language's sound model, trained once. Its floor is a low percentile of its own good names. */
function modelOf(lang: Language): Model {
  let m = models.get(lang.id);
  if (m) return m;
  const corpus: string[] = [];
  if (lang.classic) corpus.push(...lang.classic.male, ...lang.classic.female);
  const el = ELEMENTS[lang.id];
  if (el) {
    for (const f of el.first) {
      for (const s of el.male) corpus.push(f + s);
      for (const s of el.female) corpus.push(f + s);
    }
  }
  for (const r of lang.place.roots) for (const [s] of lang.place.suffixes.slice(0, 12)) corpus.push(r + s);
  if (!corpus.length) corpus.push(...lang.endings.male, ...lang.endings.female);
  m = train(corpus);
  const scores = corpus.map((w) => scoreWith(m!, w)).sort((a, b) => a - b);
  m.floor = scores[Math.floor(scores.length * FLOOR_PERCENTILE)] ?? -Infinity;
  models.set(lang.id, m);
  return m;
}

/** Share of the language's own good names that would fail: raising it makes the filter stricter. */
const FLOOR_PERCENTILE = 0.02;

export function nativeScore(lang: Language, word: string): number {
  return scoreWith(modelOf(lang), word);
}

/** True when a built word sounds like the language and has none of the usual faults. */
export function soundsNative(lang: Language, word: string, slack = 0): boolean {
  const low = word.toLowerCase();
  if (/(\w{2,3})\1/.test(low)) return false; // a repeated syllable: Tekdek, Tillylla
  if (!lang.vowels.some((v) => v.includes("y")) && /[^aeiou]y[^aeiou]/.test(low)) return false; // Wiyrred
  if (/^(.)\1/.test(low)) return false; // a doubled first letter
  const m = modelOf(lang);
  return scoreWith(m, word) >= m.floor - slack;
}
