import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { Profile } from '../data/types';

interface Props {
  profile: Profile;
  /** Where the fishing line meets the water in the opening shot; the card hangs just below it. */
  anchor: { x: number; y: number } | null;
}

export function Intro({ profile, anchor }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties | undefined>(undefined);

  useLayoutEffect(() => {
    const place = () => {
      const el = ref.current;
      if (!el || !anchor) return;
      const vw = window.innerWidth, vh = window.innerHeight;
      const w = el.offsetWidth, h = el.offsetHeight;
      const meterRoom = vw > 1000 ? 190 : 80;
      const left = vw < 720 ? 16 : Math.min(Math.max(16, anchor.x - 24), vw - w - meterRoom);
      const top = Math.max(24, Math.min(anchor.y + 34, vh - h - 70));
      setPos({ left, top });
    };
    place();
    window.addEventListener('resize', place);
    document.fonts?.ready.then(place).catch(() => undefined);
    return () => window.removeEventListener('resize', place);
  }, [anchor]);

  return (
    <div ref={ref} className={`intro${pos ? '' : ' intro--fallback'}`} style={pos}>
      <div className="hi">{profile.greeting}</div>
      <h1>{profile.name}</h1>
      <p>{profile.summary}</p>
      <div className="cue">{profile.cue} &darr;</div>
    </div>
  );
}
