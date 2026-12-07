// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { fillCurrentPage } from '../../src/autofill/fillCurrentPage';
import { genericWith } from '../../src/generic/adapter';

const state = vi.hoisted(() => ({ filled: 0, sent: [] as string[] }));
vi.mock('../../src/storage/store', () => ({
  getProfile: async () => ({ reviewed: true, work: [], education: [], certifications: [] }),
  getResumes: async () => [], getCertProofs: async () => ({}), getSavedAnswers: async () => ({}), saveAnswer: async () => {},
  addAccountRefused: async () => {}, clearAccountRefused: async () => {}, getAccountRefused: async () => [],
}));
vi.mock('../../src/autofill/runAutofill', async (orig) => ({ ...(await orig<object>()),
  runAutofill: async () => ({ filled: state.filled, skipped: 0, attention: [], missed: [], log: [] }) }));
vi.mock('../../src/autofill/advance', async (orig) => ({ ...(await orig<object>()),
  shown: () => true, advancePending: () => false, markAdvance: async () => {}, clearAdvance: () => {} }));
vi.mock('../../src/autofill/banner', () => ({ setDetails: () => {} }));
vi.mock('../../src/tracker/location', () => ({ jobLocation: async () => '' }));
fakeBrowser.runtime.onMessage.addListener((m: { type: string }, _s: unknown, send: (r: unknown) => void) => {
  state.sent.push(m.type);
  send({ ok: true }); return true;
});

beforeEach(() => { state.sent = []; document.body.innerHTML = '<form><label for="a">Phone</label><input id="a"></form>'; });

describe('the daily limit is asked only before fields are filled', () => {
  it('a gate press holds no place', async () => {
    document.body.innerHTML = '<button id="go">Apply</button>';
    const go = document.getElementById('go')!;
    expect(await fillCurrentPage({ ...genericWith({}), gate: () => go })).toMatch(/Pressed "Apply"/);
    expect(state.sent).toEqual([]);
  });
  it('a run that filled nothing gives its place back; one that filled keeps it', async () => {
    state.filled = 0;
    await fillCurrentPage(genericWith({}));
    expect(state.sent).toEqual(['fill-allowed', 'fill-release']);
    state.sent = [];
    state.filled = 1;
    await fillCurrentPage(genericWith({}));
    await new Promise((r) => setTimeout(r, 0)); // the track message goes after the location lookup
    expect(state.sent).toEqual(['fill-allowed', 'track']);
  });
});
