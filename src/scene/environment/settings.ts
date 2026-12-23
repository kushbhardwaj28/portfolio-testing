/**
 * Everything about the world that can change at runtime. Phase 1 edits it from the controls
 * panel; later it can be preset from real weather data for the visitor's location.
 */
export interface EnvironmentSettings {
  /** Local time of day in hours, 0-24. Drives the sun, sky, light and water colour. */
  timeOfDay: number;
  /** Wind speed in m/s. Drives the wave spectrum: stronger wind, longer and taller waves. */
  windSpeed: number;
  /** Direction the wind blows toward, degrees (0 = screen-right, 90 = away from the viewer). */
  windDirection: number;
  /** Multiplier on the number of fish in every school. */
  fishDensity: number;
  /** Fraction of the sky covered by cloud, 0-1: greyer sky, dimmer sun, less light underwater. */
  cloudCover: number;
}

/** Where the current settings come from: the visitor's clock, live local weather, or the sliders. */
export type EnvironmentSource = 'clock' | 'live' | 'manual';

export const DEFAULT_ENVIRONMENT: EnvironmentSettings = {
  timeOfDay: 15.5,
  windSpeed: 6,
  windDirection: 19,
  fishDensity: 1,
  cloudCover: 0.25,
};

export const LIMITS = {
  timeOfDay: [0, 24],
  windSpeed: [0.5, 14],
  windDirection: [0, 360],
  fishDensity: [0.25, 2.5],
  cloudCover: [0, 1],
} as const;

/**
 * Peak wavelength of a wind sea for a given wind speed. A fully developed sea peaks at
 * λ ≈ 0.83·U²; this uses a younger, still-growing sea (≈ 0.6·U²) so moderate winds give the
 * 20 m swell the scene was tuned with, clamped to what the cascades can represent.
 */
export function dominantWavelengthFor(windSpeed: number): number {
  return Math.min(110, Math.max(4, 0.6 * windSpeed * windSpeed));
}

const BEAUFORT: [number, string][] = [
  [0.5, 'Calm'], [1.6, 'Light air'], [3.4, 'Light breeze'], [5.5, 'Gentle breeze'], [8, 'Moderate breeze'],
  [10.8, 'Fresh breeze'], [13.9, 'Strong breeze'], [17.2, 'Near gale'], [Infinity, 'Gale'],
];

/** Beaufort description of a wind speed in m/s. */
export function beaufort(windSpeed: number): string {
  return BEAUFORT.find(([max]) => windSpeed < max)![1];
}

export function formatTime(hours: number): string {
  const h = Math.floor(hours) % 24, m = Math.round((hours - Math.floor(hours)) * 60) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

const COMPASS = ['E', 'ENE', 'NE', 'NNE', 'N', 'NNW', 'NW', 'WNW', 'W', 'WSW', 'SW', 'SSW', 'S', 'SSE', 'SE', 'ESE'];
/** Scene direction (0 = screen-right, 90 = away from the viewer) as a compass point, treating "away" as north. */
export function compass(deg: number): string {
  return COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}
