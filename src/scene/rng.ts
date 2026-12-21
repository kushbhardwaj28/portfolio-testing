/** Small seeded PRNG so the scene lays out identically on every load. */
export type Rand = () => number;

export function rng(seed: number): Rand {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}
