import { test } from "vitest";
import { step } from "../../src/sim/game/step";
import { started } from "./helpers";
test("probe5", () => {
  const s = started(5);
  const P: Record<string, number> = {};
  (globalThis as any).__prof = P;
  const t0 = Date.now();
  for (let d = 0; d < 2190; d++) step(s);
  console.log("total", Date.now() - t0, JSON.stringify(Object.fromEntries(Object.entries(P).map(([k, v]) => [k, Math.round(v)]))));
}, 900000);
