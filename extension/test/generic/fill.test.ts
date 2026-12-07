import { describe, it, expect, vi, beforeEach } from 'vitest';
import { browser } from 'wxt/browser';
import { extractGeneric } from '../../src/generic/extract';
import { fillGeneric, fillFileGeneric, optionsGeneric, withDial } from '../../src/generic/fill';

const setup = (html: string) => { document.body.innerHTML = `<form id="f">${html}</form>`; return extractGeneric(document.getElementById('f')!)[0]!; };

beforeEach(() => { document.body.innerHTML = ''; });

describe('fillGeneric', () => {
  it('select: nested categories (<optgroup>) are matched with the group name, and listed with it for Gemini', async () => {
    const f = setup(`<label for="s">How did you hear about us?</label><select id="s"><option value="">Select</option>
      <optgroup label="Job Board"><option value="1">Indeed</option><option value="2">Other</option></optgroup>
      <optgroup label="Company Website"><option value="3">Careers page</option><option value="4">Other</option></optgroup></select>`);
    expect(await optionsGeneric(f)).toEqual(['Job Board Indeed', 'Job Board Other', 'Company Website Careers page', 'Company Website Other']);
    const sel = document.querySelector('select')!;
    expect(await fillGeneric(f, 'Indeed')).toBe('filled');
    expect(sel.value).toBe('1');
    sel.value = '';
    expect(await fillGeneric(f, 'Company Website Careers page')).toBe('filled');
    expect(sel.value).toBe('3');
    sel.value = '';
    expect(await fillGeneric(f, 'Company career site')).toBe('filled'); // the profile's default answer
    expect(sel.value).toBe('3');
  });
  it('phone: a US profile replaces a site\'s "+44" default with "+1" (live Teamtailor)', async () => {
    await browser.storage.local.set({ profile: { country: 'United States' } });
    const f = setup(`<div><label for="p">Phone</label><input id="p" type="tel" value="+44"></div>`);
    await fillGeneric(f, '(917) 530-0223');
    expect(document.querySelector('input')!.value).toBe('+1 (917) 530-0223');
    await browser.storage.local.clear();
  });
  it('phone: a box holding only the site\'s dial code takes the number (live Recruitee "+1", Teamtailor "+44")', async () => {
    for (const [start, want] of [['+1', '+1 (917) 530-0223'], ['+44', '+44 (917) 530-0223'], ['+1 917', '+1 917']]) {
      const f = setup(`<div><label for="p">Phone</label><input id="p" type="tel" value="${start}"></div>`);
      await fillGeneric(f, '(917) 530-0223');
      expect(document.querySelector('input')!.value).toBe(want);
    }
    expect(withDial('+33', '06 12 34 56 78')).toBe('+33 06 12 34 56 78');
    expect(withDial('+44', '+44 20 7946 0958')).toBe('+44 20 7946 0958');
    expect(withDial('+91', '98765 43210')).toBe('+91 98765 43210'); // a ten-digit Indian mobile keeps the site's code
    expect(withDial('', '(917) 530-0223')).toBe('+1 (917) 530-0223');
    expect(withDial('+44', '(917) 530-0223', 'United States')).toBe('+1 (917) 530-0223'); // live Teamtailor, a US applicant
    expect(withDial('+91', '98765 43210', 'India')).toBe('+91 98765 43210');
  });
  it('a freely typed start date fits a dd/mm box and replaces a date box\'s default of today (live BambooHR, Tesla)', async () => {
    let f = setup('<div><label for="d">Date Available</label><input id="d" placeholder="dd/mm/yyyy"></div>');
    await fillGeneric(f, '05/31/2027');
    expect(document.querySelector('input')!.value).toBe('31/05/2027');
    const now = new Date();
    const t = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    f = setup(`<div><label for="d">When are you available to start?</label><input id="d" type="date" value="${t}"></div>`);
    expect(await fillGeneric(f, '05/31/2027')).toBe('filled');
    expect(document.querySelector('input')!.value).toBe('2027-05-31');
    for (const label of ['Date signed', "Today's Date", 'Date']) { // a signature's date: today is the answer
      f = setup(`<div><label for="d">${label}</label><input id="d" type="date" value="${t}"></div>`);
      expect(await fillGeneric(f, '05/31/2027')).toBe('skipped_nonempty');
      expect(document.querySelector('input')!.value).toBe(t);
    }
  });
  it('phone: a box written type="phone" is a text box (live Manatal)', async () => {
    const f = setup('<div><label for="p">What is your phone number?</label><input id="p" type="phone"></div>');
    expect(await fillGeneric(f, '(917) 530-0223')).toBe('filled');
    expect(document.querySelector('input')!.value).toBe('(917) 530-0223');
  });
  it('text: sets, fires input, never overwrites', async () => {
    let f = setup('<div><label for="a">First</label><input id="a"></div>');
    const onInput = vi.fn(); f.container.querySelector('input')!.addEventListener('input', onInput);
    expect(await fillGeneric(f, 'Ada')).toBe('filled');
    expect(f.container.querySelector('input')!.value).toBe('Ada');
    expect(onInput).toHaveBeenCalled();
    f = setup('<div><label for="a">First</label><input id="a" value="Typed"></div>');
    expect(await fillGeneric(f, 'Ada')).toBe('skipped_nonempty');
  });
  it('text: container is the input itself', async () => {
    const f = setup('<input placeholder="Email"><input placeholder="Phone">');
    expect(f.container.tagName).toBe('INPUT');
    expect(await fillGeneric(f, 'a@b.co')).toBe('filled');
    const [a, b] = document.querySelectorAll('input');
    expect(a!.value).toBe('a@b.co');
    expect(b!.value).toBe('');
  });
  it('text: year label and date placeholder', async () => {
    let f = setup('<div><label for="y">Start date year</label><input id="y"></div>');
    await fillGeneric(f, '2019-09');
    expect(f.container.querySelector('input')!.value).toBe('2019');
    f = setup('<div><label for="s">Start Date</label><input id="s" placeholder="MM/YYYY"></div>');
    await fillGeneric(f, '2019-09');
    expect(f.container.querySelector('input')!.value).toBe('09/2019');
  });
  it('text: month/year label follows the placeholder', async () => {
    const f = setup('<div><label for="m">From (Month/Year)</label><input id="m" placeholder="MM/YYYY"></div>');
    expect(await fillGeneric(f, '2019-09')).toBe('filled');
    expect(f.container.querySelector('input')!.value).toBe('09/2019');
  });
  it('radio: never clicks an option button that would submit the form', async () => {
    const f = setup('<div role="radiogroup" aria-label="Relocate?"><button role="radio" aria-checked="false">Yes</button><button role="radio" aria-checked="false">No</button></div>');
    const submit = vi.fn((e: Event) => e.preventDefault());
    document.getElementById('f')!.addEventListener('submit', submit);
    expect(await fillGeneric(f, 'Yes')).toBe('error');
    expect(submit).not.toHaveBeenCalled();
  });
  it('textarea joins lists; booleans become Yes/No', async () => {
    let f = setup('<div><label for="t">Skills</label><textarea id="t"></textarea></div>');
    await fillGeneric(f, ['TS', 'Go']);
    expect(f.container.querySelector('textarea')!.value).toBe('TS, Go');
    f = setup('<div><label for="r">Relocate</label><input id="r"></div>');
    await fillGeneric(f, true);
    expect(f.container.querySelector('input')!.value).toBe('Yes');
  });
  it('native select: matches option, skips when chosen, no guess', async () => {
    const html = (sel = '') => `<div><label for="s">State</label><select id="s"><option value="">— Make a Selection —</option><option value="CA" ${sel}>California</option><option value="NY">New York</option></select></div>`;
    let f = setup(html());
    const onChange = vi.fn(); f.container.querySelector('select')!.addEventListener('change', onChange);
    expect(await fillGeneric(f, 'NY')).toBe('filled');
    expect(f.container.querySelector('select')!.value).toBe('NY');
    expect(onChange).toHaveBeenCalled();
    f = setup(html('selected'));
    expect(await fillGeneric(f, 'NY')).toBe('skipped_nonempty');
    f = setup(html());
    expect(await fillGeneric(f, 'Texas')).toBe('no_match');
  });
  it('select: month label picks the month name', async () => {
    const f = setup('<div><label for="m">Start date month</label><select id="m"><option value=""></option><option value="1">January</option><option value="9">September</option></select></div>');
    await fillGeneric(f, '2019-09');
    expect(f.container.querySelector('select')!.value).toBe('9');
  });
  it('native radios', async () => {
    const f = setup('<fieldset><legend>Authorized?</legend><input type="radio" name="a" id="y"><label for="y">Yes</label><input type="radio" name="a" id="n"><label for="n">No</label></fieldset>');
    expect(await fillGeneric(f, false)).toBe('filled');
    expect((document.getElementById('n') as HTMLInputElement).checked).toBe(true);
    expect(await fillGeneric(f, true)).toBe('skipped_nonempty');
  });
  it('ARIA radios', async () => {
    const f = setup('<div role="radiogroup" aria-label="Relocate?"><div role="radio" aria-checked="false">Yes</div><div role="radio" aria-checked="false">No</div></div>');
    const [yes] = f.container.querySelectorAll<HTMLElement>('[role="radio"]');
    yes!.addEventListener('click', () => yes!.setAttribute('aria-checked', 'true'));
    expect(await fillGeneric(f, 'yes')).toBe('filled');
    expect(yes!.getAttribute('aria-checked')).toBe('true');
    expect(await fillGeneric(f, 'no')).toBe('skipped_nonempty');
  });
  it('checkbox group: ticks each matching value, reports misses, keeps prior choices', async () => {
    const html = (chk = '') => `<fieldset><legend>Countries</legend><input type="checkbox" name="c" id="c1" ${chk}><label for="c1">Canada</label><input type="checkbox" name="c" id="c2"><label for="c2">Mexico</label></fieldset>`;
    let f = setup(html());
    const missed: string[] = [];
    expect(await fillGeneric(f, ['Mexico', 'Peru'], 3000, missed)).toBe('filled');
    expect((document.getElementById('c2') as HTMLInputElement).checked).toBe(true);
    expect((document.getElementById('c1') as HTMLInputElement).checked).toBe(false);
    expect(missed).toEqual(['Peru']);
    f = setup(html('checked'));
    expect(await fillGeneric(f, ['Mexico'])).toBe('skipped_nonempty');
  });
  it('single checkbox ticks on yes only', async () => {
    let f = setup('<div><input type="checkbox" id="c"><label for="c">I currently work here</label></div>');
    expect(await fillGeneric(f, true)).toBe('filled');
    expect((document.getElementById('c') as HTMLInputElement).checked).toBe(true);
    f = setup('<div><input type="checkbox" id="c"><label for="c">I currently work here</label></div>');
    await fillGeneric(f, false);
    expect((document.getElementById('c') as HTMLInputElement).checked).toBe(false);
  });
  it('single checkbox already ticked is left alone', async () => {
    const f = setup('<div><input type="checkbox" id="c" checked><label for="c">I currently work here</label></div>');
    expect(await fillGeneric(f, false)).toBe('skipped_nonempty');
    expect((document.getElementById('c') as HTMLInputElement).checked).toBe(true);
  });
  it('date input with a value is left alone', async () => {
    const f = setup('<div><label for="d">Start</label><input id="d" type="date" value="2020-01-15"></div>');
    expect(await fillGeneric(f, '2019-09')).toBe('skipped_nonempty');
    expect(f.container.querySelector('input')!.value).toBe('2020-01-15');
  });
  it('date input takes the first of the month', async () => {
    const f = setup('<div><label for="d">Start</label><input id="d" type="date"></div>');
    expect(await fillGeneric(f, '2019-09')).toBe('filled');
    expect(f.container.querySelector('input')!.value).toBe('2019-09-01');
  });
});

describe('fillFileGeneric', () => {
  it('sets the file once', async () => {
    const f = setup('<div><label for="cv">Resume</label><input id="cv" type="file"></div>');
    const set = vi.fn((input: HTMLInputElement) => { Object.defineProperty(input, 'files', { value: [{}], configurable: true }); });
    expect(await fillFileGeneric(f, new File(['x'], 'cv.pdf'), set)).toBe('filled');
    expect(set).toHaveBeenCalledOnce();
    expect(await fillFileGeneric(f, new File(['x'], 'cv.pdf'), set)).toBe('skipped_nonempty');
  });
});

describe('jQuery UI selectmenu', () => {
  it('reads the <select> it hides and fills it, the button showing the answer (live BrassRing)', async () => {
    document.body.innerHTML = `<form><div class="fieldcontain"><span class="requiredFieldIndicator">*</span>
      <label id="q-label">Are you legally authorized to work in the United States?</label>
      <select id="q" class="required ui-select" style="display: none;"><option value="">Choose...</option><option value="1">Yes</option><option value="2">No</option></select>
      <span id="q-button" role="button" class="ui-selectmenu-button ui-select"><span class="ui-selectmenu-icon"></span><span class="ui-selectmenu-text">Choose...</span></span>
      </div><div><label for="h">Helper</label><input id="h" style="display: none;"></div></form>`;
    const fields = extractGeneric(document.body);
    expect(fields.map((f) => f.label)).toEqual(['Are you legally authorized to work in the United States?']); // an inline-hidden input still does not count
    const change = vi.fn();
    document.getElementById('q')!.addEventListener('change', change);
    expect(await fillGeneric(fields[0]!, true)).toBe('filled');
    expect((document.getElementById('q') as HTMLSelectElement).value).toBe('1');
    expect(change).toHaveBeenCalled();
    expect(document.querySelector('.ui-selectmenu-text')!.textContent).toBe('Yes');
  });
});
