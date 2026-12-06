import type { AtsAdapter } from '../ats/types';
import { clean, type ExtractedField } from '../ats/field';
import { OR } from './selectors';
import { discoverFields, extractGeneric } from '../generic/extract';
import { fillGeneric, fillFileGeneric } from '../generic/fill';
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
function zipFirst(fields: ExtractedField[]): ExtractedField[] {
  const zip = fields.findIndex((f) => /^(postal|zip)\b/i.test(f.label.trim()));
  const first = fields.findIndex((f) => ADDRESS_PART.test(f.label.trim()));
  if (zip < 0 || first < 0 || zip < first) return fields;
  const out = [...fields];
  out.splice(first, 0, ...out.splice(zip, 1));
  return out;
}

export const oracle: AtsAdapter = {
  id: 'oracle',
  // By path: employers also serve it on their own domain (careers.inl.gov), reached through auto.js or the toolbar.
  detect: (u) => u.pathname.startsWith('/hcmUI/CandidateExperience/'),
  isFormPage: (doc) => { const r = formRoot(doc); return !!r && discoverFields(r).length > 0; },
  stepKey: (doc) => `${path(doc)}|${clean(formRoot(doc)?.querySelector(OR.heading)?.textContent)}`,
  extract: (doc) => { const r = formRoot(doc); return r ? zipFirst(extractGeneric(r)) : []; },
  fill: fillGeneric,
  fillFile: (f, file) => fillFileGeneric(f, file),
  ensureGroups: async (doc, p) => { await addTimelineEntries(doc, p); await addProfileTiles(doc, p); },
};
