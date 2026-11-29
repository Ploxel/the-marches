// Realm names (D-13): serif small caps, letter-spaced, laid along the
// territory's principal axis and sized to its extent, population beneath.
// Positions in tile units inside the world container, so they zoom with the
// map. Recomputed a few times a second from the owner array.
import { Container, Text, TextStyle } from "pixi.js";
import type { GameState } from "../sim/game/types";

const BASE_FONT = 64;
const MIN_SCREEN_PX = 7;
const FADE_FROM_PX = 70;
const FADE_RANGE_PX = 110;
const MAX_ANGLE = 0.55;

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
      const o = countyOwner[c]!;
      if (!o) continue;
      const m = this.state.geo.counties[c]!.m;
      n[o] = n[o]! + m.w;
      sx[o] = sx[o]! + m.sx;
      sy[o] = sy[o]! + m.sy;
      sxx[o] = sxx[o]! + m.sxx;
      syy[o] = syy[o]! + m.syy;
      sxy[o] = sxy[o]! + m.sxy;
    }
    for (let id = 1; id < count; id++) {
      const realm = realms[id]!;
      const label = this.labels.get(id);
      if (!realm.alive || n[id]! < 6) {
        if (label) label.root.visible = false;
        continue;
      }
      const l = label ?? this.labelFor(id);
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
      l.sizeTiles = size;
      l.root.position.set(mx, my);
      l.root.rotation = angle;
      l.name.scale.set(size / BASE_FONT);
      l.pop.scale.set((size * 0.48) / BASE_FONT);
      l.pop.position.set(0, size * 0.12);
      l.root.visible = true;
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
      const show = realm.alive && screen >= MIN_SCREEN_PX && fade > 0.02;
      l.root.alpha = 0.25 + 0.75 * fade;
      l.name.visible = show;
      l.pop.visible = show && screen * 0.48 >= 7;
      if (l.pop.visible) {
        const t = formatCount(realm.troops);
        if (l.pop.text !== t) l.pop.text = t;
      }
    }
  }
}
