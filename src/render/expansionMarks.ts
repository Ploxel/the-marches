// v0.5 (user 2026-12-02): small marks for your realm's growth. A green dot with a ring that
// fills shows a cell one of your towns is drawing in (passive spread), and how far along; a
// small yellow dot marks free land your towns could spread into next. Small on purpose.
import { Container, Graphics } from "pixi.js";
import { spreadCandidates } from "../sim/game/territory";
import type { GameState } from "../sim/game/types";

/** Zoom (px per tile) from which the marks show. */
export const EXPANSION_MARKS_FROM = 1.2;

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
    const s = 1 / pxPerTile;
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
        const R = 4.2 * s;
        g.circle(x, y, R).stroke({ width: 1.6 * s, color: 0x1a1510, alpha: 0.55 });
        const end = -Math.PI / 2 + Math.PI * 2 * Math.min(1, k.spread.progress);
        g.moveTo(x, y - R).arc(x, y, R, -Math.PI / 2, end).stroke({ width: 1.6 * s, color: 0x8fd16a });
        g.circle(x, y, 2.2 * s).fill(0x6fbf4a).stroke({ width: 0.8 * s, color: 0x1a1510 });
      }
      if (k.holdings.some((h) => h.daysLeft <= 0 && h.kind !== "castle")) for (const c of spreadCandidates(state, t)) yellow.add(c);
    }
    for (const c of yellow) {
      if (targets.has(c)) continue;
      const [x, y] = seat(c);
      g.circle(x, y, 1.6 * s).fill({ color: 0xe8c35a, alpha: 0.9 }).stroke({ width: 0.6 * s, color: 0x1a1510, alpha: 0.7 });
    }
  }
}
