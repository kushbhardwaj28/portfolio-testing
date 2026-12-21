import type { CSSProperties } from 'react';
import type { Portfolio } from '../../data/types';
import { durationLabel, monthLabel, monthsIn } from '../../lib/career';
import { Panel, Tags } from '../Panel';

export function Career({ data, depth }: { data: Portfolio['career']; depth: number }) {
  const months = data.jobs.map(monthsIn);
  const total = months.reduce((a, b) => a + b, 0);
  return (
    <Panel id="career" label={data.label} title={data.title} depth={depth} tall>
      <div className="jobs">
        {data.jobs.map((job, i) => (
          <article key={`${job.company}-${job.start}`} className="job" style={{ '--acc': job.accent } as CSSProperties}>
            <div className="when">
              <span>{monthLabel(job.start)} &ndash; {monthLabel(job.end)} &middot; {job.location}</span>
              {job.end ? <span>{durationLabel(months[i])}</span> : <span className="now">Now</span>}
            </div>
            <h3>{job.title}</h3>
            <div className="co">{job.company}</div>
            <div className="tenure" title={`${durationLabel(months[i])} of ${durationLabel(total)}`}>
              <i style={{ width: `${(months[i] / total) * 100}%` }} />
            </div>
            <p>{job.summary}</p>
            <Tags items={job.tags} />
          </article>
        ))}
      </div>
    </Panel>
  );
}
