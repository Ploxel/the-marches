// v0.7: the town generator must keep making exactly the towns it made before designs existed.
import { describe, expect, test } from "vitest";
import { convexParts, isConvex, planTown, polyArea, subtractConvex } from "../../src/render/townPlan";
import { baseInputs, planHash } from "./planHash";

describe("planTown", () => {
  test("classic plans are unchanged (hashes from v0.6)", () => {
    expect(baseInputs().map((i) => planHash(planTown(i)))).toEqual(["fbf73f55", "81be34b2", "3e9842f4", "ec5ed569"]);
  });

  test("variants differ from radial and are deterministic", () => {
    const base = baseInputs()[0]!;
    const hashes = (["radial", "grid", "ribbon", "compact"] as const).map((variant) => planHash(planTown({ ...base, variant })));
    expect(new Set(hashes).size).toBe(4);
    expect(planHash(planTown({ ...base, variant: "grid" }))).toBe(hashes[1]);
  });
});

describe("polygon helpers", () => {
  test("convexParts cuts an L shape into convex pieces of the same area", () => {
    const L = [0, 0, 2, 0, 2, 1, 1, 1, 1, 2, 0, 2];
    const parts = convexParts(L);
    expect(parts.length).toBe(2);
    for (const p of parts) expect(isConvex(p)).toBe(true);
    expect(parts.reduce((s, p) => s + polyArea(p), 0)).toBeCloseTo(3, 9);
  });

  test("subtractConvex leaves the area outside", () => {
    const sq = [0, 0, 4, 0, 4, 4, 0, 4];
    const hole = [1, 1, 2, 1, 2, 2, 1, 2];
    const out = subtractConvex(sq, hole);
    expect(out.reduce((s, p) => s + polyArea(p), 0)).toBeCloseTo(15, 9);
    expect(subtractConvex(hole, sq)).toEqual([]);
  });
});
