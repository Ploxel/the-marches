import { test } from "vitest";
import { step } from "../../src/sim/game/step";
import { started } from "../../tests/sim/helpers";
test("profile", () => {
  const s = started(5);
  const P: Record<string, number> = {};
  (globalThis as { __prof?: Record<string, number> }).__prof = P;
  const t0 = Date.now();
  for (let d = 0; d < 360 * 6; d++) step(s);
  console.log(JSON.stringify(Object.fromEntries(Object.entries((globalThis as any).__prof2 ?? {}).map(([k, v]: any) => [k, Math.round(v)])))); console.log(`6 years: ${((Date.now() - t0) / 1000).toFixed(1)} s ` + JSON.stringify(Object.fromEntries(Object.entries(P).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, Math.round(v)]))));
});
