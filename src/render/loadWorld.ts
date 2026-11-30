// Fetches the imported world asset (public/world/<id>/) in the browser.
import { buildWorld, decodeTiles, type World, type WorldJson, type WorldTiles } from "../sim/world/world";

export async function loadWorld(base: string): Promise<{ world: World; tiles: WorldTiles }> {
  const [json, gz] = await Promise.all([
    fetch(`${base}/world.json`).then((r) => r.json() as Promise<WorldJson>),
    fetchTiles(base),
  ]);
  const world = buildWorld(json);
  // Some servers transparently decode gzip; only decompress if still packed.
  const rawSize = json.width * json.height * 4;
  const raw = gz.size === rawSize
    ? await gz.arrayBuffer()
    : await new Response(gz.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  return { world, tiles: decodeTiles(world, raw) };
}

/** The packed tiles; hosts that serve no raw binaries (the claude.ai build) get them as base64 text. */
async function fetchTiles(base: string): Promise<Blob> {
  const bin = await fetch(`${base}/tiles.gzbin`).catch(() => null);
  if (bin?.ok) return bin.blob();
  const text = await (await fetch(`${base}/tiles.gz.b64.txt`)).text();
  const bytes = Uint8Array.from(atob(text.trim()), (c) => c.charCodeAt(0));
  return new Blob([bytes]);
}
