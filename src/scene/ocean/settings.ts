/** One FFT band. Each cascade simulates a square, seamlessly tiling patch of ocean. */
export interface CascadeSettings {
  /** Side of the simulated patch in metres. */
  size: number;
  /** This cascade only carries waves with wavelengths in [minWavelength, maxWavelength). */
  minWavelength: number;
  maxWavelength: number;
}

export interface FoamSettings {
  /** Foam appears where the surface Jacobian (how much it is being squeezed) drops below this. */
  threshold: number;
  /** How quickly foam saturates once the threshold is crossed. */
  gain: number;
  /** Seconds for foam to fade to ~37% once the wave has passed. */
  decay: number;
  /** Strength of the lacy procedural foam left behind on the surface (0-1). */
  surface: number;
}

export interface OceanSettings {
  /** FFT resolution per cascade (power of two). */
  resolution: number;
  /** Swell, waves, ripples. */
  cascades: [CascadeSettings, CascadeSettings, CascadeSettings];
  /** Peak wavelength of the JONSWAP spectrum, metres. Sets the size of the dominant swell directly. */
  dominantWavelength: number;
  /** Wind speed 10 m above the sea, m/s. Sets how energetic (tall) the sea is for that wavelength. */
  windSpeed: number;
  /** Direction the wind blows toward, radians (0 = +x, screen-right in the opening shot). */
  windDirection: number;
  /** Directional spreading exponent: higher = waves more aligned with the wind. */
  spread: number;
  /** JONSWAP peak enhancement (gamma). 1 = Pierson-Moskowitz, 3.3 = typical developing sea. */
  peakEnhancement: number;
  /** Overall height multiplier on top of the physical spectrum. */
  amplitude: number;
  /** Horizontal (choppy) displacement: sharpens crests and drives Jacobian foam. */
  choppiness: number;
  /** Playback speed of the simulation. */
  timeScale: number;
  foam: FoamSettings;
  /** Random seed for the spectrum's phases. */
  seed: number;
}

export const DEFAULT_OCEAN: OceanSettings = {
  resolution: 256,
  cascades: [
    { size: 250, minWavelength: 12, maxWavelength: Infinity },
    { size: 40, minWavelength: 1.6, maxWavelength: 12 },
    { size: 9, minWavelength: 0, maxWavelength: 1.6 },
  ],
  dominantWavelength: 20,
  windSpeed: 6,
  windDirection: 0.34,
  spread: 8,
  peakEnhancement: 3.3,
  amplitude: 1,
  choppiness: 0.9,
  timeScale: 0.85,
  foam: { threshold: 0.62, gain: 3.0, decay: 2.4, surface: 0.3 },
  seed: 11,
};
