import { test } from "vitest";
import { step } from "../../src/sim/game/step";
import { saveGame } from "../../src/sim/game/save";
import { atWar } from "../../src/sim/game/diplomacy";
import { started } from "../../tests/sim/helpers";
test("growth", () => {
  const s = started(13);
  let besiegedByFriends = 0, besiegedChecks = 0;
  for (let y = 1; y <= 10; y++) {
    for (let d = 0; d < 360; d++) {
      step(s);
      if (d % 15 === 0) for (const a of s.armies) { const o = s.countyOwner[a.county]!; if (o && a.owner !== o && s.counties[a.county]!.holdings.some((h) => h.daysLeft <= 0)) { besiegedChecks++; if (!atWar(s, a.owner, o)) besiegedByFriends++; } }
    }
    if (y % 2 === 0) {
      const json = JSON.stringify(saveGame(s, "t"));
      console.log(`Y${y}: save ${(json.length / 1e6).toFixed(1)} MB, events ${s.events.length}, reports ${s.reports.length}, truces ${s.truces.length}, pacts ${s.pacts.length}, claims ${s.claims.length}, roads ${Object.keys(s.roads).length}, aiNoWay ${Object.keys(s.aiNoWay ?? {}).length}, veins ${Object.keys(s.veins ?? {}).length}, regiments ${s.regiments.length}, characters ${s.characters.length} (alive ${s.characters.filter((c) => c.alive).length}), battles ${s.battles.length}, owned ${s.countyOwner.filter((x) => x).length}`);
    }
  }
  console.log(`towns counted besieged by a non-enemy army: ${besiegedByFriends} of ${besiegedChecks} checks`);
}, 1800000);
