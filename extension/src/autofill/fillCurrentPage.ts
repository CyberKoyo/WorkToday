import { browser } from 'wxt/browser';
import type { FieldDescriptor, ProfileKey } from '@wf/shared';
import { addAccountRefused, clearAccountRefused, getAccountRefused, getCertProofs, getProfile, getResumes, getSavedAnswers, saveAnswer } from '../storage/store';
import { resumeChoice } from './resumeChoice';
import { askSecret } from './secret';
import { rememberAnswers } from '../answers/remembered';
import { storedToFile } from '../storage/fileCodec';
import type { AtsAdapter } from '../ats/types';
import { clean } from '../ats/field';
import { runAutofill, formatReport, openFields, revealed, type AutofillReport } from './runAutofill';
import type { AnswerReply, BgMessage, FillAllowedReply, MapReply, OptionReply } from '../messages';
import { markResumeReload, resumeReloadPending, clearResumeReload } from './resumeReload';
import { advancePending, blankRequired, clearAdvance, complete, markAdvance, markAccountTried, nextButton, noteFilled, shown } from './advance';
import { setNativeValue, untilQuiet, waitFor } from '../fill/dom';
import { setDetails } from './banner';
import { companyFromPage } from '../tracker/company';
import { jobLocation } from '../tracker/location';
import { jobDescription } from '../tracker/description';
import { pageJobTitle } from '../tracker/title';

const ERRORS: Record<string, string> = {
  rate_limited: 'Mapping service is busy. Try again in a minute.',
  network: 'Could not reach the mapping service. Check your connection.',
  server: 'Mapping service error. Try again shortly.',
  bad_response: 'Mapping service returned an unreadable reply.',
};

let mapProblem = ''; // the mapping server's failure this run, said before the report

async function mapViaBackground(fields: FieldDescriptor[]): Promise<Map<string, ProfileKey | null>> {
  const reply = (await browser.runtime.sendMessage({ type: 'map-fields', fields } satisfies BgMessage)) as MapReply;
  if (!reply?.ok) throw new Error(ERRORS[reply?.code ?? 'server']);
  if (reply.fallback) mapProblem = `${ERRORS[reply.fallback]} Filled the common fields from built-in rules.`;
  return new Map(reply.mappings);
}

// What a prose answer can draw on: the job page's own words (title, and the posting when it shares the page).
const JOB_TEXT_MAX = 6000;

async function answerViaBackground(fields: FieldDescriptor[]): Promise<Map<string, string[]>> {
  // The posting itself where the site's job API or posting data has it (a form on its own page shows only the title).
  // Also for a question about the job's place ("Are you based in or near the location of this role?", live Avature).
  const essays = fields.some((f) => f.kind === 'textarea' || /\blocation of (this|the) (role|job|position)\b|\bbased (in|near)\b/i.test(f.label));
  const posting = essays ? await jobDescription(document, location.href).catch(() => '') : '';
  const job = essays ? `${document.title}\n${posting || document.body.innerText}`.slice(0, JOB_TEXT_MAX) : '';
  const reply = (await browser.runtime.sendMessage({ type: 'answer-fields', fields, job } satisfies BgMessage)) as AnswerReply;
  if (!reply?.ok) throw new Error(reply?.message ?? 'Gemini could not answer.');
  return new Map(reply.answers);
}

let accountRunning = false;

/** `onReport`: the run's result as data, for the job loop to decide whether the step can be sent. */
export async function fillCurrentPage(adapter: AtsAdapter, onReport?: (r: AutofillReport) => void): Promise<string> {
  const resumeDone = !!adapter.resumeReloadsPage && resumeReloadPending();
  clearResumeReload(); // before any await, so a second banner on the reloaded page does not fill again
  const auto = advancePending(); // this run started itself after a press of Next
  clearAdvance();
  mapProblem = '';
  const profile = await getProfile();
  if (!profile?.reviewed) throw new Error('Review your profile in setup first.');
  const gate = adapter.gate?.(document);
  if (gate) {
    await markAdvance(); // the form behind it fills itself
    gate.click();
    return `Pressed "${clean(gate instanceof HTMLInputElement ? gate.value : gate.textContent)}" for you. Moving to the next step.`;
  }
  const accountStep = adapter.accountPage?.(document);
  if (accountStep && adapter.account) {
    const password = await askSecret('account');
    if (!password || !profile.email) return 'Sign in or create your account, or save an account password in setup to have it done for you.';
    // A refused Sign In here usually means no account yet (live NVIDIA); creating one sends no password, and the next Sign In uses the new account.
    if (accountStep === 'create') await clearAccountRefused(location.host);
    else if ((await getAccountRefused()).includes(location.host)) return 'Your saved account password was refused on this site before, so it is not tried again. No account here yet? Open Create Account and press Auto-fill. Otherwise sign in yourself.';
    // The step re-renders (Create Account → Sign In) while this runs; the banner that brings must not start a second try.
    if (accountRunning) return 'Signing in…';
    accountRunning = true;
    let problem: string | null;
    let attempted = false;
    try { problem = await adapter.account(document, profile.email, password, () => { attempted = true; markAccountTried(); }); } finally { accountRunning = false; }
    // Only a sent sign-in that came back refused counts; "press Create Account yourself" is not a refusal.
    if (problem && attempted) await addAccountRefused(location.host);
    if (problem) return problem;
    await markAdvance(); // the application's first step fills itself
    return 'Signed in.';
  }
  // Several versions: the applicant picks the one to upload in the banner. Until then the upload box is left to them.
  const resumes = await getResumes();
  const picked = resumes.length > 1 ? await resumeChoice() : null;
  const stored = resumes.length < 2 ? resumes[0] ?? null : resumes.find((r) => r.name === picked) ?? null;
  const mustChoose = resumes.length > 1 && !stored;
  const proofs = await getCertProofs();
  let read = new Set<string>(); // what the last pass could fill (openFields)
  const deps: Parameters<typeof runAutofill>[0] = {
    profile,
    resume: stored ? storedToFile(stored) : null,
    extract: () => { const f = adapter.extract(document); read = openFields(f); return f; },
    map: mapViaBackground,
    fill: adapter.fill,
    // Marked before the upload: the page may start unloading as soon as the input changes.
    fillFile: adapter.resumeReloadsPage
      ? async (f, file) => { await markResumeReload(); const r = await adapter.fillFile(f, file); if (r !== 'filled') clearResumeReload(); return r; }
      : adapter.fillFile,
    proof: async (f) => {
      const file = proofs[profile.certifications[f.groupIndex]?.name ?? ''];
      return file ? adapter.fillFile(f, storedToFile(file)) : null;
    },
    ensureGroups: async (p) => { await adapter.prepare?.(document); await adapter.ensureGroups(document, p); },
    resumeFirst: adapter.resumeReloadsPage || adapter.resumeRerenders,
    resumeDone,
    remembered: await getSavedAnswers(),
    answer: answerViaBackground,
    meanings: async (label, options, meanings) =>
      ((await browser.runtime.sendMessage({ type: 'match-options', label, options, meanings } satisfies BgMessage)) as OptionReply | undefined)?.matches ?? [],
    options: adapter.options,
  };
  // A step Auto-fill just moved to can still be rendering (live Bloomberg: the questions step read as empty and
  // reported "Filled 0"); wait until the number of fields holds still.
  let seen = -1;
  let held = 0;
  await waitFor(() => {
    const n = adapter.extract(document).length;
    held = n === seen ? held + 1 : 0;
    seen = n;
    return n > 0 && held >= 8 ? true : null; // 8 polls of 50ms
  }, 4000);
  // Asked only now: a gate, a sign-in step or a page with no form starts no application and holds no place in the day's.
  const allowed = (await browser.runtime.sendMessage({ type: 'fill-allowed', url: location.href,
    from: window.top === window ? document.referrer : undefined } satisfies BgMessage).catch(() => undefined)) as FillAllowedReply | undefined;
  if (!allowed?.ok) throw new Error(allowed?.message ?? 'Could not check today\'s application limit. Reload the page and try again.');
  // Nothing filled, nothing logged (below): the place this page held goes back.
  const release = () => browser.runtime.sendMessage({ type: 'fill-release' } satisfies BgMessage).catch(() => undefined);
  let report = await runAutofill(deps).catch(async (e) => { await release(); throw e; });
  if (report.reloading && adapter.resumeRerenders) {
    // The upload redrew the form in place: what was read before it is gone. Fill the new one once it holds still.
    await untilQuiet(() => document.body, 20, 10_000);
    const rest = await runAutofill({ ...deps, resumeDone: true, again: true });
    report = { ...rest, filled: report.filled + rest.filled, log: [...(report.log ?? []), '-- the resume upload redrew the form', ...(rest.log ?? [])] };
  }
  if (report.filled || report.skipped) noteFilled(); // the applicant's own Next now continues it (watchManualNext)
  // An answer can reveal a follow-up ("What is your Current Degree Program?" after "Yes", live RTX; State once Country
  // is picked, live Dayforce and Eightfold; ADP's next screening question): fill again for it, without another press.
  // Workday shows the follow-up a moment after the answer lands; Dayforce unlocks State after a lookup.
  const grew = () => waitFor(() => (revealed(read, openFields(adapter.extract(document))) ? true : null), 2000);
  // Only after something was filled: nothing else on this page can reveal a field.
  let pass = 0;
  for (; pass < 3 && report.filled && !report.reloading && (await grew()); pass++) {
    const more = await runAutofill({ ...deps, resumeDone: true, again: true });
    report = { ...more, filled: report.filled + more.filled, recalled: (report.recalled ?? 0) + (more.recalled ?? 0),
      answered: [...(report.answered ?? []), ...(more.answered ?? [])], gemini: (report.gemini ?? 0) + (more.gemini ?? 0), missed: [...report.missed, ...more.missed],
      log: [...(report.log ?? []), `-- pass ${pass + 2}: fields appeared`, ...(more.log ?? [])] };
  }
  // For "Copy details": why a field that showed up late (UKG's State) was or was not filled.
  if (!pass) report.log?.push(`-- no further pass: ${report.reloading ? 'resume reload' : !report.filled ? 'nothing filled' : 'no new field within 2s'}`);
  await adapter.finish?.(document);
  // What the applicant now types into the fields left to them (or corrects after Gemini) is kept for the next form.
  rememberAnswers([...report.attention, ...(report.answered ?? [])], (k, v) => { saveAnswer(k, v).catch((e) => console.warn('[workday-filler] could not save answer', e)); });
  if (!report.filled) await release();
  else {
    // The referrer ties this page to the careers page whose Apply opened it (one application, two sites).
    // The company only from the tab's own page: a framed form's address is the board's, not the tab's that is logged.
    // The location from this frame's own address: an embedded form's posting is the board's.
    const top = window.top === window;
    // Read now: by the time the location comes back, Auto-fill may have moved on to the next step.
    const text = document.body.innerText;
    const track = { type: 'track', name: document.title, url: location.href, title: pageJobTitle(document) || undefined,
      from: top ? document.referrer : undefined,
      company: top ? companyFromPage(location.href, text) || undefined : undefined } satisfies BgMessage;
    jobLocation(document, track.url).then((where) => browser.runtime.sendMessage({ ...track,
      ...(where ? { location: where } : { text }) } satisfies BgMessage))
      .catch((e) => console.warn('[workday-filler] application not logged', e));
  }
  setDetails(details(adapter.id, !!stored, report));
  // The form creates the account (Avature): its empty password boxes take the standard password; without one, the step
  // can't be sent, so it is not pressed.
  const noPassword = adapter.accountOnForm ? !(await fillFormPasswords(document)) : false;
  // Nothing left for the applicant: press Next, and the step it lands on fills itself (mount.ts).
  // Back on the step Next was last pressed on: the site refused it (live Avature: a phone its own check rejects). Pressing
  // again would loop; the applicant reads the site's message, and their own press of Auto-fill sends it.
  // With the query: every Bloomberg application is /careers/ApplicationForm?jobId=…, and the next one's first step read
  // as the last one's, refused (live Avature 2026-12-06: a new application waited for the applicant's own press).
  const step = `${location.pathname}${location.search}|${adapter.extract(document).map((f) => f.label).join('|')}`;
  const refused = auto && sentStep() === step;
  const blank = complete(report) && blankRequired(document);
  if (blank) report.log?.push('not advancing: a required box on the page is still empty');
  const next = complete(report) && !blank && !noPassword && !refused ? (adapter.nextButton ?? nextButton)(document) : null;
  if (next) {
    await new Promise((r) => setTimeout(r, 500)); // let the site's own checks of the last field settle
    // Pressed once only: Workday turns this same button into Submit on the last step, so a retry could submit.
    sentStep(step);
    await markAdvance(); // stored before the page can unload
    next.click();
    report.advanced = true;
  }
  onReport?.(report);
  const choose = mustChoose && report.attention.some((f) => f.kind === 'file') ? 'Pick the resume to upload above, then press Auto-fill again.' : '';
  const account = noPassword ? 'This form creates your account: type a password, or save an account password in setup to have it done for you.' : '';
  const sentBack = refused && complete(report) ? 'The site sent this step back: fix what it shows, then press Auto-fill.' : '';
  const stillBlank = blank ? 'A required box this page has is still empty: fill it in, then continue.' : '';
  return [mapProblem, formatReport(report), stillBlank, choose, account, sentBack].filter(Boolean).join(' ');
}

// Per tab. Page script can change it, but that only lets Next be pressed once more, as before this check.
function sentStep(step?: string): string | null {
  try {
    if (step === undefined) return sessionStorage.getItem('wf:sent-step');
    sessionStorage.setItem('wf:sent-step', step);
  } catch { /* storage blocked: no loop check */ }
  return null;
}

/** Fills the form's empty, shown password boxes (password and its confirmation) with the saved account password.
 *  False when there is a box left empty: no password saved. */
export async function fillFormPasswords(doc: Document, secret: () => Promise<string | null | undefined> = () => askSecret('account')): Promise<boolean> {
  const boxes = [...doc.querySelectorAll<HTMLInputElement>('input[type="password"]')].filter(shown);
  if (!boxes.length || boxes.some((b) => b.value)) return true; // the applicant's own password: left as typed
  const password = await secret();
  if (!password) return false;
  for (const b of boxes) setNativeValue(b, password);
  return true;
}

// For a bug report ("Copy details" on the banner): what the reader saw and did on this page. Labels and markup shape
// only; value attributes are dropped so nothing the applicant typed goes along.
function details(reader: string, resume: boolean, r: AutofillReport): string {
  const shape = (el: Element) => el.outerHTML.replace(/\s(class|style|value|d)="[^"]*"/g, '').replace(/\s+/g, ' ').slice(0, 600);
  const boxes = [...document.querySelectorAll<HTMLElement>('input[type="file"],input[type="checkbox"]')];
  const seen = [...new Set(boxes.map((el) => el.closest<HTMLElement>('[data-wf-id]')).filter((c) => !!c))];
  const unseen = boxes.filter((el) => !el.closest('[data-wf-id]'));
  return [
    `${location.host}${location.pathname} | reader=${reader} | resume stored=${resume}`,
    ...(r.log ?? []),
    ...seen.slice(0, 8).map((c) => `MARKUP ${c!.dataset.wfId} ${shape(c!)}`),
    ...unseen.slice(0, 8).map((el) => `UNSEEN ${shape(el.parentElement?.parentElement ?? el)}`),
  ].join('\n');
}
