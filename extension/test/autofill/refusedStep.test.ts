// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { fillCurrentPage } from '../../src/autofill/fillCurrentPage';
import { genericWith } from '../../src/generic/adapter';

const state = vi.hoisted(() => ({ pending: false }));
vi.mock('../../src/storage/store', () => ({
  getProfile: async () => ({ reviewed: true, work: [], education: [], certifications: [] }),
  getResumes: async () => [], getCertProofs: async () => ({}), getSavedAnswers: async () => ({}), saveAnswer: async () => {},
  addAccountRefused: async () => {}, clearAccountRefused: async () => {}, getAccountRefused: async () => [],
}));
// Every field already answered: the step is complete and Next is due.
vi.mock('../../src/autofill/runAutofill', async (orig) => ({ ...(await orig<object>()),
  runAutofill: async () => ({ filled: 0, skipped: 1, attention: [], missed: [], log: [] }) }));
vi.mock('../../src/autofill/advance', async (orig) => ({ ...(await orig<object>()),
  shown: () => true, advancePending: () => state.pending, markAdvance: async () => {}, clearAdvance: () => {} }));
vi.mock('../../src/autofill/banner', () => ({ setDetails: () => {} }));
fakeBrowser.runtime.onMessage.addListener((m: { type: string }, _s: unknown, send: (r: unknown) => void) => { if (m.type !== 'fill-allowed') return undefined; send({ ok: true }); return true; }); // the background's daily limit

describe('a step the site sent back (live Avature: its own check refused the phone)', () => {
  const page = (label: string) => {
    document.body.innerHTML = `<form><label for="a">${label}</label><input id="a" value="x"><button type="button">Next</button></form>`;
    const next = vi.fn();
    document.querySelector('button')!.addEventListener('click', next);
    return next;
  };
  const run = async (auto: boolean, label = 'Phone') => {
    state.pending = auto;
    const next = page(label);
    const message = await fillCurrentPage(genericWith({}));
    return { pressed: next.mock.calls.length, message };
  };
  it('is filled but not sent again by itself; the applicant\'s own press sends it', async () => {
    expect((await run(false)).pressed).toBe(1);
    const back = await run(true); // the same step, reached by that press of Next
    expect(back.pressed).toBe(0);
    expect(back.message).toMatch(/sent this step back/);
    expect((await run(false)).pressed).toBe(1);
    expect((await run(true, 'Years of experience')).pressed).toBe(1); // a new step goes on
  });
});
