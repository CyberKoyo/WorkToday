// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { fillFormPasswords } from '../../src/autofill/fillCurrentPage';

// happy-dom has no layout: every box counts as shown unless display:none says otherwise.
vi.mock('../../src/autofill/advance', async (orig) => ({ ...(await orig<object>()), shown: (el: HTMLElement) => el.style.display !== 'none' }));

describe('fillFormPasswords (Avature: the application form creates the account)', () => {
  const form = () => {
    document.body.innerHTML = '<form><input id="p" type="password"><input id="c" type="password"><input id="h" type="password" style="display:none"></form>';
    return (id: string) => (document.getElementById(id) as HTMLInputElement).value;
  };
  it('types the saved password into the shown boxes', async () => {
    const v = form();
    expect(await fillFormPasswords(document, async () => 's3cret')).toBe(true);
    expect([v('p'), v('c'), v('h')]).toEqual(['s3cret', 's3cret', '']);
  });
  it('without a saved password, says the step cannot be sent', async () => {
    form();
    expect(await fillFormPasswords(document, async () => '')).toBe(false);
  });
  it('leaves the boxes alone once the applicant typed a password of their own', async () => {
    const v = form();
    (document.getElementById('p') as HTMLInputElement).value = 'mine';
    expect(await fillFormPasswords(document, async () => 's3cret')).toBe(true);
    expect([v('p'), v('c')]).toEqual(['mine', '']);
  });
});
