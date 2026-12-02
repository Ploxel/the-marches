import { test } from "vitest";
import { step } from "../../src/sim/game/step";
import { started } from "../../tests/sim/helpers";
test("econ", () => {
  const s = started(13);
  for (let y = 1; y <= 6; y++) {
    for (let d = 0; d < 360; d++) step(s);
    const ks = s.realms.filter((r) => r?.alive && r.kind === "kingdom" && r.id !== s.playerId);
    const imp = s.counties.filter((k) => k.improvement && k.improvement.daysLeft <= 0).length;
    console.log(`Y${y}: improvements ${imp}, wars ${s.nextWarId - 1}, kingdom gold avg ${Math.round(ks.reduce((t, r) => t + r!.gold, 0) / ks.length)}, income avg ${Math.round(ks.reduce((t, r) => t + r!.income, 0) / ks.length)}, regiments ${s.regiments.length}, owned ${s.countyOwner.filter((x) => x).length}`);
  }
});
