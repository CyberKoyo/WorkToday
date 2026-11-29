import { browser } from 'wxt/browser';

// The resume version the applicant picked for the application in a tab (several stored). Kept here, not in the page,
// so it holds across the sites one application moves through: a careers page that hands off to its ATS, in the same
// tab or one it opens. storage.session: it outlives the background going idle, not the browser. Cleared when the
// application is sent (its confirmation page) or the tab closes, so the next application asks again.
const key = (tabId: number) => `resumeChoice:${tabId}`;
const read = async (tabId: number) => (await browser.storage.session.get(key(tabId)))[key(tabId)] as string | undefined;

export async function getResumeChoice(tabId: number): Promise<string | null> {
  const own = await read(tabId);
  if (own) return own;
  const opener = (await browser.tabs.get(tabId).catch(() => undefined))?.openerTabId;
  const inherited = opener === undefined ? undefined : await read(opener);
  if (inherited) await setResumeChoice(tabId, inherited);
  return inherited ?? null;
}
export const setResumeChoice = (tabId: number, name: string) => browser.storage.session.set({ [key(tabId)]: name });
/** The application in this tab is over: forget its pick, and the pick of the page that opened it. */
export async function clearResumeChoice(tabId: number) {
  const opener = (await browser.tabs.get(tabId).catch(() => undefined))?.openerTabId;
  await browser.storage.session.remove([key(tabId), ...(opener === undefined ? [] : [key(opener)])]);
}
