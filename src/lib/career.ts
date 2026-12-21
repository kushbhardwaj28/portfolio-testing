import type { Job } from '../data/types';

function parseMonth(ym: string): number {
  const [y, m] = ym.split('-').map(Number);
  return y * 12 + (m - 1);
}

function nowMonth(): number {
  const d = new Date();
  return d.getFullYear() * 12 + d.getMonth();
}

export function monthsIn(job: Job): number {
  return Math.max(1, (job.end ? parseMonth(job.end) : nowMonth()) - parseMonth(job.start));
}

/** "7 mos", "5 yrs", "1.9 yrs" */
export function durationLabel(months: number): string {
  if (months < 12) return `${months} mo${months === 1 ? '' : 's'}`;
  const years = months / 12;
  return Number.isInteger(years) ? `${years} yr${years === 1 ? '' : 's'}` : `${years.toFixed(1)} yrs`;
}

/** "2026-02" → "02/2026" */
export function monthLabel(ym: string | null): string {
  if (!ym) return 'present';
  const [y, m] = ym.split('-');
  return `${m}/${y}`;
}
