// Builds tile towns off the main thread for the strategy map (a 30k town takes about two seconds).
// In: the town's plan and inputs, and its water as a bitmap of subcells. Out: the town shrunk to an image,
// where it sits, and its lit windows.
import { allTileBuildings, buildingLights, tileTown } from "./townTiles";
import { townImage } from "./tilePaint";
import type { TownJob, TownJobResult } from "./townImageJobs";

self.onmessage = (e: MessageEvent<TownJob>) => {
  const j = e.data;
  const { x0, y0, w, h, sub, bits } = j.water;
  const isLand = (x: number, y: number) => {
    const sx = Math.floor(x * sub) - x0, sy = Math.floor(y * sub) - y0;
    return sx < 0 || sy < 0 || sx >= w || sy >= h || !bits[sy * w + sx];
  };
  try {
    const t = tileTown({ ...j.input, isLand });
    const im = townImage(t, j.maxPx, 1, j.land);
    if (!im) {
      (self as unknown as Worker).postMessage({ id: j.id, ok: false } satisfies TownJobResult);
      return;
    }
    // Lit windows (metres), at most a few thousand: one per lit building far out, all of them up close.
    const pts: number[] = [];
    if (t.complete) for (const b of allTileBuildings(t)) {
      const l = buildingLights(b, 0);
      if (l.length) pts.push(l[0]!, l[1]!);
    }
    const lights = new Float32Array(pts);
    const res: TownJobResult = { id: j.id, ok: true, k: t.k, cx: t.cx, cy: t.cy, image: im, lights };
    (self as unknown as Worker).postMessage(res, [im.data.buffer, lights.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id: j.id, ok: false, error: String(err) } satisfies TownJobResult);
  }
};
