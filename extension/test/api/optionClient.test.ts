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
});
