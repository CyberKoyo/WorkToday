// The job posting's own text, for essay drafts and cover letters on systems that move the form away from the posting
// (Workday, iCIMS, Oracle, SmartRecruiters, Lever). Same sources as the location (location.ts): the ATS's job API on
// the form's own site, the page's schema.org JobPosting, the posting page the form was reached from.
import { arr, avatureFields, getJson, isObj, oracleApi, postingUrl, postings, smartRecruitersApi, workdayApi } from './location';

const MAX = 8000;
const str = (v: unknown) => (typeof v === 'string' ? v : '');
/** HTML (as job APIs give it) to its text. Posting data often escapes its HTML once more (`&lt;p&gt;`): read that too. */
const once = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '';
const text = (html: string) => { const t = once(html); return (/<\/?[a-z][^>]*>/i.test(t) ? once(t) : t).replace(/\s+/g, ' ').trim(); };

async function fromApi(u: URL, f: typeof fetch): Promise<string> {
  const wd = workdayApi(u);
  if (wd) {
    const i = (await getJson(f, wd))?.jobPostingInfo;
    return isObj(i) ? [str(i.title), text(str(i.jobDescription))].filter(Boolean).join('\n') : '';
  }
  const sr = smartRecruitersApi(u);
  if (sr) {
    const d = await getJson(f, sr);
    const sections = isObj(d?.jobAd) && isObj(d.jobAd.sections) ? d.jobAd.sections : {};
    return [str(d?.name), ...['companyDescription', 'jobDescription', 'qualifications', 'additionalInformation']
      .map((k) => (isObj(sections[k]) ? text(str(sections[k].text)) : ''))].filter(Boolean).join('\n');
  }
  const or = oracleApi(u);
  if (or) {
    const r = arr((await getJson(f, or))?.items)[0] ?? {};
    return [str(r.Title), ...['ExternalDescriptionStr', 'ExternalResponsibilitiesStr', 'ExternalQualificationsStr'].map((k) => text(str(r[k])))]
      .filter(Boolean).join('\n');
  }
  return '';
}

/** The JobPosting's title and description in the page's JSON-LD. */
export function descriptionInDoc(doc: Document): string {
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    let json: unknown;
    try { json = JSON.parse(s.textContent ?? ''); } catch { continue; }
    const p = postings(json).find((x) => str(x.description));
    if (p) return [str(p.title), text(str(p.description))].filter(Boolean).join('\n');
  }
  return '';
}

/** The posting for the form at `url` (its page `doc`), as text; '' when no source has it. */
export async function jobDescription(doc: Document, url: string, f: typeof fetch = fetch): Promise<string> {
  let u: URL;
  try { u = new URL(url); } catch { return ''; }
  const tries = [
    () => fromApi(u, f),
    async () => descriptionInDoc(doc),
    async () => {
      const p = postingUrl(u);
      const res = p ? await f(p) : null;
      return res?.ok ? descriptionInDoc(new DOMParser().parseFromString(await res.text(), 'text/html')) : '';
    },
    async () => (await avatureFields(u, f)).map(([label, value]) => (label ? `${label}: ${value}` : value)).join('\n'),
  ];
  for (const t of tries) {
    const d = await t().catch(() => ''); // a site down or changed costs the draft its context, nothing more
    if (d) return d.slice(0, MAX);
  }
  return '';
}
