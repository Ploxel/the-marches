import { test } from "vitest";
import { createGame, spawnBlocker, spawnPlayer } from "../../src/sim/game/createGame";
import { step } from "../../src/sim/game/step";
import { loadTestWorld } from "../../tests/worldFixture";
test("perf by world size", () => {
  const { world, tiles } = loadTestWorld();
  for (const [k, m] of [[8, 140], [16, 300], [24, 400]] as const) {
    const s = createGame(world, { seed: 5, tiles, kingdoms: k, minors: m });
    let spot = -1; for (let c = 0; c < s.geo.count && spot < 0; c += 7) if (!spawnBlocker(s, c)) spot = c;
    spawnPlayer(s, spot);
    const P: Record<string, number> = {}; (globalThis as any).__prof = P;
    const t0 = Date.now();
    for (let d = 0; d < 720; d++) step(s);
    const top = Object.entries(P).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, v]) => `${n} ${Math.round(v)}`).join(", ");
    console.log(`${k}/${m}: 2 years ${((Date.now() - t0) / 1000).toFixed(1)} s, wars ${s.nextWarId - 1}, alive ${s.realms.filter((r) => r?.alive).length}, owned ${(s.countyOwner.filter((x) => x).length / s.geo.count * 100).toFixed(0)} % — ${top}`);
  }
});
