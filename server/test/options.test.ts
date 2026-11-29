import { describe, it, expect, vi } from 'vitest';
import { handle, type Env } from '../src/handler';
import { sanitizeOptionMatches, validateOptionRequest } from '../src/options';

const req = { label: 'Protected veteran status', options: ['I am a protected veteran', 'I am not a protected veteran', "I don't wish to answer"], meanings: ['veteran', 'not a veteran', 'decline'] };
const post = (b: unknown, origin = 'moz-extension://0b1c2d3e') =>
  new Request('https://x/v1/match-options', { method: 'POST', body: JSON.stringify(b), headers: { 'cf-connecting-ip': '1.2.3.4', origin } });
const env = (response: unknown): Env => ({
  AI: { run: vi.fn().mockResolvedValue({ response }) },
  LIMITER: { limit: vi.fn().mockResolvedValue({ success: true }) },
});

describe('match-options', () => {
  it('answers one option number per meaning, sending only the question, its options and the meanings', async () => {
    const e = env({ matches: [{ meaning: 'not a veteran', option: 1 }, { meaning: 'veteran', option: 0 }, { meaning: 'decline', option: 2 }] });
    const res = await handle(post(req), e);
    expect(await res.json()).toEqual({ matches: [0, 1, 2] });
    const sent = JSON.stringify((e.AI.run as ReturnType<typeof vi.fn>).mock.calls[0]![1].messages);
    expect(sent).toContain('I am not a protected veteran');
  });
  it('refuses web pages and malformed requests', async () => {
    expect((await handle(post(req, 'https://evil.example'), env({}))).status).toBe(403);
    expect((await handle(post({ ...req, options: [] }), env({}))).status).toBe(400);
    expect(validateOptionRequest({ ...req, meanings: ['x'.repeat(61)] }).ok).toBe(false);
  });
  it('distrusts numbers out of range, unknown meanings and a meaning answered twice', () => {
    expect(sanitizeOptionMatches({ matches: [{ meaning: 'veteran', option: 7 }, { meaning: 'decline', option: 2 }, { meaning: 'decline', option: 1 },
      { meaning: 'other', option: 0 }, { meaning: 'not a veteran', option: 1 }] }, req)).toEqual({ matches: [null, 1, null] });
  });
});
