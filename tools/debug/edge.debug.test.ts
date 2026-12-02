import { test } from "vitest";
import { step } from "../../src/sim/game/step";
import { buyRegiment, manpowerOf } from "../../src/sim/game/actions";
import { raiseArmy } from "../../src/sim/game/armies";
import { createGame } from "../../src/sim/game/createGame";
import { loadTestWorld } from "../../tests/worldFixture";
import { started } from "../../tests/sim/helpers";
test("edge", () => {
  // 1. An army raised from an empty (not yet recruited) regiment only.
  const s = started(5, true);
  const p = s.realms[s.playerId]!;
  p.gold = 5000;
  for (let i = 0; i < 12; i++) buyRegiment(s, p, "spearmen" as never);
  const empty = s.regiments.filter((r) => r.owner === p.id && r.size < 1);
  console.log(`regiments bought ${s.regiments.filter((r) => r.owner === p.id).length}, empty ${empty.length}, manpower ${Math.round(manpowerOf(s, p))}`);
  if (empty.length) {
    const a = raiseArmy(s, p.id, p.capital, { levyShare: 0, regiments: [empty[0]!.id], commander: 0 });
    console.log(`raised from an empty regiment: ${a ? `army size ${a.size}` : "refused"}`);
    step(s);
    console.log(`after a day: army still there ${a ? s.armies.includes(a) : "-"}, regiment army ref ${empty[0]!.army}, regiment kept ${s.regiments.includes(empty[0]!)}`);
  }
  // 2. Dead realms' leftovers after years.
  const t = started(41);
  for (let d = 0; d < 360 * 6; d++) step(t);
  const dead = new Set(t.realms.filter((r) => r && !r.alive).map((r) => r!.id));
  console.log(`dead realms ${dead.size}; their living characters ${t.characters.filter((c) => c.alive && dead.has((c as any).realm ?? (c as any).owner)).length}; fleets ${(t.fleets ?? []).filter((f) => dead.has(f.owner)).length}; regiments ${t.regiments.filter((r) => dead.has(r.owner)).length}; pacts ${t.pacts.filter((x) => dead.has(x.a) || dead.has(x.b)).length}; market influence ${(t.markets ?? []).reduce((n, m) => n + Object.keys(m.influence ?? {}).filter((k) => dead.has(+k)).length, 0)}`);
  // 3. More kingdoms than names.
  const { world, tiles } = loadTestWorld();
  try { const g = createGame(world, { seed: 3, tiles, kingdoms: 20, minors: 300 } as never); console.log(`kingdoms:20 → ${g.realms.filter((r) => r?.kind === "kingdom").length} kingdoms, minors:300 → ${g.realms.filter((r) => r?.kind === "minor" && r.id).length} minors`); } catch (e) { console.log("createGame 20/300 threw: " + (e as Error).message); }
  try { const g = createGame(world, { seed: 3, tiles, kingdoms: 0, minors: 0 } as never); console.log(`kingdoms:0 minors:0 → realms ${g.realms.length - 1}`); } catch (e) { console.log("createGame 0/0 threw: " + (e as Error).message); }
}, 900000);
