// Seeded 2D value noise + fractal Brownian motion. Pure, deterministic,
// no Math.random — the seed fully determines the map (replay requirement).
import { createRng } from "../rng";

export type Noise2D = (x: number, y: number) => number;

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

// Value noise on an integer lattice with a hashed permutation table.
export function createValueNoise(seed: number): Noise2D {
  const rng = createRng(seed);
  const size = 256;
  const perm = new Uint8Array(size * 2);
  const values = new Float32Array(size);
  const order = Array.from({ length: size }, (_, i) => i);
  for (let i = size - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = order[i]!;
    order[i] = order[j]!;
    order[j] = tmp;
  }
  for (let i = 0; i < size * 2; i++) perm[i] = order[i % size]!;
  for (let i = 0; i < size; i++) values[i] = rng();

  const lattice = (ix: number, iy: number): number =>
    values[perm[(perm[ix & 255]! + iy) & 255]!]!;

  return (x, y) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = smooth(x - ix);
    const fy = smooth(y - iy);
    const a = lattice(ix, iy);
    const b = lattice(ix + 1, iy);
    const c = lattice(ix, iy + 1);
    const d = lattice(ix + 1, iy + 1);
    const top = a + (b - a) * fx;
    const bottom = c + (d - c) * fx;
    return top + (bottom - top) * fy; // 0..1
  };
}

// Sum of octaves, normalised back to 0..1.
export function fbm(noise: Noise2D, x: number, y: number, octaves: number): number {
  let amplitude = 1;
  let frequency = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x * frequency, y * frequency) * amplitude;
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2.03;
  }
  return sum / norm;
}
