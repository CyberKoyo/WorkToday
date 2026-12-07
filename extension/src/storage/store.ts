import { browser } from 'wxt/browser';
import type { ProfileKey } from '@wf/shared';
import { normalizeProfile, type Profile, type ProfileValue } from '../profile/profile';
import type { StoredFile } from './fileCodec';
import { moveTrackedRows } from '../tracker/store';
import { open, replaceVault, seal, vaultState, type Sealed } from './vault';
import { PAID, PAID_ONLY } from '../plan';

const K = { profile: 'profile', apiKey: 'geminiApiKey', resume: 'resumeFile', certProofs: 'certProofs', mapCache: 'mapCache', answers: 'savedAnswers', accountPassword: 'accountPassword', accountRefused: 'accountRefused', apps: 'applications', sheet: 'sheet' } as const;
export const MAP_CACHE_MAX = 2000;

async function get<T>(key: string): Promise<T | undefined> {
  return (await browser.storage.local.get(key))[key] as T | undefined;
}
const set = (key: string, value: unknown) => browser.storage.local.set({ [key]: value });

export async function getProfile(): Promise<Profile | null> {
  const raw = await get<Profile>(K.profile);
  if (!raw) return null;
  return { ...normalizeProfile(raw), reviewed: raw.reviewed === true };
}
export const saveProfile = (p: Profile) => set(K.profile, p);

// The Gemini key and both passwords: sealed when the applicant set a passphrase (vault.ts), and '' while it is locked.
export const getApiKey = async () => open(await get(K.apiKey));
export const saveApiKey = async (k: string) => set(K.apiKey, await seal(k.trim()));

// Kept apart from the profile (which goes to Gemini whole); never leaves this browser except into a site's own password box.
export const getAccountPassword = async () => open(await get(K.accountPassword));
// A new password is a new chance everywhere, so the refusals go with the old one.
export const saveAccountPassword = async (p: string) => { await set(K.accountPassword, await seal(p)); await set(K.accountRefused, []); };
// Sites that refused the saved password. It is never sent there again: a few wrong tries lock the account (live Leidos).
export const getAccountRefused = async () => (await get<string[]>(K.accountRefused)) ?? [];
export const addAccountRefused = async (host: string) => set(K.accountRefused, [...new Set([...(await getAccountRefused()), host])]);
export const clearAccountRefused = async (host: string) => set(K.accountRefused, (await getAccountRefused()).filter((h) => h !== host));

/** Every version of the resume the applicant added: Gemini reads them all. A lone one is attached to applications; with several, the applicant picks one per application.
 * A resume stored before there was a list (under K.resume) counts as the list's only entry. */
export const getResumes = async (): Promise<StoredFile[]> =>
  (await get<StoredFile[]>('resumes')) ?? [await get<StoredFile>(K.resume)].filter((f): f is StoredFile => !!f);
export const saveResumes = async (list: StoredFile[]) => { await set('resumes', list); await browser.storage.local.remove(K.resume); };
export const getResume = async () => (await getResumes())[0] ?? null;

// By certification name. Outside the profile, which goes to Gemini whole (answerQuestions).
export const getCertProofs = async () => (await get<Record<string, StoredFile>>(K.certProofs)) ?? {};
export const saveCertProofs = (p: Record<string, StoredFile>) => set(K.certProofs, p);

export const getMapCache = async () => (await get<Record<string, ProfileKey>>(K.mapCache)) ?? {};
export const saveMapCache = (c: Record<string, ProfileKey>) =>
  set(K.mapCache, Object.fromEntries(Object.entries(c).slice(-MAP_CACHE_MAX))); // newest kept: new labels are added last

// Option lists the mapping server read (api/optionClient), newest kept.
export const getOptionCache = async () => (await get<Record<string, Array<number | null>>>('optionMatches')) ?? {};
export const saveOptionCache = (c: Record<string, Array<number | null>>) => set('optionMatches', Object.fromEntries(Object.entries(c).slice(-500)));

/** One logged application. `synced`: its row is in the Google Sheet. */
// seen: the other addresses this application was filled at (its later steps, the ATS a careers page led to); at: when
// it was last filled (ms), for telling a hop to another site apart from a new application.
// company: as the page spelled it (companyFromPage), when it did.
export interface Application { name: string; url: string; date: string; synced?: boolean; seen?: string[]; at?: number; company?: string; location?: string }
export const getApplications = async () => { await moveTrackedRows(); return (await get<Application[]>(K.apps)) ?? []; };
export const saveApplications = (a: Application[]) => set(K.apps, a);

/** The connected spreadsheet and the Google access token for it (valid until `expires`, ms). */
export interface Sheet { id?: string; url?: string; token?: string; expires?: number; cols?: number }
export const getSheet = async () => (await get<Sheet>(K.sheet)) ?? {};
export const saveSheet = (s: Sheet) => set(K.sheet, s);

/** Job loop: the login to use wherever an application wants an account, and whether the loop presses Submit itself. */
export interface LoopSettings { email: string; password: string; submit: boolean }
export async function getLoopSettings(): Promise<LoopSettings> {
  const s = { email: '', password: '' as string | Sealed, submit: false, ...(await get<Omit<LoopSettings, 'password'> & { password: string | Sealed }>('loop')) };
  return { ...s, password: await open(s.password) };
}
/** The job loop started from the toolbar popup, which shows `text` and can set `stop`. `at`: the loop's last heartbeat. */
export interface LoopStatus { running: boolean; text: string; at: number; stop?: boolean }
export const LOOP_STATUS = 'loopStatus';
export const LOOP_BEAT_MS = 5000;
export const getLoopStatus = () => get<LoopStatus>(LOOP_STATUS);
export const saveLoopStatus = (s: LoopStatus) => set(LOOP_STATUS, s);
export const saveLoopSettings = async (s: LoopSettings) => set('loop', { ...s, password: await seal(s.password) });
/** Only the Submit switch: the stored password is kept as it is (still sealed), so this works while the vault is locked. */
export const saveLoopSubmit = async (submit: boolean) => set('loop', { ...(await get<object>('loop')), submit });

/** Lock the saved secrets behind `passphrase` (a new one replaces the old), or with '' store them plainly again.
 * They must be readable first: a locked vault would read as empty and the secrets be lost. */
export async function setPassphrase(passphrase: string): Promise<void> {
  if ((await vaultState()) === 'locked') throw new Error('Unlock your saved secrets first.');
  const [api, account, loop] = [await getApiKey(), await getAccountPassword(), await getLoopSettings()];
  await replaceVault(passphrase, async (seal) =>
    ({ [K.apiKey]: await seal(api), [K.accountPassword]: await seal(account), loop: { ...loop, password: await seal(loop.password) } }));
}

/** Forgotten passphrase: drop the lock and the secrets it held (the key and passwords are entered again). */
export async function forgetSecrets(): Promise<void> {
  const loop = await getLoopSettings();
  await replaceVault('', async () => ({ [K.apiKey]: '', [K.accountPassword]: '', loop: { ...loop, password: '' } }));
}

export const getSavedAnswers = async () => (await get<Record<string, ProfileValue>>(K.answers)) ?? {};
// One write at a time: two answers settling together would otherwise each overwrite the other's read.
let answerWrites: Promise<unknown> = Promise.resolve();
export const saveAnswer = (key: string, value: ProfileValue) =>
  (answerWrites = answerWrites.catch(() => {}).then(async () => set(K.answers, { ...(await getSavedAnswers()), [key]: value })));

/** Profiles kept for other kinds of job (software, data…): a profile and its resumes each. The one in use is the profile
 * and resumes above; the others wait here, by name. */
interface Persona { profile?: Profile; resumes: StoredFile[] }
interface Personas { active: string; others: Record<string, Persona> }
const getPersonas = async (): Promise<Personas> => (await get<Personas>('personas')) ?? { active: 'Main', others: {} };
// `shown`: the profile the page shows. Another tab may have switched since, and acting then would hit another profile.
async function personasAsShown(shown?: string): Promise<Personas> {
  const p = await getPersonas();
  if (shown !== undefined && shown !== p.active) throw new Error('Profiles changed in another tab: reload this page.');
  return p;
}
const current = async (): Promise<Persona> => ({ profile: await get<Profile>(K.profile), resumes: await getResumes() });
// The profile taken out and the list, in one write: a crash between them would lose the profile put away.
async function use(p: Persona, personas: Personas) {
  await browser.storage.local.set({ ...(p.profile && { [K.profile]: p.profile }), resumes: p.resumes, personas });
  await browser.storage.local.remove(p.profile ? K.resume : [K.resume, K.profile]);
}

/** The profile names, the one in use first. */
export async function profileNames(): Promise<{ active: string; names: string[] }> {
  const p = await getPersonas();
  return { active: p.active, names: [p.active, ...Object.keys(p.others).sort()] };
}

/** Put the profile in use away under its name and take out `name`'s. */
export async function switchProfile(name: string, shown?: string): Promise<void> {
  const p = await personasAsShown(shown);
  const next = p.others[name];
  if (name === p.active || !next) return;
  const { [name]: _taken, ...rest } = p.others;
  await use(next, { active: name, others: { ...rest, [p.active]: await current() } });
}

/** A new profile named `name`, starting as a copy of the one in use, and switched to. */
export async function addProfile(name: string): Promise<void> {
  if (!PAID) throw new Error(PAID_ONLY);
  const p = await getPersonas();
  name = name.trim();
  if (!name) throw new Error('Name the new profile.');
  if (name === p.active || p.others[name]) throw new Error(`There is a profile named ${name} already.`);
  await set('personas', { active: name, others: { ...p.others, [p.active]: await current() } });
}

/** Delete the profile in use and switch to another; the last one is never deleted. */
export async function deleteProfile(shown: string): Promise<void> {
  const p = await personasAsShown(shown);
  const [name] = Object.keys(p.others).sort();
  if (!name) throw new Error('This is your only profile.');
  const { [name]: next, ...others } = p.others;
  await use(next!, { active: name, others });
}
