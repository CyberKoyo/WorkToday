import { marker } from './marker';
import { clean } from '../ats/field';
import type { AutofillReport } from './runAutofill';

// Set when Auto-fill pressed Next itself, so the step it lands on fills itself and the run goes on.
// A minute: a step the site refused to leave must not fill some later visit.
export const { mark: markAdvance, pending: advancePending, clear: clearAdvance, loaded: advanceLoaded } = marker('wf:auto-advance', 60_000);

/** Every field on the step was filled (or already was), with nothing left for the applicant. */
export const complete = (r: AutofillReport) =>
  // Values a field could not take are listed in r.missed; the ones that need the applicant are also in r.attention.
  !r.reloading && !r.attention.length && !r.answerError && r.filled + r.skipped > 0;

export const shown = (el: Element) => el.getClientRects().length > 0;

/** A required box the applicant can see is still empty, adapter-read or not (live ADP tax opt-out, ADP WFN: Submit and
 * Continue pressed with First/Last name blank). Looks inside open shadow roots: ADP's inputs live there. */
// A Workday pick list keeps its search box empty once the choice shows as a chip beside it (live NVIDIA 2026-12-06: How
// Did You Hear About Us, Country Phone Code read as blank, so the filled step never moved on).
const chosen = (el: Element) => !!el.closest('[data-automation-id="multiSelectContainer"]')?.querySelector('[data-automation-id="selectedItem"]');

export function blankRequired(root: Document | ShadowRoot): boolean {
  for (const el of root.querySelectorAll<HTMLElement>('*')) {
    if (el.shadowRoot && blankRequired(el.shadowRoot)) return true;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) continue;
    if (el.disabled || ['hidden', 'radio', 'checkbox', 'file', 'submit', 'button'].includes(el.type)) continue;
    if ((el.required || el.getAttribute('aria-required') === 'true') && !el.value.trim() && shown(el) && !chosen(el)
      && (!el.checkVisibility || el.checkVisibility({ visibilityProperty: true }))) return true;
  }
  return false;
}

// Only these exact names move to the next step: "Submit", "Apply" or "Finish Later" can never match.
const NEXT = /^(next( step)?|continue|save (and|&) (continue|next))$/i;

// spl-button: SmartRecruiters' button, its real <button> in a shadow root; the host takes the click (live 2026-12-05).
const BUTTON = 'button,input[type="submit"],input[type="button"],[role="button"],spl-button';
const isNext = (b: HTMLElement) => NEXT.test(clean(b instanceof HTMLInputElement ? b.value : b.textContent));

/** The step's Next button, never the final submit. */
export function nextButton(doc: Document): HTMLElement | null {
  return [...doc.querySelectorAll<HTMLElement>(BUTTON)].find((b) => shown(b) && !(b as HTMLButtonElement).disabled && isNext(b)) ?? null;
}

// Auto-fill has run on this page: only then is the applicant's Next a step of an application being filled. Before it, a
// page's own "Continue" (a cookie notice, an interstitial) would start Auto-fill with no press of the banner.
let filledHere = false;
export const noteFilled = () => { filledHere = true; };

/** The applicant's own press of Next: the step it lands on fills itself, as after Auto-fill's (never Submit: NEXT cannot match it). */
export function watchManualNext(doc: Document): void {
  doc.addEventListener('click', (e) => {
    if (!e.isTrusted || !filledHere) return; // a page script's click() is not the applicant; nor is a press before any fill
    const b = (e.target as Element | null)?.closest?.<HTMLElement>(BUTTON);
    if (b && isNext(b)) void markAdvance();
  }, true);
}

// The account step is done by itself once per tab: a second wrong password could lock the applicant's account.
const ACCOUNT_KEY = 'wf:account-tried';
export function markAccountTried(): void {
  try { sessionStorage.setItem(ACCOUNT_KEY, '1'); } catch { /* storage blocked: the step just is not automatic */ }
}
export function accountTried(): boolean {
  try { return sessionStorage.getItem(ACCOUNT_KEY) === '1'; } catch { return true; }
}
