// Fetches the imported world asset (public/world/<id>/) in the browser.
import { buildWorld, decodeTiles, type World, type WorldJson, type WorldTiles } from "../sim/world/world";

export async function loadWorld(base: string): Promise<{ world: World; tiles: WorldTiles }> {
  const [json, gz] = await Promise.all([
    fetch(`${base}/world.json`).then((r) => r.json() as Promise<WorldJson>),
    fetch(`${base}/tiles.gzbin`).then((r) => r.blob()),
  ]);
  const world = buildWorld(json);
  // Some servers transparently decode gzip; only decompress if still packed.
  const rawSize = json.width * json.height * 4;
  const raw = gz.size === rawSize
    ? await gz.arrayBuffer()
    : await new Response(gz.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  return { world, tiles: decodeTiles(world, raw) };
}
