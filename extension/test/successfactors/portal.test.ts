import { describe, it, expect, beforeEach } from 'vitest';
import { successfactors } from '../../src/successfactors/adapter';
import { uploadResume } from '../../src/successfactors/portal';
import { emptyCert, emptyProfile, emptyWork } from '../../src/profile/profile';

// Shapes copied from the live /portalcareer candidate profile (Freeman, career8, 2026-12-10).
const at = (url: string) => (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL(url);

const row = (label: string, control: string, required = false) =>
  `<tr><td class="sfTH"><label>${required ? '<span class="required">*</span>' : ''}${label}</label></td><td class="sfTD">${control}</td></tr>`;
const datePicker = '<div class="datePicker"><ui5-date-picker-xweb-calendar-widget title="d"></ui5-date-picker-xweb-calendar-widget></div>';
const text = (aria: string, name = '') => `<input type="text" aria-label="${aria}" name="${name}">`;
const picklist = (aria: string) => `<input type="text" role="combobox" aria-label="${aria}" aria-controls="x"><button type="button" aria-label="${aria}"></button>`;

function page() {
  document.body.innerHTML = `
    <h2>My Candidate Profile</h2>
    <table>${row('Mobile Text Number', text('Mobile Text Number', 'homePhone'))}${row('Other Location', text('Other Location', 'otherLocation'))}</table>
    <div id="resume_empty_52:"><span>Your Cover Letter is not on file.</span><div><a role="button" id="52:_uploadButton">Click here to attach your Cover Letter</a></div></div>
    <div id="resume_empty_47:"><span>Your Resume is not on file.</span><div><a role="button" id="47:_uploadButton">Click here to attach your Resume</a></div></div>
    <div role="region" aria-label="Previous Employment (Prior to Freeman)"><h3>Previous Employment (Prior to Freeman)</h3>
      <table>${row('Title', text('Title', 'VFLD3'))}${row('Start Date', datePicker)}${row('End Date', datePicker)}</table>
      <a role="button" class="add">+ Add Another</a></div>
    <div role="region" aria-label="Certifications/Licenses"><h3>Certifications/Licenses</h3><div class="rows"></div>
      <a role="button" class="add">Add Certifications/Licenses</a></div>
    <div role="region" aria-label="Willing to Relocate?"><h3>Willing to Relocate?</h3><div class="rows"></div>
      <a role="button" class="add">Add Willing to Relocate?</a></div>`;
  // The picker's box sits two shadow roots down.
  for (const host of document.querySelectorAll('ui5-date-picker-xweb-calendar-widget')) {
    const inner = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('ui5-datetime-input-xweb-calendar-widget'));
    inner.attachShadow({ mode: 'open' }).innerHTML = '<input type="text" placeholder="MM/DD/YYYY">';
  }
  const addRow = (region: string, html: string) => {
    const r = document.querySelector(`[role="region"][aria-label="${region}"]`)!;
    r.querySelector('.add')!.addEventListener('click', () => r.querySelector('.rows')!.insertAdjacentHTML('beforeend', `<table>${html}</table>`));
  };
  addRow('Certifications/Licenses', row('Certification/License', text('Certification/License')) + row('Institution', text('Institution')));
  addRow('Willing to Relocate?', row('Willing to Relocate?', picklist('Willing to Relocate?')) + row('City', text('City')));
}

beforeEach(() => { at('https://career8.successfactors.com/portalcareer?_s.crb=abc'); page(); });

const byLabel = (label: string) => successfactors.extract(document).find((f) => f.label === label);

describe('successfactors /portalcareer profile', () => {
  it('reads the date pickers, the resume link and the text number as the phone; not Other Location', () => {
    const start = byLabel('Start Date')!;
    expect(start).toMatchObject({ kind: 'date', groupIndex: 0, section: 'Previous Employment (Prior to Freeman)', profileKey: 'work.startDate' });
    expect(byLabel('End Date')).toMatchObject({ kind: 'date', profileKey: 'work.endDate' });
    expect(byLabel('Resume')).toMatchObject({ kind: 'file', profileKey: 'resumeFile' });
    expect(byLabel('Mobile Text Number')?.profileKey).toBe('phone');
    expect(byLabel('Other Location')).toBeUndefined();
    const ids = successfactors.extract(document).map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('types a date into the picker as MM/DD/YYYY, and leaves one already set', async () => {
    const f = byLabel('Start Date')!;
    expect(await successfactors.fill(f, '2022-03')).toBe('filled');
    const box = () => f.container.shadowRoot!.querySelector('ui5-datetime-input-xweb-calendar-widget')!.shadowRoot!.querySelector('input')!;
    expect(box().value).toBe('03/01/2022');
    expect(await successfactors.fill(f, '2023-05-04')).toBe('skipped_nonempty');
    expect(await successfactors.fill(byLabel('End Date')!, 'Present')).toBe('no_match');
  });

  it('adds a row per certification and one for relocation; asks only the relocation question, not where', async () => {
    const p = { ...emptyProfile(), willingToRelocate: 'No', work: [emptyWork()],
      certifications: [{ ...emptyCert(), name: 'CompTIA Security+' }, { ...emptyCert(), name: 'CCNA' }, emptyCert()] };
    await successfactors.ensureGroups(document, p);
    const labels = successfactors.extract(document).map((f) => f.label);
    expect(labels.filter((l) => l === 'Certification/License')).toHaveLength(2);
    expect(labels.filter((l) => l === 'Willing to Relocate?')).toHaveLength(1);
    expect(labels).not.toContain('City');
    expect(labels).not.toContain('Institution'); // a certification's issuer: the profile has none
    expect(labels.filter((l) => l === 'Title')).toHaveLength(1); // one job, one row already there
  });

  it('adds nothing for an empty profile', async () => {
    await successfactors.ensureGroups(document, emptyProfile());
    expect(byLabel('Certification/License')).toBeUndefined();
    expect(byLabel('Willing to Relocate?')).toBeUndefined();
  });

  it('opens the upload dialog, gives it the resume and presses Upload', async () => {
    const slot = document.getElementById('resume_empty_47:')!;
    expect(byLabel('Resume')!.container).toBe(slot); // not the cover letter's slot above it
    let uploaded = '';
    slot.querySelector('a')!.addEventListener('click', () => {
      document.body.insertAdjacentHTML('beforeend', `<div role="dialog"><form class="fileUploaderForm"><input type="file" name="fileData1"></form>
        <button type="button">Upload</button><button type="button">Cancel</button></div>`);
      const dialog = document.querySelector('[role="dialog"]')!;
      dialog.querySelectorAll('button')[0]!.addEventListener('click', () => { uploaded = 'yes'; slot.remove(); dialog.remove(); });
    });
    const f = byLabel('Resume')!;
    let given = '';
    const result = await uploadResume(f, new File(['x'], 'cv.pdf'), 2000, (_i, file) => { given = file.name; });
    expect([result, given, uploaded]).toEqual(['filled', 'cv.pdf', 'yes']);
  });
});
