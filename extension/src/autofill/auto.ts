import { asksIdentity, generic } from '../generic/adapter';
import { oracle } from '../oracle/adapter';
import type { AtsAdapter } from '../ats/types';
import { jobNotice, mounted, mountBanner, noticeBanner } from './mount';
import { startWatcher } from './watcher';

/** The adapter for a site the manifest does not list: Oracle on an employer's own domain, else the generic reader.
 * shortcut: only Oracle is known by its path; use pickAdapter here if more are (it adds ~48 KB to every page's script). */
export const unlistedAdapter = (): AtsAdapter => (oracle.detect(new URL(location.href)) ? oracle : generic);

// A careers address, and two of the questions every application opens with. Both must hold before the banner shows
// by itself, so a newsletter box or a shop checkout never gets one. The toolbar button skips this check.
const CAREERS = /career|job|appl(y|ic)|recruit|talent|hiring|candidate|vacanc|position/i;

export const looksLikeApplication = (doc: Document, url: string) =>
  CAREERS.test(url) && asksIdentity(doc);

/**
 * Runs on every site once "Allow on all sites" is granted: an employer's own careers site (Meta, Amazon, Microsoft)
 * gets the banner without a toolbar click, as soon as an application form shows. Supported sites are left out where
 * the background registers this script; they mount their own banner.
 * shortcut: a later step that loads as a new page and asks no name or email gets no banner; the toolbar button
 * still works there. Remember the tab's application across loads if in-house sites turn out to reload between steps.
 */
export function startAuto(): void {
  if (window !== window.top && !CAREERS.test(location.href)) return; // ads and widgets: no watcher at all
  // A job's listing on the employer's own site (careers.medpace.com/jobs/14180): applied to it before? Before Apply.
  let note: { remove(): void } | null = null;
  if (window === window.top && CAREERS.test(location.href)) {
    void jobNotice().then((n) => { if (n && !mounted()) note = noticeBanner(n, () => { note = null; }); }).catch(() => {});
  }
  const stop = startWatcher(document, {
    isFormPage: (doc) => !mounted() && looksLikeApplication(doc, location.href), // the address changes without a reload
    stepKey: () => 'application',
  }, () => {
    note?.remove();
    mountBanner(unlistedAdapter()); // shows the banner now and on each later step
    queueMicrotask(() => stop());
  });
}
