import { describe, it, expect, beforeEach } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { addProfile, deleteProfile, getProfile, getResumes, profileNames, saveProfile, saveResumes, switchProfile } from '../../src/storage/store';
import { emptyProfile } from '../../src/profile/profile';

const file = (name: string) => ({ name, type: 'application/pdf', dataBase64: 'AA==' });
const first = async () => (await getProfile())?.firstName;

beforeEach(async () => {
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
    await expect(deleteProfile()).rejects.toThrow(/only profile/);
  });
  it('deletes the profile in use and moves to another', async () => {
    await addProfile('Data');
    await saveProfile({ ...emptyProfile(), firstName: 'Gone', reviewed: true });
    await deleteProfile();
    expect(await profileNames()).toEqual({ active: 'Main', names: ['Main'] });
    expect(await first()).toBe('Ada');
  });
});
