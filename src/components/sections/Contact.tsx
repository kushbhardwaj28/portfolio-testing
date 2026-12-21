import { useEffect, useRef, useState } from 'react';
import type { Portfolio } from '../../data/types';
import { Panel } from '../Panel';

export function Contact({ data, name, depth }: { data: Portfolio['contact']; name: string; depth: number }) {
  const [copyLabel, setCopyLabel] = useState('Copy');
  const addrRef = useRef<HTMLElement>(null);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    const selectIt = () => {
      const sel = window.getSelection();
      if (!sel || !addrRef.current) return;
      const r = document.createRange();
      r.selectNodeContents(addrRef.current);
      sel.removeAllRanges();
      sel.addRange(r);
      setCopyLabel('Selected');
    };
    try {
      await navigator.clipboard.writeText(data.email);
      setCopyLabel('Copied');
    } catch {
      selectIt();
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopyLabel('Copy'), 1800);
  };

  return (
    <Panel id="contact" label={data.label} title={data.title} depth={depth} className="contact">
      <p>{data.blurb}</p>
      <div className="mail">
        <code ref={addrRef}>{data.email}</code>
        <button className="btn" type="button" onClick={copy} aria-live="polite">{copyLabel}</button>
      </div>
      <div className="actions">
        <a className="btn primary" href={`mailto:${data.email}`}>Email me</a>
        {data.links.map((l) => (
          <a key={l.url} className="btn" href={l.url} target="_blank" rel="noreferrer">{l.label}</a>
        ))}
      </div>
      <div className="foot">&copy; {new Date().getFullYear()} {name}</div>
    </Panel>
  );
}
