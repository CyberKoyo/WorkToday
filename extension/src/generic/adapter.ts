import type { AtsAdapter } from '../ats/types';
import { clean } from '../ats/field';
import { discoverFields, extractGeneric, shadowRoots, type GenericOptions, type Reach, type Skip } from './extract';
import { fillGeneric, fillFileGeneric, optionsGeneric } from './fill';

// Search, login and job-alert forms sit beside the application and have enough fields to pass for one. A password box
// marks a login form only when shown (Taleo's one page-wide form keeps a hidden re-enter-password popup) and the form
// asks little else (Avature's application creates the account on the same page, live 2026-11-30).
const shown = (el: HTMLElement) => !el.closest('[hidden],[style*="display: none"],[style*="display:none"]') && (el.checkVisibility?.() ?? true);
const LOGIN_FIELDS = 6;
const signIn = (f: HTMLFormElement) => [...f.querySelectorAll<HTMLElement>('input[type="password"]')].some(shown)
  && [...f.querySelectorAll<HTMLElement>('input:not([type="hidden"]):not([type="password"]),select,textarea')].filter(shown).length < LOGIN_FIELDS;
export const notApplication = (f: HTMLFormElement) => signIn(f)
  || /search|login|signin|sign-in|alert/i.test(`${f.id} ${f.className} ${f.getAttribute('action') ?? ''} ${f.getAttribute('role') ?? ''}`);

export const inSideForm: Skip = (el) => { const f = el.closest('form'); return !!f && notApplication(f); };

/** The form holding most of the page's fields; the whole page when they live outside any one form; the shadow root
 *  holding them when the page itself has next to none (a web-component app, live UKG). */
export function applicationRoot(doc: Document, reach: Reach = {}): HTMLElement | ShadowRoot {
  const total = discoverFields(doc.body, inSideForm, reach).length;
  if (total < 2) {
    let root: ShadowRoot | null = null;
    let most = total;
    for (const r of shadowRoots(doc.body)) { const n = discoverFields(r, inSideForm, reach).length; if (n > most) { root = r; most = n; } }
    if (root) return root;
  }
  let best: HTMLFormElement | null = null;
  let bestCount = 0;
  for (const f of doc.forms) {
    if (notApplication(f)) continue;
    const n = discoverFields(f, undefined, reach).length;
    if (n > bestCount) { best = f; bestCount = n; }
  }
  return best && bestCount >= 2 && bestCount * 2 >= total ? best : doc.body;
}

/** The fields of the page's application form. */
export const applicationFields = (doc: Document, reach: Reach = {}) => discoverFields(applicationRoot(doc, reach), inSideForm, reach);

// Two of the questions every application opens with: what tells one from a search box, a chat box or a newsletter sign-up.
const IDENTITY = /\b(first|last|full|legal|given|family) name\b|e-?mail|\bphone\b|r[eé]sum[eé]|\bcv\b|linkedin/i;
export const asksIdentity = (doc: Document, reach: Reach = {}) => applicationFields(doc, reach).filter((f) => IDENTITY.test(f.label)).length >= 2;

// With the hash: Cornerstone moves #1 → #2 between steps under the same heading (live 2026-11-30).
const path = (doc: Document) => { const l = doc.defaultView?.location; return `${l?.pathname ?? ''}${l?.search ?? ''}${l?.hash ?? ''}`; };

/** The generic reader with `reach` for a site that needs it (src/hosted). */
export const genericWith = (reach: Reach & Pick<GenericOptions, 'sectionOf'>): AtsAdapter => ({
  ...generic,
  isFormPage: (doc) => applicationFields(doc, reach).length > 0,
  stepKey: (doc) => `${path(doc)}|${clean(applicationRoot(doc, reach).querySelector('h1, h2, [role="heading"]')?.textContent)}`,
  extract: (doc) => extractGeneric(applicationRoot(doc, reach), { skip: inSideForm, hiddenFiles: true, ...reach }),
});

// Any other site, started from the toolbar button. Never picked by URL, so detect matches nothing.
export const generic: AtsAdapter = {
  id: 'generic',
  detect: () => false,
  isFormPage: (doc) => applicationFields(doc).length > 0,
  stepKey: (doc) => `${path(doc)}|${clean(applicationRoot(doc).querySelector('h1, h2, [role="heading"]')?.textContent)}`,
  extract: (doc) => extractGeneric(applicationRoot(doc), { skip: inSideForm, hiddenFiles: true }),
  fill: fillGeneric,
  options: optionsGeneric,
  fillFile: (f, file) => fillFileGeneric(f, file),
  ensureGroups: async () => {}, // no known "Add" button; the applicant adds extra rows, then presses Auto-fill again
};
