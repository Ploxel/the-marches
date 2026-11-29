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
}
