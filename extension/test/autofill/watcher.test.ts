import { describe, it, expect, vi } from 'vitest';
import { startWatcher } from '../../src/autofill/watcher';
import { workday } from '../../src/workday/adapter';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('startWatcher', () => {
  it('fires once per new step, not on unrelated mutations', async () => {
    document.body.innerHTML = '<h2 data-automation-id="pageHeader">My Information</h2>';
    const onStep = vi.fn();
    const stop = startWatcher(document, workday, onStep, 10);
    expect(onStep).not.toHaveBeenCalled();                    // no fields yet
    document.body.insertAdjacentHTML('beforeend', '<div data-automation-id="formField-a"><label>A</label><input></div>');
    await sleep(40);
    expect(onStep).toHaveBeenCalledTimes(1);
    document.body.insertAdjacentHTML('beforeend', '<div>noise</div>');
    await sleep(40);
    expect(onStep).toHaveBeenCalledTimes(1);
    document.querySelector('[data-automation-id="pageHeader"]')!.textContent = 'My Experience';
    await sleep(40);
    expect(onStep).toHaveBeenCalledTimes(2);
    stop();
  });
  it('sees a form shown in place by its style, and a form in a swapped-in <body> (live Freshteam, Pinpoint)', async () => {
    document.body.innerHTML = '<h2 data-automation-id="pageHeader">Apply</h2><div id="f" style="display:none"><div data-automation-id="formField-a"><label>A</label><input></div></div>';
    const onStep = vi.fn();
    const shown = { ...workday, isFormPage: (d: Document) => d.getElementById('f')?.style.display !== 'none' && workday.isFormPage(d) };
    const stop = startWatcher(document, shown, onStep, 10);
    expect(onStep).not.toHaveBeenCalled();
    document.getElementById('f')!.style.display = 'block';
    await sleep(40);
    expect(onStep).toHaveBeenCalledTimes(1);
    const body = document.createElement('body');
    body.innerHTML = '<h2 data-automation-id="pageHeader">Apply: step 2</h2><div id="f"><div data-automation-id="formField-b"><label>B</label><input></div></div>';
    document.documentElement.replaceChild(body, document.body);
    await sleep(40);
    expect(onStep).toHaveBeenCalledTimes(2);
    stop();
  });
});
