// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { smartrecruiters as sr } from '../../src/smartrecruiters/adapter';
import { pickAdapter } from '../../src/ats/registry';
import { validateMapRequest } from '@wf/shared';
import { emptyProfile, emptyWork, emptyEdu, type Profile } from '../../src/profile/profile';

// Shadow roots do not survive a saved page, so the live structure (Wellmark, 2026-11-17) is rebuilt here.
function shadow(host: Element, html: string) { host.attachShadow({ mode: 'open' }).innerHTML = html; return host.shadowRoot!; }
function load() {
  document.body.innerHTML = `<oc-oneclick-form>
    <spl-typography-title>Personal information</spl-typography-title>
    <spl-input id="first-name-input" label="First name" required=""></spl-input>
    <spl-input id="linkedin-input" label="LinkedIn"></spl-input>
    <oc-phone-number><spl-phone-field></spl-phone-field></oc-phone-number>
    <oc-apply-with-resume><spl-dropzone></spl-dropzone></oc-apply-with-resume>
    <oc-resume-upload><spl-dropzone></spl-dropzone></oc-resume-upload>
    <spl-textarea id="hiring-manager-message-input" label="Let the company know about your interest working there"></spl-textarea>
  </oc-oneclick-form>`;
  for (const h of document.querySelectorAll('spl-input')) shadow(h, `<label for="${h.id}">${h.getAttribute('label')}</label><input id="${h.id}" type="text">`);
  const phone = shadow(document.querySelector('spl-phone-field')!, '<spl-select><input role="combobox" aria-label="Search by country/region or code"></spl-select><spl-input></spl-input>');
  shadow(phone.querySelector('spl-input')!, '<input type="tel" aria-label="Phone number" aria-required="true">');
  for (const h of document.querySelectorAll('spl-dropzone')) shadow(h, '<div><label>Choose a file</label><input type="file"></div>');
  shadow(document.querySelector('spl-textarea')!, '<textarea></textarea>');
}

describe('smartrecruiters adapter (oneclick apply page)', () => {
  it('is picked on jobs.smartrecruiters.com', () => {
    expect(pickAdapter(new URL('https://jobs.smartrecruiters.com/oneclick-ui/company/Acme/publication/1'))?.id).toBe('smartrecruiters');
  });
  it('reads the fields through their shadow roots', () => {
    load();
    expect(sr.isFormPage(document)).toBe(true);
    const fields = sr.extract(document);
    expect(fields.map((f) => [f.label, f.kind, f.required])).toEqual([
      ['First name', 'text', true], ['LinkedIn', 'text', false], ['Phone number', 'text', true], ['Resume', 'file', true],
      ['Let the company know about your interest working there', 'textarea', false],
    ]);
    expect(fields[3]!.profileKey).toBe('resumeFile');
    expect(fields[3]!.container.closest('oc-resume-upload')).not.toBeNull(); // not the Easy Apply box
  });
  it('fills the input inside the component', async () => {
    load();
    const fields = sr.extract(document);
    expect(await sr.fill(fields[0]!, 'Ada')).toBe('filled');
    expect(document.querySelector('#first-name-input')!.shadowRoot!.querySelector('input')!.value).toBe('Ada');
    expect(await sr.fill(fields[2]!, '6175550100')).toBe('filled');
    expect(await sr.fill(fields[0]!, 'Bob')).toBe('skipped_nonempty');
  });
  it('picks the city from the City box suggestions, never manual entry (live Bosch 2026-12-07)', async () => {
    document.body.innerHTML = `<oc-oneclick-form><oc-location-autocomplete>
      <spl-autocomplete label="City" required="" minquerylength="3"></spl-autocomplete></oc-location-autocomplete></oc-oneclick-form>`;
    const host = document.querySelector<HTMLElement>('spl-autocomplete')!;
    const root = shadow(host, '<spl-input></spl-input>');
    const input = shadow(root.querySelector('spl-input')!, '<input role="combobox">').querySelector('input')!;
    input.addEventListener('input', () => {
      root.querySelectorAll('spl-select-option').forEach((o) => o.remove());
      if (input.value.length < 3) return;
      for (const [value, text] of [['goToManualLocationMode', 'Cannot find your city? Click here to fill in manually'],
        ['US_NY_CITY_new_york_mills', 'New York Mills, NY, US'], ['US_NY_CITY_new_york_city', 'New York, NY, US']]) {
        const o = document.createElement('spl-select-option');
        o.setAttribute('value', value!); o.textContent = text!;
        shadow(o, '<spl-dropdown-item></spl-dropdown-item>').querySelector('spl-dropdown-item')!
          .addEventListener('spl-select', () => { input.value = text!; host.setAttribute('data-picked', value!); });
        root.append(o);
      }
    });
    const [city] = sr.extract(document);
    expect([city!.label, city!.required, city!.profileKey]).toEqual(['City', true, 'city']);
    expect(await sr.fill(city!, 'New York City')).toBe('filled');
    expect(host.getAttribute('data-picked')).toBe('US_NY_CITY_new_york_city');
    expect(await sr.fill(city!, 'Boston')).toBe('skipped_nonempty');
  });
});

// The "Preliminary questions" step (live Western Digital, 2026-12-05): the questions in one shadow root, lists that show
// their options only once something is typed (a space shows them all), radios as spl-radio hosts.
function screeningStep() {
  document.body.innerHTML = '<oc-screening-questions-form><sr-screening-questions-form></sr-screening-questions-form></oc-screening-questions-form>';
  const root = shadow(document.querySelector('sr-screening-questions-form')!, `<spl-form>
    <sr-question-field-text><spl-input><span slot="label-content">What is your Current University?</span></spl-input></sr-question-field-text>
    <sr-question-field-select><spl-autocomplete required><span slot="label-content">What is your current cumulative GPA?</span></spl-autocomplete></sr-question-field-select>
    <sr-question-field-select><spl-multiselect-autocomplete required><span slot="label-content">What is your major?</span></spl-multiselect-autocomplete></sr-question-field-select>
    <sr-question-field-radio><spl-radio-group required><span slot="label-content">Have you ever been employed by WD?</span>
      <spl-radio label="Yes" role="radio" aria-checked="false"></spl-radio><spl-radio label="No" role="radio" aria-checked="false"></spl-radio></spl-radio-group></sr-question-field-radio>
    <sr-question-field-info><span>U.S. export laws require…</span></sr-question-field-info>
  </spl-form>`);
  shadow(root.querySelector('spl-input')!, '<input type="text">');
  const lists: Record<string, string[]> = {
    'spl-autocomplete': ['Less than 2.0', '2.1-2.5', '2.6-2.9', '3.0-3.4', '3.5 and above'],
    'spl-multiselect-autocomplete': ['Business Administration', 'Computer Science/Software Engineering', 'Computer Engineering'],
  };
  for (const [tag, options] of Object.entries(lists)) {
    const host = root.querySelector(tag)!;
    const inner = shadow(host, '<spl-input></spl-input><div role="listbox"></div>');
    const input = shadow(inner.querySelector('spl-input')!, '<input role="combobox">').querySelector('input')!;
    const box = inner.querySelector('[role="listbox"]')!;
    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      const shown = input.value ? options.filter((o) => o.toLowerCase().includes(q)) : [];
      box.replaceChildren(...(shown.length || !input.value ? shown : ['No matches']).map((o) => {
        const el = document.createElement('spl-select-option');
        el.textContent = o;
        // Picked by its item's spl-select event, as live: click() is the page's own method.
        shadow(el, '<spl-dropdown-item></spl-dropdown-item>').querySelector('spl-dropdown-item')!.addEventListener('spl-select', () => { input.value = tag === 'spl-autocomplete' ? o : ''; host.setAttribute('data-picked', `${host.getAttribute('data-picked') ?? ''}${o};`); box.replaceChildren(); });
        return el;
      }));
    });
  }
  for (const r of root.querySelectorAll('spl-radio')) r.addEventListener('click', () => r.setAttribute('aria-checked', 'true'));
  const consent = document.createElement('oc-consent');
  consent.innerHTML = '<spl-checkbox required><spl-typography-label slot="label-content">You declare that you have read and agree to the privacy notice of Western Digital.</spl-typography-label></spl-checkbox>';
  document.body.append(consent);
  shadow(consent.querySelector('spl-checkbox')!, '<input type="checkbox" aria-required="true">');
  return root;
}

describe('smartrecruiters screening questions', () => {
  it('reads each question by its label, past the info notices', () => {
    screeningStep();
    expect(sr.isFormPage(document)).toBe(true);
    expect(validateMapRequest({ fields: sr.extract(document).map((f) => ({ id: f.id, label: f.label, kind: f.kind })) }).ok).toBe(true);
    expect(sr.extract(document).map((f) => [f.label, f.kind, f.required, f.multi ?? false, f.options ?? null])).toEqual([
      ['What is your Current University?', 'text', false, false, null],
      ['What is your current cumulative GPA?', 'select', true, false, null],
      ['What is your major?', 'select', true, true, null],
      ['Have you ever been employed by WD?', 'radio', true, false, ['Yes', 'No']],
      ['You declare that you have read and agree to the privacy notice of Western Digital.', 'checkbox', true, false, null],
    ]);
  });
  it('fills text, picks from the typed-for list and clicks the radio', async () => {
    const root = screeningStep();
    const [uni, gpa, major, wd] = sr.extract(document);
    expect(await sr.fill(uni!, 'Stony Brook University')).toBe('filled');
    expect(root.querySelector('spl-input')!.shadowRoot!.querySelector('input')!.value).toBe('Stony Brook University');
    expect(await sr.fill(gpa!, '4.0', 300)).toBe('filled'); // "4.0" itself finds "No matches"; the whole list has its range
    expect(root.querySelector('spl-autocomplete')!.getAttribute('data-picked')).toBe('3.5 and above;');
    expect(await sr.fill(gpa!, '3.2', 300)).toBe('skipped_nonempty');
    expect(await sr.fill(major!, ['Computer Science'], 300)).toBe('filled');
    expect(root.querySelector('spl-multiselect-autocomplete')!.getAttribute('data-picked')).toBe('Computer Science/Software Engineering;');
    expect(await sr.fill(wd!, 'No')).toBe('filled');
    expect([...root.querySelectorAll('spl-radio')].map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    expect(await sr.fill(wd!, 'Yes')).toBe('skipped_nonempty');
  });
  it('ticks the required privacy-notice box when told to', async () => {
    screeningStep();
    const consent = sr.extract(document).at(-1)!;
    expect(await sr.fill(consent, true)).toBe('filled');
    expect(document.querySelector('oc-consent spl-checkbox')!.shadowRoot!.querySelector('input')!.checked).toBe(true);
  });
  it('a list with no fitting option is left empty and reported', async () => {
    const root = screeningStep();
    const gpa = sr.extract(document)[1]!;
    const missed: string[] = [];
    expect(await sr.fill(gpa, 'Pass', 200, missed)).toBe('no_match');
    expect(missed).toEqual(['Pass']);
    const major = sr.extract(document)[2]!;
    const start = Date.now();
    expect(await sr.fill(major, ['Basket Weaving', 'Computer Engineering', 'Juggling'], 1500, missed)).toBe('filled');
    expect(Date.now() - start).toBeLessThan(2500); // the missing two are not searched for, 1.5 s each
    expect(missed).toEqual(['Pass', 'Basket Weaving', 'Juggling']);
    expect(root.querySelector('spl-autocomplete')!.shadowRoot!.querySelector('spl-input')!.shadowRoot!.querySelector('input')!.value).toBe('');
  });
});

// Experience and Education (live Wellmark, 2026-11-26): "Add" opens an inline editor of web components; Save turns
// it into a card. The fake echoes what the live one does: the typed text as the first option, a location's
// suggestions only, and Save refused while a required field (From) is empty.
function section(name: 'experience' | 'education', fields: string) {
  const sec = document.createElement(`oc-${name}`);
  sec.innerHTML = `<spl-button aria-label="Add ${name} entry">Add</spl-button>`;
  document.body.append(sec);
  sec.querySelector('spl-button')!.addEventListener('click', () => {
    const ed = document.createElement(`oc-${name}-edit-form`);
    ed.innerHTML = `${fields}<spl-button aria-label="Save ${name} entry">Save</spl-button>`;
    sec.append(ed);
    for (const h of ed.querySelectorAll('spl-autocomplete')) {
      const root = shadow(h, '<spl-input></spl-input>');
      const input = shadow(root.querySelector('spl-input')!, '<input role="combobox">').querySelector('input')!;
      input.addEventListener('input', () => {
        root.querySelectorAll('spl-select-option').forEach((o) => o.remove());
        const location = /location/i.test(h.getAttribute('label')!);
        const label = h.getAttribute('label')!;
        const opts = location ? [['US_IA_CITY_des_moines', 'Des Moines, IA, US'], ['goToManualLocationMode', 'Cannot find your city?']]
          : label === 'Title' ? [[`${input.value} II`, `${input.value} II`], [input.value, input.value]] // no typed-text option
          : [['#spl-custom-option', input.value], ['Other', `${input.value} Holdings Retail`]];
        for (const [value, text] of opts) {
          // Picked by its item's spl-select event: click() is the page's own, out of a content script's reach.
          const o = document.createElement('spl-select-option');
          o.setAttribute('value', value!); o.textContent = text!;
          shadow(o, '<spl-dropdown-item></spl-dropdown-item>').querySelector('spl-dropdown-item')!
            .addEventListener('spl-select', () => { input.value = location ? text! : input.value; h.setAttribute('data-picked', text!); });
          root.append(o);
        }
      });
    }
    for (const h of ed.querySelectorAll('spl-input,spl-textarea')) shadow(h, h.tagName === 'SPL-TEXTAREA' ? '<textarea></textarea>' : '<input>');
    for (const h of ed.querySelectorAll('spl-date-field')) shadow(h, '<input class="flatpickr-input"><input class="numInput cur-year" type="number">');
    for (const h of ed.querySelectorAll('spl-checkbox')) shadow(h, '<input type="checkbox">');
    ed.querySelector('spl-button')!.addEventListener('click', () => {
      const val = (sel: string) => ed.querySelector(sel)?.shadowRoot?.querySelector<HTMLInputElement>('input,textarea')?.value ?? '';
      const from = ed.querySelector('spl-date-field[label="From"]');
      if (from && !val('spl-date-field[label="From"]')) return;
      const picked = [...ed.querySelectorAll('spl-autocomplete')].map((a) => a.getAttribute('data-picked') ?? '');
      const card = document.createElement('div');
      card.setAttribute('data-test', `${name}-entry`);
      card.textContent = [...picked, val('spl-input[label="Major"]'), val('spl-input[label="Degree"]'), val('spl-date-field[label="From"]')].join(' ');
      ed.replaceWith(card);
    });
  });
  return sec;
}

describe('smartrecruiters experience and education', () => {
  const profile = (): Profile => ({
    ...emptyProfile(), reviewed: true,
    work: [
      { ...emptyWork(), title: 'SOC Analyst', company: 'Acme', location: 'Des Moines, IA', startDate: '2024-06', current: true, description: 'Triage' },
      { ...emptyWork(), title: 'Help Desk', company: 'Initech', location: 'Ames, IA', startDate: '2023-01', endDate: '2023-12' },
    ],
    education: [{ ...emptyEdu(), school: 'Iowa State University', degree: "Bachelor's", fieldOfStudy: 'Cybersecurity' }],
  });
  const load = () => {
    document.body.innerHTML = '<oc-oneclick-form></oc-oneclick-form>';
    const exp = section('experience', `<spl-autocomplete label="Title"></spl-autocomplete><spl-autocomplete label="Company"></spl-autocomplete>
      <spl-autocomplete label="Office location"></spl-autocomplete><spl-textarea label="Description"></spl-textarea>
      <spl-date-field label="From"></spl-date-field><spl-date-field label="To"></spl-date-field>
      <oc-checkbox><spl-checkbox><span>I currently work here</span></spl-checkbox></oc-checkbox>`);
    const edu = section('education', `<spl-autocomplete label="Institution"></spl-autocomplete><spl-input label="Major"></spl-input>
      <spl-input label="Degree"></spl-input><spl-autocomplete label="School location"></spl-autocomplete>`);
    return { exp, edu };
  };
  const cards = (sec: Element) => [...sec.querySelectorAll('[data-test$="-entry"]')].map((c) => c.textContent);

  it('adds one saved card per entry, the typed text kept and a location picked from its suggestions', async () => {
    const { exp, edu } = load();
    await sr.ensureGroups(document, profile());
    expect(cards(exp)).toEqual(['SOC Analyst Acme Des Moines, IA, US   2024-06-01', 'Help Desk Initech    2023-01-01']);
    expect(cards(edu)).toEqual(["Iowa State University  Cybersecurity Bachelor's "]);
    expect(sr.extract(document)).toEqual([]); // no editor left behind to read as questions
  });
  it('adds nothing already on a card, and stops at an editor the site will not save', async () => {
    const { exp } = load();
    const p = profile();
    await sr.ensureGroups(document, p);
    await sr.ensureGroups(document, p);
    expect(cards(exp)).toHaveLength(2);
    const { exp: again } = load();
    p.work[0]!.startDate = ''; // From is required
    await sr.ensureGroups(document, p);
    expect(cards(again)).toEqual([]);
    expect(again.querySelector('oc-experience-edit-form')).not.toBeNull();
  });
  it("counts an entry saved only when one card names its company and title, as whole words", async () => {
    const { exp } = load();
    exp.insertAdjacentHTML('afterbegin', '<div data-test="experience-entry">Help Desk Acme</div><div data-test="experience-entry">SOC Analyst Initechx</div>');
    await sr.ensureGroups(document, profile());
    expect(cards(exp)).toHaveLength(4); // Acme / SOC Analyst span two cards; Initech is not Initechx
  });
});
