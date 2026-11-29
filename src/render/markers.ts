// County seat icons (castle / city / temple; capitals larger) for held
// counties, kept at a constant on-screen size, plus transient click
// feedback. Redrawn only when ownership/holdings or the zoom level change.
import { Graphics } from "pixi.js";
import type { GameState } from "../sim/game/types";

const INK = 0x2a1f14;
const PARCHMENT = 0xf3e9d2;
const ICON_PX = 4.5; // icon unit on screen (an icon is ~2 units wide)
const SHOW_ALL_AT = 1.6; // px per tile; below this only capitals are drawn

export class Markers {
  readonly settlements = new Graphics();
  readonly feedback = new Graphics();
  private signature = "";
  private pulseUntil = 0;

  constructor(private state: GameState) {
    this.settlements.eventMode = "none";
    this.feedback.eventMode = "none";
  }

  redrawSettlements(pxPerTile: number): void {
    const { state } = this;
    const zoomKey = pxPerTile >= SHOW_ALL_AT ? Math.round(Math.log2(pxPerTile) * 4) : -1;
    const sig = `${zoomKey}|${Array.from(state.countyOwner).join(",")}|${state.counties.map((c) => c.kind[0]).join("")}`;
    if (sig === this.signature) return;
    this.signature = sig;
    const g = this.settlements;
    g.clear();
    const u = ICON_PX / pxPerTile; // icon unit in tiles
    for (let c = 0; c < state.countyOwner.length; c++) {
      const owner = state.countyOwner[c]!;
      if (!owner) continue;
      const realm = state.realms[owner]!;
      const capital = realm.capital === c;
      if (zoomKey < 0 && !capital) continue;
      const seat = state.geo.counties[c]!.seat;
      const x = state.world.cx[seat]!;
      const y = state.world.cy[seat]!;
      const s = (capital ? 1.3 : 1) * u;
      const kind = state.counties[c]!.kind;
      if (kind === "castle") {
        g.rect(x - 0.9 * s, y - 0.5 * s, 1.8 * s, 1.3 * s).fill(INK);
        for (const mx of [-0.9, -0.15, 0.6]) g.rect(x + mx * s, y - 0.85 * s, 0.3 * s, 0.4 * s).fill(INK);
        g.rect(x - 0.6 * s, y - 0.25 * s, 1.2 * s, 0.8 * s).fill(realm.color);
        g.rect(x - 0.15 * s, y + 0.15 * s, 0.3 * s, 0.65 * s).fill(INK);
      } else if (kind === "city") {
        for (const ox of [-0.5, 0.45]) {
          const hx = x + ox * s;
          g.poly([hx - 0.5 * s, y, hx, y - 0.6 * s, hx + 0.5 * s, y]).fill(INK);
          g.rect(hx - 0.4 * s, y, 0.8 * s, 0.65 * s).fill(INK);
          g.rect(hx - 0.22 * s, y + 0.12 * s, 0.44 * s, 0.35 * s).fill(capital ? realm.color : PARCHMENT);
        }
      } else {
        g.poly([x - 0.3 * s, y - 0.3 * s, x, y - 1.2 * s, x + 0.3 * s, y - 0.3 * s]).fill(INK);
        g.rect(x - 0.75 * s, y - 0.3 * s, 1.5 * s, 1 * s).fill(INK);
        g.circle(x, y + 0.15 * s, 0.25 * s).fill(capital ? realm.color : PARCHMENT);
      }
    }
  }

  /** Briefly ring a county seat in accent (valid) or red (invalid). */
  pulse(county: number, ok: boolean, now: number, pxPerTile: number): void {
    const seat = this.state.geo.counties[county]?.seat;
    if (seat === undefined) return;
    this.feedback.clear();
    this.feedback
      .circle(this.state.world.cx[seat]!, this.state.world.cy[seat]!, 16 / pxPerTile)
      .stroke({ width: 3 / pxPerTile, color: ok ? 0xf5c84c : 0xe0453a, alpha: 0.95 });
    this.feedback.alpha = 1;
    this.pulseUntil = now + 500;
  }

  tick(now: number): void {
    if (this.pulseUntil === 0) return;
    const left = this.pulseUntil - now;
    if (left <= 0) {
      this.feedback.clear();
      this.pulseUntil = 0;
    } else {
      this.feedback.alpha = Math.min(1, left / 250);
    }
  }
}
