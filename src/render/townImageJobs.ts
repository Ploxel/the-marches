// The strategy map's queue of tile towns to build (one worker, one job at a time, nearest the view first).
import type { TileInput } from "./townTiles";
import type { TownImage } from "./tilePaint";
import TownWorker from "./townImage.worker?worker&inline";

export interface TownJob {
  id: string;
  input: Omit<TileInput, "isLand">;
  /** Water subcells round the town: 1 = water; outside the box is land. */
  water: { x0: number; y0: number; w: number; h: number; sub: number; bits: Uint8Array };
  /** Map tiles round the town that hold a river or lake: 1 = wet. */
  rivers: { x0: number; y0: number; w: number; h: number; bits: Uint8Array };
  maxPx: number;
  /** The map's land colour round the town (its ground is tinted toward it). */
  land: number;
}
export type TownJobResult =
  | { id: string; ok: true; k: number; cx: number; cy: number; image: TownImage; lights: Float32Array }
  | { id: string; ok: false; error?: string };

export class TownImageJobs {
  private worker: Worker | null = null;
  private busy: string | null = null;
  private queue = new Map<string, { job: () => TownJob; prio: number }>();
  private failed = new Set<string>();
  private done: (r: TownJobResult) => void;

  constructor(done: (r: TownJobResult) => void) {
    this.done = done;
  }

  /** Workers exist (a browser): otherwise the map keeps its own drawing. */
  get available(): boolean {
    return typeof Worker !== "undefined";
  }

  has(id: string): boolean {
    return this.busy === id || this.queue.has(id) || this.failed.has(id);
  }

  /** Ask for a town (lower prio first); the job is made only when its turn comes. */
  want(id: string, prio: number, job: () => TownJob): void {
    if (this.failed.has(id) || this.busy === id) return;
    this.queue.set(id, { job, prio });
  }

  /** Forget what was asked last frame and not started (the view moved). */
  clear(): void {
    this.queue.clear();
  }

  /** Start the next job if the worker is free. */
  pump(): void {
    if (this.busy || !this.queue.size || !this.available) return;
    let best: string | null = null, bp = Infinity;
    for (const [id, q] of this.queue) if (q.prio < bp) [best, bp] = [id, q.prio];
    const q = this.queue.get(best!)!;
    this.queue.delete(best!);
    if (!this.worker) {
      this.worker = new TownWorker();
      this.worker.onmessage = (e: MessageEvent<TownJobResult>) => {
        this.busy = null;
        if (!e.data.ok) {
          this.failed.add(e.data.id);
          if (e.data.error) console.warn("tile town failed", e.data.id, e.data.error);
        }
        this.done(e.data);
        this.pump();
      };
    }
    const job = q.job();
    this.busy = job.id;
    this.worker.postMessage(job, [job.water.bits.buffer, job.rivers.bits.buffer]);
  }
}
