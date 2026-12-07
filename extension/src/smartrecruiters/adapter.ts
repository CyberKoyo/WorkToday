import type { AtsAdapter } from '../ats/types';
import { clean, type ExtractedField, type FillResult } from '../ats/field';
import type { ProfileValue } from '../profile/profile';
import { fillGeneric, fillFileGeneric } from '../generic/fill';
import { asText, waitFor } from '../fill/dom';
import { matchOption } from '../fill/matchOption';
import { degreeWord } from '../fill/degree';
import { addEntries, choose, deep, pickAuto } from './entries';

// SmartRecruiters' "oneclick" apply page (live Wellmark, 2026-11-17). Every field is a web component in the page whose
// real input sits in an open shadow root (the phone's is two roots down), so the generic reader sees none of them.
const SR = {
  form: 'oc-oneclick-form',
  // Text boxes carry their label and required flag as attributes on the host.
  // The City box is a location list (live Bosch, 2026-12-07): its input is a combobox, filled by picking a suggestion.
  field: 'spl-input,spl-textarea,spl-phone-field,oc-resume-upload spl-dropzone,oc-location-autocomplete spl-autocomplete',
  title: 'spl-typography-title',
} as const;

const form = (doc: Document) => doc.querySelector<HTMLElement>(SR.form);

// The "Preliminary questions" step after Next (live Western Digital, 2026-12-05): its questions sit in one shadow root,
// each labelled by a slotted span. Lists are autocompletes whose options exist only once something is typed.
const SQ = {
  root: 'sr-screening-questions-form',
  question: 'sr-question-field-text,sr-question-field-select,sr-question-field-radio',
  control: 'spl-input,spl-textarea,spl-autocomplete,spl-multiselect-autocomplete,spl-radio-group',
  label: '[slot="label-content"]',
  option: 'spl-select-option',
} as const;
const screening = (doc: Document) => doc.querySelector(SQ.root)?.shadowRoot ?? null;

// The required privacy-notice box below them ("You declare that you have read and agree to the privacy notice of …"):
// ticked as a required consent, agreed for the applicant (their choice, 2026-12-06).
function consentField(doc: Document): ExtractedField[] {
  const host = doc.querySelector<HTMLElement>('oc-consent spl-checkbox[required]');
  const label = clean(host?.querySelector('[slot="label-content"]')?.textContent);
  if (!host || !label) return [];
  host.dataset.wfId = 'wf-999';
  return [{ id: 'wf-999', label, kind: 'checkbox', groupIndex: 0, container: host, required: true }];
}

function deepAll(root: Element | ShadowRoot, sel: string, out: HTMLElement[] = []): HTMLElement[] {
  if (root instanceof Element && root.shadowRoot) deepAll(root.shadowRoot, sel, out);
  out.push(...root.querySelectorAll<HTMLElement>(sel));
  for (const el of root.querySelectorAll('*')) if (el.shadowRoot) deepAll(el.shadowRoot, sel, out);
  return out;
}

function screeningFields(doc: Document): ExtractedField[] {
  return [...(screening(doc)?.querySelectorAll<HTMLElement>(SQ.question) ?? [])].flatMap((q, i): ExtractedField[] => {
    const host = q.querySelector<HTMLElement>(SQ.control);
    const label = clean(q.querySelector(SQ.label)?.textContent);
    if (!host || !label) return [];
    // The mapping service takes only "wf-<number>" (a letter in one id refused the whole page, live): the questions
    // are numbered past the first step's fields.
    const id = `wf-${500 + i}`;
    host.dataset.wfId = id;
    const radios = [...host.querySelectorAll('spl-radio')];
    const kind = radios.length ? 'radio' : host.matches('spl-textarea') ? 'textarea' : host.matches('spl-input') ? 'text' : 'select';
    return [{
      id, label, kind, groupIndex: 0, container: host, required: host.hasAttribute('required'),
      ...(radios.length ? { options: radios.map((r) => r.getAttribute('label') ?? '') } : {}),
      ...(host.matches('spl-multiselect-autocomplete') ? { multi: true } : {}),
    }];
  });
}

const NOTHING = /^no (results|matches)/i;
const type = (input: HTMLInputElement, text: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
  input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true })); // heard on the host, past the shadow root
};

// A space lists every option; a long list may show only some, so the answer, its degree word and its words are searched next.
async function pickOptions(host: HTMLElement, value: ProfileValue, timeoutMs: number, missed?: string[]): Promise<FillResult> {
  const input = deep<HTMLInputElement>(host, 'input[role="combobox"]');
  if (!input) return 'error';
  const multi = host.matches('spl-multiselect-autocomplete');
  if (!multi && input.value.trim()) return 'skipped_nonempty';
  let picked = 0;
  // A space shows the list. Read once: an answer a short list lacks is not searched for (a skills answer was dozens of
  // searches, live). shortcut: a list of 50 or more may show only some, so each answer is still searched there.
  type(input, ' ');
  await waitFor(() => (deepAll(host, SQ.option).length ? true : null), Math.min(timeoutMs, 1500));
  const listed = deepAll(host, SQ.option).map((o) => clean(o.textContent)).filter((t) => !NOTHING.test(t));
  const whole = listed.length > 0 && listed.length < 50;
  for (const want of Array.isArray(value) ? value : [asText(value)]) {
    if (whole && matchOption(want, listed) === -1) { missed?.push(want); continue; }
    const words = want.split(/\s+/).filter((w) => w.length >= 4);
    let hit: HTMLElement | null = null;
    for (const q of new Set([' ', want, degreeWord(want) ?? '', ...(words.length > 1 ? words : [])].filter(Boolean))) {
      type(input, q);
      const typed = Date.now();
      const found = await waitFor(() => {
        const shown = deepAll(host, SQ.option);
        const l = shown.filter((o) => !NOTHING.test(clean(o.textContent)));
        const i = l.length ? matchOption(want, l.map((o) => clean(o.textContent))) : -1;
        // A list that has answered without it: no use waiting out the search (a skills list took minutes, live).
        return i !== -1 ? l[i]! : shown.length && Date.now() - typed > 500 ? 'none' : null;
      }, Math.min(timeoutMs, 1500));
      hit = found === 'none' ? null : found;
      if (hit) break;
    }
    if (hit) { choose(hit); picked++; } else missed?.push(want);
  }
  if (!picked) type(input, '');
  return picked ? 'filled' : 'no_match';
}

function pickRadio(group: HTMLElement, value: ProfileValue): FillResult {
  const radios = [...group.querySelectorAll<HTMLElement>('spl-radio')];
  if (radios.some((r) => r.getAttribute('aria-checked') === 'true')) return 'skipped_nonempty';
  const i = matchOption(asText(value), radios.map((r) => r.getAttribute('label') ?? ''));
  if (i === -1) return 'no_match';
  radios[i]!.click();
  return 'filled';
}

const control = (host: HTMLElement) => deep<HTMLInputElement | HTMLTextAreaElement>(host, 'input:not([role="combobox"]),textarea');
// The field stays the host (highlighting and its clean-up work in the page); the fill goes to the input inside.
const inner = (f: ExtractedField): ExtractedField => ({ ...f, container: control(f.container) ?? f.container });

export const smartrecruiters: AtsAdapter = {
  id: 'smartrecruiters',
  detect: (u) => u.hostname === 'jobs.smartrecruiters.com',
  isFormPage: (doc) => !!form(doc)?.querySelector(SR.field) || !!screening(doc)?.querySelector(SQ.question),
  stepKey: (doc) => `${doc.defaultView?.location.pathname ?? ''}|${clean(form(doc)?.querySelector(SR.title)?.textContent)}`,
  extract: (doc) => [...(form(doc)?.querySelectorAll<HTMLElement>(SR.field) ?? [])].flatMap((host, i): ExtractedField[] => {
    if (host.closest('oc-experience,oc-education')) return []; // an Add editor's, filled by addEntries
    const city = host.matches('spl-autocomplete');
    const el = city ? deep<HTMLInputElement>(host, 'input') : control(host);
    if (!el) return [];
    const file = el.matches('input[type="file"]');
    const label = file ? 'Resume' : clean(host.getAttribute('label') ?? el.getAttribute('aria-label'));
    if (!label) return [];
    const id = `wf-${i}`;
    host.dataset.wfId = id;
    const f: ExtractedField = {
      id, label, kind: file ? 'file' : el instanceof HTMLTextAreaElement ? 'textarea' : 'text', groupIndex: 0, container: host,
      required: file || host.hasAttribute('required') || el.getAttribute('aria-required') === 'true',
    };
    if (file) f.profileKey = 'resumeFile';
    if (city) f.profileKey = 'city';
    return [f];
  }).concat(screeningFields(doc), consentField(doc)),
  fill: (f, value, timeoutMs = 3000, missed) => (f.container.matches('spl-radio-group') ? Promise.resolve(pickRadio(f.container, value))
    : f.container.closest('oc-location-autocomplete') ? pickAuto(f.container, asText(value), timeoutMs)
    : f.container.matches('spl-autocomplete,spl-multiselect-autocomplete') ? pickOptions(f.container, value, timeoutMs, missed)
      : fillGeneric(inner(f), value, timeoutMs, missed)),
  fillFile: (f, file) => fillFileGeneric(inner(f), file),
  ensureGroups: (doc, p) => addEntries(doc, p),
};
