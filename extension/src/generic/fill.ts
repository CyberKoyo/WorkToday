import type { ExtractedField, FillResult } from '../ats/field';
import { normalizeDate, type ProfileValue } from '../profile/profile';
import { TEXT_INPUT, placeholderOption, safeClick, setNativeValue, setFilesViaDataTransfer } from '../fill/dom';
import { matchOption } from '../fill/matchOption';
import { employerHint } from '../tracker/company';
import { adaptForLabel, formatForPlaceholder, today } from '../fill/dateParts';
import { comboboxOptions, comboboxValue, fillCombobox } from './combobox';
import { selectMenu } from './extract';
import { getProfile } from '../storage/store';

const own = <T extends Element>(c: HTMLElement, sel: string) => (c.matches(sel) ? c : c.querySelector(sel)) as T | null;
const all = <T extends Element>(c: HTMLElement, sel: string) => [...(c.matches(sel) ? [c as unknown as T] : []), ...c.querySelectorAll<T>(sel)];

/** The number after the box's dial code. A ten-digit number not starting with 0 is North American ("+1") when the box
 * has no code, or when the profile's country is the US or Canada: "+1" then replaces a site's default ("+44" on a US
 * number, live Teamtailor). Otherwise a site's own code is kept, as an Indian or UK mobile is ten digits too. */
export function withDial(dial: string, phone: string, country = ''): string {
  if (phone.trim().startsWith('+')) return phone.trim();
  const digits = phone.replace(/\D/g, '');
  const nanp = digits.length === 10 && !digits.startsWith('0');
  const home = /^(us|usa|united states( of america)?|canada|ca)$/i.test(country.trim());
  return `${(nanp && (home || !dial.trim()) ? '+1' : dial.trim())} ${phone.trim()}`.trim();
}

/** A signature's date box ("Date signed", "Today's date", a bare "Date"): today is its answer. */
export const SIGN_DATE = /^(today'?s\s+)?date$|\bdate\s+signed\b|\bsignature\s+date\b|\bsigned\s+(on|date)\b/i;

const isYes = (s: string) => /^(yes|true|y)$/i.test(s);

// select2 hides the real <select> and lists its choices from a search as you type (live Avature: School, Language): the
// visible combobox beside it is the one to use.
export const nativeSelect = (c: HTMLElement) => {
  const sel = own<HTMLSelectElement>(c, 'select');
  // A select behind a combobox (select2; BrassRing's, not drawn at all and holding only a placeholder until a search
  // fills it, live 2026-12-01) is the combobox's store: the combobox is what takes the answer.
  // BambooHR's is aria-hidden and empty (live 2026-12-04).
  return sel && !((sel.matches('.select2-hidden-accessible,[aria-hidden="true"]') || !(sel.checkVisibility?.() ?? sel.getClientRects().length)) && c.querySelector('[role="combobox"]')) ? sel : null;
};

const inGroup = (o: HTMLOptionElement) => `${o.closest('optgroup')?.getAttribute('label') ?? ''} ${o.text}`.trim();

function fillNativeSelect(sel: HTMLSelectElement, text: string): FillResult {
  const chosen = sel.options[sel.selectedIndex];
  if (chosen && !placeholderOption(chosen)) return 'skipped_nonempty';
  const real = [...sel.options].filter((o) => !placeholderOption(o));
  let i = matchOption(text, real.map((o) => o.text), { employer: employerHint(sel.ownerDocument.URL) });
  // Nested categories: an option named only within its <optgroup> ("Website" > "Careers page") is read with the group's name.
  if (i === -1 && sel.querySelector('optgroup')) i = matchOption(text, real.map(inGroup));
  if (i === -1) return 'no_match';
  setNativeValue(sel, real[i]!.value);
  // The form reads the <select>; the button jQuery UI shows for it keeps its old text until told (live BrassRing).
  const shown = selectMenu(sel)?.querySelector('.ui-selectmenu-text');
  if (shown) shown.textContent = real[i]!.text;
  return 'filled';
}

function fillRadio(c: HTMLElement, options: string[], text: string, members?: HTMLElement[]): FillResult {
  const radios = members ?? all<HTMLElement>(c, 'input[type="radio"],[role="radio"]');
  const checked = (r: HTMLElement) => (r instanceof HTMLInputElement ? r.checked
    : r.getAttribute('aria-checked') === 'true' || r.getAttribute('aria-pressed') === 'true');
  // A choice ticked by the site that answers nothing (live Taleo: "Not Specified") leaves the question open.
  if (radios.some((r, i) => checked(r) && !/^(not specified|no answer|none|-+)$/i.test(options[i] ?? ''))) return 'skipped_nonempty';
  const i = matchOption(text, options);
  if (i === -1) return 'no_match';
  return safeClick(radios[i]!) ? 'filled' : 'error';
}

function fillChecks(boxes: HTMLInputElement[], options: string[], values: string[], missed: string[]): FillResult {
  if (boxes.some((b) => b.checked)) return 'skipped_nonempty';
  let ticked = 0;
  const misses: string[] = [];
  for (const v of values) {
    const i = matchOption(v, options);
    if (i === -1) { misses.push(v); continue; }
    if (!boxes[i]!.checked) { boxes[i]!.click(); ticked++; }
  }
  if (!ticked) return 'no_match';
  missed.push(...misses);
  return 'filled';
}

/** The choices a dropdown offers, for a question that has to go to Gemini. A combobox lists them only once opened. */
export async function optionsGeneric(f: ExtractedField): Promise<string[]> {
  const sel = nativeSelect(f.container);
  return sel ? [...sel.options].filter((o) => !placeholderOption(o)).map(inGroup) : comboboxOptions(f.container);
}

export async function fillGeneric(f: ExtractedField, value: ProfileValue, timeoutMs = 3000, missed: string[] = []): Promise<FillResult> {
  const c = f.container;
  const text = typeof value === 'boolean' ? (value ? 'Yes' : 'No') : Array.isArray(value) ? value.join(', ') : adaptForLabel(f.label, value);
  try {
    switch (f.kind) {
      case 'text':
      case 'textarea': {
        // Past an aria-hidden duplicate; unless every box is aria-hidden, as on a form read with `ariaHidden` (live Paycom).
        const boxes = all<HTMLInputElement | HTMLTextAreaElement>(c, f.kind === 'text' ? TEXT_INPUT : 'textarea');
        const el = boxes.find((e) => !e.closest('[aria-hidden="true"]')) ?? boxes[0];
        if (!el) return 'error';
        // A phone box the site starts with its dial code ("+1"; live Teamtailor "+44") holds no number yet (live Recruitee).
        const dial = /^\+\d{1,4}$/.test(el.value.trim()) && (el.type === 'tel' || /phone|mobile|cell/i.test(f.label)) ? el.value.trim() : '';
        if (el.value.trim() && !dial) return 'skipped_nonempty';
        setNativeValue(el, dial ? withDial(dial, text, (await getProfile())?.country ?? '') : el instanceof HTMLInputElement ? formatForPlaceholder(el.placeholder, text) : text);
        return 'filled';
      }
      case 'select': {
        const sel = nativeSelect(c);
        if (sel) return fillNativeSelect(sel, text);
        if (!f.multi || !Array.isArray(value)) return await fillCombobox(c, text, timeoutMs, f.tieBreak);
        // A multi-select takes its choices one at a time; its list closes after each.
        if (comboboxValue(c)) return 'skipped_nonempty';
        let picked = 0;
        for (const v of value) if ((await fillCombobox(c, v, timeoutMs, f.tieBreak, true)) === 'filled') picked++; else missed.push(v);
        return picked ? 'filled' : 'no_match';
      }
      case 'radio':
        return fillRadio(c, f.options ?? [], text, f.members);
      case 'checkbox': {
        const boxes = (f.members as HTMLInputElement[] | undefined) ?? all<HTMLInputElement>(c, 'input[type="checkbox"]');
        if (boxes.length > 1) return fillChecks(boxes, f.options ?? [], Array.isArray(value) ? value : [text], missed);
        const cb = boxes[0];
        if (!cb) return 'error';
        if (cb.checked) return 'skipped_nonempty';
        if (value === true || isYes(text)) cb.click();
        return 'filled';
      }
      case 'date': {
        const el = own<HTMLInputElement>(c, 'input');
        if (!el) return 'error';
        // A site's own default (live Tesla: today's date) is no answer; a freely typed start date is read as a date.
        // On a signature's date ("Date signed", "Today's date", a bare "Date") today is the answer, so it stays.
        const iso = /^\d{4}-\d{2}(-\d{2})?$/.test(text) ? text : normalizeDate(text);
        const signDate = SIGN_DATE.test(f.label.trim());
        if (el.value && !(el.value === today() && iso && !signDate)) return 'skipped_nonempty';
        if (!iso) return 'no_match';
        setNativeValue(el, el.type === 'month' ? iso.slice(0, 7) : iso.length === 7 ? `${iso}-01` : iso);
        return 'filled';
      }
      case 'file':
        return 'no_match'; // files go through fillFileGeneric
    }
  } catch (e) {
    console.warn('[workday-filler] fill failed', f.label, e);
    return 'error';
  }
}

/** `attached`: whether the field already holds a file; by default, whether its input does. */
export async function fillFileGeneric(
  f: ExtractedField, file: File, setFiles: (input: HTMLInputElement, file: File) => void = setFilesViaDataTransfer,
  attached: (input: HTMLInputElement) => boolean = (input) => !!input.files?.length,
): Promise<FillResult> {
  const input = own<HTMLInputElement>(f.container, 'input[type="file"]');
  if (!input) return 'error';
  if (attached(input)) return 'skipped_nonempty';
  try {
    setFiles(input, file);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return 'filled';
  } catch (e) {
    console.warn('[workday-filler] file upload failed', e);
    return 'error';
  }
}
