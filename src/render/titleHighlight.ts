// v0.5 casillas: when a casilla's window is open, its county title is outlined
// on the map and each of the title's casillas is marked — gold if your realm
// holds it is plain, one still missing gets a thin red outline (no circles: user 2026-12-02).
import { Container, Graphics } from "pixi.js";
import { blocOf } from "../sim/game/territory";
import type { GameState } from "../sim/game/types";

interface Edge {
  a: number;
  b: number;
  lines: Float32Array[];
}

export class TitleHighlight {
  readonly container = new Container();
  private g = new Graphics();
  private key = "";
  private byCasilla = new Map<number, Edge[]>();

  constructor(private state: GameState, edges: Edge[]) {
    this.container.eventMode = "none";
    this.container.addChild(this.g);
    for (const e of edges) {
      for (const c of [e.a, e.b]) {
        const l = this.byCasilla.get(c);
        if (l) l.push(e);
        else this.byCasilla.set(c, [e]);
      }
    }
  }

  /** `casilla` < 0 hides the highlight. */
  update(casilla: number, pxPerTile: number): void {
    const { state } = this;
    const title = casilla >= 0 ? state.countyTitles[state.countyTitle[casilla]!] : undefined;
    const bloc = new Set(blocOf(state, state.playerId));
    const held = title ? title.counties.map((c) => (bloc.has(state.countyOwner[c]!) ? 1 : 0)).join("") : "";
    const key = `${casilla}|${held}|${Math.round(Math.log2(pxPerTile) * 3)}`;
    if (key === this.key) return;
    this.key = key;
    this.g.clear();
    if (!title) return;
    const inv = 1 / pxPerTile;
    const inside = new Set(title.counties);
    // Title outline.
    for (const c of title.counties) {
      for (const e of this.byCasilla.get(c) ?? []) {
        if (inside.has(e.a) && inside.has(e.b)) continue;
        for (const line of e.lines) {
          this.g.moveTo(line[0]!, line[1]!);
          for (let k = 2; k < line.length; k += 2) this.g.lineTo(line[k]!, line[k + 1]!);
        }
      }
    }
    this.g.stroke({ width: 3 * inv, color: 0xe2b04a, alpha: 0.9, join: "round", cap: "round" });
    // The selected casilla.
    for (const e of this.byCasilla.get(casilla) ?? []) {
      for (const line of e.lines) {
        this.g.moveTo(line[0]!, line[1]!);
        for (let k = 2; k < line.length; k += 2) this.g.lineTo(line[k]!, line[k + 1]!);
      }
    }
    this.g.stroke({ width: 1.6 * inv, color: 0xfff4d6, alpha: 0.95, join: "round", cap: "round" });
    // Cells of the title you don't hold yet: a thin red outline (user: no circles — the border says enough).
    let missing = 0;
    for (const c of title.counties) {
      if (bloc.has(state.countyOwner[c]!)) continue;
      missing++;
      for (const e of this.byCasilla.get(c) ?? []) {
        for (const line of e.lines) {
          this.g.moveTo(line[0]!, line[1]!);
          for (let k = 2; k < line.length; k += 2) this.g.lineTo(line[k]!, line[k + 1]!);
        }
      }
    }
    if (missing) this.g.stroke({ width: 1.2 * inv, color: 0xd0573f, alpha: 0.75, join: "round", cap: "round" });
  }
}
