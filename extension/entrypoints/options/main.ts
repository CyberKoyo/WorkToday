import '@/src/ui/page.css';
import { addProfile, deleteProfile, profileNames, switchProfile } from '@/src/storage/store';
import { exportBackup, importBackup } from '@/src/storage/backup';
import { forgetSecrets, setPassphrase, getAccountPassword, saveAccountPassword, getApiKey, getApplications, getCertProofs, getLoopSettings, getProfile, getResume, getResumes, getSavedAnswers, getSheet, saveApiKey, saveLoopSettings, saveLoopSubmit, saveResumes } from '@/src/storage/store';
import { fileToStored, type StoredFile } from '@/src/storage/fileCodec';
import { getApplications as getTracked } from '@/src/tracker/store';
import { keyWorks, parseResume, ResumeParseError } from '@/src/gemini/parseResume';
import { connectSheet, sheetsConfigured } from '@/src/sheets/sheets';
import { checkGmail, getGmail, gmailConfigured } from '@/src/gmail/gmail';
import { ALL_SITES, type BgMessage, type SyncReply } from '@/src/messages';
import { renderProfileForm, readProfileForm } from '@/src/options/profileForm';
import { saveProfileForm } from '@/src/options/saveProfileForm';
import { keepManualAnswers } from '@/src/options/mergeManual';
import { emptyProfile } from '@/src/profile/profile';
import { lock, MIN_PASSPHRASE, unlock, vaultState } from '@/src/storage/vault';
import { PAID } from '@/src/plan';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
for (const e of document.querySelectorAll<HTMLElement>('.paid')) e.hidden = !PAID; // several profiles, the job loop
// A profile save shows as a big green or red alert (kind); every other message as plain text.
const status = (msg: string, kind = '') => { $('status').textContent = msg; $('status').className = kind; };
const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

// One section on screen at a time, picked by the address (#profile, #settings); anything else is the dashboard.
function route() {
  const sections = [...document.querySelectorAll<HTMLElement>('main > section')];
  const id = sections.find((s) => `#${s.id}` === location.hash)?.id ?? 'dashboard';
  for (const s of sections) s.hidden = s.id !== id;
  for (const a of document.querySelectorAll('nav a')) {
    if (a.getAttribute('href') === `#${id}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

const cell = (...kids: Array<Node | string>) => { const td = document.createElement('td'); td.append(...kids); return td; };

async function renderDashboard() {
  const apps = await getApplications(); // first and alone: it moves old tracker rows out, once
  const [tracked, answers, key, resume, profile, sheet, vault] = await Promise.all(
    [getTracked(), getSavedAnswers(), getApiKey(), getResume(), getProfile(), getSheet(), vaultState()]);
  // The Applications log holds every application: typed in, imported, or copied from what Auto-fill logged (copyLogged).
  const all = tracked.map((a, i) => ({ ...a, i })).sort((a, b) => b.date.localeCompare(a.date) || b.i - a.i); // newest first; same day, last added first
  const weekAgo = new Date(Date.now() - 7 * 864e5).toLocaleDateString('en-CA');
  $('statApps').textContent = String(all.length);
  $('statWeek').textContent = String(all.filter((a) => a.date > weekAgo).length);
  $('statAnswers').textContent = String(Object.keys(answers).length);
  $('statProfile').textContent = profile?.reviewed ? '✓ Reviewed' : profile ? '⚠ Needs review' : '○ Not set up';

  const steps: Array<[string, boolean, string]> = [
    ...(vault === 'locked' ? [['Unlock your saved secrets', false, '#settings'] as [string, boolean, string]] : []),
    ['Add your Gemini API key', !!key || vault === 'locked', '#settings'], // locked reads as empty, not as missing
    ['Upload your resume', !!resume, '#profile'],
    ['Review and save your profile', !!profile?.reviewed, '#profile'],
  ];
  $('setup').hidden = steps.every(([, done]) => done);
  $('setupCount').textContent = `${steps.filter(([, done]) => done).length} of ${steps.length} done`;
  $('setupSteps').replaceChildren(...steps.map(([text, done, href]) => {
    const row = Object.assign(document.createElement('div'), { className: 'tg' });
    const words = Object.assign(document.createElement('div'), { className: 'tg-text' });
    words.append(Object.assign(document.createElement('span'), { className: 'tg-label', textContent: text }),
      Object.assign(document.createElement('span'), { className: 'tg-sub', textContent: done ? 'Done' : 'Not done yet' }));
    row.append(words, done ? '✓' : Object.assign(document.createElement('a'), { className: 'button', href, textContent: 'Open' }));
    return row;
  }));

  // Newest first. Names come from page titles: text only, never markup.
  $('apps').replaceChildren(...all.map((a) => {
    const tr = document.createElement('tr');
    const link = a.url ? Object.assign(document.createElement('a'), { href: a.url, textContent: a.title, target: '_blank', rel: 'noopener' }) : a.title;
    const edit = Object.assign(document.createElement('a'), { href: `/tracker.html?edit=${encodeURIComponent(a.id)}`, textContent: 'Edit' });
    edit.setAttribute('aria-label', `Edit ${a.title}`);
    tr.append(cell(link), cell(a.company), cell(a.date), cell(a.location || (a.url ? new URL(a.url).hostname : '')), cell(a.status ?? ''), cell(edit));
    return tr;
  }));
  $('appsEmpty').hidden = all.length > 0;

  const waiting = apps.filter((a) => !a.synced).length;
  const sheetSwitch = $<HTMLInputElement>('sheetSwitch');
  sheetSwitch.disabled = !sheetsConfigured;
  sheetSwitch.checked = !!sheet.id;
  $('sheetBtn').hidden = !sheet.id;
  $('sheetLink').hidden = !sheet.url;
  if (sheet.url) $<HTMLAnchorElement>('sheetLink').href = sheet.url;
  $('sheetNote').textContent = !sheetsConfigured ? 'Not set up in this build (see "Google Sheets" in the README)'
    : !sheet.id ? 'A row per application in your Drive'
    : waiting ? `${waiting} not in your sheet yet: press Sync now` : 'Your sheet is up to date';
  countSwitches();
}

// Connects (a Google prompt when needed) and adds every row the sheet lacks.
const syncSheet = async () => {
  $<HTMLButtonElement>('sheetBtn').disabled = true;
  try {
    await connectSheet();
    const reply = (await browser.runtime.sendMessage({ type: 'sync-sheet' } satisfies BgMessage)) as SyncReply;
    status(reply?.ok ? 'Google Sheet is up to date.' : reply?.message ?? 'Could not update the sheet.');
  } catch (e) {
    status(`Google Sheets: ${errorMessage(e)}`);
  }
  $<HTMLButtonElement>('sheetBtn').disabled = false;
  await renderDashboard(); // a refused sign-in leaves no sheet, so the switch goes back off
};
$('sheetBtn').onclick = syncSheet;
$('sheetSwitch').onchange = async () => {
  if ($<HTMLInputElement>('sheetSwitch').checked) return syncSheet();
  await browser.runtime.sendMessage({ type: 'disconnect-sheet' } satisfies BgMessage);
  status('Google Sheets disconnected. The spreadsheet is still in your Drive.');
  await renderDashboard();
};

// The Settings panel's header: how many of its switches are on.
function countSwitches() {
  const all = [...document.querySelectorAll<HTMLInputElement>('#switches .switch')];
  $('switchCount').textContent = `${all.filter((s) => s.checked).length} of ${all.length} on`;
}
// The row just changed carries the accent, as in the design.
$('switches').addEventListener('change', (e) => {
  for (const row of document.querySelectorAll('#switches .tg')) row.classList.toggle('is-active', row.contains(e.target as Node));
  countSwitches();
});

const replies = (n: number) => (n ? `Gmail: updated the status of ${n} application${n > 1 ? 's' : ''}.` : 'Gmail: no new replies to applications.');
$('gmailBtn').hidden = $('gmailNote').hidden = !gmailConfigured;
$('gmailBtn').onclick = async () => {
  $<HTMLButtonElement>('gmailBtn').disabled = true;
  try { status(replies(await checkGmail(true))); } catch (e) { status(`Gmail: ${errorMessage(e)}`); }
  $<HTMLButtonElement>('gmailBtn').disabled = false;
};
// Once connected, the dashboard reads new replies by itself, at most hourly, without a prompt.
async function autoGmail() {
  const g = await getGmail();
  if (!gmailConfigured || !g.at || Date.now() - g.at < 3600_000) return;
  const n = await checkGmail(false).catch(() => 0);
  if (n) status(replies(n));
}

async function init() {
  route();
  void autoGmail();
  window.addEventListener('hashchange', route);
  await renderDashboard();
  browser.storage.onChanged.addListener((changes) => {
    if (changes.personas) location.reload(); // another tab switched profiles: every box here shows the old one
    else void renderDashboard(); // an application logged in another tab shows up live
  });
  await fillSecrets();
  await renderAllowed();
  await renderVault();
  await renderPersonas();
  await renderResumes();
  const profile = await getProfile();
  renderProfileForm($('form'), profile ?? emptyProfile(), await getCertProofs());
  if (profile && !profile.reviewed) status('Profile not reviewed yet — review and save.');
}

// The boxes that show saved secrets: empty while they are locked (and saving then refuses, so nothing is overwritten).
async function fillSecrets() {
  $<HTMLInputElement>('apiKey').value = await getApiKey();
  $<HTMLInputElement>('accountPassword').value = await getAccountPassword();
  const loop = await getLoopSettings();
  $<HTMLInputElement>('loopEmail').value = loop.email;
  $<HTMLInputElement>('loopPassword').value = loop.password;
  $<HTMLInputElement>('loopSubmit').checked = loop.submit;
}

// On while a passphrase is set. Locked, the switch gives way to the Unlock box; turned on, it shows the box to set one.
async function renderVault() {
  const state = await vaultState();
  $('vaultState').textContent = state === 'off' ? 'No passphrase: the key and passwords are stored unencrypted.'
    : state === 'locked' ? 'Locked. Enter your passphrase and press Unlock.' : 'Locked with a passphrase, and unlocked until the browser closes.';
  const sw = $<HTMLInputElement>('vaultSwitch');
  sw.checked = state !== 'off';
  sw.hidden = state === 'locked';
  $('vaultMore').hidden = state === 'off';
  $('vaultSet').textContent = state === 'off' ? 'Set passphrase' : 'Change passphrase';
  $('vaultSet').hidden = state === 'locked';
  $('vaultUnlock').hidden = state !== 'locked';
  $('vaultLock').hidden = state !== 'unlocked';
  $('vaultForget').hidden = state !== 'locked';
  countSwitches();
}

const passphrase = () => $<HTMLInputElement>('passphrase');
const vaultAction = (run: () => Promise<string | void>) => async () => {
  try { const done = await run(); if (done) status(done); } catch (e) { status(errorMessage(e)); }
  passphrase().value = '';
  await fillSecrets();
  await renderVault();
  await renderDashboard();
};
const setVault = vaultAction(async () => {
  await setPassphrase(passphrase().value);
  return 'Passphrase set. Your key and passwords are stored encrypted.';
});
// Checked before vaultAction, whose re-render would close the box being typed in.
$('vaultSet').onclick = () => (passphrase().value.length < MIN_PASSPHRASE ? status(`Use a passphrase of at least ${MIN_PASSPHRASE} characters.`) : setVault());
$('vaultUnlock').onclick = vaultAction(async () => ((await unlock(passphrase().value)) ? 'Unlocked.' : 'Wrong passphrase.'));
$('vaultLock').onclick = vaultAction(async () => { await lock(); return 'Locked.'; });
// Enter in the passphrase box presses its button: Unlock when locked, else Set/Change passphrase.
passphrase().onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); ($('vaultUnlock').hidden ? $('vaultSet') : $('vaultUnlock')).click(); } };
const vaultOff = vaultAction(async () => {
  if (!confirm('Remove the passphrase? Your key and passwords will be stored unencrypted again.')) return;
  await setPassphrase('');
  return 'Passphrase removed.';
});
$('vaultSwitch').onchange = async () => {
  if ((await vaultState()) !== 'off') return vaultOff(); // a cancelled confirm re-renders it back on
  $('vaultMore').hidden = !$<HTMLInputElement>('vaultSwitch').checked; // on, until a passphrase is set: show the box for it
  if (!$('vaultMore').hidden) passphrase().focus();
};
$('vaultForget').onclick = vaultAction(async () => {
  if (!confirm('Clear the locked Gemini key and passwords? Enter them again afterwards. Your profile, resumes and log stay.')) return;
  await forgetSecrets();
  return 'Cleared. Enter your Gemini key and passwords again.';
});

let shownProfile = ''; // the select's own value is already the new choice in onchange
async function renderPersonas() {
  const { active, names } = await profileNames();
  shownProfile = active;
  $('persona').replaceChildren(...names.map((n) => Object.assign(document.createElement('option'), { value: n, textContent: n })));
  $<HTMLSelectElement>('persona').value = active;
  $<HTMLButtonElement>('personaDelete').disabled = names.length < 2;
}
// Every box on the page shows the profile that was in use: the page reloads to show the new one.
const personaChange = (change: () => Promise<void>) => async () => {
  try { await change(); location.reload(); } catch (e) { status(errorMessage(e)); }
};
$('persona').onchange = personaChange(() => switchProfile($<HTMLSelectElement>('persona').value, shownProfile));
$('personaAdd').onclick = personaChange(() => addProfile($<HTMLInputElement>('personaName').value));
$('personaDelete').onclick = async () => {
  if (confirm(`Delete the profile ${shownProfile} and its resumes?`)) await personaChange(() => deleteProfile(shownProfile))();
};

// The stored resume versions. One is attached to every application; with several, the banner asks which, once per application.
async function renderResumes() {
  const list = await getResumes();
  const button = (text: string, label: string, next: () => StoredFile[], done: string) => {
    const b = Object.assign(document.createElement('button'), {
      type: 'button', textContent: text, onclick: async () => { await saveResumes(next()); await renderResumes(); status(done); },
    });
    b.setAttribute('aria-label', label); // the visible text alone does not say which file
    return b;
  };
  $('resumes').replaceChildren(...list.map((r) => {
    const li = document.createElement('li');
    const added = r.addedAt ? `, uploaded ${new Date(r.addedAt).toLocaleDateString('en-CA')}` : '';
    li.append(`${r.name}${added} `);
    li.append(button('Remove', `Remove ${r.name}`, () => list.filter((x) => x !== r), `Removed ${r.name}. Press Read resumes to rebuild the profile without it.`));
    return li;
  }));
  $('resumeName').textContent = list.length ? '' : 'No resume stored.';
}

$('saveKey').onclick = async () => {
  const key = $<HTMLInputElement>('apiKey').value.trim();
  try {
    await saveApiKey(key);
    status('Key saved. Checking it with Google…');
    status(!key ? 'Key removed.' : (await keyWorks(key)) ? 'Key saved. Google accepts it.' : 'Key saved, but Google rejects it. Copy it again from AI Studio.');
  } catch (e) {
    status(`Could not save: ${errorMessage(e)}`);
  }
};

$('savePassword').onclick = async () => {
  try {
    await saveAccountPassword($<HTMLInputElement>('accountPassword').value);
    status('Account password saved.');
  } catch (e) {
    status(`Could not save: ${errorMessage(e)}`);
  }
};

// The switch shows what the browser has granted: its own prompt is the only other sign that anything happened.
async function renderAllowed() {
  $<HTMLInputElement>('loopAllow').checked = await browser.permissions.contains(ALL_SITES);
  countSwitches();
}

// Requested before any await: the browser shows its prompt only during the click on an extension page.
$('loopAllow').onchange = async () => {
  try {
    if ($<HTMLInputElement>('loopAllow').checked) {
      status((await browser.permissions.request(ALL_SITES)) ? `Allowed. Reload any application already open${PAID ? '; start the job loop from the toolbar button on a job board' : ''}.` : 'Not allowed.');
    } else {
      status((await browser.permissions.remove(ALL_SITES)) ? 'No longer allowed on all sites. The banner shows only on supported sites.' : 'Could not remove it.');
    }
  } catch (e) {
    status(errorMessage(e));
  }
  await renderAllowed(); // a refused prompt sets the switch back
};

// Saved on its own, so it works while the vault is locked and never touches the locked password.
$('loopSubmit').onchange = async () => {
  const submit = $<HTMLInputElement>('loopSubmit').checked;
  try {
    await saveLoopSubmit(submit);
    status(submit ? 'The job loop will submit applications for you.' : 'The job loop fills and leaves submitting to you.');
  } catch (e) {
    $<HTMLInputElement>('loopSubmit').checked = !submit;
    status(`Could not save: ${errorMessage(e)}`);
  }
};

$('saveLoop').onclick = async () => {
  const s = { email: $<HTMLInputElement>('loopEmail').value.trim(), password: $<HTMLInputElement>('loopPassword').value, submit: $<HTMLInputElement>('loopSubmit').checked };
  try {
    await saveLoopSettings(s);
    status('Job loop sign-in saved.');
  } catch (e) {
    status(`Could not save: ${errorMessage(e)}`);
  }
};

$('backupExport').onclick = async () => {
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([await exportBackup($<HTMLInputElement>('backupPass').value)], { type: 'application/json' }));
    a.download = `worktoday-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    status('Backup saved to your downloads. Keep the passphrase: without it the file cannot be opened.');
  } catch (e) {
    status(`Could not export: ${errorMessage(e)}`);
  }
};
$('backupImport').onclick = async () => {
  const file = $<HTMLInputElement>('backupFile').files?.[0];
  if (!file) { status('Choose the backup file first.'); return; }
  if (!confirm('Replace everything stored in this browser with this backup?')) return;
  try {
    await importBackup(await file.text(), $<HTMLInputElement>('backupPass').value);
    location.reload(); // every box on this page still shows the old values
  } catch (e) {
    status(`Could not import: ${errorMessage(e)}`);
  }
};

$('wipe').onclick = async () => {
  if (!confirm('Delete your profile, resumes, API key, passwords, saved answers and applications log from this browser? This cannot be undone.')) return;
  try {
    await browser.storage.local.clear(); // the extension keeps nothing anywhere else but the unlocked key
    await browser.storage.session.clear();
    location.reload(); // every box on this page still shows the old values
  } catch (e) {
    status(`Could not delete: ${errorMessage(e)}`);
  }
};

// Pasting is enough; the value is in the box once the paste event has finished.
$('apiKey').onpaste = () => { setTimeout(() => $('saveKey').click()); };

$('parse').onclick = async () => {
  $<HTMLButtonElement>('parse').disabled = true;
  try {
    const added = await Promise.all([...($<HTMLInputElement>('resume').files ?? [])].map(fileToStored));
    // A file added again replaces its older copy. With none chosen, the stored ones are read again (after a removal).
    const all = [...(await getResumes()).filter((r) => !added.some((a) => a.name === r.name)), ...added];
    if (!all.length) return status('Choose a resume file first.');
    status('Parsing with Gemini…');
    const typedKey = $<HTMLInputElement>('apiKey').value.trim();
    const storedKey = await getApiKey();
    if (typedKey && typedKey !== storedKey) await saveApiKey(typedKey);
    const apiKey = typedKey || storedKey;
    const parsed = await parseResume(all, apiKey);
    await saveResumes(all);                      // only persist after a successful parse
    $<HTMLInputElement>('resume').value = '';
    await renderResumes();
    renderProfileForm($('form'), keepManualAnswers(parsed, readProfileForm($('form'))), await getCertProofs());
    if (!parsed.firstName && !parsed.email && parsed.work.length === 0) {
      status('Gemini found almost nothing in this file — is it a scanned image or not a resume? Review carefully.');
    } else {
      status('Parsed. Review below, then Save.');  // profile not saved until the user clicks Save
    }
  } catch (e) {
    status(e instanceof ResumeParseError ? e.message : 'Unexpected error while parsing.');
  } finally {
    $<HTMLButtonElement>('parse').disabled = false;
  }
};

$('save').onclick = async () => { const r = await saveProfileForm($('form')); status(r.text, `alert ${r.ok ? 'ok' : 'bad'}`); };

$<HTMLButtonElement>('save').disabled = true;
$<HTMLButtonElement>('parse').disabled = true;
init()
  .then(() => {
    $<HTMLButtonElement>('save').disabled = false;
    $<HTMLButtonElement>('parse').disabled = false;
  })
  .catch((e) => {
    status(`Could not load saved data: ${errorMessage(e)}`);
  });
