// Minimal binary min-heap of (priority, value) pairs.
export class MinHeap {
  private prio: number[] = [];
  private vals: number[] = [];

  get size(): number {
    return this.vals.length;
  }

  push(priority: number, value: number): void {
    this.prio.push(priority);
    this.vals.push(value);
    let i = this.vals.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.prio[p]! <= this.prio[i]!) break;
      this.swap(i, p);
      i = p;
    }
  }

  pop(): number | undefined {
    const n = this.vals.length;
    if (n === 0) return undefined;
    const top = this.vals[0];
    const lastP = this.prio.pop()!;
    const lastV = this.vals.pop()!;
    if (n > 1) {
      this.prio[0] = lastP;
      this.vals[0] = lastV;
      let i = 0;
      const len = n - 1;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < len && this.prio[l]! < this.prio[m]!) m = l;
        if (r < len && this.prio[r]! < this.prio[m]!) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    const tp = this.prio[a]!;
    this.prio[a] = this.prio[b]!;
    this.prio[b] = tp;
    const tv = this.vals[a]!;
    this.vals[a] = this.vals[b]!;
    this.vals[b] = tv;
  }
}
