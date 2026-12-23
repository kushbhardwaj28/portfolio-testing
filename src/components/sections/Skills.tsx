import type { Portfolio } from '../../data/types';
import { Panel, Tags } from '../Panel';

export function Skills({ data }: { data: Portfolio['skills'] }) {
  return (
    <Panel id="skills" label={data.label} title={data.title}>
      <div className="stats">
        {data.levels.map((s) => (
          <div key={s.name} className="stat">
            <div className="row">{s.name} <span>{s.level}</span></div>
            <div className="bar"><i style={{ width: `${s.value}%` }} /></div>
          </div>
        ))}
      </div>
      <Tags items={data.tags} />
    </Panel>
  );
}
