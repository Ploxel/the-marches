import { blocPopulation } from "../sim/game/territory";
// v0.5 design pass ("show the change, not the total"): the player's treasury, food and people
// at the start of each month, for the windows' sparklines. Kept in memory for this match only.
import { dateOf } from "../sim/game/calendar";
import { foodStored } from "../sim/game/food";
import type { GameState } from "../sim/game/types";

export interface Sample { gold: number; food: number; people: number; net: number }
const MAX = 36;
let samples: Sample[] = [];
let lastMonth = -1;
let owner = -1;
let seed = -1;

export function recordHistory(state: GameState): void {
  const p = state.realms[state.playerId];
  if (!p || state.phase !== "play") return;
  if (state.playerId !== owner || state.seed !== seed) {
    samples = [];
    owner = state.playerId;
    seed = state.seed;
    lastMonth = -1;
  }
  const d = dateOf(state.tick);
  const m = d.year * 12 + d.month;
  if (m === lastMonth) return;
  if (m < lastMonth) samples = []; // a save from earlier was loaded
  lastMonth = m;
  samples.push({ gold: p.gold, food: foodStored(state, p.id), people: blocPopulation(state, p.id), net: p.income - p.upkeep });
  if (samples.length > MAX) samples.shift();
}

export const history = (): readonly Sample[] => samples;
