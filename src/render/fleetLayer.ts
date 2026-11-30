// Fleets on the map (v0.4). A fleet in port rides at its harbour — the water tile nearest the county
// seat — and sails in a straight line to the next port's harbour (sea routes are straight). The token
// is a hull in the owner's colour with its ship count; a small banner shows when it carries an army.
import { Container, Graphics, Text, TextStyle } from "pixi.js";
import type { Fleet, GameState } from "../sim/game/types";
import type { WorldTiles } from "../sim/world/world";
import { carriedMen, fleetSpeed, shipCount } from "../sim/game/navy";
import { formatCount } from "./labels";

const INK = 0x1b150e;
const SAIL = 0xf2ead6;
const W = 30, H = 18;
const style = new TextStyle({ fontFamily: "Segoe UI, sans-serif", fontSize: 11, fontWeight: "700", fill: 0xffffff, stroke: { color: INK, width: 3 } });

interface Token {
  root: Container;
  body: Graphics;
  ring: Graphics;
  label: Text;
}

export class FleetLayer {
  readonly container = new Container();
  readonly paths = new Graphics();
  selected = 0;
  /** Fraction of the current game day elapsed (smooth sailing between daily steps). */
  dayFrac = 0;
  private tokens = new Map<number, Token>();
  private harbours = new Map<number, { x: number; y: number }>();

  constructor(private state: GameState, private tiles: WorldTiles) {
    this.container.eventMode = "none";
    this.paths.eventMode = "none";
  }

  /** Water tile nearest the county seat (searched in growing rings), cached. */
  harbour(county: number): { x: number; y: number } {
    let h = this.harbours.get(county);
    if (h) return h;
    const { world } = this.state;
    const seat = this.state.geo.counties[county]!.seat;
    const sx = Math.floor(world.cx[seat]!), sy = Math.floor(world.cy[seat]!);
    h = { x: sx + 0.5, y: sy + 0.5 };
    search: for (let r = 1; r < 60; r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = sx + dx, y = sy + dy;
        if (x < 0 || y < 0 || x >= world.width || y >= world.height) continue;
        if (world.water[this.tiles.cell[y * world.width + x]!] && !world.lake[this.tiles.cell[y * world.width + x]!]) {
          h = { x: x + 0.5, y: y + 0.5 };
          break search;
        }
      }
    }
    this.harbours.set(county, h);
    return h;
  }

  position(f: Fleet): { x: number; y: number } {
    const a = this.harbour(f.county);
    if (!f.path.length) return a;
    const b = this.harbour(f.path[0]!);
    const link = (this.state.links[f.county] ?? []).find((l) => l.sea && l.to === f.path[0]);
    const t = Math.min(0.999, f.progress + this.dayFrac * (fleetSpeed(f) / Math.max(1, link?.km ?? 100)));
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  pick(tileX: number, tileY: number, pxPerTile: number): number {
    let best = 0, bestD = (W * 0.7) / pxPerTile;
    for (const f of this.state.fleets ?? []) {
      const p = this.position(f);
      const d = Math.hypot(p.x - tileX, p.y - tileY);
      if (d < bestD) {
        bestD = d;
        best = f.id;
      }
    }
    return best;
  }

  private token(f: Fleet): Token {
    let t = this.tokens.get(f.id);
    if (t) return t;
    const root = new Container();
    const body = new Graphics();
    const color = this.state.realms[f.owner]?.color ?? 0x888888;
    // Hull, mast and sail.
    body.moveTo(-W / 2, 0).lineTo(W / 2, 0).lineTo(W / 2 - 5, H / 2).lineTo(-W / 2 + 5, H / 2).closePath().fill(color).stroke({ width: 2, color: INK });
    body.moveTo(0, 0).lineTo(0, -H).stroke({ width: 2, color: INK });
    body.moveTo(1, -H + 1).lineTo(11, -5).lineTo(1, -4).closePath().fill(SAIL).stroke({ width: 1.2, color: INK });
    const ring = new Graphics();
    const label = new Text({ text: "", style, resolution: 2 });
    label.anchor.set(0.5, 0);
    label.position.set(0, H / 2 + 1);
    root.addChild(ring, body, label);
    this.container.addChild(root);
    t = { root, body, ring, label };
    this.tokens.set(f.id, t);
    return t;
  }

  update(pxPerTile: number): void {
    const inv = 1 / pxPerTile;
    const live = new Set<number>();
    const g = this.paths;
    g.clear();
    for (const f of this.state.fleets ?? []) {
      live.add(f.id);
      const t = this.token(f);
      const p = this.position(f);
      t.root.position.set(p.x, p.y);
      t.root.scale.set(inv);
      const men = carriedMen(this.state, f);
      const text = `${shipCount(f)}${men ? ` · ${formatCount(men)}` : ""}`;
      if (t.label.text !== text) t.label.text = text;
      t.ring.clear();
      if (f.id === this.selected) t.ring.circle(0, 0, W * 0.75).stroke({ width: 2.5, color: 0xf5c84c });
      if (f.fighting) t.ring.circle(0, 0, W * 0.65).stroke({ width: 2.5, color: 0xe0453a });
      if (men) t.ring.rect(-W / 2 - 2, -H - 4, 8, 6).fill(this.state.realms[f.owner]?.color ?? 0x888888).stroke({ width: 1, color: INK });
      // Course of the selected fleet: dashed blue legs from port to port.
      if (f.id === this.selected && f.path.length) {
        let a = p;
        for (const c of f.path) {
          const b = this.harbour(c);
          const len = Math.hypot(b.x - a.x, b.y - a.y);
          const n = Math.max(1, Math.floor((len * pxPerTile) / 10));
          for (let k = 0; k < n; k += 2) {
            const t0 = k / n, t1 = Math.min(1, (k + 1) / n);
            g.moveTo(a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0).lineTo(a.x + (b.x - a.x) * t1, a.y + (b.y - a.y) * t1);
          }
          a = b;
        }
        g.stroke({ width: 2.2 * inv, color: 0x7fb8ff, alpha: 0.95 });
      }
    }
    for (const [id, t] of this.tokens) {
      if (live.has(id)) continue;
      t.root.destroy({ children: true });
      this.tokens.delete(id);
    }
  }
}
