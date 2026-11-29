// Vector borders (Phase 01.36). County boundaries are extracted once per
// match from the tile→county map, chained into polylines and smoothed
// (segment midpoints + one Chaikin pass), so borders stay crisp at any zoom
// instead of showing 4 km pixel steps. Realm borders are drawn as a firm ink
// line with a soft shadow; county lines are faint and only appear when zoomed
// in. Line widths are kept constant on screen.
import { Container, Graphics } from "pixi.js";
import type { GameState } from "../sim/game/types";
import { topLiege } from "../sim/game/territory";

const INK = 0x1d1610;
const COUNTY_LINES_FROM = 1.3; // px per tile
const DUCHY_LINES_FROM = 0.75;

interface Edge {
  a: number;
  b: number;
  lines: Float32Array[];
}

function chaikin(pts: number[], closed: boolean): number[] {
  const n = pts.length / 2;
  if (n < 3) return pts;
  const out: number[] = [];
  if (!closed) out.push(pts[0]!, pts[1]!);
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const j = (i + 1) % n;
    const x0 = pts[i * 2]!, y0 = pts[i * 2 + 1]!, x1 = pts[j * 2]!, y1 = pts[j * 2 + 1]!;
    out.push(0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1, 0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1);
  }
  if (!closed) out.push(pts[pts.length - 2]!, pts[pts.length - 1]!);
  return out;
}

/** Boundary polylines between every pair of neighbouring counties (land only). */
export function extractEdges(tileCounty: Int32Array, W: number, H: number): Edge[] {
  // Unit segments between tile corners, grouped by county pair.
  const groups = new Map<number, number[]>(); // pairKey -> [x0,y0,x1,y1,...]
  const push = (a: number, b: number, x0: number, y0: number, x1: number, y1: number) => {
    if (a < 0 || b < 0) return; // coastlines are left to the fill
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const key = lo * 65536 + hi;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = []));
    g.push(x0, y0, x1, y1);
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const c = tileCounty[i]!;
      if (x < W - 1) {
        const r = tileCounty[i + 1]!;
        if (r !== c) push(c, r, x + 1, y, x + 1, y + 1);
      }
      if (y < H - 1) {
        const d = tileCounty[i + W]!;
        if (d !== c) push(c, d, x, y + 1, x + 1, y + 1);
      }
    }
  }

  const edges: Edge[] = [];
  const PW = W + 1;
  for (const [key, segs] of groups) {
    const n = segs.length / 4;
    const byPoint = new Map<number, number[]>();
    const pk = (x: number, y: number) => y * PW + x;
    for (let s = 0; s < n; s++) {
      for (const e of [0, 1]) {
        const k = pk(segs[s * 4 + e * 2]!, segs[s * 4 + e * 2 + 1]!);
        let l = byPoint.get(k);
        if (!l) byPoint.set(k, (l = []));
        l.push(s);
      }
    }
    const used = new Uint8Array(n);
    const lines: Float32Array[] = [];
    const walk = (start: number, fromPoint: number) => {
      // Collect segment midpoints along the chain.
      const mids: number[] = [];
      let s = start;
      let at = fromPoint;
      for (;;) {
        used[s] = 1;
        const x0 = segs[s * 4]!, y0 = segs[s * 4 + 1]!, x1 = segs[s * 4 + 2]!, y1 = segs[s * 4 + 3]!;
        mids.push((x0 + x1) / 2, (y0 + y1) / 2);
        const other = pk(x0, y0) === at ? pk(x1, y1) : pk(x0, y0);
        const next = (byPoint.get(other) ?? []).find((t) => !used[t]);
        if (next === undefined) {
          const closed = (byPoint.get(other) ?? []).includes(start) && mids.length > 2;
          return { mids, closed };
        }
        at = other;
        s = next;
      }
    };
    // Open chains first (start at points touched by one segment), then loops.
    for (const [p, list] of byPoint) {
      if (list.length !== 1 || used[list[0]!]) continue;
      const { mids } = walk(list[0]!, p);
      lines.push(Float32Array.from(chaikin(mids, false)));
    }
    for (let s = 0; s < n; s++) {
      if (used[s]) continue;
      const { mids, closed } = walk(s, pk(segs[s * 4]!, segs[s * 4 + 1]!));
      const pts = chaikin(mids, closed);
      if (closed) pts.push(pts[0]!, pts[1]!);
      lines.push(Float32Array.from(pts));
    }
    edges.push({ a: Math.floor(key / 65536), b: key % 65536, lines });
  }
  return edges;
}

export class BorderLayer {
  readonly container = new Container();
  private shadow = new Graphics();
  private realm = new Graphics();
  private county = new Graphics();
  private duchy = new Graphics();
  private vassal = new Graphics();
  private signature = "";

  constructor(private state: GameState, private edges: Edge[]) {
    this.container.eventMode = "none";
    this.container.addChild(this.county, this.duchy, this.vassal, this.shadow, this.realm);
  }

  /** Rebuild when ownership or the zoom bucket changes. */
  update(pxPerTile: number): void {
    const zoomKey = Math.round(Math.log2(pxPerTile) * 3);
    const o = this.state.countyOwner;
    const top = Array.from(o, (x) => (x ? topLiege(this.state, x) : 0));
    const sig = `${zoomKey}|${o.join(",")}|${top.join(",")}`;
    if (sig === this.signature) return;
    this.signature = sig;
    const inv = 1 / pxPerTile;
    const duchyOf = this.state.countyDuchy;
    const showCounties = pxPerTile >= COUNTY_LINES_FROM;
    const showDuchies = pxPerTile >= DUCHY_LINES_FROM;
    for (const g of [this.shadow, this.realm, this.county, this.duchy, this.vassal]) g.clear();
    const used = { realm: 0, county: 0, duchy: 0, vassal: 0 };
    for (const e of this.edges) {
      const oa = o[e.a]!;
      const ob = o[e.b]!;
      // D-68: realm (top liege) > vassal > duchy > county lines.
      const kind = top[e.a] !== top[e.b] ? "realm" : oa !== ob ? "vassal" : duchyOf[e.a] !== duchyOf[e.b] ? "duchy" : "county";
      if ((kind === "county" && !showCounties) || (kind === "duchy" && !showDuchies)) continue;
      const targets = kind === "realm" ? [this.shadow, this.realm] : [this[kind]];
      for (const line of e.lines) {
        if (line.length < 4) continue;
        for (const g of targets) {
          g.moveTo(line[0]!, line[1]!);
          for (let k = 2; k < line.length; k += 2) g.lineTo(line[k]!, line[k + 1]!);
        }
        used[kind]++;
      }
    }
    if (used.realm) {
      this.shadow.stroke({ width: 5 * inv, color: INK, alpha: 0.12, join: "round", cap: "round" });
      this.realm.stroke({ width: 1.8 * inv, color: INK, alpha: 0.78, join: "round", cap: "round" });
    }
    if (used.vassal) this.vassal.stroke({ width: 1.2 * inv, color: INK, alpha: 0.45, join: "round", cap: "round" });
    if (used.duchy) this.duchy.stroke({ width: 1 * inv, color: 0x6b4a22, alpha: 0.3, join: "round" });
    if (used.county) this.county.stroke({ width: 0.8 * inv, color: INK, alpha: 0.22, join: "round" });
  }
}
