import { test } from "vitest";
import { step } from "../../src/sim/game/step";
import { started } from "./helpers";
test("probe2", () => {
  const s = started(5);
  for (let d = 0; d < 720; d++) {
    step(s);
    for (const a of s.armies) if (a.supplyState === "starving" && d % 30 === 0) {
      const r = s.realms[a.owner]!;
      console.log(`d${d} ${r.name} army ${a.id} size=${a.size} state=${a.state} at=${a.county} owner=${s.countyOwner[a.county]} rf=${Math.round(r.food ?? -1)} cap=${r.capital} capfood=${Math.round(s.counties[r.capital]?.food ?? -1)} fleet=${a.fleet}`);
    }
  }
}, 600000);
