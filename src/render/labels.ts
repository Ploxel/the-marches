// Realm names (D-13): serif small caps, letter-spaced, laid along the
// territory's principal axis and sized to its extent, population beneath.
// Positions in tile units inside the world container, so they zoom with the
// map. Recomputed a few times a second from the owner array.
import { Container, Text, TextStyle } from "pixi.js";
import type { GameState } from "../sim/game/types";
import { topLiege } from "../sim/game/territory";

const BASE_FONT = 64;
const MIN_SCREEN_PX = 7;
const FADE_FROM_PX = 70;
const FADE_RANGE_PX = 110;
const MAX_ANGLE = 0.55;
const MINOR_LABELS_FROM = 1.4; // px per tile

const nameStyle = new TextStyle({
  fontFamily: "Marcellus SC",
  fontSize: BASE_FONT,
  letterSpacing: BASE_FONT * 0.18,
  fill: 0x2a1f14,
  stroke: { color: 0xf3e9d2, width: BASE_FONT * 0.09, alpha: 0.55 },
});
const popStyle = new TextStyle({
  fontFamily: "Marcellus SC",
  fontSize: BASE_FONT,
  fill: 0x2a1f14,
  stroke: { color: 0xf3e9d2, width: BASE_FONT * 0.1, alpha: 0.55 },
});

interface Label {
  root: Container;
  name: Text;
  pop: Text;
  sizeTiles: number;
}

export function formatCount(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e4) return `${Math.round(n / 1e3)}K`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return `${Math.round(n)}`;
}

export class RealmLabels {
  readonly container = new Container();
  private labels = new Map<number, Label>();

  constructor(private state: GameState) {
    this.container.eventMode = "none";
  }

  private labelFor(id: number): Label {
    let l = this.labels.get(id);
    if (!l) {
      const realm = this.state.realms[id]!;
      const root = new Container();
      const name = new Text({ text: realm.name.toUpperCase(), style: nameStyle, resolution: 2 });
      name.anchor.set(0.5, 0.62);
      const pop = new Text({ text: "", style: popStyle, resolution: 2 });
      pop.anchor.set(0.5, 0);
      root.addChild(name, pop);
      this.container.addChild(root);
      l = { root, name, pop, sizeTiles: 0 };
      this.labels.set(id, l);
    }
    return l;
  }

  /** Recompute geometry (call a few times per second). */
  relayout(): void {
    const { countyOwner, realms } = this.state;
    const count = realms.length;
    const n = new Float64Array(count);
    const sx = new Float64Array(count);
    const sy = new Float64Array(count);
    const sxx = new Float64Array(count);
    const syy = new Float64Array(count);
    const sxy = new Float64Array(count);
    // Area-weighted moments, summed from each county's precomputed moments.
    for (let c = 0; c < countyOwner.length; c++) {
      if (!countyOwner[c]) continue;
      const o = topLiege(this.state, countyOwner[c]!); // vassals count toward their liege's name
      const m = this.state.geo.counties[c]!.m;
      n[o] = n[o]! + m.w;
      sx[o] = sx[o]! + m.sx;
      sy[o] = sy[o]! + m.sy;
      sxx[o] = sxx[o]! + m.sxx;
      syy[o] = syy[o]! + m.syy;
      sxy[o] = sxy[o]! + m.sxy;
    }
    const placed: { id: number; x: number; y: number; angle: number; size: number; chars: number }[] = [];
    for (let id = 1; id < count; id++) {
      const realm = realms[id]!;
      const label = this.labels.get(id);
      if (!realm.alive || n[id]! < 6) {
        if (label) label.root.visible = false;
        continue;
      }
      if (!label) this.labelFor(id); // create on first sight
      const k = n[id]!;
      const mx = sx[id]! / k;
      const my = sy[id]! / k;
      const cxx = sxx[id]! / k - mx * mx;
      const cyy = syy[id]! / k - my * my;
      const cxy = sxy[id]! / k - mx * my;
      let angle = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
      const tr = (cxx + cyy) / 2;
      const det = Math.sqrt(Math.max(0, ((cxx - cyy) / 2) ** 2 + cxy * cxy));
      const major = Math.sqrt(12 * (tr + det));
      const minor = Math.sqrt(12 * Math.max(0.1, tr - det));
      if (angle > Math.PI / 2) angle -= Math.PI;
      if (angle < -Math.PI / 2) angle += Math.PI;
      angle = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, angle));
      const chars = Math.max(3, realm.name.length);
      const size = Math.min(major / (chars * 0.72), minor * 0.5, 70);
      placed.push({ id, x: mx, y: my, angle, size, chars });
    }
    this.resolveOverlaps(placed);
  }

  /**
   * Biggest names first; a name that would overlap one already placed is
   * shrunk (to 80 %, then 62 %) and hidden if it still collides.
   */
  private resolveOverlaps(items: { id: number; x: number; y: number; angle: number; size: number; chars: number }[]): void {
    items.sort((a, b) => b.size - a.size);
    const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const boxOf = (it: (typeof items)[number], size: number) => {
      const w = it.chars * size * 0.95;
      const h = size * 1.55;
      const c = Math.abs(Math.cos(it.angle));
      const s = Math.abs(Math.sin(it.angle));
      const hw = (w * c + h * s) / 2;
      const hh = (w * s + h * c) / 2;
      return { x0: it.x - hw, y0: it.y - hh, x1: it.x + hw, y1: it.y + hh };
    };
    const hits = (b: { x0: number; y0: number; x1: number; y1: number }) =>
      boxes.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0);
    for (const it of items) {
      const l = this.labels.get(it.id)!;
      let size = 0;
      for (const k of [1, 0.8, 0.62]) {
        const b = boxOf(it, it.size * k);
        if (!hits(b)) {
          size = it.size * k;
          boxes.push(b);
          break;
        }
      }
      l.sizeTiles = size;
      l.root.visible = size > 0;
      if (!size) continue;
      l.root.position.set(it.x, it.y);
      l.root.rotation = it.angle;
      l.name.scale.set(size / BASE_FONT);
      l.pop.scale.set((size * 0.48) / BASE_FONT);
      l.pop.position.set(0, size * 0.12);
    }
  }

  /** Per-frame: update population text and hide labels too small to read. */
  refresh(pxPerTile: number): void {
    for (const [id, l] of this.labels) {
      if (!l.root.visible && l.sizeTiles === 0) continue;
      const realm = this.state.realms[id]!;
      const screen = l.sizeTiles * pxPerTile;
      // Fade out when zoomed in so huge names don't cover the map.
      const fade = Math.max(0, Math.min(1, 1 - (screen - FADE_FROM_PX) / FADE_RANGE_PX));
      // v0.5 (user): far out, only kingdoms are named; minor lords appear as you come closer.
      const minorHidden = realm.kind === "minor" && !realm.liege && pxPerTile < MINOR_LABELS_FROM;
      const show = realm.alive && !minorHidden && screen >= MIN_SCREEN_PX && fade > 0.02;
      l.root.alpha = 0.25 + 0.75 * fade;
      l.name.visible = show;
      l.pop.visible = show && screen * 0.48 >= 7;
      if (l.pop.visible) {
        const t = formatCount(realm.population);
        if (l.pop.text !== t) l.pop.text = t;
      }
    }
  }
}
