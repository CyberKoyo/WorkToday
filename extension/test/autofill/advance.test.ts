import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { blankRequired, complete, nextButton, markAdvance, advancePending, clearAdvance, watchManualNext, noteFilled } from '../../src/autofill/advance';
import type { AutofillReport } from '../../src/autofill/runAutofill';

// jsdom lays nothing out; a control is on screen unless an ancestor hides it.
beforeEach(() => {
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
    return (this.closest('[style*="display: none"]') ? [] : [{}]) as unknown as DOMRectList;
  });
});
afterEach(() => { vi.restoreAllMocks(); clearAdvance(); });

const report = (r: Partial<AutofillReport>): AutofillReport => ({ filled: 2, skipped: 0, attention: [], missed: [], ...r });

describe('complete', () => {
  it('only when nothing is left for the applicant', () => {
    expect(complete(report({}))).toBe(true);
    expect(complete(report({ filled: 0, skipped: 3 }))).toBe(true); // a step already filled
    expect(complete(report({ attention: [{} as never] }))).toBe(false);
    expect(complete(report({ missed: ['Cobol'] }))).toBe(true); // a skill the catalog lacks; anything else is also in attention
    expect(complete(report({ answerError: 'limit' }))).toBe(false);
    expect(complete(report({ reloading: true }))).toBe(false);
    expect(complete(report({ filled: 0 }))).toBe(false); // no fields: not a step we filled
  });
});

describe('blankRequired', () => {
  it('finds an empty required box, also one inside a shadow root (live ADP tax opt-out)', () => {
    document.body.innerHTML = '<input required value="x"><select aria-required="true"><option value="a" selected>a</option></select><input type="radio" required>';
    expect(blankRequired(document)).toBe(false);
    const host = document.createElement('div');
    document.body.append(host);
    host.attachShadow({ mode: 'open' }).innerHTML = '<input aria-required="true">';
    expect(blankRequired(document)).toBe(true);
    host.shadowRoot!.querySelector('input')!.value = 'Ada';
    expect(blankRequired(document)).toBe(false);
  });
  it("a Workday pick list's empty search box counts as filled once a choice shows as a chip (live NVIDIA)", () => {
    const list = (chip: string) => `<div data-automation-id="multiSelectContainer"><div data-automation-id="multiselectInputContainer">${chip}
      <div><input aria-required="true" data-uxi-widget-type="selectinput" value=""></div></div></div>`;
    document.body.innerHTML = list('<div data-automation-id="selectedItem">NVIDIA.COM</div>');
    expect(blankRequired(document)).toBe(false);
    document.body.innerHTML = list('');
    expect(blankRequired(document)).toBe(true);
  });
  it('an optional, disabled or hidden empty box does not count', () => {
    document.body.innerHTML = '<input><input required disabled><input required style="display:none">';
    expect(blankRequired(document)).toBe(false);
  });
});

describe('nextButton', () => {
  it('finds Next / Save and Continue', () => {
    document.body.innerHTML = '<button>Back</button><button data-automation-id="pageFooterNextButton">Save and Continue</button>';
    expect(nextButton(document)?.textContent).toBe('Save and Continue');
    document.body.innerHTML = '<input type="submit" value="Next">';
    expect(nextButton(document)).toBe(document.querySelector('input'));
  });
  it("SmartRecruiters' spl-button, never its Submit (live Western Digital)", () => {
    document.body.innerHTML = '<spl-button type="primary"><span>Submit</span></spl-button><spl-button type="primary"><span>Next</span></spl-button>';
    expect(nextButton(document)).toBe(document.querySelectorAll('spl-button')[1]);
  });
  it('never the final submit, a hidden or a disabled button', () => {
    document.body.innerHTML = `<button>Submit</button><button>Submit Application</button><input type="submit" value="Finish Later">
      <button>Apply</button><div style="display: none;"><button>Continue</button></div><button disabled>Next</button>`;
    expect(nextButton(document)).toBeNull();
  });
});

describe('advance marker', () => {
  it('set, read and cleared', () => {
    expect(advancePending()).toBe(false);
    markAdvance();
    expect(advancePending()).toBe(true);
    clearAdvance();
    expect(advancePending()).toBe(false);
  });
});

describe('advance marker, out of the page\'s reach', () => {
  it('a page writing its own sessionStorage does not start Auto-fill', () => {
    clearAdvance();
    sessionStorage.setItem('wf:auto-advance', String(Date.now()));
    expect(advancePending()).toBe(false);
  });
  it('outlives the page in extension storage, for the step Next loads', async () => {
    await markAdvance();
    vi.resetModules();
    const next = await import('../../src/autofill/advance'); // the page Next loaded
    await next.advanceLoaded;
    expect(next.advancePending()).toBe(true);
    await next.clearAdvance();
  });
});

// happy-dom has no isTrusted: say what each click is.
let trusted = true;
Object.defineProperty(Event.prototype, 'isTrusted', { get: () => trusted, configurable: true });

describe('watchManualNext', () => {
  it("a page script's click on Next is not the applicant's", () => {
    clearAdvance();
    document.body.innerHTML = '<button id="n">Next</button>';
    watchManualNext(document);
    trusted = false;
    document.querySelector<HTMLElement>('#n')!.click();
    trusted = true;
    expect(advancePending()).toBe(false);
  });
  it("before Auto-fill has run on the page, the applicant's click on the page's own Continue marks nothing (audit run-2 #5)", () => {
    clearAdvance();
    document.body.innerHTML = '<div class="cookies"><button id="c">Continue</button></div>';
    watchManualNext(document);
    document.querySelector<HTMLElement>('#c')!.click();
    expect(advancePending()).toBe(false);
  });
  it("the applicant's own Next marks the step to fill itself; Submit never does", () => {
    clearAdvance();
    document.body.innerHTML = '<button id="s"><span>Submit</span></button><button id="n"><span>Save and Continue</span></button>';
    watchManualNext(document);
    noteFilled();
    document.querySelector<HTMLElement>('#s span')!.click();
    expect(advancePending()).toBe(false);
    document.querySelector<HTMLElement>('#n span')!.click();
    expect(advancePending()).toBe(true);
    clearAdvance();
  });
});
