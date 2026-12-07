import { browser } from 'wxt/browser';
import { googleToken, sheetsConfigured } from '../sheets/sheets';
import { getApplications, saveApplications } from '../tracker/store';
import { applyReplies, classify, type Mail } from './replies';

// Read-only, and only the headers and Gmail's snippet are asked for (format=metadata): no message body is fetched, and
// nothing read leaves the browser. gmail.readonly is a restricted scope: a build for the public needs Google's review.
const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
// The kinds of email that answer an application, from the last 60 days.
const QUERY = 'newer_than:60d -in:sent -in:chats (application OR applying OR interview OR candidacy OR candidate OR offer OR unfortunately OR "next steps")';
const MAX_MAILS = 100; // a page
const MAX_PAGES = 5;
const AT_ONCE = 5; // message fetches in flight: more trips Gmail's rate limit (HTTP 429)
const SEEN_MAX = 1000;

export const gmailConfigured = sheetsConfigured; // the same Google OAuth client
interface GmailState { token?: string; expires?: number; seen?: string[]; at?: number }
const KEY = 'gmail';
export const getGmail = async () => ((await browser.storage.local.get(KEY))[KEY] as GmailState | undefined) ?? {};
const saveGmail = (g: GmailState) => browser.storage.local.set({ [KEY]: g });

async function token(interactive: boolean): Promise<string> {
  const g = await getGmail();
  if (g.token && (g.expires ?? 0) > Date.now() + 60_000) return g.token;
  const t = await googleToken(SCOPE, interactive);
  await saveGmail({ ...(await getGmail()), ...t });
  return t.token;
}

async function get<T>(path: string, auth: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${auth}` } });
  if (res.status === 401) { const g = await getGmail(); await saveGmail({ seen: g.seen, at: g.at }); throw new Error('Google sign-in expired. Check Gmail again.'); }
  if (!res.ok) throw new Error(`Gmail error (HTTP ${res.status}).`);
  return res.json() as Promise<T>;
}

type Meta = { snippet?: string; internalDate?: string; payload?: { headers?: Array<{ name: string; value: string }> } };

/**
 * Read the replies to applications and move their statuses on (replies.ts). `interactive`: may show Google's prompt
 * (a click on an extension page). An email is read again on later checks only while it says something but finds no
 * application (a reply that came before its row). Returns how many applications changed.
 */
export async function checkGmail(interactive: boolean): Promise<number> {
  const auth = await token(interactive);
  const ids: string[] = [];
  let page: string | undefined;
  for (let i = 0; i < MAX_PAGES && (i === 0 || page); i++) {
    const list = await get<{ messages?: Array<{ id: string }>; nextPageToken?: string }>(
      `?${new URLSearchParams({ q: QUERY, maxResults: String(MAX_MAILS), ...(page ? { pageToken: page } : {}) })}`, auth);
    ids.push(...(list.messages ?? []).map((m) => m.id));
    page = list.nextPageToken;
  }
  const seen = new Set((await getGmail()).seen ?? []);
  const fresh = ids.filter((id) => !seen.has(id));
  const mails: Mail[] = [];
  let failed: unknown;
  for (let i = 0; i < fresh.length && !failed; i += AT_ONCE) {
    for (const r of await Promise.allSettled(fresh.slice(i, i + AT_ONCE).map(async (id) => {
      const m = await get<Meta>(`/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`, auth);
      const header = (n: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === n.toLowerCase())?.value ?? '';
      return { id, from: header('From'), subject: header('Subject'), snippet: m.snippet ?? '', at: Number(m.internalDate ?? 0) };
    }))) if (r.status === 'fulfilled') mails.push(r.value); else failed ??= r.reason;
  }
  // The emails read before a failed fetch still count. Read and written with nothing between: a row edited during the
  // fetches keeps the edit, and only the rows an email moves on are written.
  const matched = new Set<string>();
  const apps = await getApplications();
  const changed = new Map(applyReplies(apps, mails, matched).map((a) => [a.id, a.status]));
  if (changed.size) await saveApplications(apps.map((a) => (changed.has(a.id) ? { ...a, status: changed.get(a.id)! } : a)));
  const done = mails.filter((m) => matched.has(m.id) || !classify(m)).map((m) => m.id);
  await saveGmail({ ...(await getGmail()), seen: [...seen, ...done].slice(-SEEN_MAX), at: Date.now() });
  if (failed) throw failed;
  return changed.size;
}
