import { describe, it, expect } from 'vitest';
import { applyReplies, classify, type Mail } from '../../src/gmail/replies';
import type { Application } from '../../src/tracker/store';

const app = (id: string, company: string, date: string, status = 'Applied', title = 'SWE Intern'): Application => ({ id, title, company, date, salary: '', location: '', status });
const mail = (from: string, subject: string, snippet: string, day: string, id = subject): Mail => ({ id, from, subject, snippet, at: new Date(`${day}T12:00`).getTime() });

describe('classify', () => {
  it.each([
    ['Thank you for applying to Acme', 'We have received your application', 'Applied'],
    ['Your application', 'Thank you for applying. Unfortunately we will not be moving forward.', 'Rejected'],
    ['Next steps', 'We would like to schedule an interview with you', 'Interview Scheduled'],
    ['Acme coding challenge', 'Please complete the HackerRank assessment', 'Screen'],
    ['Offer letter', 'We are pleased to offer you the position', 'Offer'],
    ['Weekly newsletter', 'Top stories', null],
    ['Interview update', 'Unfortunately we need to reschedule your interview', 'Interview Scheduled'],
    ['Update', 'Unfortunately, we have decided to go another way.', 'Rejected'],
    ['Your interview', 'Unfortunately, after your interview we have decided to go another way.', 'Rejected'],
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
  it('the company as whole words or a domain label, never inside a word', () => {
    const hit = (company: string, from: string) => applyReplies([app('a', company, '2026-11-01')], [mail(from, 'Interview', 'Pick a time', '2026-11-03')]).length === 1;
    expect(hit('Ace', 'Grace Hopper <grace@x.com>')).toBe(false);
    expect(hit('Meta', 'Careers <jobs@metalworks.com>')).toBe(false);
    expect(hit('Meta', 'Recruiting <jobs@meta.com>')).toBe(true);
    expect(hit('Acme Corp', 'Careers <jobs@acmecorp.com>')).toBe(true);
  });
  it('a sender domain names the company too; withdrawn rows stay', () => {
    expect(applyReplies([app('a', 'Initech', '2026-11-01')], [mail('Careers <careers@initech.io>', 'Your candidacy', 'not selected', '2026-11-03')])[0]?.status).toBe('Rejected');
    expect(applyReplies([app('a', 'Initech', '2026-11-01', 'Withdrawn')], [mail('Careers <careers@initech.io>', 'x', 'unfortunately', '2026-11-03')])).toEqual([]);
  });
  it('of several applications at the company, the one whose title the email names; the newest when none or several are', () => {
    const apps = [app('a', 'Acme', '2026-10-01', 'Applied', 'Security Analyst'), app('b', 'Acme', '2026-11-01', 'Applied', 'Data Engineer')];
    const reply = (subject: string) => applyReplies(apps, [mail('Acme <jobs@acme.com>', subject, 'Unfortunately…', '2026-11-10')]).map((a) => a.id);
    expect(reply('Your Security Analyst application')).toEqual(['a']);
    expect(reply('Your application')).toEqual(['b']);
  });
  it('fills `matched` with the emails that found an application, moved on or not', () => {
    const matched = new Set<string>();
    applyReplies([app('a', 'Acme', '2026-11-01', 'Rejected')], [
      mail('Acme <jobs@acme.com>', 'Interview', 'Pick a time', '2026-11-03', 'm1'),
      mail('Globex <jobs@globex.com>', 'Interview', 'Pick a time', '2026-11-03', 'm2'),
    ], matched);
    expect([...matched]).toEqual(['m1']);
  });
});
