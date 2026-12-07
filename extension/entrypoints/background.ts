import { clearResumeChoice } from '@/src/background/resumeChoice';
import { handleMessage } from '@/src/background/handleMessage';
import { ALL_SITES, type BgMessage } from '@/src/messages';
import { CONTENT_MATCHES } from '@/src/ats/matches';
import { flagged, injectManual } from '@/src/background/injectManual';
import { peekApplications } from '@/src/tracker/store';
import { followUpDue } from '@/src/popup/stats';

// The toolbar icon counts the applications to follow up on.
// shortcut: recounted at startup and when the log changes, not at midnight; add the alarms permission if a stale count matters.
async function badge() {
  const n = followUpDue(await peekApplications(), new Date()).length;
  await (browser.action ?? browser.browserAction).setBadgeText({ text: n ? String(n) : '' });
}

// With "Allow on all sites" granted, auto.js watches every page for an application form (in-house careers sites).
async function registerAuto() {
  if (!(await browser.permissions.contains(ALL_SITES))) return;
  await browser.scripting.registerContentScripts([{ id: 'auto', matches: ['*://*/*'], excludeMatches: CONTENT_MATCHES, js: ['auto.js'], allFrames: true }])
    .catch(() => {}); // already registered: the browser keeps it across restarts
}

export default defineBackground(() => {
  // `npm run dev` only: an idle worker drops the dev server's connection and misses its reloads; an extension call
  // every 20s keeps it up. Stripped from store builds.
  if (import.meta.env.DEV) setInterval(() => { void browser.runtime.getPlatformInfo(); }, 20_000);
  // `npm run dev` only: a reload leaves open application tabs with the old content script, cut off from the extension
  // (its banner refuses or does nothing). Reload them so the new build takes over. Stripped from store builds.
  if (import.meta.env.DEV) {
    browser.runtime.onInstalled.addListener(({ reason }) => {
      if (reason !== 'update') return;
      void browser.tabs.query({ url: CONTENT_MATCHES }).then((tabs) => {
        for (const t of tabs) if (t.id !== undefined) void browser.tabs.reload(t.id);
      }).catch(() => {});
    });
  }
  // A fresh install opens setup: nothing works until a profile is saved, and nothing else says where to start.
  browser.runtime.onInstalled.addListener(({ reason }) => { if (reason === 'install') void browser.runtime.openOptionsPage(); });
  browser.permissions.onAdded.addListener(() => { void registerAuto(); });
  // Settings' switch can take all sites back: stop watching every page until it is allowed again.
  browser.permissions.onRemoved.addListener(() => { void browser.scripting.unregisterContentScripts({ ids: ['auto'] }).catch(() => {}); });
  void registerAuto();
  browser.storage.onChanged.addListener((c) => { if ('tracker' in c || 'applications' in c) void badge().catch(() => {}); });
  void badge().catch(() => {});
  // The Auto-fill shortcut (activeTab, as the popup's button): the flag makes manual.js run the fill, not only offer it.
  browser.commands.onCommand.addListener((cmd, tab) => {
    if (cmd !== 'autofill' || tab?.id === undefined) return;
    void injectManual(tab.id, flagged('__wfAutoFill'));
  });
  browser.tabs.onRemoved.addListener((tabId) => { void clearResumeChoice(tabId).catch(() => {}); });
  browser.runtime.onMessage.addListener((msg: BgMessage, sender, sendResponse) => {
    // A reply always goes back: every sender reads a missing reply as a failure, but a lost one leaves it waiting.
    handleMessage(msg, {}, sender.tab, sender.url).then(sendResponse, (e) => { console.warn('[workday-filler]', msg.type, 'failed', e); sendResponse(undefined); });
    return true; // keep channel open for async reply (works in Chrome and Firefox)
  });
});
