// Sim speed benchmark on the 534 scenario (not part of the test suite):
//   npx vitest run -c vitest.local.config.ts tests/sim/perf534.local.test.ts --silent=false
import { readFileSync } from "fs";
import { it } from "vitest";
import { createGame } from "../../src/sim/game/createGame";
import type { ScenarioData } from "../../src/sim/game/scenario";
import { step } from "../../src/sim/game/step";
import { loadTestWorld } from "../worldFixture";
const data = JSON.parse(readFileSync("public/world/avantrere/kingdoms-534.json", "utf8")) as ScenarioData;
it("perf", () => {
  const { world, tiles } = loadTestWorld();
  const s = createGame(world, { seed: 534, tiles, scenario: data });
  const k = s.realms.find((r) => r && r.name === "Vellmar")!;
  s.commands.push({ kind: "spawn", county: k.capital, realm: k.id } as never);
  step(s);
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
