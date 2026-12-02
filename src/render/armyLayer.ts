// Army chits (D-22): a banner-coloured counter with its size beneath, kept
// at a constant on-screen size whatever the zoom, glided between tiles.
// Selected army shows a ring and its marching path; battles get crossed
// swords, sieges a progress arc, routed armies fade.
import { Container, Graphics, Text, TextStyle } from "pixi.js";
import { dailyMarch, siegeProgress } from "../sim/game/armies";
import { atSea, linkBetween } from "../sim/game/routes";
import type { Army, GameState } from "../sim/game/types";
import { formatCount } from "./labels";
import { BATTLE_VIEW_FROM } from "./battleView";

const INK = 0x1d150d;
const PARCHMENT = 0xf3e9d2;
const CHIT_W = 22;
const CHIT_H = 30;

const sizeStyle = new TextStyle({
  fontFamily: "Marcellus SC",
  fontSize: 13,
  fill: PARCHMENT,
  stroke: { color: INK, width: 3 },
});

interface Chit {
  root: Container;
  body: Graphics;
  overlay: Graphics;
  label: Text;
  x: number;
  y: number;
}

export class ArmyLayer {
  readonly container = new Container();
  readonly paths = new Graphics();
  /** Battle markers: crossed swords and a strength bar per battle (D-48). */
  readonly battles = new Graphics();
  private chits = new Map<number, Chit>();
  /** Selected armies (box or click); the first is the primary shown in the panel. */
  selection: number[] = [];
  get selected(): number {
    return this.selection[0] ?? 0;
  }
  set selected(id: number) {
    this.selection = id ? [id] : [];
  }
  /** Slot of each army among those standing in the same county. */
  private slots = new Map<number, { k: number; n: number }>();
  private pxPerTile = 1;

  constructor(private state: GameState) {
    this.container.eventMode = "none";
    this.paths.eventMode = "none";
    this.battles.eventMode = "none";
  }

  /** Interpolated tile-space centre of an army. */
  /** Fraction of the current game day already elapsed (set each frame by the loop). */
  dayFrac = 0;

  position(army: Army): { x: number; y: number } {
    const a = this.seatOf(army.county);
    const next = army.path[0];
    // v0.3: the sim moves armies once a day; between days they glide on (dayFrac of today's march).
    let progress = army.progress;
    if (next !== undefined && !army.battle && (army.state === "moving" || army.state === "routed") && this.dayFrac > 0) {
      progress = Math.min(0.999, progress + this.dayFrac * dailyMarch(this.state, army));
    }
    if (next === undefined || progress <= 0) {
      // Armies sharing a county stand side by side instead of overlapping.
      const slot = this.slots.get(army.id);
      if (slot && slot.n > 1) {
        // Up to 4 per row; rows stack downward, so big hosts stay compact.
        const perRow = Math.min(4, slot.n);
        const col = slot.k % perRow;
        const row = Math.floor(slot.k / perRow);
        const rowCount = Math.min(perRow, slot.n - row * perRow);
        return { x: a.x + ((col - (rowCount - 1) / 2) * 34) / this.pxPerTile, y: a.y + (row * 34) / this.pxPerTile };
      }
      return a;
    }
    const b = this.seatOf(next);
    return { x: a.x + (b.x - a.x) * progress, y: a.y + (b.y - a.y) * progress };
  }

  /** Map-px position of a county seat (armies stand at seats). */
  seatOf(county: number): { x: number; y: number } {
    const seat = this.state.geo.counties[county]!.seat;
    return { x: this.state.world.cx[seat]!, y: this.state.world.cy[seat]! };
  }

  private chitFor(army: Army): Chit {
    let c = this.chits.get(army.id);
    if (!c) {
      const root = new Container();
      const body = new Graphics();
      const color = this.state.realms[army.owner]!.color;
      // v0.5 (user): the army is its realm's standard — the banner of the realm card, on a staff.
      const w = CHIT_W, h = CHIT_H, x0 = -w / 2, y0 = -h / 2;
      body.moveTo(x0 - 3, y0 - 4).lineTo(x0 + w + 3, y0 - 4).stroke({ width: 2.4, color: 0x6b4a22 }); // crossbar
      body.circle(x0 - 3, y0 - 4, 1.8).circle(x0 + w + 3, y0 - 4, 1.8).fill(0xe2b04a);
      body.poly([x0, y0, x0 + w, y0, x0 + w, y0 + h * 0.78, 0, y0 + h, x0, y0 + h * 0.78]).fill(color).stroke({ width: 2, color: INK, join: "round" });
      body.poly([x0 + 2.5, y0 + 2.5, x0 + w - 2.5, y0 + 2.5, x0 + w - 2.5, y0 + h * 0.76, 0, y0 + h - 3, x0 + 2.5, y0 + h * 0.76]).stroke({ width: 1, color: PARCHMENT, alpha: 0.35, join: "round" });
      const overlay = new Graphics();
      const label = new Text({ text: "", style: sizeStyle, resolution: 2 });
      label.anchor.set(0.5, 0);
      label.position.set(0, CHIT_H / 2 + 1);
      root.addChild(overlay, body, label);
      this.container.addChild(root);
      const p = this.position(army);
      c = { root, body, overlay, label, x: p.x, y: p.y };
      this.chits.set(army.id, c);
    }
    return c;
  }

  /** Screen-space hit test; returns the army id or 0. */
  /** Battle under the cursor (screen-space radius), or 0. */
  pickBattle(tileX: number, tileY: number, pxPerTile: number): number {
    for (const b of this.state.battles) {
      const s = this.seatOf(b.county);
      const up = (pxPerTile >= BATTLE_VIEW_FROM ? 150 : 36) / pxPerTile;
      if (Math.hypot(s.x - tileX, s.y - up - tileY) < 22 / pxPerTile) return b.id;
      // Up close, clicking the formations opens the battle too.
      if (pxPerTile >= BATTLE_VIEW_FROM && Math.abs(s.x - tileX) < 160 / pxPerTile && Math.abs(s.y - tileY) < 100 / pxPerTile) return b.id;
    }
    return 0;
  }

  pick(tileX: number, tileY: number, pxPerTile: number): number {
    let best = 0;
    let bestD = (CHIT_W * 0.7) / pxPerTile;
    for (const army of this.state.armies) {
      const c = this.chits.get(army.id);
      if (!c) continue;
      const d = Math.hypot(c.x - tileX, c.y - tileY);
      if (d < bestD) {
        bestD = d;
        best = army.id;
      }
    }
    return best;
  }

  update(pxPerTile: number, dt: number): void {
    this.pxPerTile = pxPerTile;
    const byCounty = new Map<number, number[]>();
    for (const a of this.state.armies) {
      if (a.path.length && a.progress > 0) continue;
      const list = byCounty.get(a.county);
      if (list) list.push(a.id);
      else byCounty.set(a.county, [a.id]);
    }
    this.slots.clear();
    for (const ids of byCounty.values()) ids.forEach((id, k) => this.slots.set(id, { k, n: ids.length }));
    const live = new Set<number>();
    const k = 1 - Math.exp(-dt * 12);
    const inv = 1 / pxPerTile;
    for (const army of this.state.armies) {
      live.add(army.id);
      const c = this.chitFor(army);
      const p = this.position(army);
      c.x += (p.x - c.x) * k;
      c.y += (p.y - c.y) * k;
      c.root.position.set(c.x, c.y);
      c.root.scale.set(inv);
      // Aboard a fleet the fleet's token shows it; in a battle seen up close, the formations do (v0.4).
      c.root.visible = !army.fleet && !(army.battle && pxPerTile >= BATTLE_VIEW_FROM);
      c.root.alpha = army.state === "routed" ? 0.5 : 1;
      const text = formatCount(army.size);
      if (c.label.text !== text) c.label.text = text;

      const o = c.overlay;
      o.clear();
      if (this.selection.includes(army.id)) {
        o.roundRect(-CHIT_W / 2 - 4, -CHIT_H / 2 - 4, CHIT_W + 8, CHIT_H + 8, 5).stroke({ width: 2.5, color: 0xf5c84c });
      }
      if (army.state === "battle") {
        o.moveTo(-9, -CHIT_H / 2 - 16).lineTo(9, -CHIT_H / 2 - 2).stroke({ width: 3, color: 0xe0453a });
        o.moveTo(9, -CHIT_H / 2 - 16).lineTo(-9, -CHIT_H / 2 - 2).stroke({ width: 3, color: 0xe0453a });
      }
      // Embarked (v0.2, CK3-style): a hull under the chit while it sails.
      if (atSea(this.state, army)) {
        o.poly([-CHIT_W / 2 - 6, CHIT_H / 2 - 2, CHIT_W / 2 + 6, CHIT_H / 2 - 2, CHIT_W / 2 - 2, CHIT_H / 2 + 9, -CHIT_W / 2 + 2, CHIT_H / 2 + 9]).fill(0x6b4a2b).stroke({ width: 1.5, color: INK });
      }
      if (army.state === "siege") {
        const prog = Math.min(1, siegeProgress(this.state, army));
        o.circle(0, -CHIT_H / 2 - 9, 7).stroke({ width: 2.5, color: INK, alpha: 0.6 });
        o.arc(0, -CHIT_H / 2 - 9, 7, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2).stroke({ width: 2.5, color: 0xf5c84c });
      }
    }
    for (const [id, c] of this.chits) {
      if (!live.has(id)) {
        c.root.destroy({ children: true });
        this.chits.delete(id);
      }
    }
    if (this.selection.some((id) => !live.has(id))) this.selection = this.selection.filter((id) => live.has(id));

    // Battle markers above the armies.
    const bg = this.battles;
    bg.clear();
    for (const b of this.state.battles) {
      const s = this.seatOf(b.county);
      const cx = s.x;
      const cy = s.y - (pxPerTile >= BATTLE_VIEW_FROM ? 150 : 36) * inv; // above the formations up close
      let m0 = 0;
      let m1 = 0;
      for (const a of this.state.armies) {
        if (a.battle !== b.id) continue;
        if (a.owner === b.owners[0]) m0 += a.size;
        else m1 += a.size;
      }
      const share = m0 / Math.max(1, m0 + m1);
      bg.circle(cx, cy, 15 * inv).fill({ color: 0x1d1610, alpha: 0.85 }).stroke({ width: 2 * inv, color: 0xf5c84c });
      bg.moveTo(cx - 8 * inv, cy - 8 * inv).lineTo(cx + 8 * inv, cy + 8 * inv).moveTo(cx + 8 * inv, cy - 8 * inv).lineTo(cx - 8 * inv, cy + 8 * inv).stroke({ width: 3 * inv, color: 0xf3e9d2 });
      const w = 44 * inv;
      const top = cy + 19 * inv;
      const c0 = this.state.realms[b.owners[0]]!.color;
      const c1 = this.state.realms[b.owners[1]]!.color;
      bg.rect(cx - w / 2, top, w * share, 6 * inv).fill(c0);
      bg.rect(cx - w / 2 + w * share, top, w * (1 - share), 6 * inv).fill(c1);
      bg.rect(cx - w / 2, top, w, 6 * inv).stroke({ width: 1.2 * inv, color: 0x1d1610 });
    }

    // Marching path of the selected army.
    this.paths.clear();
    for (const id of this.selection) {
    const sel = this.state.armies.find((a) => a.id === id);
    if (sel && sel.path.length) {
      // Legs by land in gold, legs by sea in blue and dashed (embark, sail, land).
      let from = sel.county;
      let at = this.position(sel);
      for (const c of sel.path) {
        const p = this.seatOf(c);
        if (linkBetween(this.state.links, from, c)?.sea) {
          const len = Math.hypot(p.x - at.x, p.y - at.y);
          const dash = 6 * inv;
          for (let d = 0; d < len; d += dash * 2) {
            const t0 = d / len, t1 = Math.min(1, (d + dash) / len);
            this.paths.moveTo(at.x + (p.x - at.x) * t0, at.y + (p.y - at.y) * t0).lineTo(at.x + (p.x - at.x) * t1, at.y + (p.y - at.y) * t1);
          }
          this.paths.stroke({ width: 2.5 * inv, color: 0x9cc6e4, alpha: 0.95 });
        } else {
          this.paths.moveTo(at.x, at.y).lineTo(p.x, p.y).stroke({ width: 2.5 * inv, color: 0xf5c84c, alpha: 0.85 });
        }
        from = c;
        at = p;
      }
      const last = this.seatOf(sel.path[sel.path.length - 1]!);
      this.paths.circle(last.x, last.y, 5 * inv).fill({ color: 0xf5c84c, alpha: 0.9 });
    }
    }
  }

  /** Own armies whose chits lie inside a screen rectangle (box select). */
  inScreenRect(owner: number, x0: number, y0: number, x1: number, y1: number, toScreen: (x: number, y: number) => { x: number; y: number }): number[] {
    const out: number[] = [];
    for (const a of this.state.armies) {
      if (a.owner !== owner) continue;
      const c = this.chits.get(a.id);
      if (!c) continue;
      const s = toScreen(c.x, c.y);
      if (s.x >= Math.min(x0, x1) && s.x <= Math.max(x0, x1) && s.y >= Math.min(y0, y1) && s.y <= Math.max(y0, y1)) out.push(a.id);
    }
    return out;
  }
}
