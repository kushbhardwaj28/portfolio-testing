import { useEffect, useId, useRef, useState } from 'react';
import type { LiveStatus } from '../lib/useEnvironment';
import { beaufort, compass, formatTime, LIMITS, type EnvironmentSettings, type EnvironmentSource } from '../scene/environment/settings';

interface Props {
  env: EnvironmentSettings;
  source: EnvironmentSource;
  live: LiveStatus;
  onChange: (patch: Partial<EnvironmentSettings>) => void;
  onReset: () => void;
  onLiveWeather: () => void;
  onFollowClock: () => void;
}

function statusText(source: EnvironmentSource, live: LiveStatus): string {
  if (live.state === 'locating') return 'Finding your location…';
  if (live.state === 'loading') return 'Loading local weather…';
  if (live.state === 'error') return live.message;
  if (source === 'live') return 'Live: your local sun and weather';
  if (source === 'clock') return 'Following your clock';
  return 'Set by hand';
}

const SettingsIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

function Slider(props: {
  label: string; value: number; min: number; max: number; step: number; display: string;
  onChange: (v: number) => void; className?: string;
}) {
  const id = useId();
  return (
    <div className="env-row">
      <div className="env-row-head">
        <label htmlFor={id}>{props.label}</label>
        <output htmlFor={id}>{props.display}</output>
      </div>
      <input
        id={id}
        className={props.className}
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        aria-valuetext={props.display}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </div>
  );
}

/**
 * Live controls for the world: time of day, wind (which shapes the waves) and how many fish swim.
 * Collapsed to a small round button in the corner until opened.
 */
export function EnvironmentPanel({ env, source, live, onChange, onReset, onLiveWeather, onFollowClock }: Props) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="env">
      {open && (
        <section id={panelId} className="env-panel" aria-label="Scene controls">
          <div className="env-title">Conditions</div>
          <p className={`env-status${live.state === 'error' ? ' env-status--error' : ''}`} role="status">
            <span className={`env-dot env-dot--${live.state === 'error' ? 'error' : source}`} aria-hidden="true" />
            {statusText(source, live)}
          </p>
          <Slider
            label="Time of day" className="env-time"
            value={env.timeOfDay} min={LIMITS.timeOfDay[0]} max={LIMITS.timeOfDay[1]} step={0.25}
            display={formatTime(env.timeOfDay)}
            onChange={(v) => onChange({ timeOfDay: v })}
          />
          <Slider
            label="Wind speed"
            value={env.windSpeed} min={LIMITS.windSpeed[0]} max={LIMITS.windSpeed[1]} step={0.5}
            display={`${env.windSpeed.toFixed(1)} m/s · ${beaufort(env.windSpeed)}`}
            onChange={(v) => onChange({ windSpeed: v })}
          />
          <Slider
            label="Wind direction"
            value={env.windDirection} min={LIMITS.windDirection[0]} max={LIMITS.windDirection[1]} step={5}
            display={`toward ${compass(env.windDirection)}`}
            onChange={(v) => onChange({ windDirection: v })}
          />
          <Slider
            label="Cloud cover"
            value={env.cloudCover} min={LIMITS.cloudCover[0]} max={LIMITS.cloudCover[1]} step={0.05}
            display={`${Math.round(env.cloudCover * 100)}%`}
            onChange={(v) => onChange({ cloudCover: v })}
          />
          <Slider
            label="Fish"
            value={env.fishDensity} min={LIMITS.fishDensity[0]} max={LIMITS.fishDensity[1]} step={0.25}
            display={`${env.fishDensity.toFixed(2).replace(/\.?0+$/, '')}×`}
            onChange={(v) => onChange({ fishDensity: v })}
          />
          <div className="env-actions">
            <button type="button" className="env-btn env-btn--primary" onClick={onLiveWeather}
              disabled={live.state === 'locating' || live.state === 'loading'}>
              {source === 'live' ? 'Refresh local weather' : 'Use my local weather'}
            </button>
            {source !== 'clock' && <button type="button" className="env-btn" onClick={onFollowClock}>Follow my clock</button>}
            <button type="button" className="env-btn" onClick={onReset}>Reset</button>
          </div>
          <p className="env-note">Local weather asks for your location and sends only rough coordinates to Open-Meteo.</p>
        </section>
      )}
      <button
        ref={buttonRef}
        type="button"
        className="env-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? 'Hide scene controls' : 'Show scene controls'}
        title="Scene controls"
        onClick={() => setOpen((o) => !o)}
      >
        <SettingsIcon />
      </button>
    </div>
  );
}
