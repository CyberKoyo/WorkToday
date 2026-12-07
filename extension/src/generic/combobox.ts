import { clean, type FillResult } from '../ats/field';
import { matchOption, norm } from '../fill/matchOption';
import { PLACEHOLDER, pressKey, rawSet, safeClick, waitFor } from '../fill/dom';
import { US_STATES } from '../fill/usStates';
import { degreeWord } from '../fill/degree';

/** A combobox, or a text box that names its suggestion list without the role (live Rippling: Location). */
export const COMBOBOX = '[role="combobox"],input[aria-autocomplete="list"][aria-controls]';

// The extractor may hand us the combobox element itself as the container.
const findBox = (c: HTMLElement) => (c.matches(COMBOBOX) ? c : c.querySelector<HTMLElement>(COMBOBOX));

/** The combobox's current choice as shown ('' when empty). */
export function comboboxValue(c: HTMLElement): string {
  const shown = c.querySelector('[class*="single-value"],[class*="multi-value"]');
  if (shown) return clean(shown.textContent);
  // Select-only comboboxes (MUI Select, ojSelect) have no text box and show the choice as their own text; with nothing
  // chosen, a placeholder (Zoho Recruit's Lyte: "-None-", "None", live 2026-11-30).
  const box = findBox(c);
  if (box && !(box instanceof HTMLInputElement) && !box.querySelector('input')) {
    // Without the list it may hold, hidden, inside (live Paylocity's react-widgets: "--" then "--YesNo").
    const shown = box.cloneNode(true) as HTMLElement;
    shown.querySelectorAll('[role="listbox"]').forEach((l) => l.remove());
    const t = clean(shown.textContent);
    // …or "Select..." (live Rippling: Gender, Veteran Status and its screening lists were counted as answered).
    return /^-*\s*none\s*-*$/i.test(t) || PLACEHOLDER.test(t) || box.querySelector('.select2-selection__placeholder') ? '' : t;
  }
  const el = c.matches(`input:is(${COMBOBOX})`) ? c : c.querySelector(`input:is(${COMBOBOX}),[role="combobox"] input`);
  return (el as HTMLInputElement | null)?.value.trim() ?? '';
}

const NOTHING = /^no (results|matches)( found)?\.?$/i;

// Text typed, its suggestions showing and none chosen: a search, not an answer (live Rippling: the site typed the
// resume's "New York City" into Location and left it there).
function searching(c: HTMLElement) {
  const box = findBox(c);
  const list = box instanceof HTMLInputElement && box.getAttribute('aria-controls') ? c.ownerDocument.getElementById(box.getAttribute('aria-controls')!) : null;
  const options = list ? [...list.querySelectorAll('[role="option"]')] : [];
  return options.length > 0 && !options.some((o) => o.getAttribute('aria-selected') === 'true');
}

// Open the combobox's list. `fresh` reads the options now on show.
async function openList(c: HTMLElement, timeoutMs: number) {
  const box = findBox(c);
  if (!box) return null;
  const input = box instanceof HTMLInputElement ? box : box.querySelector('input');
  const target = input ?? box;
  const doc = c.ownerDocument;
  // Oracle's cx-select lists role="gridcell" items in a role="grid" popup instead of options in a listbox.
  // react-select 5 gives its options no role, only ids (live Pinpoint's equality questions); twitter-typeahead only a
  // class (live UKG Level of Education).
  const OPTION = '[role="option"],[role="gridcell"],[id^="react-select-"][id*="-option-"],.tt-suggestion';
  // The popup the box names is its own; without one, another list left open on the page is not this combobox's.
  // jQuery UI's autocomplete names it with aria-owns (live BrassRing).
  const popupId = target.getAttribute('aria-controls') ?? box.getAttribute('aria-controls') ?? target.getAttribute('aria-owns');
  const before = new Set(doc.querySelectorAll(OPTION));
  const fresh = () => {
    const popup = popupId ? doc.getElementById(popupId) : null;
    // "No matches" can itself be an option (live BrassRing): it is no choice.
    const real = (l: HTMLElement[]) => l.filter((o) => !NOTHING.test(clean(o.textContent)));
    const own = popup ? real([...popup.querySelectorAll<HTMLElement>(OPTION)]) : [];
    // A named popup with no options: the list opened elsewhere (Zoho's Lyte names its own wrapper, then moves the open
    // list out of it, live 2026-11-30); the options that appeared on opening are this box's.
    return own.length ? own : real([...doc.querySelectorAll<HTMLElement>(OPTION)].filter((o) => !before.has(o)));
  };
  target.focus();
  for (const open of [
    () => target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })),
    () => safeClick(target),
    () => pressKey(target, 'ArrowDown', 40),
  ]) {
    open();
    if (await waitFor(() => (fresh().length ? true : null), Math.min(timeoutMs, 500))) break;
  }
  // No text box of its own: the list's search box takes the focus a moment after it opens (select2, live Avature).
  const search = input ? null : await waitFor(() => {
    const a = doc.activeElement;
    return a instanceof HTMLInputElement && !box.contains(a) && a.type === 'search' ? a : null;
  }, Math.min(timeoutMs, 400));
  return { input: input ?? search, target, fresh };
}

/** The choices a closed combobox offers: opened, read, closed again. A list that waits for typing (School) reads as empty. */
export async function comboboxOptions(c: HTMLElement, timeoutMs = 3000): Promise<string[]> {
  const list = await openList(c, timeoutMs);
  if (!list) return [];
  const labels = list.fresh().map((o) => clean(o.textContent)).filter(Boolean);
  pressKey(list.target, 'Escape', 27);
  return labels;
}

/** `tieBreak` picks among options that match `value` equally well: the one that also names it.
 * `append`: a multi-select that already holds a choice takes another. */
export async function fillCombobox(c: HTMLElement, value: string, timeoutMs = 3000, tieBreak?: string, append = false): Promise<FillResult> {
  if (!findBox(c)) return 'error';
  if (!append && comboboxValue(c) && !searching(c)) return 'skipped_nonempty';
  const { input, target, fresh } = (await openList(c, timeoutMs))!;
  // A state code is searched as its name, and the name is what the list then shows ("NY" → "New York", live BrassRing).
  const state = (/^[a-z]{2}$/i.test(value.trim()) && US_STATES[value.trim().toUpperCase()]) || '';
  const pick = () => {
    const l = fresh();
    const t = tieBreak && norm(tieBreak);
    // Options that also name the tie-break come first: one street lists addresses in several states, and only the
    // applicant's has their ZIP (live Oracle: "74-12 35th Ave" listed Hawaii first).
    const naming = (t: string) => l.filter((o) => ` ${norm(o.textContent ?? '')} `.includes(` ${t} `));
    let named = t ? naming(t) : [];
    // "New York City" is "New York" in a zip's list (live Oracle 11372: Flushing, Jackson Heights, New York, Queens).
    if (t && !named.length && / city$/.test(t)) named = naming(t.slice(0, -5));
    for (const set of named.length ? [named, l] : [l]) {
      const texts = set.map((o) => clean(o.textContent));
      for (const want of state ? [value, state] : [value]) {
        // The option that is the answer, or ends with it after its category (live BrassRing skills: "Programming
        // Languages - Python", listed after "Python - Errors and Exceptions in Python"). A list of several choices
        // takes nothing looser: a near miss there is a wrong skill added.
        // Among options naming the tie-break, also one led by the answer (live Zoho: "New York, New York, New York,
        // United States - 10001" for New York, NY). Not without it: "11372, Floral Park" and "11372, Flushing" tie.
        let i = texts.findIndex((x) => norm(x) === norm(want) || norm(x.split(' - ').at(-1)!) === norm(want)
          || (set === named && norm(x.split(',')[0]!) === norm(want)));
        if (i === -1 && !append) i = matchOption(want, texts);
        // A list of several choices takes two near misses, judged on the part after the category (live BrassRing):
        // the singular ("VPNs": "Enterprise Services - VPN"), or the one option the answer starts ("Metasploit":
        // "Unix Network-Related Software - Metasploit Project"). Never a short answer: "SQL" starts "SQL Server".
        if (i === -1 && append) {
          const leaf = texts.map((x) => norm(x.split(' - ').at(-1)!));
          const w = norm(want);
          if (/[^s]s$/.test(w)) i = leaf.indexOf(w.slice(0, -1));
          const starts = leaf.flatMap((x, j) => (w.length >= 5 && x.startsWith(`${w} `) ? [j] : []));
          if (i === -1 && starts.length === 1) i = starts[0]!;
        }
        if (i !== -1) return set[i]!;
      }
    }
    return null;
  };
  let hit = pick();
  // Long or server-searched lists (Greenhouse School, Location) only show the match after typing.
  // SuccessFactors picklists filter on keyup, not input, by text the option contains ("NY" is not in "New York").
  const search = async (text: string) => {
    if (!input) return null;
    rawSet(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keyup', { key: text.slice(-1), bubbles: true }));
    // The list can say it has nothing ("No results were found.", live Oracle): no use waiting out the search.
    const listId = target.getAttribute('aria-controls') ?? target.getAttribute('aria-owns');
    const typed = Date.now();
    const none = () => {
      const list = listId ? c.ownerDocument.getElementById(listId) : null;
      return Date.now() - typed > 700 && !!list && !fresh().length && /\bno (results|matches)\b/i.test(list.textContent ?? '');
    };
    const found = await waitFor(() => pick() ?? (none() ? 'none' : null), timeoutMs * 2);
    return found === 'none' ? null : found;
  };
  if (!hit) hit = await search(state || value);
  // The list is searched for the singular too: "VPNs" finds nothing, "VPN" finds "Enterprise Services - VPN".
  if (!hit && append && /[^s]s$/i.test(value.trim())) hit = await search(value.trim().slice(0, -1));
  // "BS" is in no option's text; "Bachelor" is (live BrassRing: "Bachelor's degree").
  const degree = degreeWord(value);
  if (!hit && degree && norm(degree) !== norm(value)) hit = await search(degree);
  // A server search for the whole answer can find nothing where one of its words finds it, still judged against the
  // whole answer (live Avature: "Company career site" finds nothing, "company" finds "Bloomberg.com/company - Careers").
  const words = value.split(/\s+/).filter((w) => w.length >= 4);
  for (const w of words.length > 1 && !append ? words.slice(0, 2) : []) if (!hit) hit = await search(w);
  if (!hit) {
    console.warn('[workday-filler] no option for', target.id || target.getAttribute('aria-label') || '', JSON.stringify(value));
    const clear = () => { if (input?.value) { rawSet(input, ''); input.dispatchEvent(new Event('input', { bubbles: true })); } };
    clear();
    pressKey(target, 'Escape', 27);
    clear(); // jQuery UI's autocomplete puts the last search back on Escape, which read as an answer (live BrassRing)
    // Emptying the box is a search for nothing: a list with no minimum length (jQuery UI) opens in full a moment later
    // and hangs over the page (live BrassRing "How did you hear", 2026-12-06). Closed again, with no new search.
    const listId = target.getAttribute('aria-controls') ?? target.getAttribute('aria-owns');
    const list = listId ? c.ownerDocument.getElementById(listId) : null;
    const open = () => !!list && list.getClientRects().length > 0 && getComputedStyle(list).display !== 'none';
    if (list && (await waitFor(() => (open() ? true : null), 500))) {
      pressKey(target, 'Escape', 27);
      if (input?.value) rawSet(input, '');
    }
    return 'no_match';
  }
  // select2 takes the pick on mouseup (live Avature).
  if (hit.matches('.select2-results__option')) hit.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
  hit.click();
  return 'filled';
}
