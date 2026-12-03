// Sim speed benchmark on the 534 scenario (not part of the test suite):
//   npx vitest run -c vitest.local.config.ts tests/sim/perf534.local.test.ts --silent=false
import { readFileSync } from "fs";
import { it } from "vitest";
import { createGame } from "../../src/sim/game/createGame";
import type { ScenarioData } from "../../src/sim/game/scenario";
import { step } from "../../src/sim/game/step";
import { loadTestWorld } from "../worldFixture";
import { towns534 } from "./towns534.local";
const data = JSON.parse(readFileSync("public/world/avantrere/kingdoms-534.json", "utf8")) as ScenarioData;
it("perf", () => {
  const { world, tiles } = loadTestWorld();
  const towns = towns534(world, tiles, data);
  process.stderr.write(`\nTOWNS ${towns.length} designs, ${towns.reduce((a, t) => a + t.cells.length - 1, 0)} outer cells`);
  const s = createGame(world, { seed: 534, tiles, scenario: data, towns });
  const k = s.realms.find((r) => r && r.name === "Vellmar")!;
  s.commands.push({ kind: "spawn", county: k.capital, realm: k.id } as never);
  step(s);
  if (process.env.PEACE === "1") for (const r of s.realms) if (r) r.nextThinkTick = Infinity; // A/B without AI divergence
  for (let d = 0; d < 60; d++) step(s); // warm
  const P: Record<string, number> = {};
  (globalThis as any).__prof = P;
  const t = performance.now();
  for (let d = 0; d < 240; d++) step(s);
  const ms = performance.now() - t;
  (globalThis as any).__prof = undefined;
  const top = Object.entries(P).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${k}=${(v / 240).toFixed(2)}`).join(" ");
  process.stderr.write(`\nPERF ms/day ${(ms / 240).toFixed(2)} days/s ${(240000 / ms).toFixed(1)}\nPERF ${top}\n`);
}, 900000);
