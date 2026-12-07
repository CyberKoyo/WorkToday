// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { eightfold } from '../../src/eightfold/adapter';
import { fillFileGeneric } from '../../src/generic/fill';

const load = () => { document.body.innerHTML = readFileSync(`${__dirname}/../fixtures/real-eightfold-apply.html`, 'utf8'); };

describe('eightfold adapter (live ST Microelectronics apply form)', () => {
  it('reads the resume box, contact fields and questions', () => {
    load();
    expect(eightfold.isFormPage(document)).toBe(true);
    const fields = eightfold.extract(document);
    expect(fields.map((f) => [f.label, f.kind])).toEqual([
      ['Resume', 'file'], ['Email', 'text'], ['First name', 'text'], ['Last name', 'text'],
      ['Country code', 'select'], ['Phone Number', 'text'], ['Country', 'select'], ['City (mandatory)', 'text'],
      ['Country of Residence', 'select'], ['Nationality', 'select'], ['Other Nationality', 'select'],
      ['Do you have any relatives working at STMicroelectronics?', 'radio'],
    ]);
    expect(fields[0]!.profileKey).toBe('resumeFile');
    expect(fields.at(-1)!.options).toEqual(['Yes', 'No']);
    expect(fields.at(-1)!.required).toBe(true);
    expect(new Set(fields.map((f) => f.id)).size).toBe(fields.length);
  });
  it('blurs a text box again once the site has taken the value (live: stale "cannot be left blank")', async () => {
    load();
    const email = eightfold.extract(document).find((f) => f.label === 'Email')!;
    const input = email.container.querySelector('input')!;
    let blurs = 0;
    input.addEventListener('focusout', () => { blurs++; });
    expect(await eightfold.fill(email, 'a@b.co')).toBe('filled');
    expect(input.value).toBe('a@b.co');
    expect(blurs).toBe(2);
  });
  it('attaches the resume to the hidden dropzone input', async () => {
    load();
    const [resume] = eightfold.extract(document);
    const set: File[] = [];
    expect(await fillFileGeneric(resume!, new File(['x'], 'r.pdf'), (_i, f) => set.push(f))).toBe('filled');
    expect(set.map((f) => f.name)).toEqual(['r.pdf']);
  });
  it('agrees to the privacy agreement choosing the resume opens, and says so (live Lockheed Martin)', async () => {
    load();
    const [resume] = eightfold.extract(document);
    const input = resume!.container.querySelector('input[type="file"]')!;
    input.addEventListener('change', () => {
      document.body.insertAdjacentHTML('beforeend', '<div role="dialog">Privacy Notice <button>Cancel</button><button> I Agree </button></div>');
      document.querySelectorAll<HTMLElement>('[role="dialog"] button')[1]!.onclick = () => document.querySelector('[role="dialog"]')!.remove();
    });
    expect(await eightfold.fillFile(resume!, new File(['x'], 'r.pdf'))).toBe('filled');
    expect(resume!.consented).toBe(true);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
  it('an agreement hidden by visibility, not removed, counts as agreed (live Lockheed Martin 2026-12-07)', async () => {
    load();
    const [resume] = eightfold.extract(document);
    const input = resume!.container.querySelector('input[type="file"]')!;
    input.addEventListener('change', () => {
      document.body.insertAdjacentHTML('beforeend', '<div role="dialog">Privacy Notice <button>Cancel</button><button> I Agree </button></div>');
      const d = document.querySelector<HTMLElement>('[role="dialog"]')!;
      let agreed = false;
      // jsdom has no checkVisibility: this one answers as Chrome does for visibility:hidden.
      d.checkVisibility = (o?: CheckVisibilityOptions) => !(agreed && o?.visibilityProperty);
      d.querySelectorAll<HTMLElement>('button')[1]!.onclick = () => { agreed = true; };
    });
    expect(await eightfold.fillFile(resume!, new File(['x'], 'r.pdf'))).toBe('filled');
    expect(resume!.consented).toBe(true);
  });
});
