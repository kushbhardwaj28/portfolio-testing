import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_ENVIRONMENT, LIMITS, type EnvironmentSettings, type EnvironmentSource } from '../scene/environment/settings';
import { clockHours, fetchConditions, sceneHours, type LiveConditions } from './weather';

const KEY = 'still-water:environment';
const REFRESH_MS = 15 * 60 * 1000;

interface Saved {
  env: EnvironmentSettings;
  source: EnvironmentSource;
  /** Rounded to ~1 km; only ever sent to the weather service. */
  coords?: { lat: number; lon: number };
}

export type LiveStatus = { state: 'idle' } | { state: 'locating' } | { state: 'loading' } | { state: 'ok'; conditions: LiveConditions } | { state: 'error'; message: string };

function load(): Saved {
  const fallback: Saved = { env: { ...DEFAULT_ENVIRONMENT, timeOfDay: clockHours() }, source: 'clock' };
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return fallback;
    const saved = JSON.parse(raw) as Partial<Saved> & Partial<EnvironmentSettings>;
    // older saves stored the settings at the top level
    const src = (saved.env ?? saved) as Partial<EnvironmentSettings>;
    const env = { ...DEFAULT_ENVIRONMENT };
    for (const k of Object.keys(LIMITS) as (keyof EnvironmentSettings)[]) {
      const v = src[k];
      if (typeof v === 'number' && Number.isFinite(v)) env[k] = Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], v));
    }
    const source: EnvironmentSource = saved.source === 'live' || saved.source === 'clock' ? saved.source : 'manual';
    if (source === 'clock') env.timeOfDay = clockHours();
    return { env, source, coords: saved.coords };
  } catch {
    return fallback;
  }
}

function locate(): Promise<{ lat: number; lon: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) { reject(new Error('Location is not available in this browser')); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: Math.round(p.coords.latitude * 100) / 100, lon: Math.round(p.coords.longitude * 100) / 100 }),
      (e) => reject(new Error(e.code === e.PERMISSION_DENIED ? 'Location permission was declined' : 'Could not find your location')),
      { maximumAge: 30 * 60 * 1000, timeout: 15000, enableHighAccuracy: false },
    );
  });
}

/**
 * The scene's conditions and where they come from:
 *  - 'clock' (default): time of day follows the visitor's clock; other settings as saved.
 *  - 'live': time follows the real sun where they are, wind and cloud come from local weather.
 *  - 'manual': whatever the sliders say. Moving any slider switches to manual.
 * Settings and the source are remembered in this browser when storage is available.
 */
export function useEnvironment() {
  const [saved, setSaved] = useState<Saved>(load);
  const [live, setLive] = useState<LiveStatus>({ state: 'idle' });
  const liveRef = useRef<LiveConditions | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try { window.localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* storage unavailable: settings last for this visit */ }
  }, [saved]);

  const applyLive = useCallback((c: LiveConditions, coords: { lat: number; lon: number }) => {
    liveRef.current = c;
    setLive({ state: 'ok', conditions: c });
    setSaved((s) => ({
      source: 'live',
      coords,
      env: { ...s.env, windSpeed: c.windSpeed, windDirection: c.windDirection, cloudCover: c.cloudCover, timeOfDay: sceneHours(c.sun) },
    }));
  }, []);

  const refresh = useCallback(async (coords: { lat: number; lon: number }) => {
    abortRef.current?.abort();
    const ctrl = (abortRef.current = new AbortController());
    setLive({ state: 'loading' });
    try {
      applyLive(await fetchConditions(coords.lat, coords.lon, ctrl.signal), coords);
    } catch (e) {
      if (ctrl.signal.aborted) return;
      setLive({ state: 'error', message: e instanceof Error ? e.message : 'Could not load the weather' });
    }
  }, [applyLive]);

  /** Ask for the visitor's location (the browser prompts once) and switch to live conditions. */
  const startLiveWeather = useCallback(async () => {
    setLive({ state: 'locating' });
    try {
      await refresh(await locate());
    } catch (e) {
      setLive({ state: 'error', message: e instanceof Error ? e.message : 'Could not find your location' });
    }
  }, [refresh]);

  /** Go back to following the visitor's clock (wind and cloud stay as they are). */
  const followClock = useCallback(() => {
    abortRef.current?.abort();
    liveRef.current = null;
    setLive({ state: 'idle' });
    setSaved((s) => ({ ...s, source: 'clock', env: { ...s.env, timeOfDay: clockHours() } }));
  }, []);

  const update = useCallback((patch: Partial<EnvironmentSettings>) => {
    abortRef.current?.abort();
    setSaved((s) => ({ ...s, source: 'manual', env: { ...s.env, ...patch } }));
  }, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    liveRef.current = null;
    setLive({ state: 'idle' });
    setSaved({ source: 'clock', env: { ...DEFAULT_ENVIRONMENT, timeOfDay: clockHours() } });
  }, []);

  // resume live weather on a later visit, but only if permission was already granted (no prompt)
  const { source, coords } = saved;
  useEffect(() => {
    if (source !== 'live' || !coords || liveRef.current) return;
    let cancelled = false;
    const resume = () => { if (!cancelled) void refresh(coords); };
    if (navigator.permissions?.query) {
      navigator.permissions.query({ name: 'geolocation' as PermissionName })
        .then((p) => { if (p.state === 'granted') resume(); else if (!cancelled) setSaved((s) => ({ ...s, source: 'clock' })); })
        .catch(resume);
    } else resume();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // keep time moving with the clock or the real sun, and refresh the weather every 15 minutes
  useEffect(() => {
    if (source === 'manual') return;
    const tick = () => {
      const c = liveRef.current;
      setSaved((s) => ({ ...s, env: { ...s.env, timeOfDay: source === 'live' && c ? sceneHours(c.sun) : clockHours() } }));
      if (source === 'live' && c && coords && Date.now() - c.fetchedAt > REFRESH_MS) void refresh(coords);
    };
    const id = window.setInterval(tick, 60 * 1000);
    return () => window.clearInterval(id);
  }, [source, coords, refresh]);

  useEffect(() => () => abortRef.current?.abort(), []);

  return { env: saved.env, source, live, update, reset, startLiveWeather, followClock };
}
