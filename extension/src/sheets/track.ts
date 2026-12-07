import { clean } from '../ats/field';
import { getApplications, getSheet, saveApplications, saveSheet } from '../storage/store';
import { appendRows } from './sheets';
import { sameJob } from '../tracker/sameJob';
import { getApplications as getTracked, updateApplication } from '../tracker/store';

// One job at a time: two tabs logging together would otherwise each overwrite the other's read. Background only.
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(job: () => Promise<T>): Promise<T> => (queue = queue.catch(() => {}).then(job)) as Promise<T>;

async function sync(): Promise<void> {
  if (!(await getSheet()).id) return;
  const apps = await getApplications();
  const rows = apps.filter((a) => !a.synced);
  if (!rows.length) return;
  await appendRows(rows);
  await saveApplications(apps.map((a) => ({ ...a, synced: true })));
}

/** Push the rows the Google Sheet does not have yet. Rejects with the reason when Google refuses. */
export const syncSheet = () => serial(sync);

/** Forget the sheet and its token (the spreadsheet stays in Drive). Every row waits again, for the sheet a reconnect makes. */
export const disconnectSheet = () => serial(async () => {
  await saveSheet({});
  await saveApplications((await getApplications()).map((a) => ({ ...a, synced: false })));
});

const web = (u: string | undefined) => !!u && /^https?:\/\//i.test(u);
const HOP_MS = 2 * 3600_000;
const SEEN_MAX = 20;

/**
 * Log an application once, then try the sheet. A sheet failure keeps the row for the next sync. Filling it again at
 * another address adds that address to its row: the same job (sameJob), or a page reached from a site where an
 * application was filled in the last two hours (`from`, the page's referrer: the careers page's Apply led here).
 * `location`: what the posting says; `guess` is asked only for a new row without one. A row logged without a location
 * takes one found on a later step (the Applications log only: a row already in the sheet stays as it was sent).
 */
export const trackApplication = (name: string, url: string, now = new Date(), from?: string, company?: string,
  where: { location?: string; guess?: () => Promise<string> } = {}) => serial(async () => {
  const key = url.split('#')[0]!;
  if (!web(key)) return; // the dashboard links to it
  const apps = await getApplications();
  const addresses = (a: (typeof apps)[number]) => [a.url, ...(a.seen ?? [])];
  const origin = new URL(key).origin;
  const fromOrigin = web(from) ? new URL(from!).origin : '';
  let i = apps.findIndex((a) => addresses(a).some((k) => sameJob(k, key)));
  if (i < 0 && fromOrigin && fromOrigin !== origin) {
    const recent = apps.map((a, n) => [a, n] as const)
      .filter(([a]) => a.at && now.getTime() - a.at < HOP_MS && addresses(a).some((k) => new URL(k).origin === fromOrigin));
    i = recent.sort(([a], [b]) => b.at! - a.at!)[0]?.[1] ?? -1;
  }
  const found = clean(where.location ?? '').slice(0, 300);
  if (i < 0) {
    const location = found || clean(await where.guess?.().catch(() => '') ?? '').slice(0, 300); // a Gemini failure only costs the guess
    apps.push({ name: clean(name).slice(0, 200) || new URL(key).hostname, url: key, date: now.toLocaleDateString('en-CA'), at: now.getTime(),
      ...(company ? { company: clean(company).slice(0, 200) } : {}), ...(location ? { location } : {}) });
  } else {
    const a = apps[i]!;
    apps[i] = { ...a, at: now.getTime(), ...(addresses(a).includes(key) ? {} : { seen: [...(a.seen ?? []), key].slice(-SEEN_MAX) }),
      ...(!a.location && found ? { location: found } : {}) };
  }
  await saveApplications(apps);
  await sync().catch((e) => console.warn('[workday-filler] sheet not updated:', e));
});

/**
 * A confirmation page at `url`: the application filled there (or elsewhere on its site) in the last two hours was sent
 * today, and both logs take that date. A row already in the Google Sheet keeps the date it went in with.
 */
export const markSubmitted = (url: string, now = new Date()) => serial(async () => {
  const key = url.split('#')[0]!;
  if (!web(key)) return;
  const origin = new URL(key).origin;
  const apps = await getApplications();
  const recent = apps.filter((a) => a.at && now.getTime() - a.at < HOP_MS).sort((a, b) => b.at! - a.at!);
  const addresses = (a: (typeof apps)[number]) => [a.url, ...(a.seen ?? [])];
  const app = recent.find((a) => addresses(a).some((k) => sameJob(k, key)))
    ?? recent.find((a) => addresses(a).some((k) => new URL(k).origin === origin));
  const date = now.toLocaleDateString('en-CA');
  if (!app || app.date === date) return;
  await saveApplications(apps.map((a) => (a === app ? { ...a, date } : a)));
  const row = (await getTracked()).find((r) => r.url === app.url); // read after: it copies a new logged row in first
  if (row) await updateApplication({ ...row, date });
});
