import type { AtsAdapter } from '../ats/types';
import { clean, type ExtractedField, type FillResult } from '../ats/field';
import type { ProfileValue } from '../profile/profile';
import { OR } from './selectors';
import { discoverFields, extractGeneric } from '../generic/extract';
import { fillGeneric, fillFileGeneric } from '../generic/fill';
import { waitFor } from '../fill/dom';
import { addProfileTiles, addTimelineEntries } from './timeline';

const path = (doc: Document) => doc.defaultView?.location.pathname ?? '';

function formRoot(doc: Document): HTMLElement | null {
  if (!/\/apply(\/|$)/.test(path(doc))) return null;
  return doc.querySelector<HTMLElement>(OR.root) ?? doc.body;
}

// Oracle's address lists narrow one another: City picked first left only its first zip in the Postal Code list (live
// JPMC 2026-12-06: "New York City" offered 10259, not the applicant's 11372 in Queens). The zip fills city, county and
// state with it, so it goes first.
const ADDRESS_PART = /^(city|town|county|state|province|region)\b/i;
const ZIP = /^(postal|zip)\b/i;
function zipFirst(fields: ExtractedField[]): ExtractedField[] {
  const zip = fields.findIndex((f) => ZIP.test(f.label.trim()));
  const first = fields.findIndex((f) => ADDRESS_PART.test(f.label.trim()));
  if (zip < 0 || first < 0 || zip < first) return fields;
  const out = [...fields];
  out.splice(first, 0, ...out.splice(zip, 1));
  return out;
}

// The account's saved City, County and State narrow the zip list the same way (live JPMC: a returning applicant's
// "New York City" left only 10259). With no match, they are cleared with the list's own × and the zip searched again.
async function fillZip(f: ExtractedField, value: ProfileValue, timeoutMs?: number, missed?: string[]): Promise<FillResult> {
  const r = await fillGeneric(f, value, timeoutMs, missed);
  if (r !== 'no_match') return r;
  const resets = [...f.container.ownerDocument.querySelectorAll<HTMLElement>('button[id$="-reset-button"]')]
    .filter((b) => /\b(city|town|county|state|province|region)\b/i.test(b.getAttribute('aria-label') ?? ''));
  if (!resets.length) return r;
  const boxes = resets.map((b) => b.closest('.cx-select-container')?.querySelector('input')).filter((i) => !!i);
  for (const b of resets) b.click();
  // Oracle empties them a moment later (live: the zip searched at once still got 10259).
  await waitFor(() => boxes.every((i) => !i.value) || null, 3000);
  await new Promise((res) => setTimeout(res, 300));
  return fillGeneric(f, value, timeoutMs, missed);
}

async function fill(f: ExtractedField, value: ProfileValue, timeoutMs?: number, missed?: string[]): Promise<FillResult> {
  if (!ZIP.test(f.label.trim())) return fillGeneric(f, value, timeoutMs, missed);
  const r = await fillZip(f, value, timeoutMs, missed);
  // Oracle fills City, County and State from the zip a moment later. City filled meanwhile was typed over, and that
  // wiped the zip (live JPMC 2026-12-06).
  const city = f.container.ownerDocument.querySelector<HTMLInputElement>('input[name="city"]');
  if (r === 'filled' && city) await waitFor(() => city.value || null, 3000);
  return r;
}

export const oracle: AtsAdapter = {
  id: 'oracle',
  // By path: employers also serve it on their own domain (careers.inl.gov), reached through auto.js or the toolbar.
  detect: (u) => u.pathname.startsWith('/hcmUI/CandidateExperience/'),
  // A step can hold only Add buttons (Experience / Education tiles, no fields until one is pressed): still a step to fill.
  isFormPage: (doc) => { const r = formRoot(doc); return !!r && (discoverFields(r).length > 0 || !!r.querySelector(`${OR.addExperience},${OR.addEducation},${OR.profileItemsAdd}`)); },
  stepKey: (doc) => `${path(doc)}|${clean(formRoot(doc)?.querySelector(OR.heading)?.textContent)}`,
  extract: (doc) => { const r = formRoot(doc); return r ? zipFirst(extractGeneric(r)) : []; },
  fill,
  fillFile: (f, file) => fillFileGeneric(f, file),
  ensureGroups: async (doc, p) => { await addTimelineEntries(doc, p); await addProfileTiles(doc, p); },
};
