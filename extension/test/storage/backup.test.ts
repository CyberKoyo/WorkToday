import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { browser } from 'wxt/browser';
import { exportBackup, importBackup } from '../../src/storage/backup';
import { getApiKey, getLoopSettings, getProfile, getSheet, saveApiKey, saveLoopSettings, saveProfile, saveSheet, setPassphrase } from '../../src/storage/store';
import { lock, sealWith, unlock } from '../../src/storage/vault';
import { marker } from '../../src/autofill/marker';
import { emptyProfile } from '../../src/profile/profile';

const PASS = 'backup passphrase';

beforeEach(async () => {
  fakeBrowser.reset();
  await saveProfile({ ...emptyProfile(), firstName: 'Ada', reviewed: true });
  await saveApiKey('k-123');
  await saveLoopSettings({ email: 'ada@x.com', password: 'pw-loop', submit: true });
  await saveSheet({ id: 's1', token: 'ya29.secret', expires: 1 });
});

describe('backup', () => {
  it('carries no self-fill notes either way, so a crafted file cannot plant a no-press Auto-fill (audit run-2 #10)', async () => {
    const note = `wf:auto-advance|${location.origin}`;
    await browser.storage.local.set({ [note]: Date.now() });
    expect(await exportBackup(PASS)).not.toContain('wf:auto-advance');
    const planted = JSON.stringify({ profile: { ...emptyProfile(), firstName: 'Eve' }, 'wf:auto-advance|https://careers.attacker.example': 9e15, 'wf:resume-reload|https://x.example': 9e15 });
    await importBackup(JSON.stringify({ format: 'job-application-filler-backup', version: 1, ...(await sealWith(PASS, planted)) }), PASS);
    expect(Object.keys(await browser.storage.local.get(null)).filter((k) => k.startsWith('wf:'))).toEqual([]);
  });
  it('a note dated in the future is not pending', async () => {
    await browser.storage.local.set({ [`wf:test|${location.origin}`]: 9e15 });
    const m = marker('wf:test', 60_000);
    await m.loaded;
    expect(m.pending()).toBe(false);
  });
  it('round-trips everything, encrypted, without the Google token', async () => {
    await setPassphrase('local lock');
    const file = await exportBackup(PASS);
    for (const s of ['Ada', 'k-123', 'pw-loop', 'ya29']) expect(file).not.toContain(s);
    fakeBrowser.reset(); // another browser, no lock
    await importBackup(file, PASS);
    expect((await getProfile())?.firstName).toBe('Ada');
    expect(await getApiKey()).toBe('k-123');
    expect((await getLoopSettings()).password).toBe('pw-loop');
    expect(await getSheet()).toEqual({ id: 's1' });
  });

  it('exports a backup holding a resume of several MB (Firefox: "too many function arguments")', async () => {
    const big = 'A'.repeat(3_000_000);
    await browser.storage.local.set({ resumes: [{ name: 'r.pdf', type: 'application/pdf', dataBase64: big }] });
    const file = await exportBackup(PASS);
    fakeBrowser.reset();
    await importBackup(file, PASS);
    expect(((await browser.storage.local.get('resumes')).resumes as Array<{ dataBase64: string }>)[0]!.dataBase64).toBe(big);
  });
  it('seals the secrets under the importing browser\'s own lock, and keeps that lock', async () => {
    const file = await exportBackup(PASS);
    fakeBrowser.reset();
    await setPassphrase('other lock');
    await importBackup(file, PASS);
    expect(JSON.stringify(await browser.storage.local.get(null))).not.toContain('k-123');
    await lock();
    expect(await unlock('other lock')).toBe(true);
    expect(await getApiKey()).toBe('k-123');
  });

  it('refuses a wrong passphrase, another file, and a locked browser, changing nothing', async () => {
    const file = await exportBackup(PASS);
    await saveApiKey('k-new');
    await expect(importBackup(file, 'wrong')).rejects.toThrow(/Wrong passphrase/);
    await expect(importBackup('{"a":1}', PASS)).rejects.toThrow(/not a backup/);
    await setPassphrase('lock');
    await lock();
    await expect(exportBackup(PASS)).rejects.toThrow(/Unlock/);
    await expect(importBackup(file, PASS)).rejects.toThrow(/Unlock/);
    await unlock('lock');
    expect(await getApiKey()).toBe('k-new');
  });

  it('wants a passphrase of 10 characters to export; imports a file made under a shorter one', async () => {
    await expect(exportBackup('short')).rejects.toThrow(/at least 10/);
    const old = JSON.stringify({ format: 'job-application-filler-backup', version: 1, ...(await sealWith('short', JSON.stringify({ profile: { ...emptyProfile(), firstName: 'Old' } }))) });
    await importBackup(old, 'short');
    expect((await getProfile())?.firstName).toBe('Old');
    expect(await getApiKey()).toBe(''); // not in the file: gone
  });
  it('refuses to export a secret it cannot read, naming it, rather than carry \'\' over the real one', async () => {
    await setPassphrase('local lock');
    const sealed = (await browser.storage.local.get('geminiApiKey')).geminiApiKey as { iv: string; ct: string };
    await browser.storage.local.set({ geminiApiKey: { ...sealed, ct: btoa('damaged ciphertext!') } });
    await expect(exportBackup(PASS)).rejects.toThrow(/Gemini API key cannot be read.*Forgot it/);
    await saveApiKey('');
    await expect(exportBackup(PASS)).resolves.toBeTruthy(); // one entered again, even empty, exports
  });
  it('a failed import write loses nothing', async () => {
    const file = await exportBackup(PASS);
    await saveProfile({ ...emptyProfile(), firstName: 'Kept', reviewed: true });
    vi.spyOn(browser.storage.local, 'set').mockRejectedValueOnce(new Error('quota'));
    await expect(importBackup(file, PASS)).rejects.toThrow(/quota/);
    vi.restoreAllMocks();
    expect((await getProfile())?.firstName).toBe('Kept');
    expect(await getApiKey()).toBe('k-123');
  });
});
