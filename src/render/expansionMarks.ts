// v0.5 (user 2026-12-02): small marks for your realm's growth. A green dot with a ring that
// fills shows a cell one of your towns is drawing in (passive spread), and how far along; a
// small yellow dot marks free land your towns could spread into next. Small on purpose.
import { Container, Graphics } from "pixi.js";
import { spreadCandidates } from "../sim/game/territory";
import type { GameState } from "../sim/game/types";

/** Zoom (px per tile) from which the marks show. */
export const EXPANSION_MARKS_FROM = 0.8;

export class ExpansionMarks {
  readonly container = new Container();
  private g = new Graphics();
  private key = "";

  constructor(private state: GameState) {
    this.container.eventMode = "none";
    this.container.addChild(this.g);
  }

  update(pxPerTile: number, show: boolean): void {
    const visible = show && pxPerTile >= EXPANSION_MARKS_FROM && this.state.phase === "play";
    this.container.visible = visible;
    if (!visible) return;
    const { state } = this;
    const key = `${state.tick}:${Math.round(Math.log2(pxPerTile) * 4)}:${state.claims.length}`;
    if (key === this.key) return;
    this.key = key;
    const g = this.g;
    g.clear();
    // Sized with the cells (they grow as you zoom in), never smaller than a few pixels.
    const s = 1 / pxPerTile;
    const cellR = (c: number) => Math.sqrt(state.geo.counties[c]!.area) / 2;
    // A share of the cell's size on screen, kept between a small floor and a ceiling: tiny from afar
    // (never overlapping their neighbours), a little bigger up close.
    const size = (c: number, k: number, minPx: number, maxPx: number) => Math.min(maxPx * s, Math.max(minPx * s, Math.min(cellR(c) * k, cellR(c) * 0.45)));
    const me = state.playerId;
    const seat = (c: number) => {
      const t = state.geo.counties[c]!.seat;
      return [state.world.cx[t]!, state.world.cy[t]!] as const;
    };
    const targets = new Set<number>();
    const yellow = new Set<number>();
    for (let t = 0; t < state.counties.length; t++) {
      if (state.countyOwner[t] !== me) continue;
      const k = state.counties[t]!;
      if (k.spread) {
        targets.add(k.spread.cell);
        const [x, y] = seat(k.spread.cell);
        // A ring that fills as the town draws the cell in, around a green dot.
        const R = size(k.spread.cell, 0.4, 2.5, 12);
        const w = Math.max(2 * s, R * 0.28);
        g.circle(x, y, R).stroke({ width: w, color: 0x1a1510, alpha: 0.5 });
        const end = -Math.PI / 2 + Math.PI * 2 * Math.min(1, k.spread.progress);
        g.moveTo(x, y - R).arc(x, y, R, -Math.PI / 2, end).stroke({ width: w, color: 0x8fd16a });
        g.circle(x, y, R * 0.45).fill(0x6fbf4a).stroke({ width: w * 0.4, color: 0x1a1510 });
      }
      if (k.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle")) for (const c of spreadCandidates(state, t)) yellow.add(c);
    }
    for (const c of yellow) {
      if (targets.has(c)) continue;
      const [x, y] = seat(c);
      const r = size(c, 0.18, 1.2, 6);
      g.circle(x, y, r).fill({ color: 0xe8c35a, alpha: 0.9 }).stroke({ width: r * 0.3, color: 0x1a1510, alpha: 0.7 });
    }
  }
}
