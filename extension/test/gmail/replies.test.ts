import { describe, it, expect } from 'vitest';
import { applyReplies, classify, type Mail } from '../../src/gmail/replies';
import type { Application } from '../../src/tracker/store';

const app = (id: string, company: string, date: string, status = 'Applied'): Application => ({ id, title: 'SWE Intern', company, date, salary: '', location: '', status });
const mail = (from: string, subject: string, snippet: string, day: string, id = subject): Mail => ({ id, from, subject, snippet, at: new Date(`${day}T12:00`).getTime() });

describe('classify', () => {
  it.each([
    ['Thank you for applying to Acme', 'We have received your application', 'Applied'],
    ['Your application', 'Thank you for applying. Unfortunately we will not be moving forward.', 'Rejected'],
    ['Next steps', 'We would like to schedule an interview with you', 'Interview Scheduled'],
    ['Acme coding challenge', 'Please complete the HackerRank assessment', 'Screen'],
    ['Offer letter', 'We are pleased to offer you the position', 'Offer'],
    ['Weekly newsletter', 'Top stories', null],
  ])('%s -> %s', (subject, snippet, want) => expect(classify({ subject, snippet })).toBe(want));
});

describe('applyReplies', () => {
  it('moves the newest application at the company forward, never back, and leaves others alone', () => {
    const apps = [app('a', 'Acme Corp, Inc.', '2026-10-01'), app('b', 'Acme Corp', '2026-11-01'), app('c', 'Globex', '2026-11-01')];
    const changed = applyReplies(apps, [
      mail('Acme Recruiting <jobs@acme.com>', 'Interview invitation', 'Pick a time', '2026-11-10'),
      mail('Acme <no-reply@myworkday.com>', 'Thank you for applying to Acme', 'We received your application', '2026-11-12'),
      mail('Someone <x@y.com>', 'Interview tips', 'how to ace it', '2026-11-12'),
    ]);
    expect(changed.map((a) => [a.id, a.status])).toEqual([['b', 'Interview Scheduled']]);
  });
  it('a rejection after an interview counts; an email before the application does not', () => {
    const apps = [app('a', 'Globex', '2026-11-05', 'Interview Completed')];
    expect(applyReplies(apps, [mail('Globex Talent <talent@globex.com>', 'Update', 'Unfortunately…', '2026-11-20')])[0]?.status).toBe('Rejected');
    expect(applyReplies(apps, [mail('Globex Talent <talent@globex.com>', 'Offer', 'pleased to offer', '2026-11-01')])).toEqual([]);
  });
  it('a sender domain names the company too; withdrawn rows stay', () => {
    expect(applyReplies([app('a', 'Initech', '2026-11-01')], [mail('Careers <careers@initech.io>', 'Your candidacy', 'not selected', '2026-11-03')])[0]?.status).toBe('Rejected');
    expect(applyReplies([app('a', 'Initech', '2026-11-01', 'Withdrawn')], [mail('Careers <careers@initech.io>', 'x', 'unfortunately', '2026-11-03')])).toEqual([]);
  });
});
