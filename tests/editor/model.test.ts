import { describe, expect, it } from "vitest";
import { pointInPoly } from "../../src/render/townPlan";
import { EditorModel, UNDO_LIMIT, autoWall, mergePolygons, snap, splitPolygon, vertexAt, wardAt } from "../../src/editor/model";
import { blankDesign, designFormIssues, parseTownFile, ringArea } from "../../src/sim/world/townDesign";

const square = (x: number, y: number, s = 1) => [x, y, x + s, y, x + s, y + s, x, y + s];

describe("editor model: commands", () => {
  it("undoes and redoes field changes, creation and deletion", () => {
    const m = new EditorModel();
    const d = blankDesign(10, 5, 5, 1);
    m.put(d);
    m.set(d.id, "seed", 2, "Seed");
    m.set(d.id, "name", "Ashby", "Rename");
    expect(m.designs.get(d.id)!.name).toBe("Ashby");
    m.undo();
    expect(m.designs.get(d.id)!.name).toBeUndefined();
    m.undo();
    expect(m.designs.get(d.id)!.seed).toBe(1);
    m.redo();
    expect(m.designs.get(d.id)!.seed).toBe(2);
    m.remove(d.id);
    expect(m.designs.has(d.id)).toBe(false);
    m.undo();
    expect(m.designs.get(d.id)!.seed).toBe(2);
    m.undo();
    m.undo();
    expect(m.designs.has(d.id)).toBe(false);
    expect(m.canUndo).toBe(false);
  });

  it("a new edit clears redo; no-op sets record nothing", () => {
    const m = new EditorModel();
    const d = blankDesign(1, 0, 0, 1);
    m.put(d);
    m.set(d.id, "seed", 5, "a");
    m.undo();
    m.set(d.id, "seed", 7, "b");
    expect(m.canRedo).toBe(false);
    m.set(d.id, "seed", 7, "same");
    expect(m.undoLabel).toBe("b");
  });

  it("a drag is one undo step, and Esc puts it back", () => {
    const m = new EditorModel();
    const d = blankDesign(1, 0, 0, 1);
    m.put(d);
    for (let i = 1; i <= 20; i++) m.setLive(d.id, "centre", [i, i]);
    m.commit("Move centre");
    expect(m.designs.get(d.id)!.centre).toEqual([20, 20]);
    m.undo();
    expect(m.designs.get(d.id)!.centre).toEqual([0, 0]);
    m.setLive(d.id, "centre", [3, 3]);
    m.cancelLive();
    expect(m.designs.get(d.id)!.centre).toEqual([0, 0]);
    expect(m.undoLabel).toBe("New design");
  });

  it(`keeps at least 100 steps (limit ${UNDO_LIMIT})`, () => {
    const m = new EditorModel();
    const d = blankDesign(1, 0, 0, 0);
    m.put(d);
    for (let i = 1; i <= 150; i++) m.set(d.id, "seed", i, `s${i}`);
    for (let i = 0; i < 150; i++) m.undo();
    expect(m.designs.get(d.id)!.seed).toBe(0);
    expect(UNDO_LIMIT).toBeGreaterThanOrEqual(100);
  });

  it("edits never leak into the caller's objects; dirty tracks saves", () => {
    const m = new EditorModel();
    const d = blankDesign(1, 0, 0, 0);
    m.load([d]);
    expect(m.dirty).toBe(false);
    m.set(d.id, "cells", [1, 2], "cells");
    expect(d.cells).toEqual([1]);
    expect(m.dirty).toBe(true);
    m.markSaved();
    expect(m.dirty).toBe(false);
    m.undo();
    expect(m.dirty).toBe(true);
  });

  it("writes a file that parses back to the same designs", () => {
    const m = new EditorModel();
    m.put({ ...blankDesign(9, 1, 1, 3), wards: [{ poly: square(0, 0), kind: "craft", locked: true }] });
    m.put(blankDesign(2, 0, 0, 1));
    const back = parseTownFile(JSON.parse(m.toFile()));
    expect(back.warnings).toEqual([]);
    expect(back.towns.map((t) => t.id)).toEqual(["cell:2", "cell:9"]);
    expect(back.towns[1]!.wards[0]!.poly).toEqual(square(0, 0));
  });
});

describe("editor model: geometry", () => {
  it("splits a ward in two along a line, areas adding up", () => {
    const parts = splitPolygon(square(0, 0, 2), 1, -1, 1, 3)!;
    expect(parts).not.toBeNull();
    const [a, b] = parts.map((p) => Math.abs(ringArea(p)));
    expect(a! + b!).toBeCloseTo(4);
    expect(a).toBeCloseTo(2);
    expect(splitPolygon(square(0, 0), 5, 5, 6, 6)).toBeNull(); // misses
  });

  it("merges wards that share a side, refuses those that don't", () => {
    const m = mergePolygons(square(0, 0), square(1, 0))!;
    expect(Math.abs(ringArea(m))).toBeCloseTo(2);
    expect(m.length / 2).toBe(6); // the shared side's ends stay as corners
    expect(mergePolygons(square(0, 0), square(3, 3))).toBeNull();
    expect(mergePolygons(square(0, 0), square(1, 1))).toBeNull(); // a corner only
  });

  it("split then merge gives the ward back", () => {
    const [a, b] = splitPolygon(square(0, 0, 2), 1, -1, 1, 3)!;
    const back = mergePolygons(a, b)!;
    expect(Math.abs(ringArea(back))).toBeCloseTo(4);
  });

  it("auto-walls around the locked wards, gates where roads cross, a valid wall", () => {
    const d = { ...blankDesign(1, 1, 1, 0), wards: [{ poly: square(0, 0), kind: "common" as const, locked: true }, { poly: square(1, 0), kind: "craft" as const, locked: true }] };
    const wall = autoWall(d, [[1, 0.5, 5, 0.5], [1, 0.5, 1, -5]])!;
    expect(wall.gates.length).toBe(2);
    for (const w of d.wards) for (let k = 0; k < w.poly.length; k += 2) expect(pointInPoly(wall.pts, w.poly[k]!, w.poly[k + 1]!)).toBe(true);
    const issues = designFormIssues({ ...d, wall: { ...wall, locked: true } });
    expect(issues.filter((i) => i.level === "error")).toEqual([]);
  });

  it("finds wards, corners and snap targets", () => {
    const wards = [{ poly: square(0, 0), kind: "common" as const }, { poly: square(1, 0), kind: "craft" as const }];
    expect(wardAt(wards, 1.5, 0.5)).toBe(1);
    expect(wardAt(wards, 5, 5)).toBe(-1);
    expect(vertexAt(square(0, 0), 1.02, 0.98, 0.1)).toBe(2);
    expect(snap(0.97, 0.03, [1, 0, 3, 3], 0.1)).toEqual([1, 0]);
    expect(snap(0.5, 0.5, [1, 0], 0.1)).toEqual([0.5, 0.5]);
  });
});
