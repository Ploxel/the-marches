// Settlement icons (capital = keep, others = hamlet) and transient attack
// feedback, drawn in tile units inside the world container.
import { Graphics } from "pixi.js";
import type { GameState } from "../sim/game/types";

const INK = 0x2a1f14;
const PARCHMENT = 0xf3e9d2;

export class Markers {
  readonly settlements = new Graphics();
  readonly feedback = new Graphics();
  private signature = "";
  private pulseUntil = 0;

  constructor(private state: GameState) {
    this.settlements.eventMode = "none";
    this.feedback.eventMode = "none";
  }

  redrawSettlements(): void {
    const sig = this.state.realms
      .map((r) => (r?.alive ? r.settlements.map((s) => `${s}${this.state.counties[s]?.kind ?? ""}`).join(",") : ""))
      .join("|");
    if (sig === this.signature) return;
    this.signature = sig;
    const g = this.settlements;
    g.clear();
    const w = this.state.map.width;
    for (const realm of this.state.realms) {
      if (!realm?.alive) continue;
      realm.settlements.forEach((tile, k) => {
        const x = (tile % w) + 0.5;
        const y = ((tile / w) | 0) + 0.5;
        const s = k === 0 ? 1.25 : 1; // capitals drawn larger
        const kind = this.state.counties[tile]?.kind ?? "castle";
        if (kind === "castle") {
          // Keep: square body with three merlons.
          g.rect(x - 0.9 * s, y - 0.5 * s, 1.8 * s, 1.3 * s).fill(INK);
          for (const mx of [-0.9, -0.15, 0.6]) g.rect(x + mx * s, y - 0.85 * s, 0.3 * s, 0.4 * s).fill(INK);
          g.rect(x - 0.6 * s, y - 0.25 * s, 1.2 * s, 0.8 * s).fill(realm.color);
          g.rect(x - 0.15 * s, y + 0.15 * s, 0.3 * s, 0.65 * s).fill(INK);
        } else if (kind === "city") {
          // City: two gabled houses.
          for (const ox of [-0.5, 0.45]) {
            const hx = x + ox * s;
            g.poly([hx - 0.5 * s, y, hx, y - 0.6 * s, hx + 0.5 * s, y]).fill(INK);
            g.rect(hx - 0.4 * s, y, 0.8 * s, 0.65 * s).fill(INK);
            g.rect(hx - 0.22 * s, y + 0.12 * s, 0.44 * s, 0.35 * s).fill(k === 0 ? realm.color : PARCHMENT);
          }
        } else {
          // Temple: tall spire over a nave.
          g.poly([x - 0.3 * s, y - 0.3 * s, x, y - 1.2 * s, x + 0.3 * s, y - 0.3 * s]).fill(INK);
          g.rect(x - 0.75 * s, y - 0.3 * s, 1.5 * s, 1 * s).fill(INK);
          g.circle(x, y + 0.15 * s, 0.25 * s).fill(k === 0 ? realm.color : PARCHMENT);
        }
      });
    }
  }

  /** Briefly outline a tile in accent (valid) or red (invalid). */
  pulse(tile: number, ok: boolean, now: number): void {
    const w = this.state.map.width;
    const x = tile % w;
    const y = (tile / w) | 0;
    this.feedback.clear();
    this.feedback.circle(x + 0.5, y + 0.5, 2.2).stroke({ width: 0.35, color: ok ? 0xf5c84c : 0xe0453a, alpha: 0.95 });
    this.feedback.visible = true;
    this.feedback.alpha = 1;
    this.pulseUntil = now + 450;
  }

  arrow(fromX: number, fromY: number, toX: number, toY: number): void {
    const g = this.feedback;
    g.clear();
    const dx = toX - fromX;
    const dy = toY - fromY;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) return;
    const ux = dx / len;
    const uy = dy / len;
    g.moveTo(fromX, fromY).lineTo(toX - ux * 1.2, toY - uy * 1.2).stroke({ width: 0.45, color: 0xf5c84c, alpha: 0.9 });
    g.poly([toX, toY, toX - ux * 1.6 - uy * 0.9, toY - uy * 1.6 + ux * 0.9, toX - ux * 1.6 + uy * 0.9, toY - uy * 1.6 - ux * 0.9]).fill({ color: 0xf5c84c, alpha: 0.9 });
    g.visible = true;
    g.alpha = 1;
    this.pulseUntil = Infinity;
  }

  clearFeedback(): void {
    this.feedback.clear();
    this.pulseUntil = 0;
  }

  tick(now: number): void {
    if (this.pulseUntil === Infinity || this.pulseUntil === 0) return;
    const left = this.pulseUntil - now;
    if (left <= 0) {
      this.feedback.clear();
      this.pulseUntil = 0;
    } else {
      this.feedback.alpha = Math.min(1, left / 250);
    }
  }
}
