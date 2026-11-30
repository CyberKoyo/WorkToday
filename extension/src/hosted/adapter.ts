import type { AtsAdapter } from '../ats/types';
import { asksIdentity, genericWith } from '../generic/adapter';
import type { Reach } from '../generic/extract';
import { safeClick } from '../fill/dom';
import { clean } from '../ats/field';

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
const avature = genericWith({});
const indeed = genericWith({});
const indeedOverview = (doc: Document) => (indeed.isFormPage(doc) ? null
  : [...doc.querySelectorAll<HTMLElement>('button')].find((b) => /^continue to\b/i.test(clean(b.textContent))) ?? null);
// Avature opens on a resume-only step whose box is labelled "From Device": tie it to the "Please upload your resume"
// heading, so the resume goes in and the step counts as the form (live 2026-11-30).
function avatureResume(doc: Document): boolean {
  const input = doc.getElementById('resumeFile');
  const heading = [...doc.querySelectorAll<HTMLElement>('h1,h2,h3')].find((h) => /\bresume\b/i.test(h.textContent ?? ''));
  if (!input || !heading) return false;
  heading.id ||= 'wf-avature-resume';
  input.setAttribute('aria-labelledby', heading.id);
  return true;
}
const taleoAccept = (doc: Document) => doc.querySelector<HTMLElement>('[id$="legalDisclaimerContinueButton"]');

export const HOSTED: AtsAdapter[] = [
  hosted('workable', /^apply\.workable\.com$/),
  hosted('jazzhr', /\.applytojob\.com$/, /^/, {}, { prepare: jazzAttach }),
  hosted('recruitee', /\.recruitee\.com$/),
  hosted('paylocity', /^recruiting\.paylocity\.com$/),
  hosted('gem', /^jobs\.gem\.com$/),
  hosted('breezy', /\.breezy\.hr$/),
  hosted('pinpoint', /\.pinpointhq\.com$/),
  hosted('rippling', /^ats\.rippling\.com$/),
  hosted('teamtailor', /\.teamtailor\.com$/),
  hosted('bamboohr', /\.bamboohr\.com$/, /^\/careers/),
  hosted('personio', /\.jobs\.personio\.(de|com)$/),
  hosted('jobvite', /^jobs\.jobvite\.com$/),
  hosted('ukg', /^recruiting2?\.ultipro\.com$/),
  hosted('adpwfn', /^workforcenow\.adp\.com$/, /^\/mascsr\//),
  hosted('paycom', /^(www\.)?paycomonline\.net$/, /^\/v4\/ats\//, { ariaHidden: true }),
  hosted('freshteam', /\.freshteam\.com$/),
  hosted('jobscore', /^careers\.jobscore\.com$/),
  hosted('homerun', /\.homerun\.co$/),
  hosted('manatal', /(^|\.)careers-page\.com$/),
  // The form is an iframe from comeet.co inside the employer's comeet.com page.
  hosted('comeet', /^www\.comeet\.co$/, /^\/jobs\//),
  // Live captures 2026-11-30 (signed in where the site needs it). Taleo's and Cornerstone's application URLs say it is
  // the application, and their later steps (questions, EEO) ask nothing about who you are: any step with fields is the form.
  // Each application opens on Taleo's privacy agreement (only "I Accept" / "I Decline"): the applicant chose to have it
  // accepted for them (2026-11-30).
  { ...taleo, id: 'taleo', gate: taleoAccept, isFormPage: (doc) => !!taleoAccept(doc) || taleo.isFormPage(doc),
    detect: (u) => /\.taleo\.net$/.test(u.hostname) && /^\/careersection\/(.+\/)?(candidateacquisition\/flow\.jsf|application\.jss)/.test(u.pathname) },
  { ...genericWith({}), id: 'cornerstone',
    detect: (u) => /\.csod\.com$/.test(u.hostname) && /^\/ux\/ats\/careersite\/\d+\/requisition\/\d+\/application/.test(u.pathname) },
  // shortcut: one URL from search to the last step (#Applypage) and Avature's wizard; both need the identity questions
  // on screen for the banner. Give them their own step check if a later step is seen without it.
  hosted('brassring', /(^|\.)brassring\.com$/),
  { ...avature, id: 'avature', accountOnForm: true, detect: (u) => /\.avature\.net$/.test(u.hostname),
    isFormPage: (doc) => avatureResume(doc) || asksIdentity(doc),
    extract: (doc) => { avatureResume(doc); return avature.extract(doc); } },
  hosted('zohorecruit', /\.zohorecruit\.(com|eu|in)$/, /^/, {}, {
    extract: (doc) => { zohoLabels(doc); return zoho.extract(doc); },
  }),
  // Indeed Apply, after signing in to Indeed. Its later steps (resume, employer questions) ask nothing about who the
  // applicant is, so any step with fields is the form (live 2026-11-30).
  // Its overview first ("Complete your application", no fields): its one button goes on to the first section.
  { ...indeed, id: 'indeed', detect: (u) => u.hostname === 'smartapply.indeed.com', gate: indeedOverview,
    isFormPage: (doc) => !!indeedOverview(doc) || indeed.isFormPage(doc) },
];
