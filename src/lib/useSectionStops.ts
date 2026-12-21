import { useLayoutEffect, useState } from 'react';
import { depthAtScroll } from './dive';

export interface StopDef {
  id: string;
  label: string;
}

export interface Stop extends StopDef {
  /** Scroll position that centres the section in the viewport. */
  y: number;
  /** y as a fraction of the full scroll range (0 at the top, 1 at the bottom). */
  frac: number;
  /** Hook depth in metres at that scroll position. */
  depth: number;
}

export interface StopLayout {
  stops: Stop[];
  maxScroll: number;
  viewportH: number;
}

/**
 * Measures where each section sits in the scroll range and how deep the hook is there.
 * The first stop is always the very top and the last is always the very bottom.
 * Re-measures on resize, on font load and whenever the page height changes.
 */
export function useSectionStops(defs: StopDef[]): StopLayout {
  const [layout, setLayout] = useState<StopLayout>(() => ({
    stops: defs.map((d) => ({ ...d, y: 0, frac: 0, depth: 0 })),
    maxScroll: 1,
    viewportH: 1,
  }));

  useLayoutEffect(() => {
    const measure = () => {
      const vh = window.innerHeight;
      const max = Math.max(1, document.documentElement.scrollHeight - vh);
      const stops = defs.map((d, i) => {
        const el = document.getElementById(d.id);
        let y = 0;
        if (i === defs.length - 1) y = max;
        else if (i > 0 && el) y = el.offsetTop + el.offsetHeight / 2 - vh / 2;
        y = Math.min(max, Math.max(0, y));
        return { ...d, y, frac: y / max, depth: depthAtScroll(y, vh, max) };
      });
      setLayout((prev) =>
        prev.maxScroll === max && prev.viewportH === vh && prev.stops.every((s, i) => s.y === stops[i].y) ? prev : { stops, maxScroll: max, viewportH: vh },
      );
    };
    measure();
    window.addEventListener('resize', measure);
    const ro = new ResizeObserver(measure);
    ro.observe(document.body);
    document.fonts?.ready.then(measure).catch(() => undefined);
    return () => {
      window.removeEventListener('resize', measure);
      ro.disconnect();
    };
  }, [defs]);

  return layout;
}
