// Every hosted platform the generic reader handles, with the live posting its fixture was captured from
// (test/fixtures/real-<id>-apply.html). Read by hosted.test.ts, and by scripts/canary.ts to capture the live pages again.
import type { ExtractedField } from '../../src/ats/field';
import type { ProfileValue } from '../../src/profile/profile';

export type Want = [label: string | RegExp, kind: ExtractedField['kind'], required?: boolean];
export interface Platform {
  id: string; url: string;
  fields: Want[]; // in page order; others may sit between them
  fill?: Array<[label: RegExp, value: ProfileValue, check: (f: ExtractedField) => unknown, expected: unknown]>;
  // The form opens only inside a session (sign-in, or a flow started from the posting): the signed-out canary cannot
  // reach it, so it skips the platform and the tests keep the saved fixture.
  session?: true;
}

const value = (f: ExtractedField) => f.container.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input:not([type="hidden"]),select,textarea')?.value
  ?? (f.container as HTMLInputElement).value;
const checked = (f: ExtractedField) => f.members?.map((m) => (m as HTMLInputElement).checked).indexOf(true);

export const PLATFORMS: Platform[] = [
  { id: 'workable', url: 'https://apply.workable.com/rokt/j/616F2D0286/apply/',
    fields: [['First name', 'text', true], ['Last name', 'text', true], ['Email', 'text', true], ['Phone', 'text', false], ['Resume', 'file', true],
      [/require sponsorship to work for Rokt/, 'radio', true], [/legally authorized to work in the United States/, 'radio', true]],
    fill: [[/^First name$/, 'Ada', value, 'Ada'], [/require sponsorship/, false, checked, 1]] },
  { id: 'jazzhr', url: 'https://h2oai.applytojob.com/apply/QwA3SV58KB/Software-Engineer',
    fields: [['First Name', 'text', true], ['Last Name', 'text', true], ['Email Address', 'text', true], ['Phone', 'text', true],
      ['City', 'text'], ['State/Province', 'text'], ['Postal', 'text'], ['Resume', 'file', true], [/U\.S\. work authorization status/, 'select', true]],
    // Its empty choice is "-- No answer --" (value resumator_no_selection), not a blank: still unanswered.
    fill: [[/^City$/, 'Austin', value, 'Austin'], [/U\.S\. work authorization status/, 'Permanent Resident', value, 'Permanent Resident']] },
  { id: 'recruitee', url: 'https://constructivedialogue.recruitee.com/o/software-engineer-early-career/c/new',
    fields: [['Full name', 'text', true], ['Email address', 'text', true], ['Phone number', 'text', true], ['CV or resume', 'file', true],
      [/require sponsorship for employment visa status/, 'radio', true], ['How did you hear about this role?', 'text', false]],
    fill: [[/^Full name$/, 'Ada Lovelace', value, 'Ada Lovelace'], [/require sponsorship/, false, checked, 1]] },
  { id: 'paylocity', url: 'https://recruiting.paylocity.com/Recruiting/Jobs/Apply/4642525',
    // Re-captured 2026-12-07: the address moved to the foot of the form, City and State no longer required.
    fields: [['First Name', 'text', true], ['Last Name', 'text', true], ['Email Address', 'text', true], ['How did you hear about us?', 'radio', true],
      ['City', 'text'], ['State', 'select']],
    fill: [[/^City$/, 'Austin', value, 'Austin']] },
  { id: 'gem', url: 'https://jobs.gem.com/nominal/am9icG9zdDrlabSm0ds9wVUTkb9GHr37',
    fields: [['First name', 'text', true], ['Last name', 'text', true], ['Email', 'text', true], ['LinkedIn URL', 'text', true], ['Resume', 'file', true],
      ['Cover letter', 'file'], [/Are you authorized to work in the United States/, 'radio', true]],
    fill: [[/^First name$/, 'Ada', value, 'Ada'], [/authorized to work in the United States/, true, checked, 0]] },
  { id: 'breezy', url: 'https://victory.breezy.hr/p/72dd7a10bea3-staff-software-engineer/apply',
    fields: [['Resume', 'file', true], ['Full Name', 'text', true], ['Email Address', 'text', true], ['Phone Number', 'text', true], ['Address', 'text', false],
      ['Gender', 'radio', true]],
    fill: [[/^Full Name$/, 'Ada Lovelace', value, 'Ada Lovelace']] },
  { id: 'pinpoint', url: 'https://pexcard.pinpointhq.com/en/postings/e5bb7db0-b691-4c76-9ef8-5cdefbf3b290/applications/new',
    fields: [['First Name', 'text', true], ['Last Name', 'text', true], ['Email Address', 'text', true], ['Phone', 'text', false],
      ['Attach Résumé / CV', 'file', false], ['Gender', 'select'], ['Allow us to process your personal information.', 'checkbox', true]],
    fill: [[/^Email Address$/, 'ada@example.com', value, 'ada@example.com']] },
  { id: 'rippling', url: 'https://ats.rippling.com/skillable-careers/jobs/ac46ccb4-e6a6-4ce0-bf8d-e573c971d173/apply?step=application',
    fields: [[/^résumé$/i, 'file'], ['First name', 'text', true], ['Last name', 'text', true], ['Email', 'text', true], ['Phone number', 'text', true],
      ['LinkedIn Link', 'text', true], ['Cover letter', 'file'], [/^Are you legally authorized to work in the U\.S\.\?$/, 'select', true]],
    fill: [[/^Last name$/, 'Lovelace', value, 'Lovelace']] },
  { id: 'teamtailor', url: 'https://ensek.teamtailor.com/jobs/8657790-principal-data-engineer',
    fields: [['Do you currently have Right to work in the UK?', 'radio', true], ['Desired Salary?', 'text', true], ['First name', 'text', true],
      ['Last name', 'text', true], ['Email', 'text', true], ['Phone', 'text', false], ['Upload CV', 'file', true]],
    fill: [[/^Email$/, 'ada@example.com', value, 'ada@example.com'], [/Right to work/, 'Yes', checked, 0]] },
  { id: 'bamboohr', url: 'https://semble.bamboohr.com/careers/216',
    // Re-captured 2026-12-07: State and Country added; right to work is now a text answer.
    fields: [['First Name', 'text', true], ['Last Name', 'text', true], ['Email', 'text', true], ['Phone', 'text', true], ['City', 'text', true],
      ['State', 'select', true], ['Country', 'select', true], ['LinkedIn URL', 'text'], [/right to work in country/, 'textarea']],
    fill: [[/^City$/, 'Austin', value, 'Austin']] },
  { id: 'personio', url: 'https://tanso.jobs.personio.de/job/2523209/apply?language=en',
    fields: [['First name', 'text'], ['Last name', 'text'], ['Email', 'text', true], ['Phone', 'text', true], ['LinkedIn profile (URL)', 'text', false],
      [/rate your English/, 'select', true], ['CV', 'file', true], ['Cover letter', 'file', false]],
    fill: [[/^First name$/, 'Ada', value, 'Ada']] },
  { id: 'jobvite', url: 'https://jobs.jobvite.com/nlight/job/oYw3AfwR/apply',
    fields: [['First Name', 'text', true], ['Last Name', 'text', true], ['Email', 'text', true], ['City', 'text'], ['State', 'select', true], ['Zip', 'text']],
    fill: [[/^Zip$/, '78701', value, '78701']] },
  // Web components: the form renders inside a shadow root (saved as <template shadowrootmode>).
  // Its Quick Apply posting closed, and the employers checked on 2026-12-07 send Apply to a UKG sign-in.
  { id: 'ukg', session: true, url: 'https://recruiting.ultipro.com/APP1010ARAI/JobBoard/07442cec-d18e-4589-ab15-8342edc29af7/QuickApply?opportunityId=844313ee-2c6e-4ccf-9bc2-9a70ad48efd6',
    fields: [['First name', 'text', true], ['Last name', 'text', true], ['Phone number', 'text', true], ['Email ID', 'text']],
    fill: [[/^First name$/, 'Ada', value, 'Ada']] },
  { id: 'adpwfn', url: 'https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=4368bc58-6c54-479e-b56b-f19037b54073&jobId=578942',
    fields: [['First Name', 'text', true], ['Last Name', 'text', true], ['Email', 'text', true], ['Mobile Number', 'text']],
    fill: [[/^Email$/, 'ada@example.com', value, 'ada@example.com']] },
  // The guest step before the application ("Getting You Started"), its form under aria-hidden.
  { id: 'paycom', url: 'https://paycomonline.net/v4/ats/web.php/portal/ffa4c5ee7003c56e6918c33281b4ad02/jobs/140389',
    fields: [['Legal First Name', 'text', true], ['Legal Last Name', 'text', true], ['Email Address', 'text', true], ['Confirm Email', 'text', true]],
    fill: [[/^Legal First Name$/, 'Ada', value, 'Ada']] },
  { id: 'freshteam', url: 'https://nline.freshteam.com/jobs/CG7i7gR_0mc8/principal-engineer',
    fields: [['Apply With Resume', 'file', true], ['First Name', 'text', true], ['Last Name', 'text', true], ['Email', 'text', true], ['Phone', 'text', true],
      [/^Social Network and Web Links/, 'text'], ['Cover Letter', 'file', true]],
    fill: [[/^Phone$/, '5550100', value, '5550100']] },
  { id: 'jobscore', url: 'https://careers.jobscore.com/apply_flow/standard_applications/apply?job_id=bW_zcwD0fi9BAyQTI_70PU',
    fields: [['First Name:', 'text', true], ['Last Name:', 'text', true], ['Email:', 'text', true], ['City:', 'text', true],
      ['State or Province:', 'select', true], ['Work Authorization:', 'select', true],
      ['Are you a current employee of Finalsite?', 'checkbox', true], ['Are you willing and able to work EST hours?', 'checkbox', true]],
    fill: [[/^City:$/, 'Austin', value, 'Austin'], [/current employee of Finalsite/, ['No, I have never worked for Finalsite.'], checked, 3]] },
  { id: 'homerun', url: 'https://jobs.homerun.co/open/en/apply?&step=1',
    fields: [['First name', 'text', true], ['Last name', 'text', true], ['E-mail address', 'text', true], ['City', 'text'], ['LinkedIn', 'text'],
      ['Would you like to share a PDF résumé or portfolio?', 'file']],
    fill: [[/^LinkedIn$/, 'https://www.linkedin.com/in/ada', value, 'https://www.linkedin.com/in/ada']] },
  { id: 'manatal', url: 'https://manatal.careers-page.com/jobs/6da53b4c-ccd7-4b0f-a171-d7ea493d08c3/apply',
    fields: [['What is your full name?', 'text', true], ['What is your phone number?', 'text', true], ['What is your email address?', 'text', true],
      ['Resume', 'file', true], ['Add cover letter', 'textarea']],
    fill: [[/full name/, 'Ada Lovelace', value, 'Ada Lovelace']] },
  { id: 'comeet', url: 'https://www.comeet.co/jobs/43.001/7D.07A/apply?token=34110453411D4968234168209C31D49',
    fields: [['First name', 'text', true], ['Last name', 'text', true], ['Email', 'text', true], ['Phone', 'text', true], ['Resume', 'file', true],
      ['Cover Letter', 'file']],
    fill: [[/^Email$/, 'ada@example.com', value, 'ada@example.com']] },
  // Captured 2026-11-30. Lyte widgets labelled by a <label> beside them (zohoLabels); the form opens in place on the job page.
  { id: 'zohorecruit', url: 'https://shortlist.zohorecruit.com/jobs/Careers/840301000003909285/Finance-Associate?source=CareerSite',
    fields: [['Salutation', 'select', false], ['First Name', 'text', true], ['Last Name', 'text', true], ['Email', 'text', true],
      ['Mobile country code', 'select', false], ['Mobile', 'text', true], ['City', 'select', true], ['Country', 'text', true], ['LinkedIn', 'text', false],
      ['Resume', 'file', true], ['What is your highest level of education completed?', 'select', true], ['Do you currently earn an income?', 'radio', true]],
    fill: [[/^First Name$/, 'Ada', value, 'Ada'], [/^Do you currently earn an income\?$/, false, checked, 1]] },
  // Signed in, 2026-11-30 (values scrubbed). One JSF form for the whole page, with a hidden re-enter-password popup in it;
  // labels end in a screen-reader ". Required"; each yes/no starts on a ticked "Not Specified".
  { id: 'taleo', session: true, url: 'https://cu.taleo.net/careersection/careersection/candidateacquisition/flow.jsf',
    fields: [['First Name', 'text', true], ['Last Name', 'text', true], ['Street Address (line 1)', 'text', true], ['City', 'text', true],
      ['Country', 'select', true], ['Zip/Postal Code', 'text', true], ['Home Phone Number', 'text', true], ['Email Address', 'text', true],
      ['LinkedIn Personal URL', 'text', false], [/legally authorized to work in the United States/, 'radio', true], [/require sponsorship/, 'radio', true]],
    fill: [[/^First Name$/, 'Ada', value, 'Ada'], [/legally authorized/, true, checked, 1]] },
  // Signed in, 2026-11-30 (values scrubbed). Its pickers keep a hidden native <select> beside the combobox.
  { id: 'brassring', session: true, url: 'https://sjobs.brassring.com/TGnewUI/Search/Home/Home?partnerid=25539&siteid=5313',
    fields: [['First name', 'text', true], ['Last name', 'text', true], ['Address line 1', 'text', false], ['City', 'text', false],
      ['Zip/Postal code', 'text', false], ['Email', 'text', true], ['Home phone', 'text', true]],
    fill: [[/^Home phone$/, '5550100', value, '5550100']] },
  // Step 2 of 4 after a resume upload, 2026-11-30 (values scrubbed; the choices shown were parsed from a synthetic resume).
  // It creates the account on the same form (visible password boxes), and its select2 labels show "Select an option".
  { id: 'avature', session: true, url: 'https://bloomberg.avature.net/careers/Register?jobId=46368',
    fields: [['Legal First Name', 'text', true], ['Legal Last Name', 'text', true], ['Email (Username)', 'text', true],
      ['Primary Phone Number', 'text', true], ['Country/Territory of Residence', 'select', true], ['City', 'text', false],
      ['Degree Type', 'select', true], ['Field of Study', 'select', true], ['Are you 18 years or older?', 'select', true]],
    fill: [[/^Legal First Name$/, 'Ada', value, 'Ada']] },
  // Signed in, contact step, 2026-11-30 (values scrubbed). The phone's country picker and box share one legend, so each
  // is named by its own aria-label.
  { id: 'indeed', session: true, url: 'https://smartapply.indeed.com/beta/indeedapply/form/contact-info-module',
    fields: [['First name', 'text', true], ['Last name', 'text', true], [/phone number/i, 'text', false]],
    fill: [[/^First name$/, 'Ada', value, 'Ada']] },
  // Step 1 of 4, the guest's contact details; the later steps need the applicant's own email.
  { id: 'cornerstone', url: 'https://utdgohcm.csod.com/ux/ats/careersite/4/requisition/3300/application?c=utdgohcm&jobboardid=0',
    fields: [['First Name', 'text', true], ['Last Name', 'text', true], ['Email', 'text', true]],
    fill: [[/^Last Name$/, 'Lovelace', value, 'Lovelace']] },
];

