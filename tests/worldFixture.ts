// Loads the real imported world from public/world/avantrere for tests (node).
import { readFileSync } from "fs";
import { gunzipSync } from "zlib";
import { buildWorld, decodeTiles, type World, type WorldJson, type WorldTiles } from "../src/sim/world/world";

let cached: { world: World; tiles: WorldTiles } | null = null;

export function loadTestWorld(): { world: World; tiles: WorldTiles } {
  if (cached) return cached;
  const json = JSON.parse(readFileSync("public/world/avantrere/world.json", "utf8")) as WorldJson;
  const world = buildWorld(json);
  const raw = gunzipSync(readFileSync("public/world/avantrere/tiles.gzbin"));
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  cached = { world, tiles: decodeTiles(world, buf) };
  return cached;
}
