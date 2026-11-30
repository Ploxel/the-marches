// Army quality (v0.4, after CK3's army quality): one word for how much a host is worth per man,
// relative to peasant levies — what the army panel shows at a glance.
import { groupsOf } from "./armyUnits";
import { LEVY, LEVY_EFFICIENCY, type UnitStats } from "./units";
import type { Army, GameState } from "./types";

const worth = (s: UnitStats, levy: boolean) => s.damage * s.discipline * (levy ? LEVY_EFFICIENCY : 1) * s.toughness * s.discipline;
const LEVY_WORTH = worth(LEVY, true);

/** Fighting worth per man against a levy (1 = peasants, ~4–6 knights). */
export function armyQuality(state: GameState, army: Army): number {
  let sum = 0, men = 0;
  for (const g of groupsOf(state, army)) {
    const exp = g.reg?.experience ?? 0;
    sum += g.men * (worth(g.stats, g.type === "levy") / LEVY_WORTH) * (1 + exp * 0.5);
    men += g.men;
  }
  return men ? Math.sqrt(sum / men) : 0;
}

export function qualityLabel(q: number): string {
  return q < 1.2 ? "Peasant host" : q < 1.5 ? "Militia" : q < 1.9 ? "Seasoned" : q < 2.3 ? "Professional" : "Elite";
}
