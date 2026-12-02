import { test } from "vitest";
import { step } from "../../src/sim/game/step";
import { started } from "./helpers";
import { foreignInReach } from "../../src/sim/game/ownership";
import { blocOf, topLiege } from "../../src/sim/game/territory";
import { declareBlocker, realmStrength, opinion, WAR_REACH } from "../../src/sim/game/diplomacy";
import { availableLevies } from "../../src/sim/game/armies";
test("probe4", () => {
  const s = started(5);
  for (let d = 0; d < 360 * 2; d++) step(s); console.log("owned", s.countyOwner.filter(x=>x).length, "of", s.geo.count);
  for (const r of s.realms) {
    if (!r?.alive || r.kind !== "kingdom" || r.liege) continue;
    const nb = new Map<number, number>();
    for (const [c, d] of foreignInReach(s, blocOf(s, r.id), 40)) { const t = topLiege(s, s.countyOwner[c]!); if (t !== r.id && (nb.get(t) ?? 99) > d) nb.set(t, d); }
    const mine = realmStrength(s, r.id) + availableLevies(s, r.id);
    console.log(`${r.name} id${r.id} str=${Math.round(mine)} gold=${Math.round(r.gold)} cells=${r.counties} nb=${nb.size} think=${r.nextThinkTick}`);
    for (const [id, d] of nb) {
      const t = s.realms[id]!;
      console.log(`   -> ${t.name} ${t.kind} d${d} str=${Math.round(realmStrength(s, id) + availableLevies(s, id))} op=${Math.round(opinion(s, r.id, id))} blk=${declareBlocker(s, r.id, id) ?? "-"}`);
    }
  }
}, 900000);
