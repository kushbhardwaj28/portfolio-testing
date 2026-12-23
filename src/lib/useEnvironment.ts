import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_ENVIRONMENT, LIMITS, type EnvironmentSettings } from '../scene/environment/settings';

const KEY = 'still-water:environment';

function load(): EnvironmentSettings {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_ENVIRONMENT;
    const saved = JSON.parse(raw) as Partial<EnvironmentSettings>;
    const out = { ...DEFAULT_ENVIRONMENT };
    for (const k of Object.keys(LIMITS) as (keyof EnvironmentSettings)[]) {
      const v = saved[k];
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], v));
    }
    return out;
  } catch {
    return DEFAULT_ENVIRONMENT;
  }
}

/** The visitor's environment settings, remembered in this browser (when storage is available). */
export function useEnvironment() {
  const [env, setEnv] = useState<EnvironmentSettings>(load);
  useEffect(() => {
    try { window.localStorage.setItem(KEY, JSON.stringify(env)); } catch { /* storage unavailable: settings last for this visit */ }
  }, [env]);
  const update = useCallback((patch: Partial<EnvironmentSettings>) => setEnv((e) => ({ ...e, ...patch })), []);
  const reset = useCallback(() => setEnv(DEFAULT_ENVIRONMENT), []);
  return { env, update, reset };
}
