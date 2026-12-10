// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { fillCurrentPage } from '../../src/autofill/fillCurrentPage';
import { genericWith } from '../../src/generic/adapter';

const runs = vi.hoisted(() => [] as Array<{ resumeDone?: boolean; again?: boolean }>);
vi.mock('../../src/storage/store', () => ({
  getProfile: async () => ({ reviewed: true, work: [], education: [], certifications: [] }),
  getResumes: async () => [], getCertProofs: async () => ({}), getSavedAnswers: async () => ({}), saveAnswer: async () => {},
  addAccountRefused: async () => {}, clearAccountRefused: async () => {}, getAccountRefused: async () => [],
}));
// The first run uploads the resume and stops there; the second fills the rest.
vi.mock('../../src/autofill/runAutofill', async (orig) => ({ ...(await orig<object>()),
  runAutofill: async (d: { resumeDone?: boolean; again?: boolean }) => {
    runs.push({ resumeDone: d.resumeDone, again: d.again });
    return runs.length === 1
      ? { filled: 1, skipped: 0, attention: [], missed: [], log: ['resume'], reloading: true }
      : { filled: 3, skipped: 0, attention: [], missed: [], log: ['rest'] };
  } }));
vi.mock('../../src/autofill/banner', () => ({ setDetails: () => {} }));
fakeBrowser.runtime.onMessage.addListener((m: { type: string }, _s: unknown, send: (r: unknown) => void) => { if (m.type !== 'fill-allowed') return undefined; send({ ok: true }); return true; });

beforeEach(() => { runs.length = 0; document.body.innerHTML = '<form><label for="a">City</label><input id="a"></form>'; });

describe('a resume upload that redraws the form in place (SuccessFactors portal)', () => {
  it('fills the redrawn form once more, past the resume', async () => {
    await fillCurrentPage({ ...genericWith({}), resumeRerenders: true });
    expect(runs.slice(0, 2)).toEqual([{ resumeDone: false, again: undefined }, { resumeDone: true, again: true }]);
  });

  it('not for a site whose upload changes nothing', async () => {
    await fillCurrentPage(genericWith({}));
    expect(runs.filter((r) => r.resumeDone)).toEqual([]);
  });
});
