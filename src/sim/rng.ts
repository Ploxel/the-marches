// Seeded PRNG — mulberry32, a small well-known public-domain algorithm.
// Never use the built-in non-seeded random source anywhere in sim/
// (determinism/replay requirement).
/** A seeded generator whose position can be saved and restored (save files). */
export type Rng = (() => number) & { save(): number; restore(s: number): void };

export function createRng(seed: number): Rng {
  let state = seed;
  const next = function next(): number {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  } as Rng;
  next.save = () => state | 0;
  next.restore = (s: number) => {
    state = s | 0;
  };
  return next;
}
