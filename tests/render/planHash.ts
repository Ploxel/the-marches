// Shared fixtures for town-plan tests: a synthetic landscape and a stable plan hash.
import type { PlanInput, TownPlan } from "../../src/render/townPlan";

/** FNV-1a over the plan's numbers (rounded to 1e-6) and ward names. */
export function planHash(plan: TownPlan): string {
  let h = 0x811c9dc5;
  const num = (v: number) => {
    const s = Math.round(v * 1e6);
    h = Math.imul(h ^ (s & 0xffff), 16777619);
    h = Math.imul(h ^ ((s >>> 16) & 0xffff), 16777619);
  };
  const str = (s: string) => {
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  };
  num(plan.x); num(plan.y); num(plan.plaza);
  for (const p of plan.patches) {
    p.poly.forEach(num);
    num(p.order);
    str(p.ward);
    str(p.guild ?? "");
    num(p.water ? 1 : 0);
  }
  for (const b of plan.buildings) {
    b.poly.forEach(num);
    num(b.key);
    num(b.patch);
    num(b.landmark ? 1 : 0);
  }
  for (const r of plan.roads) {
    r.pts.forEach(num);
    num(r.out.x); num(r.out.y);
  }
  return (h >>> 0).toString(16);
}

/** A river runs north-south at x = 101.3 (0.25 tiles wide); a lake south-east. */
export const isLand = (x: number, y: number) => Math.abs(x - 101.3) > 0.12 && Math.hypot(x - 104, y - 104) > 1.5;
export const isCrossable = (x: number, y: number) => Math.hypot(x - 104, y - 104) > 1.5;

export const baseInputs = (): PlanInput[] => [
  { seed: 7, x: 100, y: 100, roads: [{ a: 0.3, len: 6 }, { a: 2.9, len: 5 }, { a: -1.6, len: 8 }], isLand, isCrossable, scale: 0.5, seat: "castle" },
  { seed: 31 * 12 + 7, x: 100.4, y: 99.2, roads: [{ a: 1.2, len: 4 }], isLand, isCrossable, scale: 0.5, seat: "temple" },
  { seed: 999, x: 98, y: 101, roads: [], isLand, isCrossable, scale: 0.5, seat: "city" },
  { seed: 4242, x: 99, y: 99, roads: [{ a: 0, len: 3 }], isLand, scale: 0.5, rural: true },
];
