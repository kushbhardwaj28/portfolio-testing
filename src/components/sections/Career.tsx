import type { CSSProperties } from 'react';
import type { Portfolio } from '../../data/types';
import { durationLabel, monthLabel, monthsIn } from '../../lib/career';
import { Panel, Tags } from '../Panel';

export function Career({ data }: { data: Portfolio['career'] }) {
  const months = data.jobs.map(monthsIn);
  const total = months.reduce((a, b) => a + b, 0);
  return (
    <Panel id="career" label={data.label} title={data.title} tall>
      <div className="tenure" title={durationLabel(total)}>
        {months.map((month, i) => (
            <div key={`${data.jobs[i].company}-${data.jobs[i].start}`} style={{ '--acc': data.jobs[i].accent, width: `${(month / total) * 100}%`} as CSSProperties}>
                <i />
            </div>
        ))}
      </div>
      <div className="jobs">
        {data.jobs.map((job, i) => (
          <article key={`${job.company}-${job.start}`} className="job" style={{ '--acc': job.accent } as CSSProperties}>
            <div className="when">
              <span>{monthLabel(job.start)} &ndash; {monthLabel(job.end)} &middot; {job.location}</span>
              {job.end ? <span>{durationLabel(months[i])}</span> : <span className="now">Now</span>}
            </div>
            <h3>{job.title}</h3>
            <div className="co">{job.company}</div>
            <p>{job.summary}</p>
            <Tags items={job.tags} />
          </article>
        ))}
      </div>
    </Panel>
  );
}
