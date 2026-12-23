import type { Portfolio } from '../../data/types';
import { Panel } from '../Panel';

export function About({ data }: { data: Portfolio['about'] }) {
  return (
    <Panel id="about" label={data.label} title={data.title}>
      {data.paragraphs.map((p, i) => (
        <p key={i}>{p.lead && <b>{p.lead} </b>}{p.text}</p>
      ))}
      <div className="facts">
        {data.facts.map((f) => (
          <div key={f.label}><span>{f.label}</span><strong>{f.value}</strong></div>
        ))}
      </div>
    </Panel>
  );
}
