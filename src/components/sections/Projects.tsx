import type { Portfolio } from '../../data/types';
import { Panel, Tags } from '../Panel';

export function Projects({ data, depth }: { data: Portfolio['projects']; depth: number }) {
  return (
    <Panel id="projects" label={data.label} title={data.title} depth={depth} tall>
      <div className="projects">
        {data.items.map((p) => (
          <article key={p.name} className={`proj${p.featured ? ' feat' : ''}`}>
            <div className="where">{p.featured ? `Featured · ${p.where}` : p.where}</div>
            <h3>
              {p.link ? <a href={p.link} target="_blank" rel="noreferrer">{p.name} <span aria-hidden="true">&#8599;</span></a> : p.name}
            </h3>
            <p>{p.summary}</p>
            <Tags items={p.tags} />
          </article>
        ))}
      </div>
    </Panel>
  );
}
