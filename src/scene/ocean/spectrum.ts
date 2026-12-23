import type { OceanSettings } from './settings';

const G = 9.81;

/** One spectral component as a travelling wave: height = amp·cos(k·x − ωt + phase). */
export interface Wave {
  kx: number;
  kz: number;
  omega: number;
  amp: number;
  phase: number;
}

export interface Spectrum {
  /**
   * Initial spectrum for all cascades side by side (width 3N, height N), RGBA float:
   * (h0(k).re, h0(k).im, h0(−k).re, h0(−k).im). Indices use standard FFT ordering (0 = DC).
   */
  h0: Float32Array;
  /** The strongest components of the swell and wave cascades, for floating objects on the CPU. */
  waves: Wave[];
  /** Significant wave height (4·σ) of the whole spectrum, metres. */
  significantHeight: number;
}

function gaussianSource(seed: number) {
  let s = seed;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  return () => {
    const u = Math.max(1e-12, rand()), v = rand();
    const r = Math.sqrt(-2 * Math.log(u));
    return [r * Math.cos(2 * Math.PI * v), r * Math.sin(2 * Math.PI * v)] as const;
  };
}

/**
 * JONSWAP frequency spectrum S(ω) parameterised by the peak wavelength (which fixes ωp) and the
 * wind speed. The fetch is whatever distance produces that peak at that wind (Hasselmann et al. 1973),
 * and the Phillips constant α follows from the fetch, so stronger wind gives taller waves.
 */
function jonswap(s: OceanSettings) {
  const U = Math.max(0.5, s.windSpeed);
  const wp = Math.sqrt(G * ((2 * Math.PI) / s.dominantWavelength));
  const fetch = (22 ** 3 * G * G) / (U * wp ** 3);
  const alpha = 0.076 * Math.pow((U * U) / (fetch * G), 0.22);
  const gamma = s.peakEnhancement;
  return (w: number) => {
    if (w <= 0) return 0;
    const sigma = w <= wp ? 0.07 : 0.09;
    const r = Math.exp(-((w - wp) ** 2) / (2 * sigma * sigma * wp * wp));
    return ((alpha * G * G) / w ** 5) * Math.exp(-1.25 * (wp / w) ** 4) * Math.pow(gamma, r);
  };
}

/** cos^(2s)(Δθ/2) directional spreading, normalised to integrate to 1 over the circle. */
function spreading(s: OceanSettings) {
  const exp = 2 * s.spread;
  let integral = 0;
  const steps = 2048;
  for (let i = 0; i < steps; i++) {
    const th = -Math.PI + ((i + 0.5) / steps) * 2 * Math.PI;
    integral += Math.pow(Math.abs(Math.cos(th / 2)), exp);
  }
  const norm = 1 / ((integral * 2 * Math.PI) / steps);
  return (theta: number) => {
    let d = theta - s.windDirection;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    return norm * Math.pow(Math.abs(Math.cos(d / 2)), exp);
  };
}

/** Builds the initial complex amplitudes h0(k) for every cascade (Tessendorf 2001). */
export function buildSpectrum(s: OceanSettings, keepWaves = 200): Spectrum {
  const N = s.resolution;
  const W = N * s.cascades.length;
  const h0 = new Float32Array(W * N * 4);
  const S = jonswap(s);
  const D = spreading(s);
  const gauss = gaussianSource(s.seed);
  const candidates: Wave[] = [];
  let variance = 0;

  s.cascades.forEach((c, ci) => {
    const dk = (2 * Math.PI) / c.size;
    const kMin = c.maxWavelength === Infinity ? 0 : (2 * Math.PI) / c.maxWavelength;
    const kMax = c.minWavelength <= 0 ? Infinity : (2 * Math.PI) / c.minWavelength;
    const amp = new Float32Array(N * N * 2);
    for (let m = 0; m < N; m++) {
      for (let n = 0; n < N; n++) {
        const [gr, gi] = gauss();
        // Nyquist row/column and DC don't pair into real waves; leave them empty.
        if (n === N / 2 || m === N / 2 || (n === 0 && m === 0)) continue;
        const kx = (n < N / 2 ? n : n - N) * dk;
        const kz = (m < N / 2 ? m : m - N) * dk;
        const k = Math.hypot(kx, kz);
        if (k < kMin || k >= kMax) continue;
        const w = Math.sqrt(G * k);
        // S(k,θ) = S(ω)·D(θ)·(dω/dk)/k, times the cell area dk².
        const cellVariance = (S(w) * D(Math.atan2(kz, kx)) * (G / (2 * w)) / k) * dk * dk * s.amplitude * s.amplitude;
        // With the conjugate partner at −k, each entry becomes one real wave of amplitude 2|h0|.
        const a = 0.5 * Math.sqrt(cellVariance);
        const i = (m * N + n) * 2;
        amp[i] = gr * a;
        amp[i + 1] = gi * a;
        variance += cellVariance;
        if (ci < 2) candidates.push({ kx, kz, omega: w, amp: 2 * Math.hypot(amp[i], amp[i + 1]), phase: Math.atan2(amp[i + 1], amp[i]) });
      }
    }
    for (let m = 0; m < N; m++) {
      for (let n = 0; n < N; n++) {
        const i = (m * N + n) * 2;
        const j = ((((N - m) % N) * N) + ((N - n) % N)) * 2;
        const o = (m * W + ci * N + n) * 4;
        h0[o] = amp[i];
        h0[o + 1] = amp[i + 1];
        h0[o + 2] = amp[j];
        h0[o + 3] = amp[j + 1];
      }
    }
  });

  candidates.sort((a, b) => b.amp - a.amp);
  return { h0, waves: candidates.slice(0, keepWaves), significantHeight: 4 * Math.sqrt(variance) };
}
