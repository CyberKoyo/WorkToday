import './style.css';
import { getApplications, updateApplication } from '@/src/tracker/store';
import { mountTracker } from '@/src/tracker/page';
import { getLoopStatus, getProfile, LOOP_BEAT_MS, LOOP_STATUS, profileNames, saveLoopStatus, switchProfile, type LoopStatus } from '@/src/storage/store';
import { pickAdapter } from '@/src/ats/registry';
import { flagged, injectManual } from '@/src/background/injectManual';
import { countThisWeek, daysAgo, FOLLOW_UP_DAYS, followUpDue, rates, statusCounts } from '@/src/popup/stats';
const $ = (id: string) => document.getElementById(id)!;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: object = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
const openPage = (path: string) => { void browser.tabs.create({ url: browser.runtime.getURL(path as '/options.html') }); window.close(); };

// The log's own table and form (the log page's code); the tiles and follow-ups above it are the popup's.
const renderLog = mountTracker(new URLSearchParams(), () => { ($('addBox') as HTMLDetailsElement).open = true; });

async function render() {
  const today = new Date();
  const apps = await getApplications();
  const counts = statusCounts(apps);
  const r = rates(apps);
  $('tiles').replaceChildren(...([['This week', countThisWeek(apps, today)], ['Heard back', `${r.response}%`], ['Interviews', counts.Interview], ['Offers', counts.Offer]] as const)
    .map(([label, n]) => el('div', { className: 'tile' }, el('b', { textContent: String(n) }), el('span', { textContent: label }))));

  // Applications still open whose follow-up day has come (a week after applying, unless the log sets another day).
  const due = followUpDue(apps, today);
  $('followUps').hidden = !due.length;
  $('due').replaceChildren(...due.map((a) => {
    const name = `${a.title} at ${a.company}`;
    const later = el('button', { type: 'button', textContent: `+${FOLLOW_UP_DAYS} days`, ariaLabel: `Remind me again about ${name} in ${FOLLOW_UP_DAYS} days`,
      onclick: async () => { await updateApplication({ ...a, followUp: daysAgo(today, -FOLLOW_UP_DAYS) }); await render(); } });
    const done = el('button', { type: 'button', textContent: 'Done', ariaLabel: `No more reminders for ${name}`,
      onclick: async () => { await updateApplication({ ...a, followUp: '' }); await render(); } });
    return el('li', {}, el('div', { className: 'co', textContent: `${a.company || a.title} · ${a.status || 'Applied'}` }), later, done);
  }));
}
// An edit in the log, or one made elsewhere (a reply read from Gmail), moves the tiles and follow-ups too.
browser.storage.onChanged.addListener((c) => {
  if (Object.keys(c).every((k) => k === LOOP_STATUS)) return; // the loop's 5s heartbeat changes no application
  void render(); void renderLog();
});

async function init() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const url = (() => { try { return tab?.url ? new URL(tab.url) : null; } catch { return null; } })();
  const adapter = url && pickAdapter(url);
  const name = adapter && adapter.id !== 'generic' ? adapter.id[0]!.toUpperCase() + adapter.id.slice(1) : null;
  $('site').textContent = url?.protocol.startsWith('http') ? `${name ? `${name} detected` : 'Any form'} · ${url.hostname}` : 'Open a job application to auto-fill it';

  const fill = $('fill') as HTMLButtonElement;
  fill.disabled = tab?.id === undefined;
  // Pressed here, outside the page, so the fill (or the loop) starts at once: a press inside the page could be a decoy's,
  // and Firefox cannot tell (autofill/banner.ts).
  fill.onclick = async () => {
    fill.disabled = true;
    $('fill-text').textContent = 'Filling…';
    await injectManual(tab!.id!, flagged('__wfAutoFill'));
    window.close();
  };
  const { active, names } = await profileNames();
  const persona = $('persona') as HTMLSelectElement;
  persona.hidden = names.length < 2;
  persona.replaceChildren(...names.map((n) => el('option', { value: n, textContent: n })));
  persona.value = active;
  persona.onchange = () => { void switchProfile(persona.value); };

  // The loop runs in the board's tab with no banner; its progress shows here, live while the popup is open.
  const loop = $('loop') as HTMLButtonElement;
  let status: LoopStatus | undefined;
  const running = () => !!status?.running && Date.now() - status.at < 3 * LOOP_BEAT_MS; // no heartbeat: its tab was closed
  const showLoop = (s: LoopStatus | undefined) => {
    status = s;
    loop.querySelector('span')!.textContent = running() ? 'Stop loop' : 'Loop jobs on this board';
    $('loop-status').textContent = s?.stop && running() ? 'Stopping after this job…' : s?.running && !running() ? 'The loop ended: its tab was closed.' : s?.text ?? '';
  };
  showLoop(await getLoopStatus());
  browser.storage.onChanged.addListener((c) => { if (c[LOOP_STATUS]) showLoop(c[LOOP_STATUS].newValue as LoopStatus | undefined); });
  loop.disabled = tab?.id === undefined;
  loop.onclick = async () => {
    if (running()) { await saveLoopStatus({ ...status!, stop: true }); return; }
    $('loop-status').textContent = 'Starting…';
    await injectManual(tab!.id!, flagged('__wfLoop'));
  };

  if (!(await getProfile())) {
    $('ready').classList.add('off');
    $('ready-text').textContent = 'No profile yet';
  }
  $('settings').onclick = () => openPage('/options.html#settings');
  $('profile').onclick = () => openPage('/options.html#profile');
  $('tracker').onclick = () => openPage('/tracker.html');
  await render();
}

void init();
