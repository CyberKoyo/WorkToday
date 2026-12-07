import type { Profile, WorkEntry, EduEntry } from '../profile/profile';
import { pressKey, rawSet, setNativeValue, waitFor } from '../fill/dom';
import { matchOption, norm } from '../fill/matchOption';
import { clean, type FillResult } from '../ats/field';

const MAX_ENTRIES = 10;

/** First match inside the host's shadow tree, however many roots down. */
// The option's click() is the page's own method, which a content script does not see; its item's spl-select event
// is what runs it.
export const choose = (o: HTMLElement) =>
  (o.shadowRoot?.querySelector('spl-dropdown-item') ?? o).dispatchEvent(new Event('spl-select', { bubbles: true, composed: true }));

export function deep<T extends HTMLElement>(host: Element | null, sel: string): T | null {
  const root = host?.shadowRoot;
  if (!root) return null;
  const hit = root.querySelector<T>(sel);
  if (hit) return hit;
  for (const el of root.querySelectorAll('*')) { const d = deep<T>(el, sel); if (d) return d; }
  return null;
}

type Editor = HTMLElement;
const box = (ed: Editor, host: string, sel = 'input,textarea') => deep<HTMLInputElement | HTMLTextAreaElement>(ed.querySelector(host), sel);

function setText(ed: Editor, host: string, value: string) {
  const el = box(ed, host);
  if (el && value && !el.value.trim()) setNativeValue(el, value);
}

// An spl-autocomplete must have one of its options picked; typed text alone is not kept (live Wellmark, 2026-11-26).
// Title and Institution list the site's suggestions; Company and Institution also list the typed text itself
// ("#spl-custom-option"); a location lists suggestions only. Takes the suggestion named exactly this, else the typed
// text, else (a location) the city it names ("New York City" picks "New York, NY, US", live Bosch 2026-12-07), else
// the closest suggestion; with none the field is left empty. Never "Cannot find your city?" (manual entry).
export async function pickAuto(host: HTMLElement | null, value: string, timeoutMs: number): Promise<FillResult> {
  const el = deep<HTMLInputElement>(host, 'input');
  if (!host?.shadowRoot || !el || !value) return 'error';
  if (el.value.trim()) return 'skipped_nonempty';
  el.focus();
  rawSet(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  const city = norm(value.replace(/\s+city$/i, ''));
  const pick = () => {
    const opts = [...host.shadowRoot!.querySelectorAll<HTMLElement>('spl-select-option')].filter((o) => o.getAttribute('value') !== 'goToManualLocationMode');
    const exact = opts.find((o) => norm(o.getAttribute('value') ?? '') === norm(value));
    if (exact) return exact;
    const own = opts.find((o) => o.getAttribute('value') === '#spl-custom-option');
    if (own) return norm(clean(own.textContent)) === norm(value) ? own : null; // once it shows this text, not the last
    const named = opts.find((o) => norm(clean(o.textContent).split(',')[0]!) === city);
    if (named) return named;
    const i = matchOption(value, opts.map((o) => clean(o.textContent)));
    return i === -1 ? null : opts[i]!;
  };
  const hit = await waitFor(pick, timeoutMs);
  if (hit) { choose(hit); return 'filled'; }
  console.warn('[workday-filler] no option for', host.getAttribute('label'), JSON.stringify(value));
  rawSet(el, '');
  el.dispatchEvent(new Event('input', { bubbles: true }));
  pressKey(el, 'Escape', 27);
  return 'no_match';
}
const setAuto = (ed: Editor, label: string, value: string, timeoutMs: number) =>
  value ? pickAuto(ed.querySelector<HTMLElement>(`spl-autocomplete[label="${label}"]`), value, timeoutMs) : undefined;

// An spl-date-field is a month-and-year picker that reads a typed date on Enter, YYYY-MM-DD only ("06/2024" is
// January, live). A YYYY-MM or YYYY date.
function setMonth(ed: Editor, label: string, value: string) {
  const m = value.match(/^(\d{4})(?:-(\d{2}))?/);
  const el = box(ed, `spl-date-field[label="${label}"]:not([disabled])`, 'input.flatpickr-input');
  if (!m || !el || el.value) return;
  el.focus();
  setNativeValue(el, `${m[1]!}-${m[2] ?? '01'}-01`);
  pressKey(el, 'Enter', 13);
}

async function fillWork(ed: Editor, w: WorkEntry, timeoutMs: number) {
  await setAuto(ed, 'Title', w.title, timeoutMs);
  await setAuto(ed, 'Company', w.company, timeoutMs);
  await setAuto(ed, 'Office location', w.location, timeoutMs);
  setText(ed, 'spl-textarea[label="Description"]', w.description);
  setMonth(ed, 'From', w.startDate);
  const current = [...ed.querySelectorAll('oc-checkbox')].find((c) => /currently/i.test(c.textContent ?? ''));
  const tick = deep<HTMLInputElement>(current?.querySelector('spl-checkbox') ?? null, 'input[type="checkbox"]');
  if (w.current && tick && !tick.checked) tick.click();
  if (!w.current) setMonth(ed, 'To', w.endDate);
}

async function fillEdu(ed: Editor, e: EduEntry, timeoutMs: number) {
  await setAuto(ed, 'Institution', e.school, timeoutMs);
  setText(ed, 'spl-input[label="Major"]', e.fieldOfStudy);
  setText(ed, 'spl-input[label="Degree"]', e.degree);
  // Wellmark's education has no dates (it shows a Connecticut notice instead); another company's may.
  setMonth(ed, 'From', e.startDate);
  setMonth(ed, 'To', e.endDate);
}

/**
 * Experience and Education start empty: each entry is an inline editor opened by "Add" and saved into a card.
 * Adds the profile entries no card shows yet (the resume prefill may have added some). An editor the site will
 * not save (a required field it wants is empty) is left open for the applicant, and nothing more is added.
 */
async function addSection<T>(doc: Document, name: 'experience' | 'education', entries: T[], keys: (e: T) => string[],
  fill: (ed: Editor, e: T) => Promise<void>, timeoutMs: number) {
  const sec = doc.querySelector<HTMLElement>(`oc-${name}`);
  if (!sec) return;
  const editor = () => sec.querySelector<HTMLElement>(`oc-${name}-edit-form`);
  for (const e of entries.slice(0, MAX_ENTRIES)) {
    if (editor()) return; // the applicant's, or one the site would not save
    // Saved when one card holds every key as whole words: "IBM" is not "IBMX", nor a company and a title on two cards.
    const saved = [...sec.querySelectorAll(`[data-test="${name}-entry"]`)].map((c) => ` ${norm(c.textContent ?? '')} `);
    const k = keys(e).map(norm).filter(Boolean);
    if (!k.length || saved.some((c) => k.every((x) => c.includes(` ${x} `)))) continue;
    sec.querySelector<HTMLElement>(`spl-button[aria-label="Add ${name} entry"]`)?.click();
    const ed = await waitFor(editor, timeoutMs);
    if (!ed) return;
    await fill(ed, e);
    sec.querySelector<HTMLElement>(`spl-button[aria-label="Save ${name} entry"]`)?.click();
    if (!(await waitFor(() => (editor() ? null : true), timeoutMs))) return;
  }
}

export async function addEntries(doc: Document, profile: Profile, timeoutMs = 3000): Promise<void> {
  await addSection(doc, 'experience', profile.work, (w) => [w.company, w.title], (ed, w) => fillWork(ed, w, timeoutMs), timeoutMs);
  await addSection(doc, 'education', profile.education, (e) => [e.school], (ed, e) => fillEdu(ed, e, timeoutMs), timeoutMs);
}
