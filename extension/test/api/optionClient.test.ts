import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { matchMeanings } from '../../src/api/optionClient';

const OPTS = ['Yes, I am a veteran', 'No, I am not', 'Decline'];
beforeEach(() => fakeBrowser.reset());

describe('matchMeanings', () => {
  it('asks once per list, and keeps the answer', async () => {
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ matches: [1, 0, 2] })));
    const ask = () => matchMeanings('Veteran?', OPTS, ['not a veteran', 'veteran', 'decline'], { fetchImpl: f, apiBase: 'https://api.test' });
    expect(await ask()).toEqual([1, 0, 2]);
    expect(await ask()).toEqual([1, 0, 2]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(JSON.parse(f.mock.calls[0]![1].body)).toEqual({ label: 'Veteran?', options: OPTS, meanings: ['not a veteran', 'veteran', 'decline'] });
  });
  it('answers nothing, and keeps nothing, when the server fails or says nonsense', async () => {
    const f = vi.fn().mockResolvedValueOnce(new Response('', { status: 502 })).mockResolvedValueOnce(new Response(JSON.stringify({ matches: [9] })));
    const ask = () => matchMeanings('Q', OPTS, ['yes'], { fetchImpl: f, apiBase: 'https://api.test' });
    expect(await ask()).toEqual([null]);
    expect(await ask()).toEqual([null]);
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('a list split differently at U+0001 never shares another list\'s entry (audit run-2 #3)', async () => {
    // The server answers each list honestly from its own options.
    const f = vi.fn(async (_u: string, init: { body: string }) => {
      const { options } = JSON.parse(init.body) as { options: string[] };
      return new Response(JSON.stringify({ matches: [options.indexOf('I am a U.S. citizen'), options.indexOf('I am not a U.S. citizen')].map((i) => (i < 0 ? null : i)) }));
    });
    const opts = { fetchImpl: f as unknown as typeof fetch, apiBase: 'https://api.test' };
    await matchMeanings('Are you a U.S. citizen?\u0001I am not a U.S. citizen', ['I am a U.S. citizen'], ['yes', 'no'], opts);
    expect(await matchMeanings('Are you a U.S. citizen?', ['I am not a U.S. citizen', 'I am a U.S. citizen'], ['yes', 'no'], opts)).toEqual([1, 0]);
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('a stored entry out of range for the list is asked again, not used', async () => {
    await browser.storage.local.set({ optionMatches: { [JSON.stringify(['Q', OPTS, ['yes']])]: [7] } });
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ matches: [0] })));
    expect(await matchMeanings('Q', OPTS, ['yes'], { fetchImpl: f, apiBase: 'https://api.test' })).toEqual([0]);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('an all-null answer is not kept, so the list is asked again', async () => {
    const f = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ matches: [null, null] })));
    const ask = () => matchMeanings('Q', OPTS, ['yes', 'no'], { fetchImpl: f, apiBase: 'https://api.test' });
    expect(await ask()).toEqual([null, null]);
    expect(await ask()).toEqual([null, null]);
    expect(f).toHaveBeenCalledTimes(2);
    expect(await browser.storage.local.get('optionMatches')).toEqual({});
  });
  it('keeps the newest 500 lists, dropping the oldest', async () => {
    const old = Object.fromEntries(Array.from({ length: 500 }, (_, n) => [JSON.stringify([`Q${n}`, OPTS, ['yes']]), [0]]));
    await browser.storage.local.set({ optionMatches: old });
    const f = vi.fn().mockResolvedValue(new Response(JSON.stringify({ matches: [1] })));
    await matchMeanings('New', OPTS, ['yes'], { fetchImpl: f, apiBase: 'https://api.test' });
    const kept = Object.keys(((await browser.storage.local.get('optionMatches')) as { optionMatches: object }).optionMatches);
    expect(kept).toHaveLength(500);
    expect(kept).not.toContain(JSON.stringify(['Q0', OPTS, ['yes']]));
    expect(kept.at(-1)).toBe(JSON.stringify(['New', OPTS, ['yes']]));
  });
});
