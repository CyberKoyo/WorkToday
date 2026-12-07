import type { AtsAdapter } from '../ats/types';
import { asksIdentity, genericWith } from '../generic/adapter';
import { seen, type Reach } from '../generic/extract';
import { safeClick, setFilesViaDataTransfer, setNativeValue, untilQuiet, waitFor } from '../fill/dom';
import { fillFileGeneric } from '../generic/fill';
import { clean, type ExtractedField } from '../ats/field';
import { nextButton } from '../autofill/advance';
import { growGroups } from '../generic/growGroups';
import type { Profile } from '../profile/profile';

// Hosted application pages the generic reader handles as they are (live captures in test/fixtures, 2026-11-22). Listing
// them makes the banner show by itself, once the form asks who you are (not on job lists or newsletter boxes).
// shortcut: no work/education rows added and no site-specific widgets; give a site its own adapter once one needs it.
const hosted = (id: AtsAdapter['id'], host: RegExp, path = /^/, reach: Reach = {}, extra: Partial<AtsAdapter> = {}): AtsAdapter => ({
  ...genericWith(reach),
  ...extra,
  id,
  detect: (u) => host.test(u.hostname) && path.test(u.pathname),
  isFormPage: (doc) => asksIdentity(doc, reach),
});

// Jobvite's resume box is behind "Select" > File: a menu at the foot of the page, one per upload, each with its own
// file input; the resume's offers "Type or Paste Resume". The chosen file is listed in the section (live nLIGHT 2026-12-04).
const jobviteSlot = (doc: Document) => doc.getElementById('attachResume');
const jobviteInput = (doc: Document) => [...doc.querySelectorAll<HTMLInputElement>('.jv-add-attachment input[type="file"]')]
  .find((i) => /paste resume/i.test(i.closest('.jv-add-attachment')?.textContent ?? '')) ?? null;
const jobviteListed = (slot: HTMLElement) => (slot.querySelector('.jv-file-list li') ? true : null);
function withJobviteResume(fields: ExtractedField[], doc: Document): ExtractedField[] {
  const slot = jobviteSlot(doc);
  if (!slot || !jobviteInput(doc)) return fields;
  slot.dataset.wfId = 'wf-resume';
  return [{ id: 'wf-resume', label: 'Resume', kind: 'file', required: !!slot.querySelector('[aria-required="true"]'), groupIndex: 0, container: slot, profileKey: 'resumeFile' },
    ...fields.filter((f) => !slot.contains(f.container))];
}
async function jobviteAttach(f: ExtractedField, file: File) {
  if (f.id !== 'wf-resume') return fillFileGeneric(f, file);
  const input = jobviteInput(f.container.ownerDocument);
  if (jobviteListed(f.container)) return 'skipped_nonempty' as const;
  if (!input?.parentElement) return 'error' as const;
  const r = await fillFileGeneric({ ...f, container: input.parentElement }, file);
  return r !== 'filled' || (await waitFor(() => jobviteListed(f.container), 10000)) ? r : 'error' as const;
}

// BambooHR's dropdowns (State, Country) are a button over an empty, aria-hidden <select>; the list opens on ArrowDown
// (live 2026-12-04). Shown to the reader as the combobox it is, named by the select's label.
function bambooSelects(doc: Document) {
  for (const sel of doc.querySelectorAll<HTMLSelectElement>('[data-fabric-component="Select"] select[aria-hidden="true"]')) {
    const btn = sel.parentElement?.querySelector<HTMLElement>('button[aria-haspopup="listbox"]');
    const label = sel.id ? doc.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(sel.id)}"]`) : null;
    if (!btn || !label) continue;
    label.id ||= `${sel.id}-label`;
    btn.setAttribute('role', 'combobox');
    btn.setAttribute('aria-labelledby', label.id);
    if (sel.required) btn.setAttribute('aria-required', 'true');
  }
}

// JobScore's resume is no box on the form: "Add Resume or CV" saves the form and opens an import page (live
// 2026-12-04). Shown as the resume field so it is flagged for the applicant.
// shortcut: never uploaded; follow the link and upload on the import page if applicants ask for it.
function withJobscoreResume(fields: ExtractedField[], doc: Document): ExtractedField[] {
  const link = doc.querySelector<HTMLElement>('a#resume[href*="resume_import"]');
  if (!link || fields.some((f) => f.kind === 'file')) return fields;
  const container = link.parentElement ?? link;
  container.dataset.wfId = 'wf-resume';
  return [{ id: 'wf-resume', label: 'Resume (press "Add Resume or CV" to attach it)', kind: 'file', required: true, groupIndex: 0, container, profileKey: 'resumeFile' }, ...fields];
}

// Paylocity can ask for the resume first: "Apply with resume" opens over the form on load, still aria-hidden="true",
// so its box is never read and the form's own lies under it (live 2026-12-04). The form's box always takes the resume
// (choosing it closes the panel), with "Fill out application with my resume" unticked: the profile fills the form, not
// the site's reading of the resume.
const paylocityPanel = (doc: Document) => doc.getElementById('forceUploadResumeModal');
const PAYLOCITY_PARSE = 'useAttachedResumeToFillOutApplication';
function withPaylocityResume(fields: ExtractedField[], doc: Document): ExtractedField[] {
  const input = doc.getElementById('btn-resume');
  const panel = paylocityPanel(doc);
  const shown = panel?.checkVisibility?.() ? panel.querySelector<HTMLElement>('.modal-footer') : null;
  const container = shown ?? input?.parentElement;
  if (!input || !container) return fields;
  container.dataset.wfId = 'wf-resume';
  return [{ id: 'wf-resume', label: 'Resume', kind: 'file', required: !!shown, groupIndex: 0, container, profileKey: 'resumeFile' },
    ...fields.filter((f) => !(f.kind === 'file' && f.container.contains(input)) && !f.container.querySelector(`#${PAYLOCITY_PARSE}`))];
}
async function paylocityAttach(f: ExtractedField, file: File) {
  const doc = f.container.ownerDocument;
  const input = doc.getElementById('btn-resume');
  if (f.id !== 'wf-resume' || !input?.parentElement) return fillFileGeneric(f, file);
  const parse = doc.getElementById(PAYLOCITY_PARSE) as HTMLInputElement | null;
  if (parse?.checked) safeClick(parse);
  return fillFileGeneric({ ...f, container: input.parentElement }, file);
}

// JazzHR hides its file box until "Attach resume" is picked over "Paste resume"; pick it unless the applicant chose already.
async function jazzAttach(doc: Document) {
  const hidden = (id: string) => !!doc.getElementById(id)?.classList.contains('none');
  const pick = doc.getElementById('resumator-choose-upload');
  if (pick && hidden('resumator-resume-upload-wrapper') && hidden('resumator-resume-paste-wrapper')) safeClick(pick);
}

// Zoho Recruit's widgets (Lyte, live 2026-11-30) sit beside <label id="crc-label-rec-form_N">, tied to them by nothing;
// a name or phone box sharing its row with a salutation or country-code picker went unlabelled. Tie them by
// aria-labelledby, or name a widget with no label of its own (the salutation) by the component's cx-prop-label.
// Choices keep their own labels: their question is read from the row.
function zohoLabels(doc: Document) {
  for (const c of doc.querySelectorAll('[id^="rec-form_"]:not(template)')) {
    const label = doc.getElementById(`crc-label-${c.id}`);
    const controls = [...c.querySelectorAll('input:not([type="radio"]):not([type="checkbox"]),select,textarea,[role="combobox"]')];
    const text = controls.some((el) => el.matches('input'));
    for (const el of controls) {
      if (el.parentElement?.closest('[role="combobox"]') || el.hasAttribute('aria-labelledby') || el.hasAttribute('aria-label')) continue;
      // A picker in a row with a text box is the phone's country code.
      if (label && text && el.matches('[role="combobox"]') && !el.querySelector('input')) el.setAttribute('aria-label', `${clean(label.textContent).replace(/\*$/, '').trim()} country code`);
      else if (label) el.setAttribute('aria-labelledby', label.id);
      else if (c.getAttribute('cx-prop-label')) el.setAttribute('aria-label', c.getAttribute('cx-prop-label')!);
    }
  }
}
const zoho = genericWith({});
const taleo = genericWith({});
// Its groups are fieldsets whose legend sits in a div, a work or school entry a row fieldset inside: without the
// group's name, the mapper reads the entry's "Start Date" as the earliest start date.
const avature = genericWith({ sectionOf: (c) => clean(c.closest('fieldset.Section')?.querySelector('legend')?.textContent) || undefined });
// Its group titles are div.section-heading, no heading tags: every field read as in "Job Openings", and a work
// entry's "Start Date" got the earliest start date (live Paylocity).
const paylocity = genericWith({ sectionOf: (c) => {
  let found: Element | undefined;
  for (const h of c.ownerDocument.querySelectorAll('.section-heading')) {
    if (h.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING) found = h; else break;
  }
  return clean(found?.textContent) || undefined;
} });
const indeed = genericWith({});
const indeedOverview = (doc: Document) => (indeed.isFormPage(doc) ? null
  : [...doc.querySelectorAll<HTMLElement>('button')].find((b) => /^(continue( to [a-z ]+)?|review details)$/i.test(clean(b.textContent))
    && !/\b(submit|apply|send)\b/i.test(clean(b.textContent))) ?? null); // never a press that sends the application
/** A resume box the reader can't see, opened by a styled button: read as the resume field in place of whatever the
 *  reader made of it. */
function withResume(fields: ExtractedField[], input: HTMLElement | null): ExtractedField[] {
  if (!input?.parentElement) return fields;
  // A field in a hidden box is not filled (runAutofill): its box is the nearest shown one around the input.
  let container = input.parentElement;
  while (container.parentElement && container !== container.ownerDocument.body && !(container.checkVisibility?.() ?? true)) container = container.parentElement;
  if (container.querySelector('input[type="file"]') !== input) return fields; // another upload box would take the file
  container.dataset.wfId = 'wf-resume';
  return [{ id: 'wf-resume', label: 'Resume', kind: 'file', required: true, groupIndex: 0, container, profileKey: 'resumeFile' },
    ...fields.filter((f) => !(f.kind === 'file' && f.container.contains(input)))];
}
// Avature opens on a resume-only step: its box (#resumeFile, labelled "From Device") sits in a panel that stays hidden
// until "From Device" opens the computer's file picker, so it is sent directly and the panel's own Continue goes on
// (live 2026-11-30).
const avatureResume = (doc: Document) => doc.getElementById('resumeFile');

// The application form creates the account; with one already on the email it says so and goes no further (live
// Bloomberg 2026-12-06: "There's an existing record with that email."). Its Login link is pressed for the applicant,
// then the login page takes the saved account password, as Workday's Sign In does (applicant's choice, 2026-11-17).
const shownEl = (el: Element) => seen(el as HTMLElement);
function avatureLoginLink(doc: Document): HTMLElement | null {
  const said = doc.body && doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  let shownError = false;
  for (let n = said?.nextNode(); n && !shownError; n = said!.nextNode()) {
    shownError = /existing record with (that|this) e-?mail/i.test(n.textContent ?? '') && !!n.parentElement && shownEl(n.parentElement);
  }
  if (!shownError) return null; // a hidden message template is no refusal
  return [...doc.querySelectorAll<HTMLAnchorElement>('a[href]')]
    .find((a) => shownEl(a) && (/\/login\b/i.test(a.getAttribute('href')!) || /^\s*log\s?in\s*$/i.test(a.textContent ?? ''))) ?? null;
}
const avatureLogin = (doc: Document) => /\/login\b/i.test(doc.defaultView?.location.pathname ?? '')
  && [...doc.querySelectorAll('input[type="password"]')].filter(shownEl).length === 1;
// Signing in lands on the account's profile, not the application (live Bloomberg 2026-12-06). The application's address
// is kept when its Login link is pressed, and the page after the sign-in goes back to it.
const RETURN = 'wf:avature-return';
const RETURN_MS = 15 * 60 * 1000; // a sign-in left this long, or another posting opened, is given up
function avatureGate(doc: Document): HTMLElement | null {
  const login = avatureLoginLink(doc);
  if (login) { sessionStorage.setItem(RETURN, JSON.stringify({ url: doc.defaultView!.location.href, at: Date.now() })); return login; }
  const url = avatureReturnTo(doc);
  if (!url) return null;
  sessionStorage.removeItem(RETURN);
  const back = doc.createElement('a');
  back.href = url;
  back.textContent = 'Back to your application';
  back.hidden = true;
  doc.body.append(back);
  return back;
}
const avatureReturnTo = (doc: Document) => {
  let saved: { url?: string; at?: number } | null = null;
  try { saved = JSON.parse(sessionStorage.getItem(RETURN) ?? 'null'); } catch { /* unreadable: dropped below */ }
  const here = doc.defaultView?.location.href ?? '';
  const job = (u: string) => { try { return new URL(u, here).searchParams.get('jobId'); } catch { return null; } };
  if (!saved?.url || !(Date.now() - (saved.at ?? 0) < RETURN_MS) || (job(here) && job(here) !== job(saved.url))) {
    sessionStorage.removeItem(RETURN);
    return null;
  }
  return !avatureLogin(doc) && here !== saved.url ? saved.url : null;
};
async function avatureSignIn(doc: Document, email: string, password: string, onAttempt: () => void, timeoutMs = 8000): Promise<string | null> {
  const pass = [...doc.querySelectorAll<HTMLInputElement>('input[type="password"]')].find(shownEl);
  const form = pass?.form ?? doc;
  const user = [...form.querySelectorAll<HTMLInputElement>('input[type="email"],input[type="text"]')]
    .find((i) => shownEl(i) && /e-?mail|user|login/i.test(`${i.type} ${i.name} ${i.id} ${i.getAttribute('autocomplete') ?? ''}`));
  const submit = [...form.querySelectorAll<HTMLElement>('button,input[type="submit"]')]
    .find((b) => shownEl(b) && /^\s*(log\s?in|sign\s?in|submit|continue)\s*$/i.test(b instanceof HTMLInputElement ? b.value : b.textContent ?? ''));
  if (!pass || !user || !submit) return 'Sign in to your account here yourself, then press Auto-fill.';
  setNativeValue(user, email);
  setNativeValue(pass, password);
  onAttempt();
  submit.click();
  // One attempt only: a refused password is not tried again on this site.
  return (await waitFor(() => (!avatureLogin(doc) ? true : null), timeoutMs)) ? null : 'Your saved account password was not accepted here. Sign in yourself.';
}
// "Do you meet the above experience requirement?" follows the job's own field ("This role requires a: Bachelor's
// Degree or Equivalent Experience"): the question is read with it, or nobody can answer it.
function withRequirement(fields: ExtractedField[]): ExtractedField[] {
  for (const f of fields) {
    const prev = (f.container.closest('.fieldSpec') ?? f.container).previousElementSibling;
    if (prev?.matches('.JobVariableField') && /\b(above|this requirement)\b/i.test(f.label)) f.label = `${clean(prev.textContent)} ${f.label}`;
  }
  return fields;
}
// Indeed's resume step: "Upload a resume" over a hidden file box; Continue shows once the upload is read (live 2026-11-30).
const indeedResume = (doc: Document) => (/\/resume-selection/.test(doc.defaultView?.location.pathname ?? '')
  ? doc.querySelector<HTMLElement>('input[type="file"]') : null);
const adpConsent = (doc: Document) => {
  const b = doc.querySelector<HTMLElement>('sdf-button[aria-label="Consent & Continue"]');
  return b && b.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) !== false ? b : null;
};
const taleoAccept = (doc: Document) => doc.querySelector<HTMLElement>('[id$="legalDisclaimerContinueButton"]');
// Taleo's Required Documents (live 2026-11-30): a file goes in by "Attach" (the page reloads), then is sent with this
// application only once its row's "Select the file" and "Document is a resume" boxes are ticked. A resume the account
// already holds is ticked, not uploaded again ("This file has already been attached. Overwrite?").
const taleoFiles = (doc: Document) => [...doc.querySelectorAll<HTMLInputElement>('input[type="checkbox"][id$=":selectionid"]')];
// Several documents (a cover letter too): the one named as the resume is ticked by taleoAttach, which knows the name.
const taleoNamed = (b: HTMLInputElement, name: string) =>
  b.title.endsWith(`: ${name}`) || [...(b.closest('tr')?.querySelectorAll('td') ?? [])].some((c) => clean(c.textContent) === name);
function taleoTick(pick: HTMLInputElement) {
  safeClick(pick);
  const resume = pick.ownerDocument.getElementById(pick.id.replace(/:selectionid$/, ':resumeselectionid')) as HTMLInputElement | null;
  if (resume && !resume.checked) safeClick(resume);
}
async function taleoTickResume(doc: Document) {
  const files = taleoFiles(doc);
  if (files.length === 1 && !files[0]!.checked) taleoTick(files[0]!);
}
async function taleoAttach(f: ExtractedField, file: File) {
  const doc = f.container.ownerDocument;
  const files = taleoFiles(doc);
  if (files.some((b) => b.checked)) return 'skipped_nonempty' as const; // ticked by prepare, or by the applicant
  if (files.length) {
    const mine = files.find((b) => taleoNamed(b, file.name));
    if (!mine) return 'no_match' as const; // none named as the resume: flagged for the applicant to tick
    taleoTick(mine);
    return 'skipped_nonempty' as const; // on the page, so no reload to wait for
  }
  const r = await fillFileGeneric(f, file);
  if (r === 'filled') doc.querySelector<HTMLElement>('[id$="AttachedFilesBlock-attachFileCommand"]')?.click();
  return r;
}

// Cornerstone reads the resume it is sent and writes what it finds over the form (City, State, Phone, work and school
// rows): the rest is filled once its parse is done. The box gives way to the file's name, and a spinner shows until
// the parse comes back (live 2026-12-01, ~3 s).
async function cornerstoneResume(f: ExtractedField, file: File) {
  const input = f.container.querySelector<HTMLInputElement>('input[type="file"]');
  const r = await fillFileGeneric(f, file);
  if (r !== 'filled' || !input) return r;
  const doc = f.container.ownerDocument;
  const busy = () => [...doc.querySelectorAll<HTMLElement>('.p-preloader, .p-loading')].some((e) => e.checkVisibility?.() ?? true);
  return (await waitFor(() => !input.isConnected && !busy(), 30000)) ? r : 'error';
}

// BrassRing's resume has no box on the form: "Add résumé/CV" opens a same-site pop-up frame (#profileBuilder) whose
// file box takes it, then closes; the form then shows the file's name (live 2026-12-01).
const brassring = genericWith({});
const brassringAdd = (doc: Document) => doc.getElementById('AddResumeLink');
function withBrassringResume(fields: ExtractedField[], doc: Document): ExtractedField[] {
  const container = doc.getElementById('resumewidget');
  if (!container || !brassringAdd(doc)) return fields; // attached already, or no resume on this step
  container.dataset.wfId = 'wf-resume';
  return [{ id: 'wf-resume', label: 'Resume', kind: 'file', required: true, groupIndex: 0, container, profileKey: 'resumeFile' }, ...fields];
}
async function brassringResume(f: ExtractedField, file: File) {
  const doc = f.container.ownerDocument;
  const attached = () => doc.querySelector('#resumewidget .fileHolder');
  const add = brassringAdd(doc);
  if (attached() || !add) return 'skipped_nonempty' as const;
  safeClick(add);
  const input = await waitFor(() => (doc.getElementById('profileBuilder') as HTMLIFrameElement | null)?.contentDocument
    ?.querySelector<HTMLInputElement>('input[type="file"]') ?? null, 15000);
  if (!input) return 'error' as const;
  setFilesViaDataTransfer(input, file);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return (await waitFor(attached, 30000)) ? 'filled' as const : 'error' as const;
}

// BrassRing: each press of a section's Add opens one empty work or school row. Entries the candidate's BrassRing
// account already holds show as read-only cards; a section with any is left as it is (live 2026-12-01).
async function brassringRows(doc: Document, p: Profile) {
  for (const [sel, add, wanted] of [['.experiencesection', 'addExp', p.work.length], ['.educationsection', 'addEdu', p.education.length]] as const) {
    const section = doc.querySelector(sel);
    if (!section || section.querySelector('.widgetinner.readOnly')) continue;
    await growGroups(() => section.querySelectorAll('.widgetinner').length, () => doc.getElementById(add), wanted);
  }
}

export const HOSTED: AtsAdapter[] = [
  hosted('workable', /^apply\.workable\.com$/),
  hosted('jazzhr', /\.applytojob\.com$/, /^/, {}, { prepare: jazzAttach }),
  hosted('recruitee', /\.recruitee\.com$/),
  hosted('paylocity', /^recruiting\.paylocity\.com$/, /^/, {}, {
    extract: (doc) => withPaylocityResume(paylocity.extract(doc), doc), fillFile: paylocityAttach }),
  hosted('gem', /^jobs\.gem\.com$/),
  hosted('breezy', /\.breezy\.hr$/),
  hosted('pinpoint', /\.pinpointhq\.com$/),
  hosted('rippling', /^ats\.rippling\.com$/),
  hosted('teamtailor', /\.teamtailor\.com$/),
  hosted('bamboohr', /\.bamboohr\.com$/, /^\/careers/, {}, {
    extract: (doc) => { bambooSelects(doc); return genericWith({}).extract(doc); } }),
  hosted('personio', /\.jobs\.personio\.(de|com)$/),
  hosted('jobvite', /^jobs\.jobvite\.com$/, /^/, {}, {
    extract: (doc) => withJobviteResume(genericWith({}).extract(doc), doc), fillFile: jobviteAttach }),
  hosted('ukg', /^recruiting2?\.ultipro\.com$/),
  // ADP Workforce Now opens each posting under a privacy-policy notice whose one button is "Consent & Continue" (live
  // canary 2026-12-07): pressed for the applicant (their choice, 2026-12-07). The modal closes on the same page, so the
  // step key says whether it is up: its closing is a new step, and the form behind it fills itself.
  { ...hosted('adpwfn', /^workforcenow\.adp\.com$/, /^\/mascsr\//), gate: adpConsent,
    isFormPage: (doc) => !!adpConsent(doc) || asksIdentity(doc),
    stepKey: (doc) => `${genericWith({}).stepKey(doc)}|${adpConsent(doc) ? 'consent' : ''}`,
    // Once the notice closes, the form behind it is still being set up: name and email filled at once were cleared (live
    // 2026-12-07). Filled once the page has stopped changing.
    prepare: (doc) => untilQuiet(() => doc.body, 30, 6000) },
  hosted('paycom', /^(www\.)?paycomonline\.net$/, /^\/v4\/ats\//, { ariaHidden: true }),
  hosted('freshteam', /\.freshteam\.com$/),
  hosted('jobscore', /^careers\.jobscore\.com$/, /^/, {}, {
    extract: (doc) => withJobscoreResume(genericWith({}).extract(doc), doc),
    fillFile: (f, file) => (f.id === 'wf-resume' ? Promise.resolve('no_match' as const) : fillFileGeneric(f, file)) }),
  hosted('homerun', /\.homerun\.co$/),
  hosted('manatal', /(^|\.)careers-page\.com$/),
  // The form is an iframe from comeet.co inside the employer's comeet.com page.
  hosted('comeet', /^www\.comeet\.co$/, /^\/jobs\//),
  // Live captures 2026-11-30 (signed in where the site needs it). Taleo's and Cornerstone's application URLs say it is
  // the application, and their later steps (questions, EEO) ask nothing about who you are: any step with fields is the form.
  // Each application opens on Taleo's privacy agreement (only "I Accept" / "I Decline"): the applicant chose to have it
  // accepted for them (2026-11-30).
  { ...taleo, id: 'taleo', gate: taleoAccept, isFormPage: (doc) => !!taleoAccept(doc) || taleo.isFormPage(doc),
    prepare: taleoTickResume, fillFile: taleoAttach, resumeReloadsPage: true,
    detect: (u) => /\.taleo\.net$/.test(u.hostname) && /^\/careersection\/(.+\/)?(candidateacquisition\/flow\.jsf|application\.jss)/.test(u.pathname) },
  { ...genericWith({}), id: 'cornerstone', fillFile: cornerstoneResume,
    detect: (u) => /\.csod\.com$/.test(u.hostname) && /^\/ux\/ats\/careersite\/\d+\/requisition\/\d+\/application/.test(u.pathname) },
  // One URL from search to the last step (#Applypage). Its later steps (Additional Questions) ask no name or email:
  // a step of its apply form is the form all the same (live 2026-12-01).
  { ...brassring, id: 'brassring', detect: (u) => /(^|\.)brassring\.com$/.test(u.hostname),
    isFormPage: (doc) => asksIdentity(doc) || (!!doc.querySelector('#applyForm #ApplyPageHead') && brassring.isFormPage(doc)),
    extract: (doc) => withBrassringResume(brassring.extract(doc), doc), fillFile: brassringResume, ensureGroups: brassringRows },
  { ...avature, id: 'avature', accountOnForm: true, detect: (u) => /\.avature\.net$/.test(u.hostname),
    gate: avatureGate, accountPage: (doc) => (avatureLogin(doc) ? 'signin' : null), account: avatureSignIn,
    // Its later steps (Questions, Finalize) ask no name or email; every step is its wizard form. Its login page is
    // none of these, yet the banner must show there to sign in (live 2026-12-06).
    isFormPage: (doc) => !!avatureResume(doc) || avatureLogin(doc) || !!avatureReturnTo(doc) || asksIdentity(doc) || (!!doc.querySelector('form.tpt_wizard') && avature.isFormPage(doc)), extract: (doc) => withRequirement(withResume(avature.extract(doc), avatureResume(doc))),
    nextButton: (doc) => (avatureResume(doc) ? doc.getElementById('uploadFileResume') : nextButton(doc)),
    // Its phone box takes digits only ("Please enter digits only"), though its own resume reading fills it as
    // "(555) 010-0199"; the country code is its own picker.
    // shortcut: a number saved with its "+1" keeps the 1; strip the code too once a non-US applicant needs it.
    fill: (f, v, ...rest) => {
      const tel = f.container.querySelector<HTMLInputElement>('input[type="tel"]');
      if (!tel || typeof v !== 'string') return avature.fill(f, v, ...rest);
      if (/\D/.test(tel.value)) setNativeValue(tel, tel.value.replace(/\D/g, ''));
      return avature.fill(f, v.replace(/\D/g, ''), ...rest);
    } },
  hosted('zohorecruit', /\.zohorecruit\.(com|eu|in)$/, /^/, {}, {
    extract: (doc) => { zohoLabels(doc); return zoho.extract(doc); },
  }),
  // Indeed Apply, after signing in to Indeed. Its later steps (resume, employer questions) ask nothing about who the
  // applicant is, so any step with fields is the form (live 2026-11-30).
  // Steps with no fields between the sections (live 2026-11-30): the overview ("Continue to contact information"), the
  // resume-details intro ("Review details") and review ("Continue"). Never the last page's "Submit your application".
  { ...indeed, id: 'indeed', detect: (u) => u.hostname === 'smartapply.indeed.com', gate: indeedOverview,
    isFormPage: (doc) => !!indeedOverview(doc) || !!indeedResume(doc) || indeed.isFormPage(doc),
    extract: (doc) => withResume(indeed.extract(doc), indeedResume(doc)),
    fillFile: async (f, file) => {
      const r = await fillFileGeneric(f, file);
      if (r === 'filled') await waitFor(() => nextButton(f.container.ownerDocument), 15000);
      return r;
    } },
];
