// v0.6 Realm Life (R3/R4): one engine for decisions with options — a faction's ultimatum, an event.
// The player answers in a modal (the game waits on it until a deadline, then the fallback option is
// taken); an AI realm picks at once by the options' AI weights. Everything random goes through state.rng.
import type { GameState, Realm } from "./types";

export interface Choice {
  id: number;
  event: string;
  realm: number;
  tick: number;
  /** After this day the fallback option is taken for the player. */
  deadline: number;
  data: Record<string, number>;
}

export interface EventOption {
  label: string;
  /** What the option does, for the tooltip (HTML-free text). */
  tip?: (state: GameState, ch: Choice) => string;
  blocked?: (state: GameState, ch: Choice) => string | null;
  /** How much an AI ruler likes this option (≤ 0: never). */
  ai: (state: GameState, ch: Choice) => number;
  apply: (state: GameState, ch: Choice) => void;
}

export interface EventDef {
  id: string;
  title: (state: GameState, ch: Choice) => string;
  text: (state: GameState, ch: Choice) => string;
  /** Icon path under public/icons (without .png). */
  icon?: string;
  options: EventOption[];
  /** Option taken when the player lets the deadline pass. */
  fallback: number;
  /** A choice that no longer makes sense (its faction is gone…) is dropped. */
  stale?: (state: GameState, ch: Choice) => boolean;
  /** Random events (R4): whether it can happen to `realm` now (its data), how likely among others, how rarely. */
  when?: (state: GameState, realm: Realm) => Record<string, number> | null;
  weight?: number;
  cooldownYears?: number;
}

const DEFS = new Map<string, EventDef>();

export function defineEvent(def: EventDef): void {
  DEFS.set(def.id, def);
}

export function eventDef(id: string): EventDef | undefined {
  return DEFS.get(id);
}

/** The random events, in the order they were defined (deterministic). */
export function randomEventDefs(): EventDef[] {
  return [...DEFS.values()].filter((d) => d.when);
}

export function choicesOf(state: GameState, realm: number): Choice[] {
  return (state.choices ?? []).filter((c) => c.realm === realm);
}

function pickAi(state: GameState, def: EventDef, ch: Choice): number {
  const w = def.options.map((o) => (o.blocked?.(state, ch) ? 0 : Math.max(0, o.ai(state, ch))));
  const total = w.reduce((s, x) => s + x, 0);
  if (total <= 0) return def.fallback;
  let roll = state.rng() * total;
  for (let i = 0; i < w.length; i++) {
    roll -= w[i]!;
    if (roll < 0) return i;
  }
  return w.length - 1;
}

/** A decision for `realm`: the player gets a modal (until `days` pass), an AI ruler decides now. */
export function raiseChoice(state: GameState, event: string, realm: number, data: Record<string, number> = {}, days = 30): Choice | null {
  const def = DEFS.get(event);
  if (!def) return null;
  const ch: Choice = { id: (state.nextChoiceId = (state.nextChoiceId ?? 1) + 1), event, realm, tick: state.tick, deadline: state.tick + days, data };
  if (realm === state.playerId && state.phase === "play") {
    (state.choices ??= []).push(ch);
    return ch;
  }
  def.options[pickAi(state, def, ch)]!.apply(state, ch);
  return null;
}

/** The player's answer. */
export function answerChoice(state: GameState, id: number, option: number): boolean {
  const list = state.choices ?? [];
  const ch = list.find((c) => c.id === id);
  const def = ch && DEFS.get(ch.event);
  const opt = def?.options[option];
  if (!ch || !def || !opt || opt.blocked?.(state, ch)) return false;
  state.choices = list.filter((c) => c !== ch);
  opt.apply(state, ch);
  return true;
}

/** Daily: stale choices are dropped; past their deadline, the fallback is taken. */
export function choicesTick(state: GameState): void {
  if (!state.choices?.length) return;
  for (const ch of [...state.choices]) {
    const def = DEFS.get(ch.event);
    if (!def || def.stale?.(state, ch) || state.realms[ch.realm]?.alive === false) {
      state.choices = state.choices.filter((c) => c !== ch);
      continue;
    }
    if (state.tick < ch.deadline) continue;
    let k = def.fallback;
    if (def.options[k]?.blocked?.(state, ch)) k = def.options.findIndex((o) => !o.blocked?.(state, ch));
    state.choices = state.choices.filter((c) => c !== ch);
    if (k >= 0) def.options[k]!.apply(state, ch);
  }
}
