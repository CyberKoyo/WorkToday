import type { ExtractedField, FillResult } from './field';
import type { Profile, ProfileValue } from '../profile/profile';

export interface AtsAdapter {
  id: 'workday' | 'greenhouse' | 'icims' | 'oracle' | 'successfactors' | 'ashby' | 'adp' | 'adp-tax' | 'eightfold' | 'phenom' | 'lever' | 'tesla' | 'smartrecruiters' | 'dayforce'
    | 'workable' | 'jazzhr' | 'recruitee' | 'paylocity' | 'gem' | 'breezy' | 'pinpoint' | 'rippling' | 'teamtailor' | 'bamboohr' | 'personio' | 'jobvite'
    | 'ukg' | 'adpwfn' | 'paycom' | 'freshteam' | 'jobscore' | 'homerun' | 'manatal' | 'comeet'
    | 'taleo' | 'brassring' | 'avature' | 'cornerstone' | 'zohorecruit' | 'indeed'
    | 'generic';
  detect(url: URL): boolean;
  /** An application form with fields is on screen in this document. */
  isFormPage(doc: Document): boolean;
  /** Changes when the applicant moves to another step of the application. */
  stepKey(doc: Document): string;
  extract(doc: Document): ExtractedField[];
  /** `missed` collects values a multi-value field could not take (reported to the user by name). */
  fill(f: ExtractedField, value: ProfileValue, timeoutMs?: number, missed?: string[]): Promise<FillResult>;
  fillFile(f: ExtractedField, file: File): Promise<FillResult>;
  /** The choices of a dropdown the page lists only once it is opened, for questions that go to Gemini. */
  options?(f: ExtractedField): Promise<string[]>;
  /** Uploading the resume reloads the page with the ATS's own parse of it (iCIMS), so it goes first and alone. */
  resumeReloadsPage?: boolean;
  /** Uploading the resume redraws the form in place with the ATS's parse of it (SuccessFactors portal): it goes first,
   *  and the redrawn form is filled after. */
  resumeRerenders?: boolean;
  /** The button that moves to the next step, never the final submit. Default: one named Next/Continue (`autofill/advance`). */
  nextButton?(doc: Document): HTMLElement | null;
  /** Brings up the form to fill before it is read (ADP's tax screening: opens the opt-out form). */
  prepare?(doc: Document): Promise<void>;
  /** Fills as soon as the page loads, without the Auto-fill press (ADP's tax screening: the applicant opts out by default). */
  autoStart?: boolean;
  /** On the site's create-account / sign-in step: fills it with the applicant's standard password and signs in (`onAttempt` fires before a sign-in is sent). Null once through it; otherwise what to tell the applicant. */
  account?(doc: Document, email: string, password: string, onAttempt: () => void): Promise<string | null>;
  /** Which account step is on screen, or null. */
  accountPage?(doc: Document): 'create' | 'signin' | null;
  /** The application form creates the account itself (Avature): its password boxes take the standard password. */
  accountOnForm?: boolean;
  /** A step with no fields, passed by one press the applicant agreed to have made for them (Taleo's "I Accept" on its
   *  privacy agreement): that button, or null. */
  gate?(doc: Document): HTMLElement | null;
  /** After the fill, before Next: saves what the fill left open (Dayforce's education record and its "Update"). */
  finish?(doc: Document): Promise<void>;
  /** Click "Add" until there is one work/education group per profile entry. */
  ensureGroups(doc: Document, profile: Profile): Promise<void>;
}
