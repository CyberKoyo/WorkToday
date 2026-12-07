import type { FieldDescriptor, ProfileKey } from '@wf/shared';
import type { MapError } from './api/mapClient';
import type { Outcome } from './autofill/loop';

export type BgMessage = { type: 'map-fields'; fields: FieldDescriptor[] } | { type: 'answer-fields'; fields: FieldDescriptor[]; job?: string } | { type: 'open-options' } | { type: 'open-tracker'; title: string }
  | { type: 'track'; name: string; url: string; title?: string; from?: string; company?: string; location?: string; text?: string } | { type: 'sync-sheet' } | { type: 'disconnect-sheet' }
  // A confirmation page showed after Submit: the application just filled there was sent today.
  | { type: 'submitted'; url: string }
  // Before a fill: whether today's new applications are used up (plan.ts) and this page would start another.
  | { type: 'fill-allowed'; url: string; from?: string }
  // A fill that filled nothing: the place fill-allowed held for this tab's address goes back.
  | { type: 'fill-release' }
  // Job loop, sent by the board's tab. `known`: every tab open before this job's Apply was clicked; `url`: a link for the background to open.
  | { type: 'loop-start' } | { type: 'loop-job'; known: number[]; url?: string }
  // Which of a question's options means each fixed answer (never the applicant's own); see api/optionClient.
  | { type: 'match-options'; label: string; options: string[]; meanings: string[] }
  // The resume picked for this tab's application (several stored); with `name`, the applicant's pick.
  | { type: 'resume-choice'; name?: string }
  // A saved password, for a content script about to type it: 'account' (Workday's account step), 'loop' (the loop's sign-in).
  | { type: 'secret'; which: 'account' | 'loop' };
export type SecretReply = { value: string };
/** `outcome` is missing when the job opened no tab (and on `loop-start`). */
export type LoopReply = { ok: true; known: number[]; outcome?: Outcome } | { ok: false; message: string };
/** The loop fills job sites it cannot know ahead of time; asked for on the dashboard, never at install. */
export const ALL_SITES = { origins: ['<all_urls>'] };
// fallback: the mapping server failed this way, so labels it had not seen were read by the built-in rules.
export type MapReply = { ok: true; mappings: Array<[string, ProfileKey | null]>; fallback?: MapError['code'] } | { ok: false; code: MapError['code'] };
export type SyncReply = { ok: true } | { ok: false; message: string };
export type FillAllowedReply = SyncReply;
export type OptionReply = { matches: Array<number | null> };
export type ResumeChoiceReply = { name: string | null };
export type AnswerReply = { ok: true; answers: Array<[string, string[]]> } | { ok: false; message: string };
