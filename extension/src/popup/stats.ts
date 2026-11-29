import type { Application } from '../tracker/store';

// The pipeline an application moves down: applied, a recruiter's screen (or an assessment), interviews, then an offer or a no.
export const BUCKETS = ['Applied', 'Screen', 'Interview', 'Offer', 'Rejected'] as const;
export type Bucket = (typeof BUCKETS)[number];
/** The statuses the log offers, in pipeline order. */
export const STATUSES = ['Applied', 'Screen', 'Assessment', 'Interview Scheduled', 'Interview Completed', 'Offer', 'Rejected', 'Withdrawn'];

// Local calendar days, the form the tracker stores dates in (store.ts `today`).
export const daysAgo = (today: Date, n: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - n).toLocaleDateString('en-CA');

/** Applications dated within the 7 days ending today (today included). */
export function countThisWeek(apps: Application[], today: Date): number {
  const from = daysAgo(today, 6), to = daysAgo(today, 0);
  return apps.filter((a) => a.date >= from && a.date <= to).length;
}

/** Counts per day for the last `days` days, oldest first. */
export const perDay = (apps: Application[], today: Date, days = 14) =>
  Array.from({ length: days }, (_, i) => {
    const date = daysAgo(today, days - 1 - i);
    return { date, count: apps.filter((a) => a.date === date).length };
  });

/** The log's longer statuses fold in: "Interview Scheduled" is an Interview, an Assessment or phone screen a Screen;
 * Withdrawn, none or unknown count as Applied. */
export const bucket = (status: string | undefined): Bucket => {
  const t = status?.trim().toLowerCase() ?? '';
  if (/^interview/.test(t)) return 'Interview';
  if (/screen|assessment|phone/.test(t)) return 'Screen';
  return BUCKETS.find((b) => b.toLowerCase() === t) ?? (/^reject/.test(t) ? 'Rejected' : 'Applied');
};

export function statusCounts(apps: Application[]): Record<Bucket, number> {
  const out: Record<Bucket, number> = { Applied: 0, Screen: 0, Interview: 0, Offer: 0, Rejected: 0 };
  for (const a of apps) out[bucket(a.status)]++;
  return out;
}

export const recent = (apps: Application[], n = 5) => [...apps].sort((a, b) => b.date.localeCompare(a.date)).slice(0, n);

const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
/** Of the applications not withdrawn: the share that heard back at all (a screen, interview, offer or rejection), that
 * reached an interview, and that got an offer. Percent, rounded. */
export function rates(apps: Application[]) {
  const sent = apps.filter((a) => !/^withdr/i.test(a.status ?? ''));
  const c = statusCounts(sent);
  return { response: pct(sent.length - c.Applied, sent.length), interview: pct(c.Interview + c.Offer, sent.length), offer: pct(c.Offer, sent.length) };
}

export const FOLLOW_UP_DAYS = 7;
/** The day to follow up on an application: the one set in the log, else a week after it went in. '' when turned off. */
export const followUpOn = (a: Application) => a.followUp ?? (/^\d{4}-\d{2}-\d{2}$/.test(a.date) ? daysAgo(new Date(`${a.date}T12:00`), -FOLLOW_UP_DAYS) : '');
/** Still open (no offer, no rejection, not withdrawn) and its follow-up day has come. */
export const followUpDue = (apps: Application[], today: Date) =>
  apps.filter((a) => /^(Applied|Screen|Interview)$/.test(bucket(a.status)) && !/^withdr/i.test(a.status ?? '')
    && !!followUpOn(a) && followUpOn(a) <= daysAgo(today, 0));
