// Breakage canary: captures each hosted platform's live application page again (test/platforms/platforms.ts), for
// hosted.test.ts to check in place of the saved fixtures (CANARY_DIR). Run weekly by .github/workflows/canary.yml.
// shortcut: a posting that closed fails like a redesign; replace its URL and fixture when one does.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { PLATFORMS } from '../test/platforms/platforms.ts';

const dir = process.env.CANARY_DIR ?? 'canary';
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch();
const failed: string[] = [];
// CANARY_ONLY=teamtailor,paycom: just those.
const only = process.env.CANARY_ONLY?.split(',');
for (const { id, url } of PLATFORMS.filter((p) => !p.session && (!only || only.includes(p.id)))) {
  const page = await browser.newPage();
  try {
    // Not 'networkidle': analytics keep many of these pages busy for good. The form's first box, then a moment.
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForSelector('input, select, textarea', { timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(2000);
    // A job page whose form opens from its Apply button (the fixtures were saved after pressing it).
    if (await page.locator('input:visible, select:visible, textarea:visible').count() < 3) {
      const apply = page.locator('a:visible, button:visible, [role="button"]:visible, sdf-button:visible').filter({ hasText: /^\s*(apply|i'?m interested)\b/i }).first();
      if (await apply.count()) {
        await apply.click().catch(() => {});
        await page.waitForSelector('input:visible', { timeout: 20_000 }).catch(() => {});
        await page.waitForTimeout(2000);
      }
    }
    // ADP Workforce Now opens the form under a privacy notice; the add-on presses its Consent & Continue, so does this.
    const consent = page.locator('sdf-button[aria-label="Consent & Continue"]:visible').first();
    if (await consent.count()) {
      await consent.click().catch(() => {});
      await page.waitForSelector('input:visible', { timeout: 20_000 }).catch(() => {});
      await page.waitForTimeout(3000);
    }
    // As the fixtures were saved: open shadow roots kept (as <template shadowrootmode>), frames left out.
    const html = await page.evaluate(() => {
      const roots: ShadowRoot[] = [];
      const walk = (n: ParentNode) => { for (const el of n.querySelectorAll('*')) if (el.shadowRoot) { roots.push(el.shadowRoot); walk(el.shadowRoot); } };
      walk(document);
      for (const f of document.querySelectorAll('iframe')) f.remove();
      return document.body.getHTML({ shadowRoots: roots });
    });
    writeFileSync(`${dir}/real-${id}-apply.html`, html);
  } catch (e) {
    failed.push(`${id}: ${e instanceof Error ? e.message.split('\n')[0] : e}`);
  } finally {
    await page.close();
  }
}
await browser.close();
if (failed.length) { console.error(`Not captured:\n${failed.join('\n')}`); process.exitCode = 1; }
