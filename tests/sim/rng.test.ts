import { describe, expect, it } from "vitest";
import { createRng } from "../../src/sim/rng";

describe("createRng", () => {
  it("produces a number in [0,1) on each call", () => {
    const rng = createRng(42);
    for (let i = 0; i < 20; i++) {
      const value = rng();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("two instances with the same seed produce an identical sequence of 20 calls", () => {
    const rngA = createRng(1234);
    const rngB = createRng(1234);
    const sequenceA = Array.from({ length: 20 }, () => rngA());
    const sequenceB = Array.from({ length: 20 }, () => rngB());
    expect(sequenceA).toEqual(sequenceB);
  });

  it("two different seeds diverge within the first 5 calls", () => {
    const rngA = createRng(1);
    const rngB = createRng(2);
    const sequenceA = Array.from({ length: 5 }, () => rngA());
    const sequenceB = Array.from({ length: 5 }, () => rngB());
    expect(sequenceA).not.toEqual(sequenceB);
  });
});

describe("IntentQueue", () => {
  it("push then flush returns exactly the pushed intents in push order, leaving the queue empty", async () => {
    const { IntentQueue } = await import("../../src/sim/intents/IntentQueue");
    const queue = new IntentQueue();
    const intentA = { kind: "BroadAttack" as const, realmId: "e0", targetTile: { x: 0, y: 0 }, commitPct: 50 };
    const intentB = { kind: "BroadAttack" as const, realmId: "e1", targetTile: { x: 1, y: 1 }, commitPct: 25 };

    queue.push(intentA as any);
    queue.push(intentB as any);

    const flushed = queue.flush();
    expect(flushed).toEqual([intentA, intentB]);

    const secondFlush = queue.flush();
    expect(secondFlush).toEqual([]);
  });
});
