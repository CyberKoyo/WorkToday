import { asksIdentity } from '../generic/adapter';
import { unlistedAdapter } from './auto';
import { atsAt } from '../ats/matches';
import { mounted, mountBanner } from './mount';

// Set by the extension just before it injects this script (background/injectManual.ts `flagged`): the shortcut and the
// popup's Auto-fill run it, not only offer it; the popup's Loop jobs starts the loop on this board.
const AUTO = '__wfAutoFill';
const LOOP = '__wfLoop';

/** Toolbar button: offer Auto-fill on this page, whatever the site. The shortcut also runs it. */
export function startManual(): void {
  const holder = globalThis as { [AUTO]?: boolean; [LOOP]?: boolean };
  // Chrome shows page elements on the isolated world's global (id="__wfAutoFill" is a named property, on the prototype):
  // only our own `true` counts.
  const own = (k: typeof AUTO | typeof LOOP) => Object.hasOwn(holder, k) && holder[k] === true;
  // Run at once only in the tab's own page, a frame of its site, or a supported ATS framed in it (Greenhouse on a company
  // page); another site's frame (an ad with a name box) only offers it, as before the press.
  const sameSite = (() => { try { return window.top!.location.origin === location.origin; } catch { return false; } })();
  const auto = own(AUTO) && (window === window.top || sameSite || !!atsAt(location.href));
  const loop = own(LOOP) && window === window.top; // the board is the tab's own page
  delete holder[AUTO]; // one press, one fill: a later toolbar click only offers it
  delete holder[LOOP];
  const known = mounted(); // a supported site, or the button pressed before
  const adapter = known?.adapter ?? unlistedAdapter();
  const isForm = adapter.isFormPage(document);
  // Ads, chat widgets and newsletter boxes in other frames stay quiet: a frame mounts only for a supported site or a form
  // that opens like an application (the job loop polls every frame this script reaches).
  if (window !== window.top && !(isForm && (known || asksIdentity(document)))) return;
  // The form sits in a supported ATS's frame (iCIMS frames its own; Greenhouse on a company page): that frame answers the
  // press, so the page around it adds no second banner saying it found nothing (live Medpace iCIMS).
  if (window === window.top && !isForm && !loop && [...document.querySelectorAll('iframe')].some((f) => atsAt(f.src))) return;
  const m = known ?? mountBanner(adapter);
  // A fresh mount already showed the banner if it saw a form; otherwise answer the press anyway.
  if (!known && isForm && !auto && !loop) return;
  // A banner from before the extension was reloaded or updated cannot reach it any more: start over in its place.
  m.show(auto, loop).catch(() => {
    document.getElementById('wf-banner-host')?.remove();
    void mountBanner(adapter).show(auto, loop);
  });
}
