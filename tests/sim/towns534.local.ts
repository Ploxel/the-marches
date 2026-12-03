// Town designs for the hand-run 534 probes: the baked file, plus (SPRAWL_DRAFT=1) a quick 4-cell
// sprawl for every crown capital that has none — so the audit sees sprawl before the bake exists.
import { existsSync, readFileSync } from "fs";
import { createGame } from "../../src/sim/game/createGame";
import type { ScenarioData } from "../../src/sim/game/scenario";
import { blankDesign, parseTownFile, type TownDesign } from "../../src/sim/world/townDesign";
import type { World, WorldTiles } from "../../src/sim/world/world";

export function towns534(world: World, tiles: WorldTiles, data: ScenarioData): TownDesign[] {
  const file = "public/world/avantrere/towns-534.json";
  const towns = existsSync(file) ? parseTownFile(JSON.parse(readFileSync(file, "utf8"))).towns : [];
  if (process.env.SPRAWL_DRAFT !== "1") return towns;
  const s = createGame(world, { seed: 534, tiles, scenario: data });
  const have = new Set(towns.map((t) => t.cell));
  for (const r of data.realms) {
    if (have.has(r.capital)) continue;
    const seat = s.geo.cellCounty[r.capital]!;
    const outer = s.geo.counties[seat]!.neighbors.filter((c) => s.countyOwner[c] === s.countyOwner[seat] && !s.counties[c]!.holdings.length).slice(0, 3);
    const d = blankDesign(r.capital, world.cx[r.capital]!, world.cy[r.capital]!, 1);
    d.cells = [r.capital, ...outer.map((c) => s.geo.counties[c]!.seat)];
    towns.push(d);
  }
  return towns;
}
