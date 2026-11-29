import type { Intent } from "./Intent";

// This tick's Intent buffer. push() during the frame; flush() returns and
// clears — called once per fixed-tick step (01-RESEARCH.md Pattern 2).
export class IntentQueue {
  private queue: Intent[] = [];

  push(intent: Intent): void {
    this.queue.push(intent);
  }

  flush(): Intent[] {
    const flushed = this.queue;
    this.queue = [];
    return flushed;
  }

  // Added in 01-06: non-mutating read of what's currently queued, without
  // flushing it. tick.ts's accumulator needs this to determine which AI
  // realms are the target/source of an already-queued attack THIS tick
  // (e.g. a human player's UI click queued before the tick fired) so it can
  // skip handing them a "turnPassedPeaceful" attitude bonus in the same
  // step that also declares who got the "attacked" follow-up.
  peek(): readonly Intent[] {
    return this.queue;
  }
}
