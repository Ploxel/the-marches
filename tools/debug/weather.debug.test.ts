import { test } from "vitest";
import { step } from "../../src/sim/game/step";
import { countyDrought, DROUGHT_WARN } from "../../src/sim/game/climate";
import { started } from "../../tests/sim/helpers";
test("weather events over years", () => {
  const s = started(13);
  let blockedDays = 0, armyDays = 0, starving = 0, famineTowns = 0;
  for (let y = 1; y <= 6; y++) {
    let dry = 0, owned = 0;
    for (let d = 0; d < 360; d++) {
      step(s);
      for (const a of s.armies) { armyDays++; if (a.blocked) blockedDays++; if (a.supplyState === "starving") starving++; }
      if (d === 200) for (let c = 0; c < s.geo.count; c++) if (s.countyOwner[c]) { owned++; if (countyDrought(s, c) >= DROUGHT_WARN) dry++; }
      if (d % 30 === 0) famineTowns += s.counties.filter((k) => (k.hunger ?? 0) > 0.05 && k.foodAcc).length;
    }
    console.log(`Y${y}: owned cells in drought (high summer) ${dry}/${owned} (${(dry / Math.max(1, owned) * 100).toFixed(0)} %), famine town-months so far ${famineTowns}, army-days blocked ${blockedDays}/${armyDays} (${(blockedDays / Math.max(1, armyDays) * 100).toFixed(1)} %), starving army-days ${starving}`);
  }
});
