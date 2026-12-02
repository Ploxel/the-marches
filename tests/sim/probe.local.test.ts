import { test } from "vitest";
import { step } from "../../src/sim/game/step";
import { upkeepParts, incomeParts } from "../../src/sim/game/economy";
import { started } from "./helpers";
test("probe", () => {
  const s = started(5);
  for (let y = 1; y <= 6; y++) {
    for (let d = 0; d < 360; d++) step(s);
    const alive = s.realms.filter((r) => r?.alive && r.kind !== "minor" && r.id);
    const wars = s.wars.length;
    const starving = s.armies.filter((a) => a.supplyState === "starving").length;
    const forage = s.armies.filter((a) => a.supplyState === "forage").length;
    console.log(`Y${y} wars=${wars} armies=${s.armies.length} starving=${starving} forage=${forage}`);
    for (const r of alive.slice(0, 4)) {
      console.log(`  ${r.name} gold=${Math.round(r.gold)} inc=${r.income.toFixed(1)} up=${r.upkeep.toFixed(1)} ` + upkeepParts(s, r).map((p) => `${p.label}:${p.value.toFixed(1)}`).join(", "));
    }
  }
}, 600000);
