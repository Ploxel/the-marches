// World population audit on the 534 scenario (hand-run):
//   npx vitest run -c vitest.local.config.ts tests/sim/pop534.local.test.ts --silent=false
import { readFileSync } from "fs";
import { it } from "vitest";
import { createGame } from "../../src/sim/game/createGame";
import type { ScenarioData } from "../../src/sim/game/scenario";
import { step } from "../../src/sim/game/step";
import { countyPopCap } from "../../src/sim/game/counties";
import { loadTestWorld } from "../worldFixture";
import { townPeople, urbanSeat } from "../../src/sim/game/sprawl";
import { towns534 } from "./towns534.local";
const data = JSON.parse(readFileSync("public/world/avantrere/kingdoms-534.json", "utf8")) as ScenarioData;
for (const mode of [process.env.PEACE === "1" ? "peace" : "full"]) it("pop audit " + mode, () => {
  const { world, tiles } = loadTestWorld();
  const towns = towns534(world, tiles, data);
  process.stderr.write(`\nTOWNS ${towns.length} designs, ${towns.reduce((a, t) => a + t.cells.length - 1, 0)} outer cells`);
  const s = createGame(world, { seed: 534, tiles, scenario: data, towns });
  const k = s.realms.find((r) => r && r.name === "Vellmar")!;
  s.commands.push({ kind: "spawn", county: k.capital, realm: k.id } as never);
  step(s);
  if (mode === "peace") for (const r of s.realms) if (r) r.nextThinkTick = Infinity;
  s.eventsOff = mode !== "full";
  const line = (m: number) => {
    let pop = 0, cap = 0, over = 0, starving = 0;
    for (const c of s.counties) { pop += c.population; if ((c.hunger ?? 0) > 0.01) starving += c.population; const k = countyPopCap(s, c); cap += k; if (c.population > k) over += c.population - k; }
    const inArmies = s.armies.reduce((a, x) => a + x.levies, 0);
    const regs = s.regiments.reduce((a, r) => a + r.size, 0);
    const wars = s.wars.length + ' [' + s.wars.map((w) => `${w.cb.kind}:${Math.round((s.tick - w.startTick) / 30)}m:${s.realms[w.attacker]!.kind[0]}${s.realms[w.defender]!.kind[0]}`).join(' ') + ']';
    process.stderr.write(`\nPOP ${mode} m${m} pop ${(pop / 1e6).toFixed(3)}M cap ${(cap / 1e6).toFixed(3)}M over ${(over / 1e3).toFixed(0)}K levies ${(inArmies / 1e3).toFixed(0)}K regs ${(regs / 1e3).toFixed(0)}K hungry ${(starving / 1e3).toFixed(0)}K wars ${wars} month ${s.tick}`);
  };
  const top = (m: number) => {
    const list: { name: string; pop: number; cells: number }[] = [];
    for (const c of s.counties) {
      if (!c.holdings.length || urbanSeat(s, c.id) >= 0) continue;
      const cells = 1 + (s.sprawl?.find((x) => x.seat === c.id)?.cells.length ?? 0);
      list.push({ name: c.holdings[0]!.name, pop: townPeople(s, c.id).population, cells });
    }
    list.sort((a, b) => b.pop - a.pop);
    process.stderr.write(`\nTOP m${m} ` + list.slice(0, 10).map((t) => `${t.name}${t.cells > 1 ? `[${t.cells}]` : ""} ${(t.pop / 1e3).toFixed(1)}K`).join(", "));
  };
  for (let m = 0; m <= 24; m += 6) {
    line(m);
    if (m === 0 || m === 24) top(m);
    for (let d = 0; d < 180; d++) step(s);
  }
}, 900000);
