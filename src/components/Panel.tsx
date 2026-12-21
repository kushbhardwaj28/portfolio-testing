import type { ReactNode } from 'react';

interface Props {
  id: string;
  label: string;
  title: string;
  /** Hook depth at this section, shown in the eyebrow. */
  depth: number;
  /** Long sections get more scroll room so the dive doesn't rush past them. */
  tall?: boolean;
  className?: string;
  children: ReactNode;
}

export function Panel({ id, label, title, depth, tall, className, children }: Props) {
  return (
    <section className={`sec${tall ? ' tall' : ''}`} id={id} aria-labelledby={`${id}-title`}>
      <div className={`panel${className ? ` ${className}` : ''}`}>
        <div className="eyebrow">
          <span>{label}</span>
          <span>{depth.toFixed(0)} m down</span>
        </div>
        <h2 id={`${id}-title`}>{title}</h2>
        {children}
      </div>
    </section>
  );
}

export function Tags({ items }: { items: string[] }) {
  return (
    <div className="tags">
      {items.map((t) => <span key={t}>{t}</span>)}
    </div>
  );
}
