import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fakeBrowser } from 'wxt/testing/fake-browser';

const html = readFileSync('entrypoints/tracker/index.html', 'utf8');
const titles = () => [...document.querySelectorAll('#rows tr')].map((tr) => (tr as HTMLTableRowElement).cells[1]!.textContent);

beforeEach(async () => {
  fakeBrowser.reset();
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  await fakeBrowser.storage.local.set({ tracker: [
    { id: '1', title: 'SOC Analyst Intern', company: 'CME Group', date: '2026-07-01', salary: '', location: 'Chicago, IL', status: 'Rejected' },
    { id: '2', title: 'Cyber Defense Intern', company: 'CME Group', date: '2026-08-01', salary: '', location: 'Chicago, IL', status: 'Applied' },
    { id: '3', title: 'Data Analyst', company: 'Acme', date: '2026-09-01', salary: '', location: 'Boston, MA', status: 'Rejected' },
  ] });
  vi.resetModules();
  await import('../../entrypoints/tracker/main');
  await vi.waitFor(() => expect(titles()).toHaveLength(3));
});

describe('Applications log page', () => {
  it('search keeps the rows holding every word typed, in any field', async () => {
    const search = document.querySelector<HTMLInputElement>('#search')!;
    search.value = 'cme rejected';
    search.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(titles()).toEqual(['SOC Analyst Intern']));
    expect(document.querySelector('#count')!.textContent).toBe('1 of 3 match.');
    search.value = '';
    search.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(titles()).toEqual(['Data Analyst', 'Cyber Defense Intern', 'SOC Analyst Intern']));
  });
  it('shows only one status or hides one, and keeps the choice for the next visit', async () => {
    const pick = (id: string, value: string) => {
      const sel = document.querySelector<HTMLSelectElement>(`#${id}`)!;
      sel.value = value;
      sel.dispatchEvent(new Event('change'));
    };
    pick('onlyStatus', 'Rejected');
    await vi.waitFor(() => expect(titles()).toEqual(['Data Analyst', 'SOC Analyst Intern']));
    expect(document.querySelector('#count')!.textContent).toBe('2 of 3 match.');
    pick('onlyStatus', '');
    pick('hideStatus', 'Rejected');
    await vi.waitFor(() => expect(titles()).toEqual(['Cyber Defense Intern']));
    vi.resetModules();
    await import('../../entrypoints/tracker/main');
    await vi.waitFor(() => expect(document.querySelector<HTMLSelectElement>('#hideStatus')!.value).toBe('Rejected'));
    expect(titles()).toEqual(['Cyber Defense Intern']);
  });
  it('deletes the ticked rows on screen, never one a search hides', async () => {
    vi.stubGlobal('confirm', () => true);
    const del = document.querySelector<HTMLButtonElement>('#deleteSelected')!;
    expect(del.disabled).toBe(true);
    const all = document.querySelector<HTMLInputElement>('#selectAll')!;
    all.click(); // ticks all three
    const search = document.querySelector<HTMLInputElement>('#search')!;
    search.value = 'cme';
    search.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(del.textContent).toBe('Delete selected (2)'));
    document.querySelector<HTMLInputElement>('#rows input[type="checkbox"]')!.click(); // untick Cyber Defense Intern
    expect(del.textContent).toBe('Delete selected (1)');
    expect(all.indeterminate).toBe(true);
    del.click();
    search.value = '';
    search.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(titles()).toEqual(['Data Analyst', 'Cyber Defense Intern']));
    expect(del.disabled).toBe(true);
    vi.unstubAllGlobals();
  });
  it("opens the row the dashboard's Edit names in the form", async () => {
    vi.stubGlobal('location', { search: '?edit=3' });
    vi.resetModules();
    await import('../../entrypoints/tracker/main');
    await vi.waitFor(() => expect(document.querySelector<HTMLInputElement>('#title')!.value).toBe('Data Analyst'));
    expect(document.querySelector('#submit')!.textContent).toBe('Save changes');
    vi.unstubAllGlobals();
  });
  it("Save writes only the fields changed in the form: a change made to the row meanwhile stays", async () => {
    const edit = [...document.querySelectorAll<HTMLButtonElement>('#rows button')].find((b) => b.getAttribute('aria-label') === 'Edit Cyber Defense Intern at CME Group')!;
    edit.click();
    const rows = (await fakeBrowser.storage.local.get('tracker')).tracker as Array<{ id: string; status: string }>;
    await fakeBrowser.storage.local.set({ tracker: rows.map((a) => (a.id === '2' ? { ...a, status: 'Interview Scheduled' } : a)) }); // Gmail, from another tab
    document.querySelector<HTMLInputElement>('#salary')!.value = '$40/hr';
    document.querySelector<HTMLFormElement>('#add')!.requestSubmit();
    await vi.waitFor(() => expect(document.querySelector('#msg')!.textContent).toBe('Saved.'));
    const row = ((await fakeBrowser.storage.local.get('tracker')).tracker as Array<Record<string, string>>).find((a) => a.id === '2');
    expect(row).toMatchObject({ salary: '$40/hr', status: 'Interview Scheduled' });
    expect(row!.followUp).toBeUndefined(); // untouched, so still a week after the date
  });
});
