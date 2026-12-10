import { clean } from '../ats/field';
import { getApplications, getSheet, saveApplications, saveSheet, type Application } from '../storage/store';
import { appendRows } from './sheets';
import { jobIds, sameJob } from '../tracker/sameJob';
import { getApplications as getTracked, updateApplication } from '../tracker/store';
import { browser } from 'wxt/browser';
import { DAILY_APPLICATIONS } from '../plan';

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

/** The logged row a fill at `key` belongs to (see trackApplication), or -1 for a new application. */
function rowFor(apps: Application[], key: string, from: string | undefined, now: Date): number {
  const addresses = (a: Application) => [a.url, ...(a.seen ?? [])];
  // An address naming no job (SuccessFactors' /portalcareer?_s.crb=…) is every job's on that site: only a row filled
  // there lately is its own. shortcut: two such jobs filled within 2 h share a row; compare titles if that matters.
  const lately = (a: Application) => jobIds(key).size > 0 || (!!a.at && now.getTime() - a.at < HOP_MS);
  const i = apps.findIndex((a) => lately(a) && addresses(a).some((k) => sameJob(k, key)));
  if (i >= 0 || !web(from)) return i;
  const ref = new URL(from!);
  if (ref.origin === new URL(key).origin) return i;
  // A full referrer is the page whose Apply led here: only that job's row.
  // shortcut: an origin-only referrer (the browsers' default policy) names just the site, so a second job reached from a
  // site filled on in the last 2 h joins the latest row there and takes no daily place; tell them apart if that matters.
  const led = ref.pathname === '/' && !ref.search ? (k: string) => new URL(k).origin === ref.origin : (k: string) => sameJob(k, from!);
  const recent = apps.map((a, n) => [a, n] as const)
    .filter(([a]) => a.at && now.getTime() - a.at < HOP_MS && addresses(a).some(led));
  return recent.sort(([a], [b]) => b.at! - a.at!)[0]?.[1] ?? -1;
}

// New applications started today. Its own count, not the log's rows: deleting a row gives no fill back.
interface Daily { date: string; n: number }
const DAILY = 'dailyApplications';
const startedToday = async (date: string) => {
  const d = (await browser.storage.local.get(DAILY))[DAILY] as Daily | undefined;
  return d?.date === date ? d.n : 0;
};

// Fills let through as new applications whose row is not logged yet (it comes when the fill ends), by address: they
// count toward the limit, so two tabs filled together cannot both take the last one. storage.session: kept when the
// background is stopped and restarted (MV3), not across a browser restart.
const RESERVED_MS = 10 * 60_000; // longer than a fill with Gemini drafts takes
const RESERVED = 'reservedFills';
const reserved = async (now: Date) => Object.fromEntries(Object.entries(((await browser.storage.session.get(RESERVED))[RESERVED] ?? {}) as Record<string, number>)
  .filter(([, at]) => now.getTime() - at <= RESERVED_MS));
const saveReserved = (r: Record<string, number>) => browser.storage.session.set({ [RESERVED]: r });
const reservedFor = (r: Record<string, number>, key: string) => Object.keys(r).find((k) => sameJob(k, key));

/** Refused (with the reason) when today's new applications are used up and the page at `url` starts another one. */
export const fillAllowed = (url: string, from?: string, now = new Date()) => serial(async (): Promise<{ ok: true } | { ok: false; message: string }> => {
  const key = url.split('#')[0]!;
  if (!web(key)) return { ok: true };
  const r = await reserved(now);
  if (rowFor(await getApplications(), key, from, now) >= 0 || reservedFor(r, key)) return { ok: true }; // a step of one already started
  if ((await startedToday(now.toLocaleDateString('en-CA'))) + Object.keys(r).length >= DAILY_APPLICATIONS)
    return { ok: false, message: `You have started ${DAILY_APPLICATIONS} applications today, the daily limit. Applications already started still fill; new ones can start tomorrow.` };
  await saveReserved({ ...r, [key]: now.getTime() });
  return { ok: true };
});

const unreserve = async (key: string, now: Date) => {
  const r = await reserved(now);
  const k = reservedFor(r, key);
  if (k) { delete r[k]; await saveReserved(r); }
};

/** A fill at `url` that filled nothing (so logs nothing): the place fillAllowed held for it goes back. */
export const fillReleased = (url: string, now = new Date()) => serial(() => unreserve(url.split('#')[0]!, now));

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
  const i = rowFor(apps, key, from, now);
  const addresses = (a: Application) => [a.url, ...(a.seen ?? [])];
  const found = clean(where.location ?? '').slice(0, 300);
  if (i < 0) {
    const location = found || clean(await where.guess?.().catch(() => '') ?? '').slice(0, 300); // a Gemini failure only costs the guess
    const date = now.toLocaleDateString('en-CA');
    apps.push({ name: clean(name).slice(0, 200) || new URL(key).hostname, url: key, date, at: now.getTime(),
      ...(company ? { company: clean(company).slice(0, 200) } : {}), ...(location ? { location } : {}) });
    await browser.storage.local.set({ [DAILY]: { date, n: (await startedToday(date)) + 1 } satisfies Daily });
    await unreserve(key, now); // now counted by its row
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
  if (row) await updateApplication({ id: row.id, date }); // only the date: an edit made meanwhile stays
});
