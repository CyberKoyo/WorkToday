import { describe, expect, it } from 'vitest';
import { bucket, countThisWeek, followUpDue, followUpOn, perDay, rates, statusCounts } from '../../src/popup/stats';
import type { Application } from '../../src/tracker/store';

const today = new Date(2026, 10, 24, 23, 30); // late evening: a UTC date would already be the 25th in the Americas
const app = (date: string, status = 'Applied'): Application => ({ id: date + status, title: 't', company: 'c', date, salary: '', location: '', status });

describe('popup stats', () => {
  it('this week covers today and the 6 days before, not day 7', () => {
    expect(countThisWeek([app('2026-11-24'), app('2026-11-18'), app('2026-11-17')], today)).toBe(2);
  });
  it('per-day series has 14 local days ending today', () => {
    const s = perDay([app('2026-11-24'), app('2026-11-24')], today);
    expect(s).toHaveLength(14);
    expect(s[13]).toEqual({ date: '2026-11-24', count: 2 });
    expect(s[0]?.date).toBe('2026-11-11');
  });
  it("folds the log's statuses into the pipeline's five", () => {
    expect(['Interview Scheduled', 'interview completed', 'Assessment', 'Phone screen', 'Withdrawn', '', 'offer', 'Rejected after onsite'].map(bucket))
      .toEqual(['Interview', 'Interview', 'Screen', 'Screen', 'Applied', 'Applied', 'Offer', 'Rejected']);
    expect(statusCounts([app('2026-11-24', ''), app('2026-11-24', 'Offer')])).toEqual({ Applied: 1, Screen: 0, Interview: 0, Offer: 1, Rejected: 0 });
  });
  it('response, interview and offer rates leave withdrawn applications out', () => {
    const apps = ['Applied', 'Applied', 'Rejected', 'Interview Scheduled', 'Offer', 'Withdrawn'].map((s) => app('2026-11-01', s));
    expect(rates(apps)).toEqual({ response: 60, interview: 40, offer: 20 });
    expect(rates([])).toEqual({ response: 0, interview: 0, offer: 0 });
  });
  it('follow-up: a week after applying unless set; only open applications; never when turned off', () => {
    expect(followUpOn(app('2026-11-17'))).toBe('2026-11-24');
    const due = followUpDue([app('2026-11-17'), app('2026-11-18'), app('2026-11-10', 'Rejected'), app('2026-11-10', 'Withdrawn'),
      { ...app('2026-11-01', 'Screen'), followUp: '' }, { ...app('2026-11-20', 'Interview Completed'), followUp: '2026-11-23' }], today);
    expect(due.map((a) => a.date)).toEqual(['2026-11-17', '2026-11-20']);
  });
});
