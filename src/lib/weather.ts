import { LIMITS } from '../scene/environment/settings';

/** Sunrise/sunset times (unix seconds) around today, for mapping real time onto the scene's day. */
export interface SunTimes {
  sunrise: number[];
  sunset: number[];
}

export interface LiveConditions {
  windSpeed: number;
  /** Scene direction the wind blows toward (0 = screen-right, 90 = away; north is "away"). */
  windDirection: number;
  cloudCover: number;
  sun: SunTimes | null;
  fetchedAt: number;
}

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));

/**
 * Current wind and cloud plus sunrise/sunset for a location, from Open-Meteo (free, no key).
 * Only the coordinates are sent. Meteorological wind direction is where the wind comes FROM,
 * clockwise from north; the scene wants where it blows TOWARD, counter-clockwise from east.
 */
export async function fetchConditions(lat: number, lon: number, signal?: AbortSignal): Promise<LiveConditions> {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: lat.toFixed(2),
    longitude: lon.toFixed(2),
    current: 'wind_speed_10m,wind_direction_10m,cloud_cover',
    daily: 'sunrise,sunset',
    wind_speed_unit: 'ms',
    timeformat: 'unixtime',
    timezone: 'auto',
    past_days: '1',
    forecast_days: '2',
  }).toString();
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Weather service answered ${res.status}`);
  const data = await res.json();
  const c = data.current ?? {};
  if (typeof c.wind_speed_10m !== 'number') throw new Error('Weather service returned no current conditions');
  const toward = ((c.wind_direction_10m ?? 0) + 180) % 360;
  const sunrise: number[] = (data.daily?.sunrise ?? []).filter((v: unknown) => typeof v === 'number');
  const sunset: number[] = (data.daily?.sunset ?? []).filter((v: unknown) => typeof v === 'number');
  return {
    windSpeed: clamp(c.wind_speed_10m, LIMITS.windSpeed),
    windDirection: (((90 - toward) % 360) + 360) % 360,
    cloudCover: clamp((c.cloud_cover ?? 25) / 100, LIMITS.cloudCover),
    sun: sunrise.length && sunset.length ? { sunrise, sunset } : null,
    fetchedAt: Date.now(),
  };
}

/** The visitor's clock as hours, 0-24. */
export function clockHours(now = new Date()): number {
  return now.getHours() + now.getMinutes() / 60;
}

/**
 * Map real time onto the scene's day so real sunrise lands on scene 06:00 and real sunset on 18:00
 * (the scene's sun crosses the horizon there). Falls back to the clock near the poles.
 */
export function sceneHours(sun: SunTimes | null, nowMs = Date.now()): number {
  if (!sun) return clockHours(new Date(nowMs));
  const now = nowMs / 1000;
  const events = [
    ...sun.sunrise.map((t) => ({ t, rise: true })),
    ...sun.sunset.map((t) => ({ t, rise: false })),
  ].sort((a, b) => a.t - b.t);
  for (let i = 0; i < events.length - 1; i++) {
    const a = events[i], b = events[i + 1];
    if (now < a.t || now >= b.t) continue;
    const f = (now - a.t) / (b.t - a.t);
    if (a.rise && !b.rise) return 6 + 12 * f;            // day
    if (!a.rise && b.rise) return (18 + 12 * f) % 24;    // night
  }
  return clockHours(new Date(nowMs));
}
