import { browser } from 'wxt/browser';
import { MIN_PASSPHRASE, open, openWith, seal, sealWith, vaultState, type Sealed } from './vault';

// Everything in storage.local, for another browser: one file, encrypted under a passphrase of the applicant's choosing.
// The passphrase lock stays with each browser, so the secrets go in the file as plain text (inside its encryption) and
// are sealed again by the browser that imports them. Google access tokens stay behind: they expire within the hour.
const FORMAT = 'job-application-filler-backup';
const SECRETS = ['geminiApiKey', 'accountPassword'];
type Data = Record<string, unknown>;
const withoutToken = (v: unknown) => {
  if (!v || typeof v !== 'object') return v;
  const { token: _t, expires: _e, ...rest } = v as Data;
  return rest;
};

// This browser's own notes that a page should fill itself (autofill/marker.ts: `wf:auto-advance|<origin>`): never carried
// in a backup, since one planted by a crafted file would start Auto-fill on that site with no press.
const TRANSIENT = /^wf:[^|]+\|/;
const dropTransient = (data: Data) => { for (const k of Object.keys(data)) if (TRANSIENT.test(k)) delete data[k]; };

// A sealed secret this browser cannot read goes in no file as '': importing it would blank the working one.
const NAMES: Record<string, string> = { geminiApiKey: 'Gemini API key', accountPassword: 'Workday account password', loop: 'job loop sign-in password' };
const readable = (k: string, v: unknown) => open(v, true).catch(() => {
  throw new Error(`Your saved ${NAMES[k]} cannot be read. Enter it again, or use "Forgot it: clear the locked secrets" (Settings), then export.`);
});

async function unlocked() {
  if ((await vaultState()) === 'locked') throw new Error('Unlock your saved secrets first (Settings).');
}

/** The backup file's text. */
export async function exportBackup(passphrase: string): Promise<string> {
  // The file holds the key, passwords, profile and resumes. Import takes any passphrase: files made before this rule.
  if (passphrase.length < MIN_PASSPHRASE) throw new Error(`Use a backup passphrase of at least ${MIN_PASSPHRASE} characters.`);
  await unlocked();
  const data: Data = await browser.storage.local.get(null);
  delete data.vault;
  dropTransient(data);
  for (const k of SECRETS) if (k in data) data[k] = await readable(k, data[k]);
  if (data.loop) data.loop = { ...(data.loop as Data), password: await readable('loop', (data.loop as Data).password) };
  data.sheet = withoutToken(data.sheet);
  data.gmail = withoutToken(data.gmail);
  return JSON.stringify({ format: FORMAT, version: 1, ...(await sealWith(passphrase, JSON.stringify(data))) });
}

/** Replace everything stored here with the backup in `text`. This browser's passphrase lock, if any, is kept. */
export async function importBackup(text: string, passphrase: string): Promise<void> {
  let file: Sealed & { salt: string; format?: string };
  try { file = JSON.parse(text); } catch { throw new Error('This is not a backup file.'); }
  if (file?.format !== FORMAT) throw new Error('This is not a backup file.');
  await unlocked();
  let data: Data;
  try { data = JSON.parse(await openWith(passphrase, file)); } catch { throw new Error('Wrong passphrase, or the file is damaged.'); }
  const vault = (await browser.storage.local.get('vault')).vault;
  for (const k of SECRETS) if (typeof data[k] === 'string') data[k] = await seal(data[k] as string);
  if (data.loop) data.loop = { ...(data.loop as Data), password: await seal(String((data.loop as Data).password ?? '')) };
  delete data.vault;
  dropTransient(data);
  // Written before anything goes, so a failed write loses nothing; this browser's lock stays.
  const old = Object.keys(await browser.storage.local.get(null));
  await browser.storage.local.set(data);
  await browser.storage.local.remove(old.filter((k) => !(k in data) && k !== 'vault'));
}
