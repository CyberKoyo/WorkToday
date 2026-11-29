import { browser } from 'wxt/browser';
import type { BgMessage, ResumeChoiceReply } from '../messages';

// The resume version picked for this application, when the applicant keeps several: held by the background for the
// tab (background/resumeChoice.ts), so it is asked once per application, whatever sites the application moves through.
const ask = async (m: BgMessage) => ((await browser.runtime.sendMessage(m).catch(() => null)) as ResumeChoiceReply | null)?.name ?? null;
export const resumeChoice = () => ask({ type: 'resume-choice' });
export const setResumeChoice = (name: string) => { void ask({ type: 'resume-choice', name }); };
