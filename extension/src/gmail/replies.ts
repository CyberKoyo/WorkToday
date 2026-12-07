import type { Application } from '../tracker/store';
import { bucket } from '../popup/stats';

/** One email, as Gmail's metadata gives it: never the body, only the sender, subject and Gmail's short snippet. */
export interface Mail { id: string; from: string; subject: string; snippet: string; at: number }

// Strongest first: "Thank you for applying… unfortunately…" is a rejection; "…we'd like to schedule an interview" an interview.
// A bare "unfortunately" only when nothing is being scheduled: "Unfortunately we need to reschedule your interview" is not one.
const KINDS: Array<[string, RegExp]> = [
  ['Offer', /\b(offer letter|pleased to (offer|extend)|extend(ing)? (you )?an? (job )?offer|your offer)\b/i],
  ['Rejected', /^(?![^]*\b(re)?schedul)[^]*\bunfortunately\b|\bregret to inform\b|\bnot (to )?(be )?mov(e|ing) forward\b|\bdecided to (pursue|proceed|move forward) with other\b|\bno longer (under consideration|being considered)\b|\bwill not be (proceeding|moving)\b|\bposition has been filled\b|\bnot (been )?selected\b/i],
  ['Screen', /\b(phone|recruiter|initial) (screen|call)\b|\b(online |technical |coding )?assessment\b|\bcoding challenge\b|\bhackerrank\b|\bcodesignal\b|\bcodility\b/i],
  ['Interview Scheduled', /\binterview\b|\bschedule (a|an|your) (call|time|chat|conversation)\b|\byour availability\b/i],
  ['Applied', /\bthank(s| you) for (applying|your application|your interest)\b|\bapplication (has been )?(received|submitted)\b|\bwe('ve| have) received your application\b/i],
];

/** The status an email moves an application to, or null when it says nothing about one. */
export const classify = (m: Pick<Mail, 'subject' | 'snippet'>): string | null =>
  KINDS.find(([, re]) => re.test(`${m.subject} ${m.snippet}`))?.[0] ?? null;

// Further down the pipeline wins; an email never moves an application back (a late "we received it" after an interview).
const RANK: Record<string, number> = { Applied: 0, Screen: 1, Interview: 2, Rejected: 3, Offer: 4 };
const rank = (status: string) => RANK[bucket(status)] ?? 0;

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// The company as an email names it: "Acme Corp, Inc." is "acme".
const SUFFIX = /\b(inc|llc|ltd|corp|corporation|co|company|plc|gmbh|group|holdings|technologies|the)\b/g;
const named = (company: string) => words(company).replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim();

/** Whether the email is about this company: its name as whole words in the sender or the subject, or as one label of
 * the sender's domain ("Acme Corp" and careers@acmecorp.com). Never inside a word: "Ace" is not "Grace". */
function about(m: Mail, company: string): boolean {
  const name = named(company);
  if (name.length < 3) return false;
  const labels = (/@([^\s>]+)/.exec(m.from)?.[1] ?? '').toLowerCase().split('.');
  return ` ${words(`${m.from} ${m.subject}`)} `.includes(` ${name} `)
    || [name, words(company)].some((n) => labels.includes(n.replace(/ /g, '')));
}

/**
 * Each email applied to the log, oldest first: the newest application at that company dated on or before the email
 * takes the status the email gives, when that is further down the pipeline; of several there, the one whose job title
 * the email names, when only one is named. A rejection is final unless an offer follows. Returns the changed rows only.
 * `matched`: filled with the ids of the emails that found their application.
 */
export function applyReplies(apps: Application[], mails: Mail[], matched = new Set<string>()): Application[] {
  const changed = new Map<string, Application>();
  const rows = apps.map((a) => ({ ...a }));
  for (const m of [...mails].sort((a, b) => a.at - b.at)) {
    const status = classify(m);
    if (!status) continue;
    const sent = new Date(m.at).toLocaleDateString('en-CA');
    const at = rows.filter((a) => a.company && a.date <= sent && about(m, a.company) && !/^withdr/i.test(a.status ?? ''))
      .sort((a, b) => b.date.localeCompare(a.date));
    const text = ` ${words(`${m.subject} ${m.snippet}`)} `;
    const titled = at.filter((a) => {
      const w = words(a.title ?? '').split(' ').filter((x) => x.length > 2); // "of", "II" and the like say little
      return w.length > 0 && w.every((x) => text.includes(` ${x} `));
    });
    const row = titled.length === 1 ? titled[0] : at[0];
    if (!row) continue;
    matched.add(m.id);
    if (rank(status) <= rank(row.status)) continue;
    row.status = status;
    changed.set(row.id, row);
  }
  return [...changed.values()];
}
