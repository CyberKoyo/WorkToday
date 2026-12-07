import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fillCombobox, comboboxOptions, comboboxValue } from '../../src/generic/combobox';
import { fillGeneric } from '../../src/generic/fill';
import { extractGeneric } from '../../src/generic/extract';

// Minimal react-select stand-in: mousedown opens the menu (unless server-searched), typing filters it, a click selects.
function fakeSelect(options: string[], { searchOnly = false } = {}) {
  document.body.insertAdjacentHTML('beforeend', `<div class="select__container"><label id="d-label" for="d">Degree</label>
    <div class="select__control"><div class="select__value-container"><div class="select__placeholder">Select...</div>
    <input id="d" role="combobox" aria-labelledby="d-label" class="select__input" value=""></div></div></div>`);
  const c = document.querySelector<HTMLElement>('.select__container')!;
  const input = c.querySelector('input')!;
  const render = (list: string[]) => {
    c.querySelector('.select__menu')?.remove();
    const menu = document.createElement('div');
    menu.className = 'select__menu';
    for (const o of list) {
      const d = document.createElement('div');
      d.setAttribute('role', 'option');
      d.textContent = o;
      d.addEventListener('click', () => {
        menu.remove();
        input.value = '';
        c.querySelector('.select__placeholder')!.outerHTML = `<div class="select__single-value">${o}</div>`;
      });
      menu.append(d);
    }
    c.append(menu);
  };
  input.addEventListener('mousedown', () => { if (!searchOnly) render(options); });
  input.addEventListener('input', () => render(options.filter((o) => o.toLowerCase().includes(input.value.toLowerCase()))));
  return c;
}

// Oracle cx-select (live 2026-10-12): the input's aria-controls names a role="grid" popup of role="gridcell"
// items, rendered on open and filtered as you type; a click puts the item's text in the input.
function fakeCxSelect(name: string, options: string[], { searchOnly = false } = {}) {
  document.body.insertAdjacentHTML('beforeend', `<div class="cx-select-container"><label id="${name}-l" for="${name}">${name}</label>
    <input name="${name}" id="${name}" type="text" role="combobox" aria-haspopup="grid" aria-controls="${name}-listbox"
      aria-expanded="false" aria-labelledby="${name}-l" class="cx-select-input"></div>`);
  const input = document.getElementById(name) as HTMLInputElement;
  const c = input.parentElement!;
  const render = (list: string[]) => {
    document.getElementById(`${name}-listbox`)?.remove();
    const grid = document.createElement('div');
    grid.setAttribute('role', 'grid'); grid.id = `${name}-listbox`; grid.className = 'cx-select__list';
    list.forEach((o, i) => {
      grid.insertAdjacentHTML('beforeend', `<div role="row"><div tabindex="-1" role="gridcell" id="${name}-listitem-${i}" aria-selected="false" class="cx-select__list-item"><div class="cx-select__list-item-container"><span class="cx-select__list-item--content"><span class="highlight"></span><span>${o}</span></span></div></div></div>`);
    });
    grid.querySelectorAll('[role="gridcell"]').forEach((cell) => cell.addEventListener('click', () => {
      input.value = cell.textContent!;
      grid.remove();
      input.setAttribute('aria-expanded', 'false');
    }));
    document.body.append(grid);
    input.setAttribute('aria-expanded', 'true');
  };
  input.addEventListener('click', () => { if (!searchOnly) render(options); });
  input.addEventListener('input', () => render(options.filter((o) => o.toLowerCase().includes(input.value.toLowerCase()))));
  return c;
}

// twitter-typeahead (live UKG Level of Education, 2026-12-07): the input is a combobox naming no popup; typing shows a
// menu of role-less .tt-suggestion items, matched by prefix; a click puts the item's text in the input.
function fakeTypeahead(options: string[]) {
  document.body.insertAdjacentHTML('beforeend', `<div class="form-group"><label id="l-deg" for="deg">Level of Education / Degree</label>
    <span class="twitter-typeahead"><input id="deg" class="form-control tt-input" role="combobox" aria-autocomplete="list"
      aria-expanded="false" aria-labelledby="l-deg" placeholder="Choose..."></span></div>`);
  const input = document.getElementById('deg') as HTMLInputElement;
  input.addEventListener('input', () => {
    document.querySelector('.tt-menu')?.remove();
    const q = input.value.toLowerCase();
    const menu = document.createElement('div');
    menu.className = 'tt-menu';
    for (const o of options.filter((x) => q && x.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)))) {
      const d = document.createElement('div');
      d.className = 'tt-suggestion tt-selectable';
      d.textContent = o;
      d.addEventListener('click', () => { input.value = o; menu.remove(); });
      menu.append(d);
    }
    input.parentElement!.append(menu);
    input.setAttribute('aria-expanded', 'true');
  });
  return input.closest<HTMLElement>('.form-group')!;
}

beforeEach(() => { document.body.innerHTML = ''; });

describe('fillCombobox: Oracle cx-select grid', () => {
  it('picks a gridcell from the popup the input controls', async () => {
    const c = fakeCxSelect('region2', ['AK', 'AL', 'NJ', 'NY']);
    expect(await fillCombobox(c, 'NY', 200)).toBe('filled');
    expect(comboboxValue(c)).toBe('NY');
  });
  it('searches by typing when the list needs it', async () => {
    const c = fakeCxSelect('school', ['Stony Brook University', 'Stanford University'], { searchOnly: true });
    expect(await fillCombobox(c, 'Stony Brook University', 200)).toBe('filled');
    expect(comboboxValue(c)).toBe('Stony Brook University');
  });
  it('a tie among zip results is broken by the city (live: 11372 lists three neighbourhoods)', async () => {
    const zips = ['11372, Floral Park, Queens, NY', '11372, Flushing, Queens, NY', '11372, Jackson Heights, Queens, NY'];
    const c = fakeCxSelect('postalCode', zips, { searchOnly: true });
    expect(await fillCombobox(c, '11372', 200, 'Jackson Heights')).toBe('filled');
    expect(comboboxValue(c)).toBe('11372, Jackson Heights, Queens, NY');
    document.body.innerHTML = '';
    expect(await fillCombobox(fakeCxSelect('postalCode', zips, { searchOnly: true }), '11372', 200)).toBe('no_match');
    document.body.innerHTML = '';
    expect(await fillCombobox(fakeCxSelect('postalCode', zips, { searchOnly: true }), '11372', 200, 'Astoria')).toBe('no_match');
  });
  it('a city named "New York City" breaks the tie as "New York" (live Oracle 11372)', async () => {
    const zips = ['11372, Flushing, Queens, NY', '11372, Jackson Heights, Queens, NY', '11372, New York, Queens, NY', '11372, Queens, Queens, NY'];
    const c = fakeCxSelect('postalCode', zips, { searchOnly: true });
    expect(await fillCombobox(c, '11372', 200, 'New York City')).toBe('filled');
    expect(comboboxValue(c)).toBe('11372, New York, Queens, NY');
  });
  it('a city is the option led by its name in the applicant\'s state (live Zoho Lyte)', async () => {
    const live = ['York, York, Maine, United States - 03909', 'New York, New York, New York, United States - 10001',
      'New York, New York, New York, United States - 10002'];
    const c = fakeCxSelect('city', live, { searchOnly: true });
    expect(await fillCombobox(c, 'New York', 200, 'New York')).toBe('filled');
    expect(comboboxValue(c)).toBe('New York, New York, New York, United States - 10001');
  });
  it('an address lookup takes the suggestion with the ZIP (live Oracle: the same street in Hawaii came first)', async () => {
    const live = ['74-12 35TH AVE, KEAAU, HAWAII', '74-12 35TH AVE, QUEENS, NEW YORK', '74-12 35TH AVE, KEAAU, HAWAII, 96749',
      '74-12 35TH AVE NE, NAPLES, FLORIDA', '74-12 35TH AVE, QUEENS, NEW YORK, 11372', '74-12 35TH AVE, QUEENS, NEW YORK, 11106'];
    const c = fakeCxSelect('addressLine1', live, { searchOnly: true });
    expect(await fillCombobox(c, '74-12 35th Ave', 200, '11372')).toBe('filled');
    expect(comboboxValue(c)).toBe('74-12 35TH AVE, QUEENS, NEW YORK, 11372');
  });
  it('stops searching once the list says it found nothing (live Oracle)', async () => {
    const c = fakeCxSelect('contentItemId', ['ACLS', 'ACLS Instructor'], { searchOnly: true });
    document.getElementById('contentItemId')!.addEventListener('input', () => {
      const grid = document.getElementById('contentItemId-listbox')!;
      if (!grid.querySelector('[role="gridcell"]')) grid.textContent = 'No results were found.';
    });
    const start = Date.now();
    expect(await fillCombobox(c, 'CompTIA Security+', 3000)).toBe('no_match');
    expect(Date.now() - start).toBeLessThan(4000); // opening takes ~1.5 s; the search timeout alone is 6 s
  });
  it("reads only its own popup, not another combobox's", async () => {
    fakeCxSelect('other', ['NY']);
    document.getElementById('other')!.click(); // its grid stays open
    const c = fakeCxSelect('region2', ['NJ', 'NY']);
    expect(await fillCombobox(c, 'NY', 200)).toBe('filled');
    expect((document.getElementById('other') as HTMLInputElement).value).toBe('');
    expect(comboboxValue(c)).toBe('NY');
  });
});

describe('reading and multi-select (live Greenhouse: options exist only while the list is open)', () => {
  it('comboboxOptions opens the list, reads it, closes it and picks nothing', async () => {
    const c = fakeSelect(['May/June 2029', 'December 2029/January 2030', 'Other']);
    const input = c.querySelector('input')!;
    input.addEventListener('keydown', (e) => { if (e.key === 'Escape') c.querySelector('.select__menu')?.remove(); });
    expect(await comboboxOptions(c, 200)).toEqual(['May/June 2029', 'December 2029/January 2030', 'Other']);
    expect(c.querySelector('.select__menu')).toBeNull();
    expect(comboboxValue(c)).toBe('');
  });
  it('a multi-select takes each choice in turn and reports the ones it does not list', async () => {
    document.body.innerHTML = `<div class="select__container"><label id="l-label" for="l">Locations</label>
      <div class="select__value-container select__value-container--is-multi"><input id="l" role="combobox" class="select__input"></div></div>`;
    const c = document.querySelector<HTMLElement>('.select__container')!;
    const input = c.querySelector('input')!;
    input.addEventListener('mousedown', () => { // react-select: the list closes after each pick and drops what is taken
      const menu = document.createElement('div');
      menu.className = 'select__menu';
      for (const o of ['New York, NY', 'Austin, TX', 'San Francisco, CA'].filter((x) => !c.textContent!.includes(x))) {
        const d = document.createElement('div');
        d.setAttribute('role', 'option');
        d.textContent = o;
        d.addEventListener('click', () => { menu.remove(); input.insertAdjacentHTML('beforebegin', `<div class="select__multi-value">${o}</div>`); });
        menu.append(d);
      }
      c.append(menu);
    });
    const missed: string[] = [];
    const f = { id: 'wf-0', label: 'Locations', kind: 'select' as const, required: true, groupIndex: 0, container: c, multi: true };
    expect(await fillGeneric(f, ['New York, NY', 'Austin, TX', 'Remote'], 100, missed)).toBe('filled');
    expect([...c.querySelectorAll('.select__multi-value')].map((e) => e.textContent)).toEqual(['New York, NY', 'Austin, TX']);
    expect(missed).toEqual(['Remote']);
    expect(await fillGeneric(f, ['San Francisco, CA'], 100, [])).toBe('skipped_nonempty'); // what is there stays the applicant's
  });
});

describe('fillCombobox', () => {
  it('opens and picks the matching option', async () => {
    const c = fakeSelect(["Bachelor's Degree", "Master's Degree"]);
    expect(await fillCombobox(c, 'Masters', 200)).toBe('filled');
    expect(comboboxValue(c)).toBe("Master's Degree");
  });
  it("searches a typeahead's role-less suggestions: BS is Bachelors (live UKG)", async () => {
    const c = fakeTypeahead(['Associates', 'Bachelors', 'Doctorate', 'High School', 'Masters', 'PHD', 'Some college', 'Some post college', 'Technical/other training']);
    expect(await fillCombobox(c, 'BS', 200)).toBe('filled');
    expect(comboboxValue(c)).toBe('Bachelors');
  });
  it('types to search when the list only appears after typing', async () => {
    const c = fakeSelect(['Stanford University', 'University of Toronto'], { searchOnly: true });
    expect(await fillCombobox(c, 'Stanford University', 200)).toBe('filled');
    expect(comboboxValue(c)).toBe('Stanford University');
  });
  it('searches a word of the answer when the whole of it finds nothing (live Avature "how did you discover")', async () => {
    const c = fakeSelect(['CareerSeekers', 'eFinancialCareers', 'Bloomberg.com/company - Careers', 'LinkedIn'], { searchOnly: true });
    expect(await fillCombobox(c, 'Company career site', 100)).toBe('filled');
    expect(comboboxValue(c)).toBe('Bloomberg.com/company - Careers');
  });
  it('never replaces a shown value', async () => {
    const c = fakeSelect(['Yes', 'No']);
    c.querySelector('.select__placeholder')!.outerHTML = '<div class="select__single-value">No</div>';
    expect(await fillCombobox(c, 'Yes', 200)).toBe('skipped_nonempty');
  });
  it('no match: clears typed text and reports no_match', async () => {
    const c = fakeSelect(['Yes', 'No']);
    expect(await fillCombobox(c, 'Maybe later', 100)).toBe('no_match');
    expect(c.querySelector('input')!.value).toBe('');
    expect(comboboxValue(c)).toBe('');
  });
  it('ignores options that were already on the page', async () => {
    document.body.innerHTML = '<div role="option" id="stale">Master\'s Degree</div>';
    const stale = vi.fn();
    document.getElementById('stale')!.addEventListener('click', stale);
    const c = fakeSelect(["Bachelor's Degree", "Master's Degree"]);
    expect(await fillCombobox(c, 'Masters', 200)).toBe('filled');
    expect(stale).not.toHaveBeenCalled();
    expect(comboboxValue(c)).toBe("Master's Degree");
  });
  it('works when the combobox input itself is the container', async () => {
    const c = fakeSelect(["Bachelor's Degree", "Master's Degree"]);
    const input = c.querySelector<HTMLInputElement>('input')!;
    expect(await fillCombobox(input, 'Masters', 200)).toBe('filled');
    expect(comboboxValue(c)).toBe("Master's Degree");
    input.value = 'typed';
    expect(comboboxValue(input)).toBe('typed');
  });
  it('select-only combobox: its own text is the value', async () => {
    document.body.innerHTML = '<div id="c"><span id="l">Relocate?</span><div role="combobox" aria-labelledby="l" tabindex="0">No</div></div>';
    const c = document.getElementById('c')!;
    expect(comboboxValue(c)).toBe('No');
    expect(await fillCombobox(c, 'Yes', 60)).toBe('skipped_nonempty');
  });
  it("reads Lyte's \"-None-\" as nothing chosen (live Zoho Recruit)", () => {
    document.body.innerHTML = '<div role="combobox" tabindex="0"><span>-None-</span></div><div role="combobox" tabindex="0"><span>Graduate</span></div>';
    const [none, picked] = document.querySelectorAll<HTMLElement>('[role="combobox"]');
    expect([comboboxValue(none!), comboboxValue(picked!)]).toEqual(['', 'Graduate']);
  });
  it('a text box naming its suggestion list is read and filled as one (live Rippling: Location)', async () => {
    document.body.innerHTML = `<div><label id="loc-label" for="loc">Location</label>
      <input id="loc" aria-labelledby="loc-label" aria-autocomplete="list" aria-haspopup="listbox" aria-controls="loc-list" aria-required="true">
      <ul id="loc-list"></ul></div>`;
    const input = document.querySelector<HTMLInputElement>('#loc')!;
    const list = document.getElementById('loc-list')!;
    input.addEventListener('input', () => list.replaceChildren(...(input.value.trim() ? ['New York City, NY, USA', 'Mount Vernon, New York, USA'] : []).map((t) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'option'); li.textContent = t;
      li.addEventListener('click', () => { input.value = t; list.replaceChildren(); });
      return li;
    })));
    const [f] = extractGeneric(document);
    expect([f!.label, f!.kind]).toEqual(['Location', 'select']);
    expect(await fillGeneric(f!, 'New York City', 200)).toBe('filled');
    expect(input.value).toBe('New York City, NY, USA');
    expect(await fillGeneric(f!, 'Boston', 200)).toBe('skipped_nonempty'); // chosen: the applicant's
    // The site types the resume's city and leaves its suggestions open: that is no choice yet.
    input.value = 'New York City';
    input.dispatchEvent(new Event('input'));
    expect(await fillGeneric(f!, 'New York City', 200)).toBe('filled');
    expect(input.value).toBe('New York City, NY, USA');
  });
  it('a dropdown holding its hidden list inside reads only what it shows (live Paylocity)', () => {
    document.body.innerHTML = `<div role="combobox" tabindex="0" class="rw-dropdownlist"><div class="rw-input">--</div>
      <div class="rw-popup-container" style="display:none"><ul role="listbox"><li role="option">--</li><li role="option">Yes</li><li role="option">No</li></ul></div></div>`;
    const box = document.querySelector<HTMLElement>('[role="combobox"]')!;
    expect(comboboxValue(box)).toBe('');
    box.querySelector('.rw-input')!.textContent = 'Yes';
    expect(comboboxValue(box)).toBe('Yes');
  });
  it('finds a list opened outside the popup it names (live Zoho Lyte)', async () => {
    document.body.innerHTML = '<lyte-dropdown id="d1"><div role="combobox" tabindex="0" aria-controls="d1"><span>None</span></div></lyte-dropdown>';
    const box = document.querySelector<HTMLElement>('[role="combobox"]')!;
    box.addEventListener('mousedown', () => {
      const list = document.createElement('lyte-drop-box');
      list.innerHTML = '<lyte-drop-item role="option">Yes</lyte-drop-item><lyte-drop-item role="option">No</lyte-drop-item>';
      list.querySelectorAll('lyte-drop-item').forEach((o) => o.addEventListener('click', () => { box.firstElementChild!.textContent = o.textContent; }));
      document.body.append(list);
    });
    expect(await comboboxOptions(box, 200)).toEqual(['Yes', 'No']);
    document.querySelectorAll('lyte-drop-box').forEach((l) => l.remove());
    expect(await fillCombobox(box, 'No', 200)).toBe('filled');
    expect(comboboxValue(box)).toBe('No');
  });
  it('select2: fills through its box and the search field it focuses, past the hidden <select> (live Avature)', async () => {
    document.body.innerHTML = `<div id="w"><label for="s">School</label><select id="s" class="select2-hidden-accessible" aria-hidden="true"><option></option></select>
      <span class="select2-selection" role="combobox" tabindex="0"><span class="select2-selection__rendered"><span class="select2-selection__placeholder">Select an option</span></span></span></div>`;
    const box = document.querySelector<HTMLElement>('[role="combobox"]')!;
    const shown = box.querySelector('.select2-selection__rendered')!;
    box.addEventListener('mousedown', () => {
      const drop = document.createElement('span');
      drop.innerHTML = '<input class="select2-search__field" type="search"><ul><li role="option" class="select2-results__option">Searching…</li></ul>';
      document.getElementById('w')!.append(drop); // Avature's dropdownParent: inside the field's own box
      const search = drop.querySelector('input')!;
      search.addEventListener('input', () => {
        drop.querySelector('ul')!.innerHTML = ['Example State University', 'Example University'].filter((n) => n.toLowerCase().includes(search.value.toLowerCase()))
          .map((n) => `<li role="option" class="select2-results__option">${n}</li>`).join('');
        drop.querySelectorAll('li').forEach((o) => o.addEventListener('mouseup', () => { shown.textContent = o.textContent; drop.remove(); })); // select2 picks on mouseup
      });
      setTimeout(() => search.focus(), 100); // select2 focuses its search box a moment after opening
    });
    const f = { id: 'wf-0', label: 'School', kind: 'select', required: true, groupIndex: 0, container: document.getElementById('w')! } as never;
    expect(comboboxValue(box)).toBe('');
    expect(await fillGeneric(f, 'Example University', 300)).toBe('filled');
    expect(comboboxValue(box)).toBe('Example University');
  });
  it("BrassRing: past its undrawn <select>, a jQuery UI list named by aria-owns, a state code found by its name", async () => {
    // Its select holds only a placeholder until a search fills it; typing renders the matches into the aria-owns list
    // and picking one fills the box (live 2026-12-01).
    document.body.innerHTML = `<div id="w" class="fieldcontain"><select id="s" class="ui-select" style="display:none"><option value="">PlaceHolder_Choose</option></select>
      <label id="s-label">State/Region/Province</label><input role="combobox" id="s-input" aria-labelledby="s-label" aria-owns="s-input_listbox" type="text" value="">
      <ul id="s-input_listbox" role="listbox" style="display:none"></ul></div>`;
    const input = document.getElementById('s-input') as HTMLInputElement;
    const list = document.getElementById('s-input_listbox')!;
    input.addEventListener('input', () => setTimeout(() => {
      list.innerHTML = ['New Jersey', 'New Mexico', 'New York'].filter((n) => input.value && n.toLowerCase().startsWith(input.value.toLowerCase()))
        .map((n) => `<li role="option" class="ui-menu-item"><div class="ui-menu-item-wrapper">${n}</div></li>`).join('');
      list.querySelectorAll('li').forEach((o) => o.addEventListener('click', () => { input.value = o.textContent!; list.innerHTML = ''; }));
    }, 50));
    const f = { id: 'wf-0', label: 'State/Region/Province', kind: 'select', required: false, groupIndex: 0, container: document.getElementById('w')! } as never;
    expect(await fillGeneric(f, 'NY', 300)).toBe('filled');
    expect(input.value).toBe('New York');
  });
  it('BrassRing: "BS" found by searching "Bachelor"; skills take exact entries only, and "No matches" ends a search', async () => {
    // A jQuery UI list fed by a server search: what contains the typed text, else one "No matches" item (live 2026-12-01).
    const box = (id: string, all: string[], multiple = false) => {
      document.body.insertAdjacentHTML('beforeend', `<div id="${id}" class="fieldcontain"><select ${multiple ? 'multiple' : ''} style="display:none"></select>
        <label id="${id}-l">${id}</label><input role="combobox" id="${id}-i" aria-labelledby="${id}-l" aria-owns="${id}-lb" type="text" value="">
        <ul id="${id}-lb" role="listbox"></ul></div>`);
      const input = document.getElementById(`${id}-i`) as HTMLInputElement;
      const list = document.getElementById(`${id}-lb`)!;
      const picked: string[] = [];
      input.addEventListener('input', () => setTimeout(() => {
        const hits = all.filter((n) => input.value && n.toLowerCase().includes(input.value.toLowerCase()));
        list.innerHTML = (hits.length ? hits : ['No matches']).map((n) => `<li role="option" class="ui-menu-item"><div>${n}</div></li>`).join('');
        list.querySelectorAll('li').forEach((o) => o.addEventListener('click', () => { picked.push(o.textContent!); input.value = multiple ? '' : o.textContent!; list.innerHTML = ''; }));
      }, 30));
      return { c: document.getElementById(id)!, input, picked };
    };
    document.body.innerHTML = '';
    const degree = box('Degree', ["Associate's degree", "Bachelor's degree", "Master's degree"]);
    expect(await fillGeneric({ id: 'wf-0', label: 'Degree', kind: 'select', required: false, groupIndex: 0, container: degree.c } as never, 'BS', 300)).toBe('filled');
    expect(degree.input.value).toBe("Bachelor's degree");
    const skills = box('Add skills', ['Python - Errors and Exceptions in Python', 'Programming Languages - Python', 'Scripting Languages - Bash',
      'Enterprise Services - VPN', 'VPN Technologies - IPSec', 'Unix Network-Related Software - Metasploit Project', 'Microsoft SQL Server - SQL Server Agent'], true);
    const f = extractGeneric(document.body).find((x) => x.label === 'Add skills')!;
    expect(f.multi).toBe(true);
    const missed: string[] = [];
    expect(await fillGeneric(f, ['Python', 'Wazuh', 'Bash Scripting', 'VPNs', 'Metasploit', 'SQL'], 300, missed)).toBe('filled');
    // Near misses on the entry itself: the singular, and the one entry the answer starts (live 2026-12-06). Not "SQL".
    expect(skills.picked).toEqual(['Programming Languages - Python', 'Enterprise Services - VPN', 'Unix Network-Related Software - Metasploit Project']);
    expect(missed).toEqual(['Wazuh', 'Bash Scripting', 'SQL']); // "Bash Scripting" is no entry; "Scripting Languages - Bash" is a near miss
    // "No matches" is an answer, not a wait: at the real timeout, a miss ends well before the 6s search limit.
    const t0 = Date.now();
    expect(await fillCombobox(skills.c, 'Wazuh', 3000, undefined, true)).toBe('no_match');
    expect(Date.now() - t0).toBeLessThan(4000);
  }, 15000);
  it('never submits the form through a button combobox', async () => {
    document.body.innerHTML = '<form id="f"><button role="combobox" aria-label="Degree"></button><button role="combobox" aria-label="School">Select</button></form>';
    const f = document.getElementById('f')!;
    const submit = vi.fn((e: Event) => e.preventDefault());
    f.addEventListener('submit', submit);
    const [empty, shown] = f.querySelectorAll<HTMLElement>('button');
    expect(await fillCombobox(empty!, 'BSc', 60)).toBe('no_match');
    expect(submit).not.toHaveBeenCalled();
    expect(await fillCombobox(shown!, 'MIT', 60)).toBe('no_match'); // its placeholder is no answer (live Rippling)
    expect(submit).not.toHaveBeenCalled();
  });
});

describe('fillCombobox: no match', () => {
  it('leaves the box empty when Escape puts the last search back (live BrassRing\'s jQuery UI autocomplete)', async () => {
    document.body.innerHTML = `<div id="c"><input id="i" role="combobox" aria-owns="l"><ul id="l"><li role="option">Internet Ad: Indeed.com</li></ul></div>`;
    const input = document.getElementById('i') as HTMLInputElement;
    input.addEventListener('keydown', (e) => { if (e.key === 'Escape') input.value = 'Career'; });
    expect(await fillCombobox(document.getElementById('c')!, 'Company Career Website', 100)).toBe('no_match');
    expect(input.value).toBe('');
  });
});

describe('fillCombobox: no match, list reopened', () => {
  it('closes the whole list that emptying the box opens a moment later (live BrassRing "How did you hear")', async () => {
    document.body.innerHTML = `<div id="c"><input id="i" role="combobox" aria-owns="l"><ul id="l" style="display:none"><li role="option">Agency: Direct Placement</li></ul></div>`;
    const input = document.getElementById('i') as HTMLInputElement;
    const list = document.getElementById('l')!;
    // jQuery UI: every input searches after a delay; an empty search (no minimum length) shows every option.
    input.addEventListener('input', () => { setTimeout(() => { list.style.display = 'block'; }, 30); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Escape') list.style.display = 'none'; });
    expect(await fillCombobox(document.getElementById('c')!, 'Company Career Website', 100)).toBe('no_match');
    await new Promise((r) => setTimeout(r, 60));
    expect(list.style.display).toBe('none');
    expect(input.value).toBe('');
  });
});

describe('comboboxValue: a select-only combobox', () => {
  it('showing its placeholder holds no answer (live Rippling "Select...", Zoho "-None-", Paylocity "--")', () => {
    for (const [shown, value] of [['Select...', ''], ['-None-', ''], ['Please select', ''], ['--', ''], ['Female', 'Female']]) {
      document.body.innerHTML = `<div id="c"><div role="combobox" tabindex="0">${shown}</div></div>`;
      expect(comboboxValue(document.getElementById('c')!)).toBe(value);
    }
  });
});

describe('fillCombobox: react-select 5', () => {
  it('picks among options that have ids but no role (live Pinpoint)', async () => {
    document.body.innerHTML = `<div id="c"><div><div id="react-select-2-placeholder">Select...</div>
      <input id="g" role="combobox" aria-readonly="true" inputmode="none" aria-controls="react-select-2-listbox" value=""></div></div>`;
    const c = document.getElementById('c')!;
    const input = document.getElementById('g')!;
    input.addEventListener('mousedown', () => {
      if (document.getElementById('react-select-2-listbox')) return;
      c.insertAdjacentHTML('beforeend', `<div id="react-select-2-listbox"><div id="react-select-2-option-0">Male</div><div id="react-select-2-option-1">Female</div></div>`);
      for (const o of c.querySelectorAll<HTMLElement>('[id*="-option-"]')) o.onclick = () => {
        c.querySelector('#react-select-2-placeholder')!.outerHTML = `<div class="react-select__single-value">${o.textContent}</div>`;
        document.getElementById('react-select-2-listbox')!.remove();
      };
    });
    expect(await fillCombobox(c, 'Female', 300)).toBe('filled');
    expect(comboboxValue(c)).toBe('Female');
  });
});
