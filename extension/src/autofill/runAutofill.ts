import type { FieldDescriptor, ProfileKey } from '@wf/shared';
import { toDescriptor, type ExtractedField, type FillResult } from '../ats/field';
import { derivedAnswer } from '../answers/derived';
import { resolveProfileValue, asksHispanicYesNo, asksRaces, hispanicAnswer, racesAnswer, standardKey, plausibleKey, yesNoKey, type Profile, type ProfileValue } from '../profile/profile';
import type { AtsAdapter } from '../ats/types';
import { CHOICES } from '../options/profileForm';
import { setNativeValue, TEXT_INPUT } from '../fill/dom';
import { US_STATES } from '../fill/usStates';
import { today } from '../fill/dateParts';
import { matchOption } from '../fill/matchOption';
import { answerKey, answerable, essay, readAnswer, rememberable } from '../answers/remembered';
// Every adapter's fields pass the same gate as generic discovery: clipped, squashed, faded or disabled boxes get nothing.
import { seen } from '../generic/extract';
import { SIGN_DATE } from '../generic/fill';

/** `reloading`: the resume went up first and the page is about to reload with the ATS's parse of it.
 * `recalled`: filled from answers the applicant gave before. `answered`: answered for the applicant by Gemini or a built-in default, highlighted for checking. */


/** The fields a pass can fill, by kind, section, label and row: one that appears after an answer (State after Country),
 * unlocks (disabled until then), turns from a text box into a list, or is shown (ADP's follow-ups) is a new entry. */
export const openFields = (fields: ExtractedField[]) =>
  new Set(fields.filter((f) => f.asked?.() !== false && seen(f.container)).map((f) => `${f.kind}|${f.section ?? ''}|${f.label}|${f.groupIndex}`));
export const revealed = (before: Set<string>, now: Set<string>) => [...now].some((k) => !before.has(k));
export interface AutofillReport {
  filled: number; skipped: number; attention: ExtractedField[]; missed: string[]; reloading?: boolean;
  recalled?: number; answered?: ExtractedField[]; gemini?: number; answerError?: string;
  /** Nothing was left for the applicant, so Auto-fill pressed Next. */
  advanced?: boolean;
  /** Required consent boxes ticked for the applicant, highlighted for reading. */
  accepted?: number;
  /** An e-signature step signed with the applicant's name (and initials): agreed for them (their choice, 2026-12-06). */
  signed?: boolean;
  /** One line per field: what it was taken for and what happened. Labels only, for "Copy details" on the banner. */
  log?: string[];
}
export interface AutofillDeps {
  profile: Profile;
  resume: File | null;
  extract: () => ExtractedField[];
  map: (fields: FieldDescriptor[]) => Promise<Map<string, ProfileKey | null>>;
  fill: AtsAdapter['fill'];
  fillFile: (f: ExtractedField, file: File) => Promise<FillResult>;
  /** Uploads this certification group's proof; null when none is stored. */
  proof?: (f: ExtractedField) => Promise<FillResult | null>;
  ensureGroups: (p: Profile) => Promise<void>;
  /** Uploading the resume reloads the page (iCIMS): upload it before anything else and stop there. */
  resumeFirst?: boolean;
  /** This run follows that reload; the resume is already on file. */
  resumeDone?: boolean;
  /** Another pass of the same press, for fields the first one revealed: its highlights stay (live Avature lost every blue one). */
  again?: boolean;
  /** Answers the applicant gave on earlier forms, by `answerKey`. */
  remembered?: Record<string, ProfileValue>;
  /** Answers to the questions left over, by field id (Gemini). */
  answer?: (fields: FieldDescriptor[]) => Promise<Map<string, string[]>>;
  /** The choices of a dropdown that lists them only once opened; read for the questions that go to Gemini. */
  options?: AtsAdapter['options'];
  /** Which option means each of a field's fixed answers (the mapping server; api/optionClient). */
  meanings?: (label: string, options: string[], meanings: string[]) => Promise<Array<number | null>>;
}

// The applicant's own legal, pay and self-identification answers: a blank one is never Gemini's to supply.
const FOREIGN_MONEY = /\b(PLN|EUR|GBP|INR|CAD|AUD|NZD|CHF|SEK|NOK|DKK|JPY|CNY|RMB|HKD|SGD|BRL|MXN|ZAR|NGN|GHS|KES|AED|ILS|zł|zloty|euros?|pounds?|rupees?)\b|[€£¥₹]/i;
const NEVER_ASKED = new Set<ProfileKey>(['workAuthorized', 'requiresSponsorship', 'desiredSalary', 'gender', 'ethnicity', 'races',
  'veteranStatus', 'disabilityStatus', 'over18', 'relatedToEmployee', 'backgroundCheckConsent', 'referralSource']);
const MAX_CHOICES = 60; // a longer list (countries, schools) is a lookup, not a question for Gemini

/** A question for Gemini. `flag`: highlight it when Gemini has no answer either. `keyed`: its profile value already failed. */
interface Leftover { flag: boolean; keyed: boolean }

// Amber: needs an answer. Blue: Gemini's answer, or a consent or signature made for the applicant. Purple: the extension's
// own answer, worked out from the profile or a default. Check blue and purple before submitting.
const RULE = '#8b5cf6';
// "Are you a referral of a) an existing/potential client, b) … vendor, or c) a current government official?", and a
// conflict-of-interest disclosure (live Greenhouse Robinhood: "any Personal/Familial Relationships …; any Outside
// Business Activities …").
const importBox = (label: string) => {
  const i = label.search(/\b(import|auto-?fill|parse[ds]?|populate)\b/i);
  const r = label.search(/r[eé]sum[eé]|\bcv\b/i);
  return i !== -1 && (r === -1 || i < r);
};
const AGREEMENT = /\bi (agree|accept|acknowledge|consent)\b|\bnon-?disclosure\b|\bagreement\b|\bterms (and|&) conditions\b|\bprivacy (policy|statement|notice)\b/i;
// An e-signature step (live Taleo: "eSignature", "By my eSignature below, I certify…", full name and Initials boxes).
const SIGNING = /\be-?sign(ature|ed)?\b|\belectronic(ally)?\s+sign/i;
const CONFLICT_REFERRAL = /\breferr(al|ed) (of|by)\b.*\b(client|vendor|government official)|\bfamilial relationships?\b|\boutside business activit/i;

function entryDate(label: string, section: string): ProfileKey | null {
  const group = /\b(work|employment|experience)\b/i.test(section) ? 'work' : /\b(education|school)\b/i.test(section) ? 'edu' : null;
  const end = /^(end|to|until)\b/i.test(label) ? 'endDate' : /^(start|from|begin)\b/i.test(label) ? 'startDate' : null;
  return group && end ? `${group}.${end}` : null;
}

function flag(f: ExtractedField, color = '#f59e0b') {
  f.container.dataset.wfUnfilled = '1';
  f.container.style.outline = `2px solid ${color}`;
  f.container.style.outlineOffset = '4px';
}

// A field fixed since the last run (by the user or this run) must not keep its old highlight.
function unflagAll(doc: Document) {
  for (const el of doc.querySelectorAll<HTMLElement>('[data-wf-unfilled]')) {
    delete el.dataset.wfUnfilled;
    el.style.outline = '';
    el.style.outlineOffset = '';
  }
}

export async function runAutofill(d: AutofillDeps): Promise<AutofillReport> {
  await d.ensureGroups(d.profile);
  const fields = d.extract();
  if (fields[0] && !d.again) unflagAll(fields[0].container.ownerDocument);
  const report: AutofillReport = { filled: 0, skipped: 0, attention: [], missed: [], recalled: 0, answered: [], accepted: 0, log: [] };
  const leftover = new Map<ExtractedField, Leftover>();
  let afterSponsor = false; // the field before this one was the sponsorship question
  if (!fields.length) return report;
  const toMap = fields.filter((f) => !f.profileKey);
  const mapping = toMap.length ? await d.map(toMap.map(toDescriptor)) : new Map<string, ProfileKey | null>();

  let resumeUploaded = false;
  let resumeOnPage = false; // the resume box already holds a file: the step has its resume
  let otherAnswer: string | null = null; // the real answer behind a catch-all pick, for its follow-up box
  // How the applicant heard, as picked: a dropdown named after that pick asks which one (live Taleo: Source Type
  // "Our Web Site", then "Our Web Site": CU Careers / Career Section / Intranet).
  let sourcePick: string | null = null;
  // The answer just given: "If you answered "Other" in the previous question, …" asks nothing when it was not "Other"
  // (live Taleo questionnaire).
  let previous: ProfileValue | null = null;
  // Anything filled before a reloading upload is lost, so the resume box goes first.
  const isResume = (f: ExtractedField) => (f.profileKey ?? standardKey(f.label) ?? mapping.get(f.id)) === 'resumeFile';
  const order = d.resumeFirst ? [...fields.filter(isResume), ...fields.filter((f) => !isResume(f))] : fields;
  for (const f of order) {
    if (!f.container.isConnected) continue; // e.g. "To" date removed after ticking "I currently work here"
    if (!seen(f.container)) continue; // never fill, tick or upload into a box the applicant cannot see
    if (f.asked?.() === false) continue; // a follow-up the earlier answers did not call for
    const ifAnswered = /^\W*(?:\d+\.\s*)?if (?:you )?(?:answered|selected|chose|picked) ["“']([^"”']+)["”']/i.exec(f.label)?.[1];
    // Taleo makes it mandatory all the same: a required one takes "N/A".
    if (ifAnswered && typeof previous !== 'boolean' && previous !== null && ![previous].flat().some((p) => p.trim().toLowerCase() === ifAnswered.trim().toLowerCase())) {
      const na = f.required && (f.kind === 'text' || f.kind === 'textarea') ? await d.fill(f, 'N/A', undefined, []) : 'skipped_nonempty';
      if (na === 'filled') report.filled++; else report.skipped++;
      report.log!.push(`${f.id} ${na}: asks only after "${ifAnswered}" | ${f.label.slice(0, 80)}`);
      continue;
    }
    let key = f.profileKey ?? standardKey(f.label) ?? plausibleKey(mapping.get(f.id) ?? null, f.label);
    // A yes/no fact is never a list of ranges (live Pinpoint: "Age Bracket", 16-24, 25-34..., mapped to over18 got "Yes").
    // Lists worded as statements ("I am 18 or older") or kinds ("Citizenship") are still its own, handled below.
    if (!f.profileKey && yesNoKey(key) && (f.kind === 'select' || f.kind === 'radio')) {
      const choices = f.options ?? (await d.options?.(f).catch(() => []) ?? []);
      if (choices.some((o) => /^\s*\d+\s*(-|–|to)\s*\d+\s*$|^\s*\d+\s*\+\s*$/.test(o))) key = null;
    }
    const sourceFollowUp = !f.profileKey && f.kind === 'select' && !!sourcePick && f.label.trim().toLowerCase() === sourcePick.toLowerCase();
    if (sourceFollowUp) key = 'referralSource'; // the mapper reads "Our Web Site" as the applicant's own website
    // A lone checkbox is a consent or a statement. The mapper reads its sentence as some yes/no profile fact, and that
    // fact's "yes" would tick an optional box while its "no" leaves a required one (reported on Adobe). Only
    // "I currently work here" is the mapper's to place on one.
    // (Workday lists no options, so a question with several boxes looks the same; it is not one to tick blindly.)
    const loneBox = f.kind === 'checkbox' && !f.options && f.container.querySelectorAll('input[type="checkbox"]').length <= 1;
    if (loneBox && key !== 'work.current' && !f.profileKey && !standardKey(f.label)) key = null;
    // An agreement is ticked only as a consent, announced on the banner; never as some yes/no profile fact the mapper
    // read into it (live Cornerstone: a Nondisclosure Agreement's required "I agree" ticked with no word of it).
    const agreement = f.kind === 'checkbox' && (f.options ?? []).every((o) => !o.trim() || AGREEMENT.test(o)) && !f.profileKey && !standardKey(f.label) && AGREEMENT.test(`${f.label} ${f.section ?? ''}`);
    if (agreement) key = null;
    // A box that asks a question in words ("Why are you interested in this role?") is an essay, never a profile field:
    // a key the mapper once guessed for it would keep the draft from ever being written (its answers are cached).
    // A plain fact asked in a box stays its field (live ADP: "What is your desired salary?" in a textarea).
    if (f.kind === 'textarea' && !f.profileKey && !standardKey(f.label) && (/\?\s*$/.test(f.label) || /^(why|describe|explain|tell (us|me))\b/i.test(f.label))) key = null;
    // Diversity checkboxes (live Oracle): a list of races, and a lone "I am Hispanic or Latino." box.
    const raceList = f.kind === 'checkbox' && !!f.options && asksRaces(f.label);
    const hispanicBox = f.kind === 'checkbox' && !f.options && /hispanic|latin[oa]/i.test(f.container.textContent ?? '');
    // A one-choice race list apart from ethnicity (live Avature Bloomberg: "Race:" after "Not Hispanic or Latino").
    const raceChoice = (f.kind === 'select' || f.kind === 'radio') && asksRaces(f.label) && !/\bethnic/i.test(f.label);
    if (raceList || hispanicBox || raceChoice) key = 'ethnicity';
    // A phone number's country list; the mapper reads it as a country code and leaves it out (live Greenhouse).
    if (f.kind === 'select' && f.section === 'Phone' && /^country(\s+code)?$/i.test(f.label)) key = 'country';
    // The mapper reads "What is your Current Degree Program?" as the field of study (live Workday RTX).
    if (key === 'edu.fieldOfStudy' && /\bdegree\b/i.test(f.label) && !/\b(major|field|stud(y|ies)|concentration|discipline)\b/i.test(f.label)) key = 'edu.degree';
    // The mapper reads "Pronouns" as the preferred name (live Ashby).
    if (key === 'preferredName' && /\bpronouns?\b/i.test(f.label)) key = null;
    // The profile has no middle name; the mapper says first or preferred name (live Paylocity, Taleo, Oracle, Dayforce).
    // Nor a name prefix or suffix: Taleo's "Prefix" got the first name too (live 2026-12-06: "Koyo Koyo Koyo Keiter").
    const middleName = (/\bmiddle\s+(name|initial)\b/i.test(f.label) || /^(name\s+)?(prefix|suffix)$/i.test(f.label.trim())) && !f.profileKey;
    if (middleName) key = null;
    // The profile has no minor; the mapper says the field of study (live Dayforce).
    if (/\bminor\b/i.test(f.label) && key === 'edu.fieldOfStudy') key = null;
    // A link box takes the site its label names (live Ashby: "Github Link" got the LinkedIn URL).
    if (key === 'linkedinUrl' || key === 'githubUrl' || key === 'websiteUrl') {
      if (/github/i.test(f.label)) key = 'githubUrl'; else if (/linked\s*in/i.test(f.label)) key = 'linkedinUrl';
    }
    // "Location" asks where the applicant is: the city, never the street (live Gem, Rippling).
    if (key === 'addressLine1' && /\blocation\b/i.test(f.label) && !/\b(address|street)\b/i.test(f.label)) key = 'city';
    // A question is no job's description (live Zoho: "What motivates you to apply…?" got the last job's duties).
    if (key === 'work.description' && /\?/.test(f.label)) key = null;
    // …nor a job's: a "Location" outside any work entry (live Rippling: the mapper said work.location).
    if (key === 'work.location' && /^\W*location\W*$/i.test(f.label) && !/\b(work|employ|experience|job|position)/i.test(f.section ?? '')) key = 'city';
    // Pay now is not pay wanted (live Teamtailor: "Current Salary" got the desired salary). Not an aside's: "(do not,
    // however, disclose your current salary…)" after the expectations asked for (live Medpace iCIMS).
    if (key === 'desiredSalary' && /\b(current|present|last|previous|existing)\b/i.test(f.label.replace(/\([^)]*\)/g, ''))) key = null;
    // The profile's figure is dollars: a box in another currency is the applicant's to work out (live Cornerstone:
    // "Desired Monthly Salary (Gross PLN)" got 10000).
    if (key === 'desiredSalary' && FOREIGN_MONEY.test(f.label)) key = null;
    // "Were you referred by someone at Tanso? If so, who?" asks for a name, not how they heard (live Personio).
    if (key === 'referralSource' && /\breferr(ed|al)\b/i.test(f.label) && /\b(who|name|someone|employee|person)\b/i.test(f.label)) key = null;
    // The mapper (and its cache) can put line 2 here.
    if (key === 'addressLine2' && /\bline\s*[3-9]\b/i.test(f.label)) key = null;
    // The birth date goes only where an adapter asks for it (ADP's tax credit opt-out), never where the mapper guesses.
    if (key === 'dateOfBirth' && !f.profileKey) key = null;
    // "Are you a referral of a client, vendor or government official?" is a Yes/No question, not how they heard (live Avature).
    if (key === 'referralSource' && f.options?.length && f.options.every((o) => /^(yes|no)$/i.test(o.trim()))) key = null;
    // A work or school entry's dates: the mapper can leave one out (live Avature: "End Date" in "Work Experience").
    if (!key && f.kind === 'date') key = entryDate(f.label, f.section ?? '');
    // …or read an entry's "Start Date" as when the applicant can start (live Paylocity: the job's start got 05/2027).
    if (key === 'earliestStartDate') key = entryDate(f.label, f.section ?? '') ?? key;
    // A file box named for the resume is the resume, whatever the mapper made of it (live Rippling).
    if (!key && f.kind === 'file' && /\b(r[eé]sum[eé]|cv)\b/i.test(f.label)) key = 'resumeFile';
    // A resume-import box re-parses the resume and resets the form (live Oracle: "Import your profile from resume",
    // "Autofill with resume"); it is never the resume upload. Help text after the resume's own name is not that (live
    // Rippling: "Résumé The résumé will be parsed to fill in the application details"), nor is a required box.
    if (key === 'resumeFile' && !f.required && importBox(f.label)) key = null;
    // A certification's upload wants its proof, never the resume (the mapper or its cache can say resume).
    if (key === 'resumeFile' && /\b(certifi|licen[sc]e)/i.test(`${f.label} ${f.section ?? ''}`)) key = 'cert.proof';
    // One resume per run, and never as the cover letter or an extra document (live Oracle: the resume was attached
    // twice; with the Resume box already filled it went into "Additional Documents").
    if (key === 'resumeFile' && (resumeUploaded || resumeOnPage
      || /\bcover\b/i.test(`${f.label} ${f.section ?? ''}`)
      // An extra-documents box, unless it says it is the resume (live Avature: required "Upload Resume" in "Additional Documents").
      || (/\b(additional|misc(ellaneous)?|other|supporting)\b/i.test(`${f.label} ${f.section ?? ''}`) && !/\b(resume|cv)\b/i.test(f.label)))) key = null;
    let result: FillResult = 'no_match';
    let noValue = false; // the profile field this question maps to is blank
    const missed: string[] = [];
    // A full-name or signature box takes the whole name; the mapper often says first name (live Oracle).
    // A box named only "Name" is the whole name too (live JazzHR: the disability form's signature), unless it is some
    // other thing's name (Workday's certification "Name").
    const bareName = /^(your\s+)?name$/i.test(f.label.trim()) && !f.profileKey && (!key || key === 'firstName' || key === 'lastName');
    const fullName = f.kind === 'text' && (bareName || /\bfull\s+(legal\s+)?name\b|\bsignature\b/i.test(f.label))
      ? [d.profile.firstName, d.profile.lastName].filter(Boolean).join(' ') : '';
    // Initials are the name's first letters (live Taleo eSignature: Gemini guessed them before).
    const initials = f.kind === 'text' && /^(your\s+)?initials$/i.test(f.label.trim())
      ? [d.profile.firstName, d.profile.lastName].map((n) => n?.trim()[0]?.toUpperCase() ?? '').join('') : '';
    // Typing the name on a signature step signs it: announced on the banner like a consent.
    const signs = (!!fullName || !!initials) && SIGNING.test(`${f.label} ${f.section ?? ''} ${f.container.ownerDocument.title}`);
    // "Highest level of education achieved" with no degree finished yet: the list's no-degree choice (live BrassRing:
    // N/A / Associate's / Bachelor's…, left blank for a BS due 2028). A finished degree stays the mapper's and Gemini's.
    const noDegreeYet = (f.kind === 'select' || f.kind === 'radio') && !f.profileKey && /\bhighest\b/i.test(f.label)
      && /\b(education|degree)\b/i.test(f.label) && !d.profile.education.some((e) => e.endDate && e.endDate.slice(0, 7) <= new Date().toISOString().slice(0, 7));
    // A signature's date is today's (live JazzHR: a bare "Date" box with a calendar beside the signing name).
    const signDate = (f.kind === 'text' || f.kind === 'date')
      && SIGN_DATE.test(f.label.trim());
    // An address "Type" list has no profile value; the address is the applicant's home (live iCIMS).
    const sel = f.kind === 'select' ? (f.container.matches('select') ? f.container : f.container.querySelector('select')) : null;
    const homeAddress = !!sel && /^(address\s+)?type$/i.test(f.label.trim()) && /address/i.test(`${sel.id} ${sel.getAttribute('name') ?? ''}`);
    // A phone's device type has no profile value; the number is the applicant's mobile (live Workday "Phone Device Type").
    const phoneType = (f.kind === 'select' || f.kind === 'radio')
      && (/\bphone\b.*\btype\b|\bdevice\s+type\b/i.test(f.label) || (/^type$/i.test(f.label.trim()) && /phone/i.test(f.section ?? '')));
    // A title list (Mr., Ms.) follows the profile's gender, to check (live Oracle: "Title" left blank). No gender, no pick.
    const titleList = (f.kind === 'select' || f.kind === 'radio') && /^(name\s+)?(title|salutation|prefix)$/i.test(f.label.trim())
      ? f.options ?? (await d.options?.(f).catch(() => []) ?? []) : [];
    const titles = titleList.some((o) => /^mr\.?$/i.test(o.trim()));
    if (titles) key = null;
    const title = !titles ? '' : titleList.find((o) => ({ male: /^mr\.?$/i, female: /^ms\.?$/i, 'non-binary': /^mx\.?$/i } as Record<string, RegExp>)[d.profile.gender]?.test(o.trim())) ?? '';
    // A Yes/No question the profile settles needs no Gemini (live Avature: an office-days requirement "with or without
    // accommodation", sanctioned countries, a degree requirement). shortcut: radio lists only; a select's options are read late.
    const derived = !key && !f.profileKey && f.kind === 'radio' ? derivedAnswer(f.label, f.options, d.profile, new Date().toISOString().slice(0, 7)) : null;
    // The box after a catch-all pick ("If you responded "other"…", "If your institution was not listed…") takes the real answer.
    const followUp = otherAnswer !== null && (f.kind === 'text' || f.kind === 'textarea') && /\b(other|not listed)\b/i.test(f.label);
    // The detail box after a sponsorship question ("If yes, what type of visa?") when the applicant needs none.
    const noVisa = d.profile.requiresSponsorship === 'no' && (f.kind === 'text' || f.kind === 'textarea')
      && (/sponsor|\bvisa\b/i.test(f.label) ? /\b(if|what|which|type|specify|explain|describe|details?|list)\b/i.test(f.label)
        : afterSponsor && /^\W*if\b/i.test(f.label));
    afterSponsor = key === 'requiresSponsorship';
    // A lone box the form will not go on without ("I agree to…", live Adobe: "…may keep me informed…") can only be
    // ticked. An optional one is a choice and stays the applicant's.
    // BrassRing's "I confirm that the information… is accurate" is a required radio with one choice, "I agree" (live).
    const loneChoice = f.kind === 'radio' && f.options?.length === 1 && !f.profileKey && !standardKey(f.label);
    if (loneChoice) key = null;
    const mustAccept = !key && (loneBox || loneChoice || agreement) && f.required;
    if (f.answer !== undefined) {
      result = await d.fill(f, f.answer, undefined, missed);
    } else if (mustAccept) {
      result = await d.fill(f, loneChoice ? f.options![0]! : true, undefined, missed);
      if (result === 'filled') { report.accepted!++; flag(f, '#3b82f6'); }
    } else if (followUp) {
      result = await d.fill(f, otherAnswer!, undefined, missed);
      otherAnswer = null;
    } else if (noVisa) {
      result = await d.fill(f, 'N/A', undefined, missed);
    } else if (homeAddress) {
      result = await d.fill(f, 'Home', undefined, missed);
    } else if (phoneType) {
      result = await d.fill(f, 'Mobile', undefined, missed);
    } else if (signDate) {
      result = await d.fill(f, today(), undefined, missed);
    } else if (fullName) {
      // An earlier run put only the first name here; that one value is ours to correct.
      const box = f.container.matches('input') ? f.container as HTMLInputElement : f.container.querySelector<HTMLInputElement>('input');
      if (box && d.profile.lastName && box.value.trim() === d.profile.firstName) setNativeValue(box, '');
      result = await d.fill(f, fullName, undefined, missed);
      if (result === 'filled' && signs) { report.signed = true; flag(f, '#3b82f6'); }
    } else if (initials) {
      result = await d.fill(f, initials, undefined, missed);
      if (result === 'filled' && signs) { report.signed = true; flag(f, '#3b82f6'); }
    } else if (noDegreeYet) {
      const options = f.options ?? (await d.options?.(f).catch(() => []) ?? []);
      // "HS Graduate or equivalent", not "Less than HS Graduate" (live ADP 2026-12-06).
      const pick = options.find((o) => /\b(high school|secondary|ged|hs)\b/i.test(o) && !/\b(less than|some|no)\b/i.test(o))
        ?? options.find((o) => /^\W*(n\/?a|none|not applicable|no degree)\W*$/i.test(o));
      result = pick ? await d.fill(f, pick, undefined, missed) : 'no_match';
      if (result === 'filled') { report.answered!.push(f); flag(f, RULE); }
    } else if (derived) {
      result = await d.fill(f, derived, undefined, missed);
      if (result === 'filled') { report.answered!.push(f); flag(f, RULE); }
    } else if (title) {
      result = await d.fill(f, title, undefined, missed);
      if (result === 'filled') { report.answered!.push(f); flag(f, RULE); }
    } else if (middleName) {
      // Nothing to put there, nor for Gemini to guess. The first name an earlier run left in it (live Taleo keeps it
      // in the account: "Koyo Koyo Keiter") is ours to clear.
      const box = f.container.matches('input') ? f.container as HTMLInputElement : f.container.querySelector<HTMLInputElement>('input');
      const left = box?.value.trim().toLowerCase();
      if (box && left && [d.profile.firstName, d.profile.preferredName].some((n) => n?.trim().toLowerCase() === left)) setNativeValue(box, '');
      // Required all the same (live UKG): the applicant has none, so "N/A", as they write it.
      result = f.required && /\bmiddle\b/i.test(f.label) && box && !box.value.trim() ? await d.fill(f, 'N/A', undefined, missed) : 'skipped_nonempty';
    } else if (key === 'resumeFile') {
      if (d.resumeDone) result = 'skipped_nonempty';
      else if (d.resume) result = await d.fillFile(f, d.resume);
      if (result === 'filled') { resumeUploaded = true; if (f.consented) { report.accepted!++; flag(f, '#3b82f6'); } }
      else if (result === 'skipped_nonempty') resumeOnPage = true;
      else if (!d.resumeDone) console.warn('[workday-filler] resume not uploaded:', d.resume ? `${d.resume.name} -> ${result}` : 'no resume stored');
    } else if (key === 'cert.proof') {
      result = (await d.proof?.(f)) ?? (f.required ? 'no_match' : 'skipped_nonempty');
    } else if (!key && rememberable(f) && d.remembered?.[answerKey(f)] !== undefined) {
      result = await d.fill(f, d.remembered[answerKey(f)]!, undefined, missed);
      if (result === 'filled') report.recalled!++;
    } else if (!key && (f.kind === 'radio' || f.kind === 'select') && CONFLICT_REFERRAL.test(f.label)) {
      // Nothing in the profile says, and hardly anyone is: No, highlighted to check (live Avature).
      result = await d.fill(f, 'No', undefined, missed);
      if (result === 'filled') { report.answered!.push(f); flag(f, RULE); }
    } else if (key) {
      let value: ProfileValue | null = resolveProfileValue(d.profile, key, f.groupIndex);
      if (key === 'ethnicity' && typeof value === 'string' && (hispanicBox || asksHispanicYesNo(f.label))) value = hispanicAnswer(value);
      // "Ethnicity" whose only answers are Hispanic or not (live Taleo; race is its own question): the matching one.
      // A dropdown lists its options only when read (live Avature Bloomberg: "Ethnicity:" left blank).
      else if (key === 'ethnicity' && typeof value === 'string' && !raceList && !raceChoice
        && (f.options ?? (f.kind === 'select' ? await d.options?.(f).catch(() => []) ?? [] : [])).some((o) => /^not hispanic/i.test(o))) {
        const h = hispanicAnswer(value);
        value = h === 'Yes' ? 'Hispanic or Latino' : h === 'No' ? 'Not Hispanic or Latino' : 'decline';
      }
      if (raceList) value = racesAnswer(d.profile);
      if (raceChoice) { const r = racesAnswer(d.profile); value = r?.length === 1 ? r[0]! : r?.length ? 'Two or More Races' : value; }
      if (value === null && key === 'previouslyEmployed') value = 'no'; // unset: most applicants never worked there; not Gemini's guess
      // "Are you a protected veteran?" Yes/No (live UKG): no veteran is a protected one. A veteran may not be: theirs to say.
      if (key === 'veteranStatus' && value === 'not a veteran' && /^\s*(are|is|were) you\b/i.test(f.label)) value = 'no';
      if (typeof value === 'string' && /^(yes|no)$/.test(value)) value = value === 'yes' ? 'Yes' : 'No'; // as a person types it
      if (key === 'postalCode' && d.profile.city) f.tieBreak = d.profile.city; // one zip can list several towns
      if (key === 'addressLine1' && d.profile.postalCode) f.tieBreak = d.profile.postalCode; // one street, many states
      // One town name can be in several states (live Ashby location: "Austin, Texas" and "Austin, Minnesota").
      if (key === 'city' && d.profile.state) f.tieBreak = US_STATES[d.profile.state.trim().toUpperCase()] ?? d.profile.state;
      // No default answer in the profile: the application is being filled in on the employer's own careers page, so
      // that is how the applicant came to it. The profile's "How did you hear about jobs" answer replaces this.
      const assumed = key === 'referralSource' && value === null;
      if (assumed) value = 'Company career site';
      noValue = value === null;
      if (value !== null) result = await d.fill(f, value, undefined, missed);
      // Nothing in the profile, yet nothing to do: an optional lone box ("I have a preferred name") rightly stays unticked (live RTX).
      else if (f.kind === 'checkbox' && !f.options && !f.required) result = 'skipped_nonempty';
      // A certification with no number or expiry has nothing to enter; flagging it would stop hands-free advance.
      else if (key.startsWith('cert.') && !f.required) result = 'skipped_nonempty';
      // People write "New York City"; city searches know "New York" (live Greenhouse: nothing at all for the longer
      // name). One more try without the word. Highlighted to check unless the pick also names the applicant's state
      // ("New York, New York, United States" for NY): "Kansas City" would get here only if its own search failed, and
      // "Kansas" could then pick another state's town.
      const shorter = key === 'city' && result === 'no_match' && typeof value === 'string' ? value.trim().replace(/\s+city$/i, '') : '';
      if (shorter && shorter !== (value as string).trim() && (result = await d.fill(f, shorter, undefined, missed)) === 'filled'
        && !(f.tieBreak && String(readAnswer(f) ?? '').toLowerCase().includes(f.tieBreak.toLowerCase()))) {
        report.answered!.push(f);
        flag(f, RULE);
      }
      if (assumed && result === 'filled') { report.answered!.push(f); flag(f, RULE); } // not the applicant's words: to check
      // A school or referral source missing from a fixed list takes the list's catch-all; the applicant should know
      // (live Ashby: no career-site choice among "How did you hear", so "Other" and its follow-up box).
      const catchAll = key === 'edu.school' ? 'Not listed' : key === 'referralSource' ? 'Other' : null;
      if (catchAll && result === 'no_match' && typeof value === 'string'
        && (await d.fill(f, 'not listed', undefined, missed)) === 'filled') {
        result = 'filled';
        missed.push(`${value} (picked "${catchAll}")`);
        otherAnswer = value;
      }
      // A fixed answer ("not a veteran", "no") the list words its own way: the mapping server says which option means
      // each fixed answer, and the applicant's own is picked here.
      const fixed = CHOICES[key as keyof typeof CHOICES];
      const own = d.profile[key as keyof Profile];
      if (result === 'no_match' && fixed && typeof own === 'string' && own && d.meanings && (f.kind === 'select' || f.options)) {
        const options = f.options ?? (await d.options?.(f).catch(() => []) ?? []);
        const meanings = fixed.filter(Boolean);
        const i = options.length ? (await d.meanings(f.label, options, meanings).catch(() => []))[meanings.indexOf(own)] : null;
        if (typeof i === 'number') result = await d.fill(f, options[i]!, undefined, missed);
      }
      // Authorized by what, as a list of kinds ("Citizenship", "Permanent Residency", "Work Visa"; live Avature): a
      // citizen's is citizenship.
      if (result === 'no_match' && key === 'workAuthorized' && d.profile.usCitizen === 'yes' && (f.kind === 'select' || f.options)) {
        const citizenship = (f.options ?? (await d.options?.(f).catch(() => []) ?? [])).find((o) => /\bcitizen/i.test(o));
        if (citizenship) result = await d.fill(f, citizenship, undefined, missed);
      }
    }
    // Which of the employer's sites: none matches the answer word for word, any careers site is how they came.
    if (sourceFollowUp && result === 'no_match') {
      const career = (f.options ?? (await d.options?.(f).catch(() => []) ?? [])).find((o) => /\bcareers?\b/i.test(o));
      if (career && (await d.fill(f, career, undefined, missed)) === 'filled') { result = 'filled'; report.answered!.push(f); flag(f, RULE); }
    }
    // Already answered on the page (the site's "+1" phone code, the applicant's own pick): nothing to flag (live RTX).
    if (result === 'no_match' && readAnswer(f) !== null) result = 'skipped_nonempty';
    // The site's own default country is not the applicant's (live Oracle: "United Kingdom" kept, so a UK address form
    // and a +44 phone code): shown for the applicant to change, never counted as already answered.
    if (key === 'country' && result === 'skipped_nonempty' && d.profile.country) {
      const now = String(readAnswer(f) ?? '');
      if (now && matchOption(d.profile.country, [now]) === -1) { result = 'filled'; missed.push(`${d.profile.country} (the page shows "${now}")`); }
    }
    if (key === 'referralSource' && !sourceFollowUp && (result === 'filled' || result === 'skipped_nonempty')) sourcePick = String(readAnswer(f) ?? '') || null;
    previous = readAnswer(f);
    report.missed.push(...missed);
    report.log!.push(`${f.id} ${f.kind}${f.required ? '*' : ''} key=${key} -> ${result} | ${f.label.slice(0, 80)}`);
    // Partly filled. A skill the site's catalog lacks is only noted: nothing for the applicant to pick (live RTX).
    if (result === 'filled' && missed.length && key !== 'skills') { report.filled++; report.attention.push(f); flag(f); }
    else if (result === 'filled') report.filled++;
    else if (result === 'skipped_nonempty') {
      report.skipped++;
      console.info('[workday-filler] already has a value:', JSON.stringify(f.label), f.kind);
    }
    // Gemini also takes a question the mapper tied to a profile field when that field cannot answer it. A choice whose
    // list the value is not in: "Will you have a Bachelor's by June 2029?" maps to the degree and "BS" is neither Yes
    // nor No; a graduation date of 2029-05 is not the list's "May/June 2029" (live Greenhouse). Or a required question
    // whose field is blank ("Have you worked here before?").
    else if (d.answer && (answerable(f) || essay(f))
      && (!key || (!f.profileKey && !NEVER_ASKED.has(key) && (f.kind === 'select' || !!f.options || (noValue && f.required))))) {
      leftover.set(f, { flag: f.required || !!key, keyed: !!key });
    }
    // An optional box the profile has nothing for stays empty and quiet: flagging it would stop hands-free advance on
    // every optional "URL" (live Avature). One the value did not fit is still shown.
    else if (f.required || (key && !noValue)) { report.attention.push(f); flag(f); }
    if (d.resumeFirst && resumeUploaded) { report.reloading = true; break; }
  }
  if (leftover.size && !report.reloading) await answerLeftovers(d, leftover, report);
  return report;
}

// The box's own character limit: a value set by script is not held to it, so Gemini's answer is cut to fit.
function limitOf(f: ExtractedField): { maxLength?: number } {
  const el = f.container.matches(`textarea, ${TEXT_INPUT}`) ? f.container as HTMLInputElement
    : f.container.querySelector<HTMLInputElement | HTMLTextAreaElement>(`textarea, ${TEXT_INPUT}`);
  return el && el.maxLength > 0 ? { maxLength: el.maxLength } : {};
}

async function answerLeftovers(d: AutofillDeps, fields: Map<ExtractedField, Leftover>, report: AutofillReport) {
  // Gemini picks from a dropdown's own choices; most pages list them only once the dropdown is opened.
  for (const [f, how] of fields) {
    if (f.kind !== 'select' || f.options || !d.options) continue;
    const choices = await d.options(f).catch(() => []);
    if (choices.length && choices.length <= MAX_CHOICES) f.options = choices;
    // The profile value already failed against this list; without the list Gemini's would too.
    else if (how.keyed) { fields.delete(f); report.attention.push(f); flag(f); }
  }
  if (!fields.size) return;
  let answers = new Map<string, string[]>();
  try {
    // A dropdown that takes several choices is asked like a checkbox list: every option that applies.
    answers = await d.answer!([...fields.keys()].map((f) => ({ ...toDescriptor(f), ...limitOf(f), ...(f.multi ? { kind: 'checkbox' as const } : {}) })));
  } catch (e) {
    report.answerError = e instanceof Error ? e.message : String(e);
    report.log!.push(`gemini failed: ${report.answerError}`);
  }
  for (const [f, how] of fields) {
    const a = answers.get(f.id);
    const result = a ? await d.fill(f, f.kind === 'checkbox' || f.multi ? a : a[0]!, undefined, []) : 'no_match';
    report.log!.push(`gemini ${f.id} choices=${f.options?.length ?? 'none'} -> ${a ? result : 'no answer'}`);
    if (result === 'filled') { report.filled++; report.answered!.push(f); report.gemini = (report.gemini ?? 0) + 1; flag(f, '#3b82f6'); }
    else if (how.flag) { report.attention.push(f); flag(f); }
  }
}

export function formatReport(r: AutofillReport): string {
  if (r.reloading) return 'Resume uploaded. The page will reload with what the site read from it; filling continues after that.';
  if (!r.filled && !r.skipped && !r.attention.length) return 'Found nothing to fill on this page.';
  // Each once, and a long list cut short: two skills lists missing dozens of skills filled the banner (live SmartRecruiters).
  const gone = [...new Set(r.missed)];
  const missed = gone.length ? ` Not added, fill in by hand: ${gone.slice(0, 8).join(', ')}${gone.length > 8 ? ` and ${gone.length - 8} more` : ''}.` : '';
  const recalled = r.recalled ? ` ${r.recalled} from your saved answers.` : '';
  // The extension's own answers (purple) apart from Gemini's (blue).
  const own = (r.answered?.length ?? 0) - (r.gemini ?? 0);
  const answered = r.answered?.length ? ` Answered ${[own ? `${own} for you (purple)` : '', r.gemini ? `${r.gemini} by Gemini (blue)` : ''].filter(Boolean).join(', ')}: check them.` : '';
  const failed = r.answerError ? ` Gemini could not answer the rest: ${r.answerError}` : '';
  const accepted = r.accepted ? ` Ticked ${r.accepted} required consent box${r.accepted > 1 ? 'es' : ''} (blue): read what you are agreeing to.` : '';
  const signed = r.signed ? ' Signed the e-signature with your name (blue): read what you are signing.' : '';
  return `Filled ${r.filled} fields.${recalled}${answered}${accepted}${signed} ${r.skipped} already had values. ${r.attention.length} need your attention (highlighted).${missed}${failed} ${r.advanced ? 'Moving to the next step.' : 'Review, then continue.'}`;
}
