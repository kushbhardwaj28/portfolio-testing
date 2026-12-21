import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { depthAtScroll } from '../lib/dive';
import type { StopLayout } from '../lib/useSectionStops';

interface Props {
  layout: StopLayout;
}

const TICK_EVERY_M = 5;

/**
 * The page's navigation: a vertical gauge on the right edge. The knob shows the hook's depth and
 * can be dragged; clicking the track jumps there; each section has a labelled stop.
 * Keyboard on the knob: arrows nudge, Page Up/Down jump between sections, Home/End go to the ends.
 */
export function DepthMeter({ layout }: Props) {
  const { stops, maxScroll, viewportH } = layout;
  const trackRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [dragging, setDragging] = useState(false);
  const reduceMotion = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches, []);

  const ticks = useMemo(() => {
    const out: number[] = [];
    const maxDepth = depthAtScroll(maxScroll, viewportH, maxScroll);
    for (let m = TICK_EVERY_M; m < maxDepth; m += TICK_EVERY_M) {
      let lo = 0, hi = maxScroll;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        if (depthAtScroll(mid, viewportH, maxScroll) < m) lo = mid; else hi = mid;
      }
      out.push(lo / maxScroll);
    }
    return out;
  }, [maxScroll, viewportH]);

  useEffect(() => {
    const update = () => {
      const sy = window.scrollY;
      const f = Math.min(1, Math.max(0, sy / maxScroll));
      const depth = depthAtScroll(sy, viewportH, maxScroll);
      if (fillRef.current) fillRef.current.style.height = `${f * 100}%`;
      const knob = knobRef.current;
      if (knob) {
        knob.style.top = `${f * 100}%`;
        knob.textContent = `${depth.toFixed(1)} m`;
        knob.setAttribute('aria-valuenow', String(Math.round(f * 100)));
        knob.setAttribute('aria-valuetext', `${depth.toFixed(1)} metres down`);
      }
      let cur = 0;
      stops.forEach((s, i) => { if (sy >= s.y - viewportH * 0.35) cur = i; });
      setActive(cur);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [stops, maxScroll, viewportH]);

  const scrollToFrac = (f: number, smooth: boolean) => {
    const top = Math.min(1, Math.max(0, f)) * maxScroll;
    window.scrollTo({ top, behavior: smooth && !reduceMotion ? 'smooth' : 'auto' });
  };
  const fracFromPointer = (e: ReactPointerEvent) => {
    const r = trackRef.current!.getBoundingClientRect();
    return (e.clientY - r.top) / r.height;
  };
  const dragHandlers = {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      setDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
      scrollToFrac(fracFromPointer(e), false);
      e.preventDefault();
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      if (dragging) scrollToFrac(fracFromPointer(e), false);
    },
    onPointerUp: () => setDragging(false),
    onPointerCancel: () => setDragging(false),
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const sy = window.scrollY, f = sy / maxScroll;
    let cur = 0;
    stops.forEach((s, i) => { if (sy >= s.y - 2) cur = i; });
    switch (e.key) {
      case 'ArrowDown': case 'ArrowRight': scrollToFrac(f + 0.03, false); break;
      case 'ArrowUp': case 'ArrowLeft': scrollToFrac(f - 0.03, false); break;
      case 'PageDown': scrollToFrac(stops[Math.min(stops.length - 1, cur + 1)].frac, true); break;
      case 'PageUp': scrollToFrac(stops[Math.max(0, sy > stops[cur].y + 2 ? cur : cur - 1)].frac, true); break;
      case 'Home': scrollToFrac(0, true); break;
      case 'End': scrollToFrac(1, true); break;
      default: return;
    }
    e.preventDefault();
  };

  return (
    <nav className={`meter${dragging ? ' drag' : ''}`} aria-label="Depth meter: jump to a section">
      <div ref={trackRef} className="track" {...dragHandlers}>
        <div ref={fillRef} className="fill" />
        {ticks.map((f) => <div key={f} className="tick" style={{ top: `${f * 100}%` }} />)}
      </div>
      {stops.map((s, i) => (
        <button
          key={s.id}
          type="button"
          className={`stop${i === active ? ' on' : ''}${i < active ? ' passed' : ''}`}
          style={{ top: `${s.frac * 100}%` }}
          onClick={() => scrollToFrac(s.frac, true)}
          aria-current={i === active ? 'location' : undefined}
        >
          <span className="dot" />
          <span className="lbl"><b>{s.label}</b><i>{s.depth.toFixed(0)} m</i></span>
        </button>
      ))}
      <div
        ref={knobRef}
        className="knob"
        role="slider"
        tabIndex={0}
        aria-label="Depth"
        aria-valuemin={0}
        aria-valuemax={100}
        onKeyDown={onKeyDown}
        {...dragHandlers}
      />
    </nav>
  );
}
