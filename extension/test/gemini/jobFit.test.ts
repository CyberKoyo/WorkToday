import { describe, it, expect, vi } from 'vitest';
import { jobFit, skipReason, type JobFit } from '../../src/gemini/jobFit';
import { emptyProfile } from '../../src/profile/profile';

const ok: JobFit = { described: true, score: 80, noSponsorship: false, clearance: false, reason: 'Meets the CS degree requirement.' };

describe('jobFit', () => {
  it('sends the posting and the profile without its hand-entered answers', async () => {
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(ok) }] } }] })));
    const profile = { ...emptyProfile(), firstName: 'Ada', requiresSponsorship: 'yes', usCitizen: 'no', reviewed: true };
    expect(await jobFit('Software Intern. BS in CS required.', profile, 'K', f)).toEqual(ok);
    const prompt: string = JSON.parse(f.mock.calls[0]![1].body).contents[0].parts[0].text;
    expect(prompt).toContain('"firstName":"Ada"');
    expect(prompt).toContain('BS in CS required.');
    expect(prompt).not.toMatch(/requiresSponsorship|usCitizen|reviewed/);
  });
});

describe('skipReason', () => {
  const me = { requiresSponsorship: 'yes', usCitizen: 'no' };
  it('skips a low score, a refused visa the applicant needs, and a clearance they cannot hold', () => {
    expect(skipReason(ok, me, 50)).toBe('');
    expect(skipReason({ ...ok, score: 30, reason: 'Needs 5 years.' }, me, 50)).toBe('fit 30/100: Needs 5 years.');
    expect(skipReason({ ...ok, noSponsorship: true }, me, 50)).toBe('does not sponsor visas');
    expect(skipReason({ ...ok, noSponsorship: true }, { ...me, requiresSponsorship: 'no' }, 50)).toBe('');
    expect(skipReason({ ...ok, clearance: true }, me, 50)).toBe('needs a security clearance');
    expect(skipReason({ ...ok, clearance: true }, { ...me, usCitizen: 'yes' }, 50)).toBe('');
  });
  it('applies when the text was no posting at all', () => {
    expect(skipReason({ ...ok, described: false, score: 0, noSponsorship: true }, me, 50)).toBe('');
  });
});
