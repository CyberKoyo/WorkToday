import { browser } from 'wxt/browser';
import { addApplication, addApplications, getApplications, saveApplications, today, updateApplication, type Application } from '@/src/tracker/store';
import { readImport } from '@/src/tracker/importFile';
import { daysAgo, FOLLOW_UP_DAYS, followUpDue, followUpOn, rates, STATUSES } from '@/src/popup/stats';

const FIELDS = ['title', 'company', 'date', 'salary', 'location', 'status'] as const;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => $<HTMLInputElement>(id);
const status = (msg: string) => { $('msg').textContent = msg; };
const button = (label: string, aria: string, onclick: () => void) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.setAttribute('aria-label', aria);
  b.onclick = onclick;
  return b;
};

let editing: string | null = null; // id of the row loaded into the form
let opened: Record<string, string> = {}; // the form's values as that row loaded them: Save writes only those changed since
let editHook: (() => void) | undefined;
// The log's status filters, kept between visits: show only one status, and/or hide one ('' for off).
const FILTER = 'logFilter';
type Filter = { only?: string; hide?: string };
let selected = new Set<string>(); // ids ticked for Delete selected; only rows on screen, so a search never deletes hidden ones

function syncSelection(shown: Application[]) {
  const del = $<HTMLButtonElement>('deleteSelected');
  del.disabled = !selected.size;
  del.textContent = selected.size ? `Delete selected (${selected.size})` : 'Delete selected';
  const all = input('selectAll');
  all.checked = shown.length > 0 && selected.size === shown.length;
  all.indeterminate = selected.size > 0 && selected.size < shown.length;
}

async function render() {
  const all = (await getApplications()).sort((a, b) => b.date.localeCompare(a.date));
  // Every word typed must start a word of the row: "cme rejected" finds CME Group's rejections, not Acme's.
  const terms = input('search').value.toLowerCase().split(/\s+/).filter(Boolean);
  const kinds = [...new Set([...STATUSES, ...all.map((a) => a.status).filter(Boolean)])];
  const f: Filter = (await browser.storage.local.get(FILTER))[FILTER] ?? {};
  const only = kinds.includes(f.only ?? '') ? f.only : '', hide = kinds.includes(f.hide ?? '') ? f.hide : '';
  for (const [id, off, v] of [['onlyStatus', 'All statuses', only], ['hideStatus', 'Hide none', hide]] as const) {
    $(id).replaceChildren(...[[off, ''], ...kinds.map((k) => [k, k])].map(([t, value]) => Object.assign(document.createElement('option'), { textContent: t, value })));
    $<HTMLSelectElement>(id).value = v ?? '';
  }
  const apps = all.filter((a) => {
    if ((only && a.status !== only) || (hide && a.status === hide)) return false;
    const words = FIELDS.map((f) => a[f] ?? '').join(' ').toLowerCase().split(/[^\p{L}\p{N}]+/u);
    return terms.every((t) => words.some((w) => w.startsWith(t)));
  });
  $('empty').hidden = all.length > 0;
  const r = rates(all);
  const due = new Set(followUpDue(all, new Date()));
  $('count').textContent = terms.length || only || hide ? `${apps.length} of ${all.length} match.`
    : all.length ? `${all.length} applications. Heard back from ${r.response}%, interviewed at ${r.interview}%, offers from ${r.offer}%.${due.size ? ` ${due.size} to follow up on.` : ''}` : '';
  selected = new Set(apps.filter((a) => selected.has(a.id)).map((a) => a.id));
  input('selectAll').onchange = () => {
    selected = new Set(input('selectAll').checked ? apps.map((a) => a.id) : []);
    for (const box of document.querySelectorAll<HTMLInputElement>('#rows input[type="checkbox"]')) box.checked = input('selectAll').checked;
    syncSelection(apps);
  };
  syncSelection(apps);
  $('rows').replaceChildren(...apps.map((a) => {
    const tr = document.createElement('tr');
    const name = `${a.title} at ${a.company}`;
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: selected.has(a.id), ariaLabel: `Select ${name}` });
    box.onchange = () => { if (box.checked) selected.add(a.id); else selected.delete(a.id); syncSelection(apps); };
    tr.insertCell().append(box);
    for (const f of FIELDS) tr.insertCell().textContent = a[f] ?? ''; // rows saved before Status have none
    tr.insertCell().textContent = due.has(a) ? `${followUpOn(a)} (due)` : followUpOn(a);
    if (a.url) tr.cells[1]!.replaceChildren(Object.assign(document.createElement('a'), { href: a.url, textContent: a.title, target: '_blank', rel: 'noopener' }));
    tr.insertCell().append(button('Edit', `Edit ${name}`, () => edit(a)));
    return tr;
  }));
}

// The pipeline's statuses, plus one typed or imported before (kept as it is).
function statusChoices(current: string) {
  $('status').replaceChildren(...[...(current && !STATUSES.includes(current) ? [current] : []), ...STATUSES]
    .map((t) => Object.assign(document.createElement('option'), { textContent: t })));
}

function edit(a: Application) {
  statusChoices(a.status);
  for (const f of FIELDS) input(f).value = a[f] ?? '';
  input('followUp').value = followUpOn(a);
  opened = Object.fromEntries([...FIELDS, 'followUp'].map((f) => [f, input(f).value]));
  setEditing(a.id);
  editHook?.();
  input('title').focus();
}

function setEditing(id: string | null) {
  editing = id;
  $('submit').textContent = id ? 'Save changes' : 'Add';
  $('cancel').hidden = !id;
}

function reset(prefill?: URLSearchParams) {
  statusChoices(prefill?.get('status') ?? '');
  for (const f of FIELDS) input(f).value = prefill?.get(f) ?? '';
  input('date').value ||= today();
  input('status').value ||= 'Applied';
  input('followUp').value = daysAgo(new Date(), -FOLLOW_UP_DAYS);
  setEditing(null);
}

$<HTMLFormElement>('add').onsubmit = async (e) => {
  e.preventDefault();
  const v = (f: (typeof FIELDS)[number]) => input(f).value.trim();
  const a = { title: v('title'), company: v('company'), date: v('date'), salary: v('salary'), location: v('location'), status: v('status'),
    followUp: input('followUp').value };
  // A change made to the row while the form was open (Gmail's status check, the popup's follow-up) stays.
  await (editing ? updateApplication({ ...Object.fromEntries(Object.entries(a).filter(([f]) => input(f).value !== opened[f])), id: editing })
    : addApplication(a));
  status(editing ? 'Saved.' : 'Added.');
  reset();
  await render();
};
$('cancel').onclick = () => reset();
$('deleteSelected').onclick = async () => {
  const n = selected.size;
  if (!n || !confirm(`Delete ${n} application${n > 1 ? 's' : ''}?`)) return;
  const gone = selected;
  await saveApplications((await getApplications()).filter((a) => !gone.has(a.id)));
  if (editing && gone.has(editing)) reset();
  selected = new Set();
  status(`Deleted ${n}.`);
  await render();
};
input('search').oninput = () => { void render(); };
for (const id of ['onlyStatus', 'hideStatus']) $(id).onchange = async () => {
  const v = (s: string) => $<HTMLSelectElement>(s).value;
  await browser.storage.local.set({ [FILTER]: { only: v('onlyStatus'), hide: v('hideStatus') } satisfies Filter });
  await render();
};

input('import').onchange = async () => {
  const file = input('import').files?.[0];
  if (!file) return;
  try {
    // Importing the same sheet twice adds nothing the second time.
    const key = (a: { title: string; company: string; date: string }) => `${a.title}|${a.company}|${a.date}`;
    const rows = await readImport(file);
    // Re-importing brings the sheet's status onto rows already here, so the sheet stays the source of truth.
    const sheet = new Map(rows.map((a) => [key(a), a.status]));
    const apps = await getApplications();
    let updated = 0;
    await saveApplications(apps.map((a) => {
      const s = sheet.get(key(a));
      if (!s || s === a.status) return a;
      updated++;
      return { ...a, status: s };
    }));
    const have = new Set(apps.map(key));
    const fresh = rows.filter((a) => !have.has(key(a)));
    await addApplications(fresh);
    status(`Imported ${fresh.length} of ${rows.length} rows${updated ? `, updated the status of ${updated}` : ''}${fresh.length < rows.length ? ' (the rest were already here)' : ''}.`);
    await render();
  } catch (err) {
    status(`Could not import: ${err instanceof Error ? err.message : String(err)}`);
  }
  input('import').value = '';
};

/** The log's table and form, in the page that has their elements (the log page, the toolbar popup). `onEdit`: a row
 * was loaded into the form, for a page that keeps it folded away. */
export function mountTracker(params: URLSearchParams, onEdit?: () => void) {
  editHook = onEdit;
  reset(params);
  void render();
  const toEdit = params.get('edit');
  if (toEdit) void getApplications().then((all) => { const a = all.find((x) => x.id === toEdit); if (a) edit(a); });
  return render;
}
