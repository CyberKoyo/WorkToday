import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { browser } from 'wxt/browser';
import { addProfile, deleteProfile, getProfile, getResumes, profileNames, saveProfile, saveResumes, switchProfile } from '../../src/storage/store';
import { emptyProfile } from '../../src/profile/profile';

// Several profiles are a paid feature (plan.ts); these tests run as a paid account unless one says otherwise.
const plan = vi.hoisted(() => ({ PAID: true, PAID_ONLY: 'paid account' }));
vi.mock('../../src/plan', () => plan);

const file = (name: string) => ({ name, type: 'application/pdf', dataBase64: 'AA==' });
const first = async () => (await getProfile())?.firstName;

beforeEach(async () => {
  plan.PAID = true;
  fakeBrowser.reset();
  await saveProfile({ ...emptyProfile(), firstName: 'Ada', reviewed: true });
  await saveResumes([file('swe.pdf')]);
});

describe('profiles', () => {
  it('copies the profile in use into a new one, and switches each with its own resumes', async () => {
    await addProfile(' Data ');
    expect(await profileNames()).toEqual({ active: 'Data', names: ['Data', 'Main'] });
    await saveProfile({ ...emptyProfile(), firstName: 'Ada D', reviewed: true });
    await saveResumes([file('data.pdf')]);
    await switchProfile('Main');
    expect([await first(), (await getResumes())[0]!.name]).toEqual(['Ada', 'swe.pdf']);
    await switchProfile('Data');
    expect([await first(), (await getResumes())[0]!.name]).toEqual(['Ada D', 'data.pdf']);
    expect(await profileNames()).toEqual({ active: 'Data', names: ['Data', 'Main'] });
  });
  it('refuses a duplicate or empty name, and deleting the last profile', async () => {
    await expect(addProfile('Main')).rejects.toThrow(/already/);
    await expect(addProfile(' ')).rejects.toThrow(/Name/);
    await expect(deleteProfile('Main')).rejects.toThrow(/only profile/);
  });
  it('refuses a second profile without a paid account', async () => {
    plan.PAID = false;
    await expect(addProfile('Data')).rejects.toThrow(/paid account/);
    expect(await profileNames()).toEqual({ active: 'Main', names: ['Main'] });
  });
  it('deletes the profile in use and moves to another', async () => {
    await addProfile('Data');
    await saveProfile({ ...emptyProfile(), firstName: 'Gone', reviewed: true });
    await deleteProfile('Data');
    expect(await profileNames()).toEqual({ active: 'Main', names: ['Main'] });
    expect(await first()).toBe('Ada');
  });
  it('refuses to delete or switch from a tab showing another profile than the one in use', async () => {
    await addProfile('Data'); // this tab still shows Main
    await expect(deleteProfile('Main')).rejects.toThrow(/another tab/);
    await expect(switchProfile('Main', 'Main')).rejects.toThrow(/another tab/);
    expect(await profileNames()).toEqual({ active: 'Data', names: ['Data', 'Main'] });
  });
  it('a failed switch keeps the profile in use (one write)', async () => {
    await addProfile('Data');
    await saveProfile({ ...emptyProfile(), firstName: 'Ada D', reviewed: true });
    vi.spyOn(browser.storage.local, 'set').mockRejectedValueOnce(new Error('quota'));
    await expect(switchProfile('Main', 'Data')).rejects.toThrow(/quota/);
    vi.restoreAllMocks();
    expect([await first(), (await profileNames()).active]).toEqual(['Ada D', 'Data']);
    await switchProfile('Main', 'Data');
    await switchProfile('Data', 'Main');
    expect(await first()).toBe('Ada D');
  });
});
