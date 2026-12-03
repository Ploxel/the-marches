// Town lab (v0.7): test sites for the town generator. Synthetic sites are pure functions of a point;
// they use the game's units (tiles of the world map, SUB subcells per tile) so a plan made here is
// a plan the game would make on the same ground.
import type { DesignGeo } from "../render/townDesign";
import { TOWN_SCALE } from "../render/townPlan";
import { SUB } from "../sim/world/subcells";
import type { TownSite } from "../sim/game/towns";

export const SYNTHETIC = ["flat", "river", "coast", "estuary", "lake", "hills-pass"] as const;
export type SyntheticKind = (typeof SYNTHETIC)[number];

/** A site: what the generator gets, plus water per subcell for drawing and laying out the town. */
export interface Site {
  label: string;
  x: number;
  y: number;
  geo: DesignGeo;
  isWaterSub: (sx: number, sy: number) => boolean;
  /** Seat world cell (real sites only). */
  cell?: number;
  /** River, coast, climate: which trades the town can have. */
  town?: TownSite;
}

export interface SyntheticOptions {
  /** Ways out of town (2–6). */
  roads: number;
  /** River width in subcells (1 subcell = kmPerTile / SUB). */
  riverWidth: number;
}

/** A synthetic site centred on (100, 100) tiles. */
export function syntheticSite(kind: SyntheticKind, o: SyntheticOptions): Site {
  const cx = 100, cy = 100;
  const half = o.riverWidth / SUB / 2;
  // The river: a gentle meander just east of the centre, running north–south.
  const riverX = (y: number) => cx + 0.35 + 0.25 * Math.sin((y - cy) * 0.9);
  const river = (x: number, y: number) => Math.abs(x - riverX(y)) < half;
  const sea = (x: number, y: number) => x > cx + 1.3 + 0.15 * Math.sin((y - cy) * 1.7);
  const lake = (x: number, y: number) => Math.hypot(x - (cx - 1.0), y - (cy - 0.7)) < 0.55;
  const water = (x: number, y: number): boolean => {
    switch (kind) {
      case "flat":
      case "hills-pass":
        return false;
      case "river":
        return river(x, y);
      case "coast":
        return sea(x, y);
      case "estuary":
        return sea(x, y) || (x < cx + 1.4 && river(x, y));
      case "lake":
        return lake(x, y);
    }
  };
  const salt = (x: number, y: number) => (kind === "coast" || kind === "estuary") && sea(x, y);
  // Ways out: evenly spread, the first toward the nearest place; a pass funnels them north–south.
  const n = Math.max(2, Math.min(6, Math.round(o.roads)));
  const roads = Array.from({ length: n }, (_, i) => {
    const a = kind === "hills-pass" ? (i % 2 ? Math.PI / 2 : -Math.PI / 2) + (i >> 1) * 0.35 : -Math.PI / 2 + (i / n) * Math.PI * 2 + 0.3;
    return { a, len: 6 + i * 1.5 };
  }).filter((r) => !salt(cx + Math.cos(r.a) * 2, cy + Math.sin(r.a) * 2));
  return {
    label: kind,
    x: cx,
    y: cy,
    geo: {
      isLand: (x, y) => !water(x, y),
      isCrossable: (x, y) => !salt(x, y) && !(kind === "lake" && lake(x, y)),
      roads: roads.length ? roads : [{ a: Math.PI, len: 8 }],
      scale: TOWN_SCALE,
    },
    isWaterSub: (sx, sy) => water((sx + 0.5) / SUB, (sy + 0.5) / SUB),
    town: { river: kind === "river" || kind === "estuary", coast: kind === "coast" || kind === "estuary" || kind === "lake", climate: "temperate" },
  };
}
