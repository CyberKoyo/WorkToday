import { browser } from 'wxt/browser';
import { companyFromUrl } from './company';

/** url: the page Auto-fill logged it from (rows copied from the auto-logged list). followUp: the day to follow up
 * (YYYY-MM-DD; '' for never; unset for a week after `date`, popup/stats followUpOn). */
export interface Application { id: string; title: string; company: string; date: string; salary: string; location: string; status: string; url?: string; followUp?: string }

const KEY = 'tracker';
const LOGGED = 'applications'; // the auto-logged list ({name, url, date}); see storage/store

const read = async (): Promise<Application[]> => ((await browser.storage.local.get(KEY))[KEY] as Application[] | undefined) ?? [];

/** Tracker rows were once kept under the auto-logged list's key, where the dashboard broke on them (no url): move them here. */
export async function moveTrackedRows(): Promise<void> {
  const s = await browser.storage.local.get([KEY, LOGGED]);
  const old = (s[LOGGED] as Array<Partial<Application> & { url?: string }> | undefined) ?? [];
  const tracked = old.filter((a) => !a.url);
  if (!tracked.length) return;
  const have = (s[KEY] as Application[] | undefined) ?? [];
  const ids = new Set(have.map((a) => a.id));
  // One write, straight after the read: another page doing the same at once writes the same lists.
  await browser.storage.local.set({ [KEY]: [...have, ...(tracked as Application[]).filter((a) => !ids.has(a.id))], [LOGGED]: old.filter((a) => a.url) });
}

const COPIED = 'trackerCopied'; // addresses already copied in: a row deleted from the log stays deleted

// The logged rows not copied in yet, as the rows copyLogged makes of them (`s`: the tracker, logged and copied lists).
// A copy's id comes from its url: pages copying at once make the same row, so a later update by id finds it.
function uncopied(s: Record<string, unknown>) {
  const have = (s[KEY] as Application[] | undefined) ?? [];
  const logged = (s[LOGGED] as Array<{ name: string; url: string; date: string; company?: string; location?: string }> | undefined) ?? [];
  const copied = new Set((s[COPIED] as string[] | undefined) ?? []);
  const fresh = logged.filter((a) => a.url && !copied.has(a.url));
  const urls = new Set(have.map((a) => a.url));
  return { have, copied, fresh, rows: [...new Map(fresh.filter((a) => !urls.has(a.url)).map((a): [string, Application] => [a.url, {
    id: `logged:${a.url}`, title: a.name, company: a.company || companyFromUrl(a.url), date: a.date, salary: '', location: a.location ?? '', status: 'Applied', url: a.url }])).values()] };
}
const readCopy = async () => uncopied(await browser.storage.local.get([KEY, LOGGED, COPIED]));

/** Copy each application Auto-fill logged into this list once, where it can be edited. */
export async function copyLogged(): Promise<void> {
  const { have, copied, fresh, rows } = await readCopy();
  if (!fresh.length) return;
  // One write, straight after the read: a run cut off never half-copies, and pages copying at once write the same rows.
  await browser.storage.local.set({ [KEY]: [...have, ...rows], [COPIED]: [...copied, ...fresh.map((a) => a.url)] });
}

export const getApplications = async (): Promise<Application[]> => { await moveTrackedRows(); await copyLogged(); return read(); };
/** The list getApplications gives, without writing anything: for a reader beside the pages that edit it (the badge). */
export const peekApplications = async (): Promise<Application[]> => { const { have, rows } = await readCopy(); return [...have, ...rows]; };
export const saveApplications = (list: Application[]) => browser.storage.local.set({ [KEY]: list });

export const addApplications = async (list: Omit<Application, 'id'>[]) =>
  saveApplications([...(await getApplications()), ...list.map((a) => ({ ...a, id: crypto.randomUUID() }))]);
export const addApplication = (a: Omit<Application, 'id'>) => addApplications([a]);
/** Only the fields given change, on the row as it is now: the url the form has no field for, and anything left out, stay. */
export const updateApplication = async (a: Partial<Application> & Pick<Application, 'id'>) =>
  saveApplications((await getApplications()).map((x) => (x.id === a.id ? { ...x, ...a } : x)));
export const removeApplication = async (id: string) =>
  saveApplications((await getApplications()).filter((a) => a.id !== id));

// Local calendar day, in the form <input type="date"> takes.
export const today = () => new Date().toLocaleDateString('en-CA');
