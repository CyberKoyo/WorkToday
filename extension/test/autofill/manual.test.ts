import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { startManual } from '../../src/autofill/manual';
import { mountBanner, mounted } from '../../src/autofill/mount';
import { ARM_MS } from '../../src/autofill/banner';
import { getLoopStatus, saveProfile } from '../../src/storage/store';
import { emptyProfile } from '../../src/profile/profile';
import type { AtsAdapter } from '../../src/ats/types';

// Chrome's IntersectionObserver v2: the banner is seen, so a settled press counts (happy-dom has none).
vi.stubGlobal('IntersectionObserver', class {
  constructor(private cb: (e: Array<{ isVisible?: boolean }>) => void) {}
  observe() { queueMicrotask(() => this.cb([{ isVisible: true }])); }
  unobserve() {}
  disconnect() {}
});
const banners = () => document.querySelectorAll('#wf-banner-host');
const msg = () => banners()[0]!.shadowRoot!.querySelector('.msg')!.textContent;
const press = (sel: string) => banners()[0]!.shadowRoot!.querySelector<HTMLButtonElement>(sel)!.click();
const FORM = `<form id="apply"><label for="fn">First name</label><input id="fn"><label for="em">Email</label><input id="em"></form>`;

// The banner's shadow root is closed to the page; these tests read it as if it were open.
const attach = Element.prototype.attachShadow;
const openShadows = () => vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init: ShadowRootInit) { return attach.call(this, { ...init, mode: 'open' }); });

beforeEach(async () => {
  vi.restoreAllMocks();
  openShadows();
  fakeBrowser.reset();
  delete (globalThis as { __wfMounted?: unknown }).__wfMounted;
  // A fresh <body> detaches watchers left by earlier tests.
  document.documentElement.replaceChild(document.createElement('body'), document.body);
  await saveProfile({ ...emptyProfile(), firstName: 'Ada', reviewed: true });
  fakeBrowser.runtime.onMessage.addListener((m: { type: string }, _s: unknown, send: (r: unknown) => void) => { if (m.type !== 'fill-allowed') return undefined; send({ ok: true }); return true; }); // the background's daily limit
});

describe('toolbar button', () => {
  it('offers Auto-fill on an unlisted site with a form, once per press', async () => {
    document.body.innerHTML = FORM;
    startManual();
    await vi.waitFor(() => expect(banners()).toHaveLength(1));
    expect(mounted()!.adapter.id).toBe('generic');
    startManual();
    startManual();
    await new Promise((r) => setTimeout(r, 20));
    expect(banners()).toHaveLength(1);
  });

  it("runs the popup's loop on a page with filter boxes, with no banner, reporting to the popup", async () => {
    await new Promise((r) => setTimeout(r, 600)); // the last test's watcher (debounced 500ms) reads document.body too
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue({ ok: true, known: [] } as never); // loop-start: allowed
    document.body.innerHTML = '<label for="q">Search jobs</label><input id="q"><label for="l">Location</label><input id="l">';
    (globalThis as { __wfLoop?: boolean }).__wfLoop = true;
    startManual();
    await vi.waitFor(async () => expect(await getLoopStatus()).toMatchObject({ running: false, text: 'No Apply buttons found on this page.' }), 6000);
    expect(banners()).toHaveLength(0);
  }, 10000);

  it('stays out of a frame whose lone form is not an application (newsletter, chat)', async () => {
    vi.spyOn(window, 'top', 'get').mockReturnValue({} as Window);
    document.body.innerHTML = '<form><label for="em">Email</label><input id="em"><button>Send</button></form>';
    startManual();
    await new Promise((r) => setTimeout(r, 20));
    expect(banners()).toHaveLength(0);
    expect(mounted()).toBeUndefined();
  });

  it('answers the press on a page with no form', async () => {
    document.body.innerHTML = '<p>Thanks for applying.</p>';
    startManual();
    await vi.waitFor(() => expect(banners()).toHaveLength(1));
    await new Promise((r) => setTimeout(r, ARM_MS + 50)); // a press counts once the banner has settled
    press('.primary');
    // Auto-fill first waits up to 4s for a step still rendering its fields.
    await vi.waitFor(() => expect(msg()).toBe('Found nothing to fill on this page.'), 6000);
  }, 10000);

  it("leaves the press to a supported ATS's frame when the page itself has no form (live Medpace iCIMS: two banners)", async () => {
    document.body.innerHTML = '<p>Medpace</p><iframe src="https://uscareers-medpace.icims.com/jobs/14180/x/candidate?in_iframe=1"></iframe>';
    (globalThis as { __wfAutoFill?: boolean }).__wfAutoFill = true;
    startManual();
    await new Promise((r) => setTimeout(r, 300));
    expect(banners()).toHaveLength(0);
    expect(mounted()).toBeUndefined();
  });
  it('still answers a press on a page with no form whose frames are no job site (an ad)', async () => {
    document.body.innerHTML = '<p>Thanks for applying.</p><iframe src="https://ads.example.com/x"></iframe>';
    startManual();
    await vi.waitFor(() => expect(banners()).toHaveLength(1));
  });
  it('runs Auto-fill without a press when the shortcut set the flag, and only once', async () => {
    document.body.innerHTML = '<p>Thanks for applying.</p>';
    (globalThis as { __wfAutoFill?: boolean }).__wfAutoFill = true;
    startManual();
    expect((globalThis as { __wfAutoFill?: boolean }).__wfAutoFill).toBeUndefined();
    await vi.waitFor(() => expect(msg()).toBe('Found nothing to fill on this page.'), 6000);
  }, 10000);

  it('a page element named __wfAutoFill or __wfMounted is not our flag (Chrome named properties; audit run-2 #7)', async () => {
    document.body.innerHTML = `${FORM}<div id="__wfAutoFill" hidden></div><div id="__wfMounted" hidden></div>`;
    // Chrome's isolated world: element ids show on the global through its prototype, and delete cannot remove them.
    const proto = Object.getPrototypeOf(globalThis) as object;
    // Assigning one, as mount.ts does, makes an own property in front of it, as in Chrome.
    for (const id of ['__wfAutoFill', '__wfMounted']) {
      Object.defineProperty(proto, id, { get: () => document.getElementById(id), configurable: true,
        set(v) { Object.defineProperty(globalThis, id, { value: v, writable: true, configurable: true }); } });
    }
    try {
      expect(mounted()).toBeUndefined();
      startManual();
      await vi.waitFor(() => expect(banners()).toHaveLength(1));
      await new Promise((r) => setTimeout(r, 50));
      expect(msg()).toBe('Fill this page from your profile?');
      expect(document.querySelector<HTMLInputElement>('#fn')!.value).toBe('');
    } finally {
      for (const id of ['__wfAutoFill', '__wfMounted']) delete (proto as Record<string, unknown>)[id];
    }
  });
  it('brings back a dismissed banner on a supported site instead of adding a generic one', async () => {
    document.body.innerHTML = FORM;
    const site: AtsAdapter = {
      id: 'greenhouse', detect: () => true, isFormPage: () => true, stepKey: () => 'step', extract: () => [],
      fill: vi.fn(), fillFile: vi.fn(), ensureGroups: vi.fn(),
    };
    mountBanner(site);
    await vi.waitFor(() => expect(banners()).toHaveLength(1));
    press('.close');
    expect(banners()).toHaveLength(0);
    startManual();
    await vi.waitFor(() => expect(banners()).toHaveLength(1));
    expect(mounted()!.adapter).toBe(site);
  });
  // The tests below move the page to other addresses and leave banners watching it: they go last.
  it('the job loop leaves a third-party frame at an Oracle-looking path alone (audit run-2 #9)', async () => {
    (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL('https://ads.attacker.example/hcmUI/CandidateExperience/en/sites/x/job/1/apply/section/1');
    vi.spyOn(window, 'top', 'get').mockReturnValue({ get location(): Location { throw new DOMException('cross-origin'); } } as unknown as Window);
    document.body.innerHTML = FORM;
    const { oracle } = await import('../../src/oracle/adapter');
    const m = mountBanner(oracle);
    await expect(m.loopStep(false)).resolves.toBeNull();
    expect(document.querySelector<HTMLInputElement>('#fn')!.value).toBe('');
  });
  it("the popup's Loop jobs flag starts the loop once, its refusal reported to the popup", async () => {
    (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL('https://jobs.example/search');
    document.body.innerHTML = '<ul><li><a href="https://jobs.example/1">Apply</a></li></ul>';
    const sent = vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValue({ ok: false, message: 'Allow all sites first.' } as never);
    (globalThis as { __wfLoop?: boolean }).__wfLoop = true;
    startManual();
    expect((globalThis as { __wfLoop?: boolean }).__wfLoop).toBeUndefined();
    await vi.waitFor(() => expect(sent).toHaveBeenCalledWith({ type: 'loop-start' }));
    await vi.waitFor(async () => expect((await getLoopStatus())?.text).toMatch(/Allow all sites first/));
    expect(banners()).toHaveLength(0);
  });
  it("the shortcut or popup fills another site's frame only when it is a supported ATS; otherwise it offers", async () => {
    vi.spyOn(window, 'top', 'get').mockReturnValue({ get location(): Location { throw new DOMException('cross-origin'); } } as unknown as Window);
    (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL('https://ads.example/careers/apply');
    document.body.innerHTML = FORM;
    (globalThis as { __wfAutoFill?: boolean }).__wfAutoFill = true;
    startManual();
    await vi.waitFor(() => expect(banners()).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(msg()).toBe('Fill this page from your profile?');
  });
});
