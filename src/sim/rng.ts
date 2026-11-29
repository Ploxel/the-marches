// Seeded PRNG — mulberry32, a small well-known public-domain algorithm.
// Never use the built-in non-seeded random source anywhere in sim/
// (determinism/replay requirement).
export function createRng(seed: number): () => number {
  let state = seed;
  return function next(): number {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
