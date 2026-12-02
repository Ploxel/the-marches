import { test } from "vitest";
import { findPath, linkDays } from "../../src/sim/game/armies";
import { started } from "../../tests/sim/helpers";
test("path", () => {
  const s = started(5, true);
  const owned: number[] = []; for (let c = 0; c < s.geo.count; c++) if (s.countyOwner[c]) owned.push(c);
  const pairs = Array.from({ length: 60 }, (_, i) => [owned[(i * 97) % owned.length]!, owned[(i * 389 + 11) % owned.length]!] as const);
  for (const g of [1, 3]) {
    let t = performance.now(), found = 0, len = 0;
    for (const [a, b] of pairs) { const p = findPath(s, a, b, s.countyOwner[a]!, g); if (p) { found++; len += p.length; } }
    console.log(`greed ${g}: ${((performance.now() - t) / pairs.length).toFixed(1)} ms/path, found ${found}, avg len ${(len / Math.max(1, found)).toFixed(0)}`);
  }
  let t = performance.now(); let n = 0;
  for (let c = 0; c < 20000; c++) for (const l of s.links[c % s.geo.count]!) { linkDays(s, l, c % s.geo.count); n++; }
  console.log(`linkDays: ${((performance.now() - t) * 1000 / n).toFixed(2)} µs each`);
});
