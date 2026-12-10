import type { ProfileKey } from '@wf/shared';
import { clean, type ExtractedField, type FillResult } from '../ats/field';
import type { Profile, ProfileValue } from '../profile/profile';
import { applicationRoot, inSideForm } from '../generic/adapter';
import { extractGeneric, headingBefore, rendered } from '../generic/extract';
import { formatForPlaceholder } from '../fill/dateParts';
import { leave, safeClick, setFilesViaDataTransfer, setNativeValue, waitFor } from '../fill/dom';
import { deep } from '../smartrecruiters/entries';

// The /portalcareer candidate profile (live Freeman, career8, 2026-12-10). The generic reader takes its plain fields;
// these are what it misses: the resume behind a link, UI5 date pickers, and rows that exist only once "Add" is pressed.

/** A UI5 date picker: its text box sits two shadow roots down, placeholder MM/DD/YYYY. */
export const PORTAL_DATE = 'ui5-date-picker-xweb-calendar-widget';
/** "Your Resume is not on file" with its "Click here to attach your Resume" link. */
export const PORTAL_RESUME = '[id^="resume_empty_"]';
const UPLOAD_INPUT = 'form.fileUploaderForm input[type="file"]';

const regionOf = (el: Element) => el.closest('[role="region"]')?.getAttribute('aria-label') ?? '';

// Not read: the upload dialog's own file box (the resume field opens it), the place the applicant would relocate to
// (the profile has no answer; only the question is), "Other Location", which the mapper took for an address line, and a
// certification's Description and Institution (the profile keeps neither; the mapper gave them a job's description
// and a school, live 2026-12-10).
const only = (el: HTMLElement, region: RegExp, keep: RegExp) => region.test(regionOf(el)) && !keep.test(el.getAttribute('aria-label') ?? '');
const skip = (el: HTMLElement) => inSideForm(el) || el.matches('input[type="file"],input[name="otherLocation"]')
  || only(el, /relocat/i, /relocat/i) || only(el, /certification|licen/i, /certification|licen/i);

const rowLabel = (el: Element) => el.closest('tr')?.querySelector('label') ?? null;

// A row's dates are its own: the mapper once gave a job's Start Date the earliest start date (live 2026-12-10).
const DATE_KEYS: Array<[RegExp, RegExp, ProfileKey]> = [
  [/employment|experience/i, /^start/i, 'work.startDate'], [/employment|experience/i, /^end/i, 'work.endDate'],
  [/education/i, /^start/i, 'edu.startDate'], [/education/i, /^end/i, 'edu.endDate'],
  [/certification|licen/i, /^(effective|issue)/i, 'cert.issuedDate'], [/certification|licen/i, /^expir/i, 'cert.expirationDate'],
];
const dateKey = (region: string, label: string) => DATE_KEYS.find(([r, l]) => r.test(region) && l.test(label))?.[2];

export function portalExtract(doc: Document): ExtractedField[] {
  const root = applicationRoot(doc);
  const fields = extractGeneric(root, { skip });
  // "Mobile Text Number" is the phone a text goes to; the mapper left it to Gemini.
  for (const f of fields) if (f.container.matches('input[name="homePhone"]') || f.container.querySelector('input[name="homePhone"]')) f.profileKey = 'phone';
  const nth = new Map<string, number>();
  for (const host of root.querySelectorAll<HTMLElement>(PORTAL_DATE)) {
    const label = clean(rowLabel(host)?.textContent);
    if (!label || !rendered(host) || !deep(host, 'input')) continue;
    const section = headingBefore(host);
    const key = `${section ?? ''}|${label}`;
    const groupIndex = nth.get(key) ?? 0;
    nth.set(key, groupIndex + 1);
    const id = `wf-${fields.length}`;
    host.dataset.wfId = id;
    const profileKey = dateKey(regionOf(host), label);
    fields.push({ id, label, kind: 'date', required: !!rowLabel(host)?.querySelector('.required'), groupIndex, container: host,
      ...(section ? { section } : {}), ...(profileKey ? { profileKey } : {}) });
  }
  // The cover letter's slot has the same id pattern ("Your Cover Letter is not on file").
  const slot = [...doc.querySelectorAll<HTMLElement>(PORTAL_RESUME)].find((s) => /r[eé]sum[eé]/i.test(s.textContent ?? ''));
  const link = slot?.querySelector<HTMLElement>('[id$="_uploadButton"]');
  if (slot && link && rendered(slot)) {
    const id = `wf-${fields.length}`;
    slot.dataset.wfId = id;
    fields.push({ id, label: 'Resume', kind: 'file', required: link.getAttribute('aria-required') === 'true', groupIndex: 0, container: slot, profileKey: 'resumeFile' });
  }
  return fields;
}

/** Types the date into the picker's own box, as MM/DD/YYYY; its change is what the page keeps. */
export async function fillPortalDate(f: ExtractedField, value: ProfileValue): Promise<FillResult> {
  const input = deep<HTMLInputElement>(f.container, 'input');
  if (!input) return 'error';
  if (input.value.trim()) return 'skipped_nonempty';
  const text = typeof value === 'string' ? formatForPlaceholder(input.placeholder || 'MM/DD/YYYY', value) : '';
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(text)) return 'no_match';
  input.focus();
  setNativeValue(input, text);
  leave(input);
  return 'filled';
}

/** Opens the upload dialog (the page may show it already), gives it the resume and presses Upload; done when the
 *  "not on file" slot goes away. */
export async function uploadResume(
  f: ExtractedField, file: File, timeoutMs = 20000, setFiles: (input: HTMLInputElement, file: File) => void = setFilesViaDataTransfer,
): Promise<FillResult> {
  const doc = f.container.ownerDocument;
  const link = f.container.querySelector<HTMLElement>('[id$="_uploadButton"]');
  if (!link || !rendered(f.container)) return 'skipped_nonempty';
  const shown = () => [...doc.querySelectorAll<HTMLInputElement>(UPLOAD_INPUT)].find((i) => rendered(i.closest<HTMLElement>('[role="dialog"]') ?? i)) ?? null;
  let input = shown();
  if (!input) { safeClick(link); input = await waitFor(shown, 3000); }
  const upload = [...(input?.closest('[role="dialog"]')?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((b) => /^upload$/i.test(clean(b.textContent)));
  if (!input || !upload) return 'error';
  try {
    setFiles(input, file);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  } catch (e) {
    console.warn('[workday-filler] file upload failed', e);
    return 'error';
  }
  safeClick(upload);
  return (await waitFor(() => (!f.container.isConnected || !rendered(f.container) ? true : null), timeoutMs)) ? 'filled' : 'error';
}

// [region, the label each row starts with, how many rows the profile fills]
const ROWS: Array<[RegExp, string, (p: Profile) => number]> = [
  [/employment|experience/i, 'Title', (p) => p.work.length],
  [/education/i, 'School', (p) => p.education.length],
  [/certification|licen/i, 'Certification/License', (p) => p.certifications.filter((c) => c.name.trim()).length],
  [/relocat/i, 'Willing to Relocate?', (p) => (p.willingToRelocate?.trim() ? 1 : 0)],
];
const MAX_ROWS = 10;

/** Presses a section's "Add" until it has a row per profile entry. Rows are only drafts until the applicant saves. */
export async function addPortalRows(doc: Document, p: Profile, timeoutMs = 3000): Promise<void> {
  const regions = [...doc.querySelectorAll<HTMLElement>('[role="region"]')];
  for (const [name, first, want] of ROWS) {
    const reg = regions.find((r) => name.test(r.getAttribute('aria-label') ?? ''));
    if (!reg) continue;
    const rows = () => [...reg.querySelectorAll('label')].filter((l) => clean(l.textContent) === first).length;
    for (let n = rows(); n < Math.min(want(p), MAX_ROWS); n = rows()) {
      const add = [...reg.querySelectorAll<HTMLElement>('a,[role="button"]')].find((a) => /^\+?\s*add\b/i.test(clean(a.textContent)));
      if (!add) break;
      add.click();
      if (!(await waitFor(() => (rows() > n ? true : null), timeoutMs))) break;
    }
  }
}
