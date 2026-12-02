import { test } from "vitest";
import { step } from "../../src/sim/game/step";
import { started } from "./helpers";
test("probe3", () => {
  for (const seed of [5, 13, 41]) {
    const s = started(seed);
    const t0 = Date.now();
    for (let d = 0; d < 360 * 6; d++) step(s);
    const byKind: Record<string, number> = {};
    for (const w of s.wars) byKind[w.cb.kind] = (byKind[w.cb.kind] ?? 0) + 1;
    const starving = s.armies.filter((a) => a.supplyState === "starving").length;
    console.log(`seed ${seed}: wars declared ${s.nextWarId - 1}, active ${s.wars.length} ${JSON.stringify(byKind)}, kingdoms ${s.realms.filter((r) => r?.alive && r.kind === "kingdom").length}, minors ${s.realms.filter((r) => r?.alive && r.kind === "minor" && !r.liege).length}, vassals ${s.realms.filter((r) => r?.alive && r.liege).length}, starving ${starving}, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    console.log("  player at war:", s.wars.filter((w) => w.attackers.includes(s.playerId) || w.defenders.includes(s.playerId)).length, "events:", s.events.filter((e) => /declares war/.test(e.text)).length);
  }
}, 900000);
