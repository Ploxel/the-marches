// Battles you can watch (v0.4). Zoomed in, a battle is two formations of marks facing each other across
// the county seat — one mark per few dozen men, shaped by troop: round levies, square foot, diamond horse
// (gold-edged knights), small archers shooting from the rear ranks. Foot holds the centre, horse the
// wings, levies the ranks behind. The line bends toward the side losing heart, sparks fly where the lines
// meet, and the beaten side scatters and fades in the pursuit. The marks thin as men fall, hour by hour.
import { Graphics } from "pixi.js";
import { groupsOf } from "../sim/game/armyUnits";
import { battleOf, sideArmies, sideMorale } from "../sim/game/battles";
import type { Army, Battle, GameState } from "../sim/game/types";

const INK = 0x1b150e;
const SPARK = 0xffe3a0;
/** Below this zoom only the crossed-swords marker shows. */
export const BATTLE_VIEW_FROM = 6;
const MAX_MARKS = 240;

type Kind = "levy" | "foot" | "horse" | "knight" | "bow";
const KIND_OF: Record<string, Kind> = {
  levy: "levy", spearmen: "foot", heavyInfantry: "foot", siegeEngines: "foot",
  archers: "bow", lightCavalry: "horse", heavyCavalry: "horse", knights: "knight",
};

const hash = (n: number) => {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

export class BattleView {
  readonly g = new Graphics();

  constructor(private state: GameState, private seatOf: (county: number) => { x: number; y: number }) {
    this.g.eventMode = "none";
  }

  /** Marks of one side, by kind, scaled to MAX_MARKS across both sides. */
  private marks(armies: Army[], per: number): Record<Kind, number> {
    const out: Record<Kind, number> = { levy: 0, foot: 0, horse: 0, knight: 0, bow: 0 };
    for (const a of armies) for (const g of groupsOf(this.state, a)) out[KIND_OF[g.type] ?? "foot"] += g.men;
    for (const k of Object.keys(out) as Kind[]) out[k] = out[k] > 0 ? Math.max(1, Math.round(out[k] / per)) : 0;
    return out;
  }

  update(pxPerTile: number, now: number): void {
    const g = this.g;
    g.clear();
    if (pxPerTile < BATTLE_VIEW_FROM) return;
    const inv = 1 / pxPerTile;
    // Spacing: real ground (≈120 m) but never closer than 6 px on screen, so the formations read.
    const sp = Math.max(0.03, 6 * inv);
    for (const b of this.state.battles) this.drawBattle(b, sp, inv, now);
  }

  private drawBattle(b: Battle, sp: number, inv: number, now: number): void {
    const g = this.g;
    const live = battleOf(this.state, b.id);
    if (!live) return;
    const sides = [sideArmies(this.state, b, 0), sideArmies(this.state, b, 1)] as const;
    const men = sides.map((s) => s.reduce((n, a) => n + a.size, 0));
    const per = Math.max(10, (men[0]! + men[1]!) / MAX_MARKS);
    const seat = this.seatOf(b.county);
    // The line bends toward the side whose morale is failing.
    const m0 = sideMorale(sides[0]), m1 = sideMorale(sides[1]);
    const push = Math.max(-4, Math.min(4, (m0 - m1) * 6)) * sp;
    const contact = seat.x + push;
    const pursuit = b.phase === "pursuit" ? Math.min(1, b.phaseDay / 3) : 0;
    for (const side of [0, 1] as const) {
      const color = this.state.realms[b.owners[side]]?.color ?? 0x888888;
      const dir = side === 0 ? -1 : 1; // attacker to the west, defender to the east
      const routing = pursuit > 0 && b.loser === side;
      const m = this.marks([...sides[side]], per);
      const foot = m.foot + m.levy;
      const rows = Math.max(4, Math.min(26, Math.ceil(Math.sqrt(foot * 2.2))));
      let k = 0;
      const place = (col: number, row: number, kind: Kind) => {
        const id = b.id * 7919 + side * 104729 + k++;
        let x = contact + dir * (sp * 0.9 + col * sp);
        let y = seat.y + (row - (rows - 1) / 2) * sp;
        // Front ranks sway with the fighting.
        if (col < 2 && b.phase !== "pursuit") x += Math.sin(now / 170 + id) * sp * 0.15;
        let alpha = 1;
        if (routing) {
          // Scatter away from the enemy, thinning as they are cut down.
          x += dir * pursuit * (1 + hash(id) * 6) * sp * 3;
          y += (hash(id + 1) - 0.5) * pursuit * sp * 10;
          alpha = 1 - pursuit * 0.6;
        }
        this.mark(x, y, kind, color, sp, inv, alpha);
      };
      // Foot in the centre: heavy foot and spears in front, levies behind.
      let i = 0;
      for (const kind of ["foot", "levy"] as Kind[]) {
        for (let n = 0; n < m[kind]; n++, i++) place(Math.floor(i / rows), i % rows, kind);
      }
      const footCols = Math.ceil(i / rows);
      // Archers in the rear ranks.
      for (let n = 0; n < m.bow; n++) place(footCols + 1 + Math.floor(n / rows), n % rows, "bow");
      // Horse on the wings, knights nearest the front.
      const horse: Kind[] = [...Array(m.knight).fill("knight"), ...Array(m.horse).fill("horse")];
      horse.forEach((kind, n) => {
        const wing = n % 2 === 0 ? -1 : rows;
        const step = Math.floor(n / 2);
        const col = step % 3;
        const off = Math.floor(step / 3);
        place(col, wing < 0 ? -1 - off : rows + off, kind);
      });
    }
    // Sparks along the line while it holds.
    if (b.phase !== "pursuit") {
      const lines = Math.min(10, Math.ceil(Math.min(men[0]!, men[1]!) / per / 3));
      for (let n = 0; n < lines; n++) {
        const t = Math.floor(now / 120) + n * 31;
        if (hash(t + b.id) < 0.5) continue;
        const y = seat.y + (hash(t * 3 + b.id) - 0.5) * sp * 18;
        g.circle(contact, y, Math.max(1.2 * inv, sp * 0.25)).fill({ color: SPARK, alpha: 0.9 });
      }
    }
  }

  private mark(x: number, y: number, kind: Kind, color: number, sp: number, inv: number, alpha: number): void {
    const g = this.g;
    const r = sp * 0.36;
    const line = Math.max(0.6 * inv, sp * 0.06);
    if (kind === "levy") g.circle(x, y, r * 0.85).fill({ color, alpha }).stroke({ width: line, color: INK, alpha: alpha * 0.8 });
    else if (kind === "foot") g.rect(x - r, y - r, r * 2, r * 2).fill({ color, alpha }).stroke({ width: line, color: INK, alpha });
    else if (kind === "bow") g.circle(x, y, r * 0.55).fill({ color: 0xefe6d2, alpha }).stroke({ width: line, color, alpha });
    else {
      const s = r * (kind === "knight" ? 1.35 : 1.15);
      g.moveTo(x, y - s).lineTo(x + s, y).lineTo(x, y + s).lineTo(x - s, y).closePath().fill({ color, alpha }).stroke({ width: kind === "knight" ? line * 1.8 : line, color: kind === "knight" ? 0xe2b04a : INK, alpha });
    }
  }
}
