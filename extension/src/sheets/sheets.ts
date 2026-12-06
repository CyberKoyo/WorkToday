import { browser } from 'wxt/browser';
import { getSheet, saveSheet, type Application } from '../storage/store';

// OAuth client ID (type "Web application") from the developer's Google Cloud project; see the README.
const CLIENT_ID: string = import.meta.env.WXT_GOOGLE_CLIENT_ID ?? '';
export const sheetsConfigured = !!CLIENT_ID;
// drive.file: only spreadsheets this extension created. Non-sensitive, so no Google security review.
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://sheets.googleapis.com/v4/spreadsheets';
export const HEADER = ['Job application', 'Date applied', 'Job posting URL', 'Location'];

// shortcut: implicit-flow tokens last an hour and renew without a prompt only while the browser is signed in to Google;
// rows wait locally until the next Sync. Move to a code flow with refresh tokens (needs a server secret) if that bites.
/** A Google access token for `scope` (Sheets here, Gmail in gmail/gmail.ts) and when it expires (ms). */
export async function googleToken(scope: string, interactive: boolean): Promise<{ token: string; expires: number }> {
  if (!CLIENT_ID) throw new Error('Google sign-in is not set up in this build.');
  const state = crypto.randomUUID();
  const back = await browser.identity.launchWebAuthFlow({
    interactive,
    url: `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: CLIENT_ID, response_type: 'token', redirect_uri: browser.identity.getRedirectURL(), scope, state,
      ...(interactive ? {} : { prompt: 'none' }),
    })}`,
  });
  const reply = new URLSearchParams(new URL(back ?? '').hash.slice(1));
  const token = reply.get('access_token');
  if (!token || reply.get('state') !== state) throw new Error('Google sign-in did not complete.');
  return { token, expires: Date.now() + Number(reply.get('expires_in') ?? 3600) * 1000 };
}

async function authorize(interactive: boolean): Promise<string> {
  const t = await googleToken(SCOPE, interactive);
  await saveSheet({ ...(await getSheet()), ...t });
  return t.token;
}

async function accessToken(interactive: boolean): Promise<string> {
  const s = await getSheet();
  return s.token && (s.expires ?? 0) > Date.now() + 60_000 ? s.token : authorize(interactive);
}

async function post(path: string, body: unknown, interactive = false, method = 'POST'): Promise<{ spreadsheetId?: string; spreadsheetUrl?: string }> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${await accessToken(interactive)}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (res.ok) return res.json();
  const s = await getSheet();
  // A revoked token or a deleted sheet would otherwise fail every sync from here on; drop it so Connect starts clean.
  if (res.status === 401) await saveSheet({ id: s.id, url: s.url });
  if (res.status === 404) await saveSheet({ token: s.token, expires: s.expires });
  throw new Error(res.status === 404 ? 'The spreadsheet is gone. Connect again to make a new one.'
    : res.status === 401 ? 'Google sign-in expired. Connect again.' : `Google Sheets error (HTTP ${res.status}).`);
}

// RAW, not USER_ENTERED: a page title starting with "=" must land as text, never run as a formula.
const append = (id: string, values: string[][], interactive = false) =>
  post(`/${id}/values/A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { values }, interactive);

/** Sign in (a Google prompt when needed) and make the spreadsheet on first use. Call from a click on an extension page. */
export async function connectSheet(): Promise<void> {
  await accessToken(true);
  if ((await getSheet()).id) return;
  const made = await post('', { properties: { title: 'Job Applications' } }, true);
  if (!made.spreadsheetId) throw new Error('Google did not create the spreadsheet.');
  await saveSheet({ ...(await getSheet()), id: made.spreadsheetId, url: made.spreadsheetUrl, cols: HEADER.length });
  await append(made.spreadsheetId, [HEADER], true);
}

/** A sheet made before a column was added gets the longer header row once (its first row is the header connectSheet wrote). */
async function widenHeader(id: string): Promise<void> {
  if (((await getSheet()).cols ?? 3) >= HEADER.length) return;
  await post(`/${id}/values/A1:${String.fromCharCode(64 + HEADER.length)}1?valueInputOption=RAW`, { values: [HEADER] }, false, 'PUT');
  await saveSheet({ ...(await getSheet()), cols: HEADER.length });
}

export async function appendRows(rows: Application[]) {
  const id = (await getSheet()).id!;
  await widenHeader(id);
  await append(id, rows.map((r) => [r.name, r.date, r.url, r.location ?? '']));
}
