import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { checkGmail } from '../../src/gmail/gmail';

const row = (id: string, company: string) => ({ id, title: 'Analyst', company, date: '2026-11-01', salary: '', location: '', status: 'Applied' });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
// The mails Gmail holds, by id: [sender, subject]. `page`: the ids each list page gives.
function gmail(mails: Record<string, [string, string]>, pages: string[][], fail?: string) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = new URL(url);
    calls.push(u.pathname.split('/').pop()!);
    if (u.pathname.endsWith('/messages')) {
      const i = Number(u.searchParams.get('pageToken') ?? 0);
      return json({ messages: pages[i]!.map((id) => ({ id })), ...(pages[i + 1] ? { nextPageToken: String(i + 1) } : {}) });
    }
    const id = u.pathname.split('/').pop()!;
    if (id === fail) return json({}, 429);
    const [from, subject] = mails[id]!;
    return json({ snippet: '', internalDate: String(new Date('2026-11-10T12:00').getTime()), payload: { headers: [{ name: 'From', value: from }, { name: 'Subject', value: subject }] } });
  }));
  return calls;
}

beforeEach(async () => {
  fakeBrowser.reset();
  vi.unstubAllGlobals();
  await fakeBrowser.storage.local.set({ gmail: { token: 't', expires: Date.now() + 3600_000 }, tracker: [row('a', 'Acme'), row('b', 'Globex')] });
});
const tracker = async () => ((await fakeBrowser.storage.local.get('tracker')).tracker as Array<{ id: string; status: string }>).map((a) => [a.id, a.status]);
const seen = async () => ((await fakeBrowser.storage.local.get('gmail')).gmail as { seen: string[] }).seen;

describe('checkGmail', () => {
  it('reads every page; an email that finds no application yet is read again next time', async () => {
    const mails: Record<string, [string, string]> = { m1: ['Acme <jobs@acme.com>', 'Interview invitation'], m2: ['Initech <jobs@initech.com>', 'Interview invitation'], m3: ['News <n@x.com>', 'Weekly digest'] };
    gmail(mails, [['m1'], ['m2', 'm3']]);
    expect(await checkGmail(false)).toBe(1);
    expect(await tracker()).toEqual([['a', 'Interview Scheduled'], ['b', 'Applied']]);
    expect((await seen()).sort()).toEqual(['m1', 'm3']);
    const calls = gmail(mails, [['m1'], ['m2', 'm3']]);
    await checkGmail(false);
    expect(calls.filter((c) => c !== 'messages')).toEqual(['m2']);
  });
  it('keeps what it read before a fetch fails, and reports the failure', async () => {
    const mails: Record<string, [string, string]> = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`m${i}`, ['News <n@x.com>', 'Digest']]));
    mails.m0 = ['Acme <jobs@acme.com>', 'Interview invitation'];
    const calls = gmail(mails, [Object.keys(mails)], 'm6'); // in the second batch of five
    await expect(checkGmail(false)).rejects.toThrow('HTTP 429');
    expect(await tracker()).toEqual([['a', 'Interview Scheduled'], ['b', 'Applied']]);
    expect((await seen()).sort()).toEqual(['m0', 'm1', 'm2', 'm3', 'm4', 'm5', 'm7', 'm8', 'm9']);
    expect(calls).not.toContain('m10'); // no batch after the failed one
  });
});
