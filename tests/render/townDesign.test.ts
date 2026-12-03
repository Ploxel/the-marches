// v0.7 town designs: format, determinism, locks, water.
import { describe, expect, test } from "vitest";
import { designToPlan, planToDesign, type DesignGeo } from "../../src/render/townDesign";
import { planTown, pointInConvex } from "../../src/render/townPlan";
import { blankDesign, compactDesign, designFormIssues, parseTownFile, serializeTownFile, type TownDesign } from "../../src/sim/world/townDesign";
import { baseInputs, isCrossable, isLand, planHash } from "./planHash";

const geo: DesignGeo = { isLand, isCrossable, roads: [{ a: 0.3, len: 6 }, { a: 2.9, len: 5 }], scale: 0.5, seat: "castle" };

function captured(lockAll: boolean): TownDesign {
  const plan = planTown({ ...baseInputs()[0]!, roads: geo.roads });
  return planToDesign(plan, { cell: 1234, seed: 7, name: "Rochmont", holding: "castle" }, lockAll);
}

describe("town design file", () => {
  test("JSON round trip keeps every field (locked wards only)", () => {
    const d = captured(false);
    d.wards[3]!.locked = true;
    d.wards[3]!.density = 0.8;
    d.wall = { pts: [99, 99, 101, 99, 101, 101, 99, 101], gates: [1] };
    d.landmarks.push({ kind: "keep", x: 100, y: 99.6, label: "Old keep" });
    d.cells = [1234, 1235, 1240];
    const text = serializeTownFile([d]);
    const back = parseTownFile(JSON.parse(text));
    expect(back.warnings).toEqual([]);
    expect(back.towns).toEqual([JSON.parse(JSON.stringify(compactDesign(d)))]);
    expect(back.towns[0]!.wards.length).toBe(1);
    // Stable: writing it again gives the same text.
    expect(serializeTownFile(back.towns)).toBe(text);
    // Polygons stay on one line.
    expect(text.split("\n").length).toBeLessThan(60);
  });

  test("files are sorted by id; broken designs are dropped with a warning", () => {
    const a = blankDesign(20, 1, 1, 3), b = blankDesign(10, 2, 2, 4);
    expect(parseTownFile(JSON.parse(serializeTownFile([a, b]))).towns.map((t) => t.id)).toEqual(["cell:10", "cell:20"]);
    const bad = { ...blankDesign(5, 1, 1, 1), cells: [6, 5] };
    const r = parseTownFile({ v: 1, towns: [bad, a, a] });
    expect(r.towns.map((t) => t.id)).toEqual(["cell:20"]);
    expect(r.warnings.length).toBe(2);
    expect(parseTownFile({ v: 2, towns: [] }).towns).toEqual([]);
    expect(parseTownFile(null).warnings.length).toBe(1);
  });

  test("form checks: open wall, crossing ward, version", () => {
    const d = blankDesign(1, 0, 0, 1);
    d.wall = { pts: [0, 0, 1, 0], gates: [] };
    d.wards.push({ poly: [0, 0, 1, 1, 1, 0, 0, 1], kind: "common", locked: true });
    const msgs = designFormIssues(d).map((i) => i.level + ":" + i.msg);
    expect(msgs).toContain("error:The wall is not closed (needs 3 points or more).");
    expect(msgs).toContain("error:Ward 0 crosses itself.");
    expect(designFormIssues({ ...d, v: 2 as 1 })[0]!.level).toBe("error");
  });
});

describe("designToPlan", () => {
  test("same design, same plan (byte for byte)", () => {
    const d = captured(false);
    d.wards[2]!.locked = true;
    expect(planHash(designToPlan(d, geo))).toBe(planHash(designToPlan(structuredClone(d), geo)));
  });

  test("a design with nothing locked is the generated town", () => {
    const d = blankDesign(1, 100, 100, 7);
    expect(planHash(designToPlan(d, geo))).toBe(planHash(planTown({ ...baseInputs()[0]!, roads: geo.roads })));
  });

  test("locked wards survive a reroll exactly; the rest changes", () => {
    const d = captured(false);
    const keep = [1, 4, 9];
    for (const k of keep) d.wards[k]!.locked = true;
    d.wards[4]!.kind = "cathedral";
    const a = designToPlan(d, geo);
    const b = designToPlan({ ...d, seed: 991 }, geo);
    expect(planHash(a)).not.toBe(planHash(b));
    for (const k of keep) {
      const pa = a.patches.filter((p) => p.locked === k), pb = b.patches.filter((p) => p.locked === k);
      expect(pa.length).toBeGreaterThan(0);
      expect(pb.map((p) => p.poly)).toEqual(pa.map((p) => p.poly));
      expect(pb[0]!.ward).toBe(d.wards[k]!.kind);
    }
    // Generated patches never reach into a locked ward.
    for (const p of b.patches) {
      if (p.locked !== undefined) continue;
      for (const k of keep) expect(pointInConvex(d.wards[k]!.poly, p.x, p.y)).toBe(false);
    }
  });

  test("a frozen design keeps every ward", () => {
    const d = captured(true);
    const plan = designToPlan({ ...d, seed: 5 }, geo);
    const wards = new Set(plan.patches.filter((p) => p.locked !== undefined).map((p) => p.locked));
    expect(wards.size).toBe(d.wards.length);
  });

  test("a ward over water is clipped: no lot stands on water", () => {
    const d = blankDesign(1, 100, 100, 7);
    // A ward straddling the river at x = 101.3.
    d.wards.push({ poly: [100.9, 99.6, 101.8, 99.6, 101.8, 100.4, 100.9, 100.4], kind: "common", locked: true, density: 1 });
    const plan = designToPlan(d, geo);
    const inWard = plan.buildings.filter((b) => plan.patches[b.patch]!.locked === 0);
    expect(inWard.length).toBeGreaterThan(3);
    for (const b of plan.buildings) for (let k = 0; k < b.poly.length; k += 2) expect(isLand(b.poly[k]!, b.poly[k + 1]!)).toBe(true);
  });

  test("landmarks force wards; designed roads and wall replace the generated ones", () => {
    const d = blankDesign(1, 100, 100, 7);
    d.landmarks.push({ kind: "keep", x: 99.2, y: 100.6 });
    d.roads.push({ pts: [100, 100, 98, 98], main: true }, { pts: [100, 100, 100, 97], main: false });
    d.wall = { pts: [98.5, 98.5, 101, 98.5, 101, 101.5, 98.5, 101.5], gates: [0, 2] };
    const plan = designToPlan(d, geo);
    const keep = plan.patches.find((p) => p.ward === "castle")!;
    expect(pointInConvex(keep.poly, 99.2, 100.6)).toBe(true);
    expect(plan.roads.map((r) => r.pts)).toEqual([[100, 100, 98, 98], [100, 100, 100, 97]]);
    expect(plan.roads[1]!.minor).toBe(true);
    expect(plan.wall).toEqual({ pts: d.wall.pts, gates: [0, 2] });
  });

  test("a town over several cells builds only inside them", () => {
    // Four fake cells on a 4-tile grid; the town takes the seat and the one east of it.
    const centres: Record<number, { x: number; y: number; nb: number[] }> = {
      1: { x: 100, y: 100, nb: [2, 3, 4] },
      2: { x: 104, y: 100, nb: [1, 3, 4] },
      3: { x: 96, y: 100, nb: [1, 2, 4] },
      4: { x: 100, y: 104, nb: [1, 2, 3] },
    };
    const g: DesignGeo = { ...geo, isLand: () => true, cellInfo: (c) => centres[c] ?? null };
    const d = blankDesign(1, 100, 100, 7);
    d.cells = [1, 2];
    const plan = designToPlan(d, g);
    const one = designToPlan(blankDesign(1, 100, 100, 7), g);
    expect(plan.buildings.length).toBeGreaterThan(one.buildings.length * 1.3);
    for (const b of plan.buildings) {
      const p = plan.patches[b.patch]!;
      const near = Object.entries(centres).sort((u, v) => Math.hypot(u[1].x - p.x, u[1].y - p.y) - Math.hypot(v[1].x - p.x, v[1].y - p.y))[0]![0];
      expect(["1", "2"]).toContain(near);
    }
  });
});
