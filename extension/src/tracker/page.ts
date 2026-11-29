import { addApplication, addApplications, getApplications, removeApplication, saveApplications, today, updateApplication, type Application } from '@/src/tracker/store';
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
let editHook: (() => void) | undefined;

async function render() {
  const all = (await getApplications()).sort((a, b) => b.date.localeCompare(a.date));
  // Every word typed must start a word of the row: "cme rejected" finds CME Group's rejections, not Acme's.
  const terms = input('search').value.toLowerCase().split(/\s+/).filter(Boolean);
  const apps = all.filter((a) => {
    const words = FIELDS.map((f) => a[f] ?? '').join(' ').toLowerCase().split(/[^\p{L}\p{N}]+/u);
    return terms.every((t) => words.some((w) => w.startsWith(t)));
  });
  $('empty').hidden = all.length > 0;
  const r = rates(all);
  const due = new Set(followUpDue(all, new Date()));
  $('count').textContent = terms.length ? `${apps.length} of ${all.length} match.`
    : all.length ? `${all.length} applications. Heard back from ${r.response}%, interviewed at ${r.interview}%, offers from ${r.offer}%.${due.size ? ` ${due.size} to follow up on.` : ''}` : '';
  $('rows').replaceChildren(...apps.map((a) => {
    const tr = document.createElement('tr');
    for (const f of FIELDS) tr.insertCell().textContent = a[f] ?? ''; // rows saved before Status have none
    tr.insertCell().textContent = due.has(a) ? `${followUpOn(a)} (due)` : followUpOn(a);
    if (a.url) tr.cells[0]!.replaceChildren(Object.assign(document.createElement('a'), { href: a.url, textContent: a.title, target: '_blank', rel: 'noopener' }));
    const name = `${a.title} at ${a.company}`;
    tr.insertCell().append(button('Edit', `Edit ${name}`, () => edit(a)),
      ' ',
      button('Delete', `Delete ${name}`, async () => {
        if (!confirm(`Delete ${name}?`)) return;
        await removeApplication(a.id);
        if (editing === a.id) reset();
        await render();
      }),
    );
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
  await (editing ? updateApplication({ ...a, id: editing }) : addApplication(a));
  status(editing ? 'Saved.' : 'Added.');
  reset();
  await render();
};
$('cancel').onclick = () => reset();
input('search').oninput = () => { void render(); };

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
