import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { readFileSync } from 'node:fs';

const vault = vi.hoisted(() => ({ state: 'locked' as 'off' | 'locked' | 'unlocked', unlock: async (_p: string) => true }));
vi.mock('../../src/storage/vault', async (orig) => ({ ...(await orig<object>()),
  vaultState: async () => vault.state, unlock: (p: string) => vault.unlock(p) }));
const store = vi.hoisted(() => ({ switchProfile: vi.fn(async (_n: string, _shown?: string) => {}) }));
vi.mock('../../src/storage/store', async (orig) => ({ ...(await orig<object>()),
  profileNames: async () => ({ active: 'Main', names: ['Main', 'Other'] }), switchProfile: store.switchProfile }));

const PAGE = readFileSync(`${__dirname}/../../entrypoints/popup/index.html`, 'utf8');
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };

beforeEach(async () => {
  fakeBrowser.reset();
  vault.state = 'locked';
  document.body.innerHTML = /<body>([\s\S]*)<\/body>/.exec(PAGE)![1]!.replace(/<script[\s\S]*?<\/script>/g, '');
  vi.resetModules();
  await import('../../entrypoints/popup/main');
  await settle();
});

const submit = async (passphrase: string) => {
  $<HTMLInputElement>('passphrase').value = passphrase;
  $('unlock').dispatchEvent(new Event('submit', { cancelable: true }));
  await settle();
};

describe('popup unlock', () => {
  it('shows a failed unlock and clears the box', async () => {
    vault.unlock = async () => { throw new Error('storage is gone'); };
    await submit('secret passphrase');
    expect($('ready-text').textContent).toBe('Could not unlock: storage is gone');
    expect($<HTMLInputElement>('passphrase').value).toBe('');
    expect($('unlocked').hidden).toBe(true);
  });
  it('"Unlocked" goes when the secrets lock again', async () => {
    vault.unlock = async () => { vault.state = 'unlocked'; return true; };
    await submit('secret passphrase');
    expect($('unlocked').hidden).toBe(false);
    vault.state = 'locked';
    await fakeBrowser.storage.session.set({ vaultKey: 'x' });
    await fakeBrowser.storage.session.remove('vaultKey');
    await settle();
    expect($('unlocked').hidden).toBe(true);
    expect($('unlock').hidden).toBe(false);
  });
});

describe('popup profile editor', () => {
  it('opens no file picker: proofs link to the Profile page', async () => {
    $('profile').click();
    await settle();
    $('form').querySelector<HTMLButtonElement>('[data-add="certifications"]')!.click();
    const file = $('form').querySelector('input[type="file"]')!;
    expect(file.closest('label')!.hidden).toBe(true);
    expect($('form').querySelector('a')!.textContent).toBe('Profile page');
  });
});

describe('popup profile switch', () => {
  it('names the profile it showed; a refusal is shown and the pick goes back', async () => {
    const persona = $<HTMLSelectElement>('persona');
    store.switchProfile.mockRejectedValueOnce(new Error('Profiles changed in another tab'));
    persona.value = 'Other';
    persona.dispatchEvent(new Event('change'));
    await settle();
    expect(store.switchProfile).toHaveBeenLastCalledWith('Other', 'Main');
    expect($('ready-text').textContent).toBe('Profiles changed in another tab');
    expect(persona.value).toBe('Main');
    persona.value = 'Other';
    persona.dispatchEvent(new Event('change'));
    await settle();
    expect(persona.value).toBe('Other');
    persona.value = 'Main';
    persona.dispatchEvent(new Event('change'));
    await settle();
    expect(store.switchProfile).toHaveBeenLastCalledWith('Main', 'Other');
  });
});
