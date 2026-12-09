import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ARM_MS, setDetails, showBanner } from '../../src/autofill/banner';

// Chrome's IntersectionObserver v2 reports whether the box is seen; happy-dom has none. `visible` undefined is Firefox.
let visible: boolean | undefined = true;
const modelObserver = () => vi.stubGlobal('IntersectionObserver', class {
  constructor(private cb: (e: Array<{ isVisible?: boolean }>) => void) {}
  observe() { queueMicrotask(() => this.cb([{ isVisible: visible }])); }
  unobserve() {}
  disconnect() {}
});

// A press counts only once the banner has been on screen for ARM_MS (clickjacking guard).
const armed = () => new Promise((r) => setTimeout(r, ARM_MS + 50));

const btn = (host: HTMLElement, sel: string) => host.shadowRoot!.querySelector<HTMLButtonElement>(sel)!;
const msg = (host: HTMLElement) => host.shadowRoot!.querySelector('.msg')!.textContent;

// The banner's shadow root is closed to the page; these tests read it as if it were open.
const attach = Element.prototype.attachShadow;
const openShadows = () => vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init: ShadowRootInit) { return attach.call(this, { ...init, mode: 'open' }); });

describe('banner', () => {
  beforeEach(() => { openShadows(); modelObserver(); });
  afterEach(() => { vi.restoreAllMocks(); visible = true; });
  it('is closed to page script', () => {
    vi.restoreAllMocks(); // the real attachShadow
    const onFill = vi.fn().mockResolvedValue('');
    const { host, shadow } = showBanner({ needsSetup: false, onFill, onSetup: vi.fn(), onDismiss: vi.fn() });
    expect(host.shadowRoot).toBeNull(); // what a page script sees
    expect(shadow.querySelector('.primary')!.textContent).toBe('Auto-fill');
  });
  it('asks which resume to upload only when there are several, and keeps the pick', () => {
    const one = showBanner({ needsSetup: false, onFill: vi.fn(), onSetup: vi.fn(), onDismiss: vi.fn(), resumes: ['a.pdf'] });
    expect(one.host.shadowRoot!.querySelector<HTMLElement>('.pick')!.hidden).toBe(true);
    expect(getComputedStyle(one.host.shadowRoot!.querySelector<HTMLElement>('.pick')!).display).toBe('none'); // live: .pick's display:block showed it anyway
    const onResume = vi.fn();
    const { host } = showBanner({ needsSetup: false, onFill: vi.fn(), onSetup: vi.fn(), onDismiss: vi.fn(), resumes: ['swe.pdf', 'data.pdf'], resume: 'data.pdf', onResume });
    const pick = host.shadowRoot!.querySelector<HTMLElement>('.pick')!;
    const select = pick.querySelector('select')!;
    expect(pick.hidden).toBe(false);
    expect([...select.options].map((o) => o.textContent)).toEqual(['Choose…', 'swe.pdf', 'data.pdf']);
    expect(select.value).toBe('data.pdf');
    select.value = 'swe.pdf';
    select.dispatchEvent(new Event('change'));
    expect(onResume).toHaveBeenCalledWith('swe.pdf');
  });
  it('Auto-fill runs onFill and shows its summary', async () => {
    const onFill = vi.fn().mockResolvedValue('Filled 3 fields.');
    const { host } = showBanner({ needsSetup: false, onFill, onSetup: vi.fn(), onDismiss: vi.fn() });
    expect(btn(host, '.primary').textContent).toBe('Auto-fill');
    await armed();
    btn(host, '.primary').click();
    await vi.waitFor(() => expect(msg(host)).toBe('Filled 3 fields.'));
  });
  it('after a fill, Copy details puts what the reader saw on the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const { host } = showBanner({ needsSetup: false, onFill: async () => { setDetails('wf-0 checkbox* key=null -> filled | I agree'); return 'Filled 1 fields.'; }, onSetup: vi.fn(), onDismiss: vi.fn() });
    expect(btn(host, '.copy').hidden).toBe(true);
    await armed();
    btn(host, '.primary').click();
    await vi.waitFor(() => expect(btn(host, '.copy').hidden).toBe(false));
    btn(host, '.copy').click();
    await vi.waitFor(() => expect(btn(host, '.copy').textContent).toBe('Copied'));
    expect(writeText).toHaveBeenCalledWith('wf-0 checkbox* key=null -> filled | I agree');
    vi.unstubAllGlobals();
  });
  it('shows error message on failure and re-enables', async () => {
    const { host } = showBanner({ needsSetup: false, onFill: vi.fn().mockRejectedValue(new Error('Busy')), onSetup: vi.fn(), onDismiss: vi.fn() });
    await armed();
    btn(host, '.primary').click();
    await vi.waitFor(() => expect(msg(host)).toBe('Busy'));
    expect(btn(host, '.primary').disabled).toBe(false);
  });
  it('ignores a press before the banner has settled, and one while the page fades it', async () => {
    const onFill = vi.fn().mockResolvedValue('Filled 3 fields.');
    const { host } = showBanner({ needsSetup: false, onFill, onSetup: vi.fn(), onDismiss: vi.fn() });
    btn(host, '.primary').click(); // the box popped up under a click meant for the page
    expect(onFill).not.toHaveBeenCalled();
    expect(msg(host)).toMatch(/^Press again/);
    await armed();
    document.body.style.opacity = '0.1'; // a decoy shows through a faded banner
    btn(host, '.primary').click();
    expect(onFill).not.toHaveBeenCalled();
    document.body.style.opacity = '';
    await armed();
    btn(host, '.primary').click();
    await vi.waitFor(() => expect(msg(host)).toBe('Filled 3 fields.'));
  });
  it('a refused press looks again: a stale "not visible" report does not refuse every later press', async () => {
    visible = false; // Chrome reported the box hidden and then never reported it shown again
    const onFill = vi.fn().mockResolvedValue('Filled 3 fields.');
    const { host } = showBanner({ needsSetup: false, onFill, onSetup: vi.fn(), onDismiss: vi.fn() });
    await armed();
    btn(host, '.primary').click();
    expect(onFill).not.toHaveBeenCalled();
    visible = true; // the fresh observation the refused press asks for sees the box
    btn(host, '.primary').click(); // too soon: the guard waits ARM_MS after the box is seen
    expect(onFill).not.toHaveBeenCalled();
    await armed();
    btn(host, '.primary').click();
    await vi.waitFor(() => expect(msg(host)).toBe('Filled 3 fields.'));
  });
  // That page CSS cannot restyle the host (its inline !important wins) was checked in Chromium 157 and Firefox 160:
  // happy-dom ranks a stylesheet's !important above it.
  it('starts over when page script restyles the banner', async () => {
    const onFill = vi.fn().mockResolvedValue('ok');
    const { host } = showBanner({ needsSetup: false, onFill, onSetup: vi.fn(), onDismiss: vi.fn() });
    await armed();
    host.style.setProperty('transform', 'translateY(-40px)'); // slid under the cursor at the last moment
    await Promise.resolve(); // the MutationObserver's turn
    btn(host, '.primary').click();
    expect(onFill).not.toHaveBeenCalled();
  });
  it('Firefox (no occlusion report): a press in the page never runs Auto-fill or Loop jobs (audit run-2 #6)', async () => {
    visible = undefined;
    const onFill = vi.fn().mockResolvedValue('Filled 3 fields.');
    const onLoop = vi.fn().mockResolvedValue('Done.');
    const { host } = showBanner({ needsSetup: false, onFill, onLoop, onSetup: vi.fn(), onDismiss: vi.fn() });
    await armed();
    btn(host, '.primary').click();
    expect(msg(host)).toMatch(/cannot tell whether the page is covering/);
    btn(host, '.loop').click();
    await new Promise((r) => setTimeout(r, 20));
    expect(onFill).not.toHaveBeenCalled();
    expect(onLoop).not.toHaveBeenCalled();
  });
  it('autoFill runs the fill without a click', async () => {
    const onFill = vi.fn().mockResolvedValue('Filled 3 fields.');
    const { host } = showBanner({ needsSetup: false, onFill, onSetup: vi.fn(), onDismiss: vi.fn(), autoFill: true });
    await vi.waitFor(() => expect(msg(host)).toBe('Filled 3 fields.'));
    expect(onFill).toHaveBeenCalledTimes(1);
  });
  it('offers the dashboard beside Auto-fill', () => {
    const onSetup = vi.fn();
    const { host } = showBanner({ needsSetup: false, onFill: vi.fn(), onSetup, onDismiss: vi.fn() });
    btn(host, '.link').click();
    expect(onSetup).toHaveBeenCalledTimes(1);
    expect(btn(showBanner({ needsSetup: true, onFill: vi.fn(), onSetup, onDismiss: vi.fn() }).host, '.link').hidden).toBe(true);
  });
  it('setup mode', () => {
    const onSetup = vi.fn();
    const { host } = showBanner({ needsSetup: true, onFill: vi.fn(), onSetup, onDismiss: vi.fn() });
    btn(host, '.primary').click();
    expect(onSetup).toHaveBeenCalled();
  });
  it('dismiss removes', () => {
    const onDismiss = vi.fn();
    const { host } = showBanner({ needsSetup: false, onFill: vi.fn(), onSetup: vi.fn(), onDismiss });
    btn(host, '.close').click();
    expect(host.isConnected).toBe(false);
    expect(onDismiss).toHaveBeenCalled();
  });
  it('framed banner is prepended and static', () => {
    document.body.innerHTML = '<form id="f"></form>';
    const { host } = showBanner({ needsSetup: false, onFill: vi.fn(), onSetup: vi.fn(), onDismiss: vi.fn(), framed: true });
    expect(document.body.firstElementChild).toBe(host);
    expect(host.shadowRoot!.querySelector('.box')!.classList.contains('framed')).toBe(true);
    expect(host.shadowRoot!.querySelector('strong')!.textContent).toBe('workToday');
  });
  it('notice only (a listing page): the warning, no Auto-fill', () => {
    const onFill = vi.fn();
    const { host } = showBanner({ needsSetup: false, onFill, onSetup: vi.fn(), onDismiss: vi.fn(), notice: 'You applied to this job before:', noticeOnly: true });
    const shadow = host.shadowRoot!;
    expect(shadow.querySelector<HTMLElement>('.primary')!.hidden).toBe(true);
    expect(shadow.querySelector<HTMLElement>('.seen')!.hidden).toBe(false);
    expect(shadow.querySelector('.msg')!.textContent).toBe('Before you apply:');
  });
  it('shows past applications this job may be, and nothing when there are none', () => {
    const seen = (notice?: string) => {
      const { host } = showBanner({ needsSetup: false, onFill: vi.fn(), onSetup: vi.fn(), onDismiss: vi.fn(), notice });
      return host.shadowRoot!.querySelector<HTMLElement>('.seen')!;
    };
    expect(seen('You may have applied here before:\n• Analyst at Acme (2026-01-02, Rejected)').hidden).toBe(false);
    expect(seen().hidden).toBe(true);
  });
});

