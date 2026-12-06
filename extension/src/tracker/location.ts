// Where a job is, for the Applications log. Every source below was checked against a live posting (Nov 2026).
// Runs in the content script: the Workday, Oracle, Dayforce and ADP APIs are on the form's own site, and the
// Greenhouse and SmartRecruiters ones are open to any site, so no host permission is needed.
import { greenhouseApi } from '../greenhouse/posting';

type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const MAX = 300;

/** "Santa Clara", "CA,US", "US" → "Santa Clara, CA, US": repeats and iCIMS' "UNAVAILABLE" placeholders dropped. */
const place = (parts: unknown[]) => [...new Set(parts.flatMap((p) => str(p).split(',')).map((p) => p.trim())
  .filter((p) => p && !/^unavailable$/i.test(p)))].join(', ');
/** Several locations: "Chicago, IL; Atlanta, GA; Remote". */
const places = (locs: unknown[]) => [...new Set(locs.map(str).filter(Boolean))].join('; ');

// schema.org JobPosting (what Google for Jobs reads): Workday, Ashby, Eightfold, JazzHR, iCIMS, Phenom, Lever.
function fromPosting(p: Obj): string {
  const locs = [p.jobLocation].flat().filter(isObj).map((l) => {
    const a = l.address;
    if (!isObj(a)) return str(a) || str(l.name);
    return place([a.addressLocality, a.addressRegion, isObj(a.addressCountry) ? a.addressCountry.name : a.addressCountry]);
  });
  if ([p.jobLocationType].flat().includes('TELECOMMUTE')) locs.push('Remote');
  return places(locs);
}

export const postings = (v: unknown): Obj[] => (Array.isArray(v) ? v.flatMap(postings)
  : !isObj(v) ? [] : v['@graph'] ? postings(v['@graph']) : [v['@type']].flat().includes('JobPosting') ? [v] : []);

/** The page's own posting data: JSON-LD, else Phenom's `phApp.ddo` script (its apply page has no JobPosting). */
export function locationInDoc(doc: Document): string {
  const scripts = [...doc.querySelectorAll('script')];
  for (const s of scripts.filter((s) => s.type === 'application/ld+json')) {
    let json: unknown;
    try { json = JSON.parse(s.textContent ?? ''); } catch { continue; }
    const loc = places(postings(json).map(fromPosting));
    if (loc) return loc;
  }
  for (const s of scripts.filter((s) => /phApp\.ddo\s*=/.test(s.textContent ?? ''))) {
    const m = /"jobLocation"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(s.textContent ?? '');
    try { if (m) return str(JSON.parse(m[1]!)); } catch { /* not a JSON string after all */ }
  }
  return '';
}

export const getJson = async (f: typeof fetch, url: string): Promise<Obj | null> => {
  const res = await f(url, { headers: { accept: 'application/json' } });
  return res.ok ? (res.json() as Promise<Obj>) : null;
};
export const arr = (v: unknown) => (Array.isArray(v) ? v.filter(isObj) : []);

const segsOf = (u: URL) => u.pathname.split('/').filter(Boolean);
const segAfter = (segs: string[], name: string) => (segs.includes(name) ? segs[segs.indexOf(name) + 1] ?? '' : '');

/** Workday: /[en-US/]<site>/job/<location>/<title_req>[/apply…] → /wday/cxs/<tenant>/<site>/job/<location>/<title_req> */
export function workdayApi(u: URL): string {
  const wd = /^([a-z0-9-]+)\.wd\d+\.myworkdayjobs\.com$/.exec(u.hostname.toLowerCase());
  const segs = segsOf(u);
  const j = segs.indexOf('job');
  if (!wd || j < 1) return '';
  const end = segs.indexOf('apply', j);
  return `${u.origin}/wday/cxs/${wd[1]}/${segs[j - 1]}/${segs.slice(j, end < 0 ? undefined : end).join('/')}`;
}
/** SmartRecruiters: /<company>/<id>-<slug>, or the one-click form /oneclick-ui/company/<company>/publication/<uuid> */
export function smartRecruitersApi(u: URL): string {
  if (u.hostname.toLowerCase() !== 'jobs.smartrecruiters.com') return '';
  const segs = segsOf(u);
  const [co, id] = segs[0] === 'oneclick-ui' ? [segAfter(segs, 'company'), segAfter(segs, 'publication')] : [segs[0], /^\d+/.exec(segs[1] ?? '')?.[0]];
  return co && id ? `https://api.smartrecruiters.com/v1/companies/${co}/postings/${id}` : '';
}
/** Oracle, on oraclecloud.com or the employer's own domain: /hcmUI/CandidateExperience/<lang>/sites/<site>/job/<id> */
export function oracleApi(u: URL): string {
  const segs = segsOf(u);
  if (!u.pathname.startsWith('/hcmUI/CandidateExperience/') || !segs.includes('sites') || !segs.includes('job')) return '';
  return `${u.origin}/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails?expand=all&onlyData=true`
    + `&finder=ById;Id=%22${encodeURIComponent(segAfter(segs, 'job'))}%22,siteNumber=${encodeURIComponent(segAfter(segs, 'sites'))}`;
}

/** The ATS's own job API, for those that have one the address leads to. '' for any other site. */
async function fromApi(u: URL, f: typeof fetch): Promise<string> {
  const h = u.hostname.toLowerCase();
  const segs = u.pathname.split('/').filter(Boolean);

  if (/\.wd\d+\.myworkdayjobs\.com$/.test(h)) {
    const api = workdayApi(u);
    if (!api) return '';
    const d = await getJson(f, api);
    const i = isObj(d?.jobPostingInfo) ? d.jobPostingInfo : {};
    return places([i.location, ...(Array.isArray(i.additionalLocations) ? i.additionalLocations : []), i.remoteType]);
  }
  const gh = greenhouseApi(u.href);
  if (gh) {
    const d = await getJson(f, gh);
    return isObj(d?.location) ? str(d.location.name) : '';
  }
  // SmartRecruiters: /<company>/<id>-<slug>, or the one-click form /oneclick-ui/company/<company>/publication/<uuid>
  if (h === 'jobs.smartrecruiters.com') {
    const api = smartRecruitersApi(u);
    if (!api) return '';
    const d = await getJson(f, api);
    const l = isObj(d?.location) ? d.location : {};
    return places([str(l.fullLocation) || place([l.city, l.region, l.country]), l.remote ? 'Remote' : l.hybrid ? 'Hybrid' : '']);
  }
  // Oracle, on oraclecloud.com or the employer's own domain: /hcmUI/CandidateExperience/<lang>/sites/<site>/job/<id>
  if (oracleApi(u)) {
    const d = await getJson(f, oracleApi(u));
    const r = arr(d?.items)[0] ?? {};
    return places([r.PrimaryLocation, ...arr(r.secondaryLocations).map((l) => l.Name), r.WorkplaceType]);
  }
  // Dayforce: /[<lang>/]<namespace>/<site>/jobs/<id>; the posting API wants the site's job board id first.
  if (h === 'jobs.dayforcehcm.com') {
    const j = segs.indexOf('jobs');
    if (j < 2 || !segs[j + 1]) return '';
    const [ns, site, lang] = [segs[j - 2], segs[j - 1], j > 2 ? segs[j - 3] : 'en-US'];
    const ctx = await getJson(f, `${u.origin}/api/geo/${ns}/sitecontext/${ns}/${site}/${lang}`);
    if (typeof ctx?.jobBoardId !== 'number') return '';
    const d = await getJson(f, `${u.origin}/api/geo/${ns}/jobposting/${ns}/${lang}/${ctx.jobBoardId}/${segs[j + 1]}`);
    return places([...arr(d?.postingLocations).map((l) => place([l.cityName, l.stateCode]) || str(l.formattedAddress)),
      d?.hasVirtualLocation ? 'Remote' : '']);
  }
  // ADP Workforce Now: recruitment.html?cid=<client>&jobId=<job>
  if (h === 'workforcenow.adp.com' && u.searchParams.get('cid') && u.searchParams.get('jobId')) {
    const d = await getJson(f, `${u.origin}/mascsr/default/careercenter/public/events/staffing/v1/job-requisitions/`
      + `${encodeURIComponent(u.searchParams.get('jobId')!)}?cid=${encodeURIComponent(u.searchParams.get('cid')!)}&lang=en_US`);
    return places(arr(d?.requisitionLocations).map((l) => (isObj(l.nameCode) ? str(l.nameCode.shortName) : '')
      || (isObj(l.address) ? place([l.address.cityName]) : '')));
  }
  return '';
}

/** Avature: every step carries ?jobId=; the posting is /<portal>/JobDetail?jobId=<id>, with no posting data, only
 *  its own label/value fields ("Location" / "Hong Kong"). */
export function avaturePosting(u: URL): string {
  const id = u.searchParams.get('jobId');
  const portal = segsOf(u)[0];
  return /\.avature\.net$/i.test(u.hostname) && id && portal ? `${u.origin}/${portal}/JobDetail?jobId=${encodeURIComponent(id)}` : '';
}
export async function avatureFields(u: URL, f: typeof fetch): Promise<Array<[string, string]>> {
  const p = avaturePosting(u);
  const res = p ? await f(p) : null;
  if (!res?.ok) return [];
  const d = new DOMParser().parseFromString(await res.text(), 'text/html');
  const t = (e: Element | null) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
  return [...d.querySelectorAll('.article__content__view__field')]
    .map((e): [string, string] => [t(e.querySelector('.article__content__view__field__label')), t(e.querySelector('.article__content__view__field__value')) || t(e)]);
}

/** The posting page a form step was reached from, where the form itself carries no posting data. */
export function postingUrl(u: URL): string {
  // iCIMS: /jobs/<id>/<slug>/candidate… → the posting, which sits in the ?in_iframe=1 frame.
  const ic = /(^|\.)icims\.com$/.test(u.hostname) && /^\/jobs\/\d+\/[^/]+\//.exec(u.pathname);
  if (ic) return /\/job$/.test(u.pathname) ? '' : `${u.origin}${ic[0]}job?in_iframe=1`;
  // Cornerstone: fetching its job page ends a guest application's session (a new ASP.NET_SessionId), and the resume
  // upload after it fails; the page is a script shell with no posting data anyway (live 2026-12-01).
  if (/\.csod\.com$/.test(u.hostname)) return '';
  // Lever and the like: /<company>/<id>/apply → /<company>/<id>
  const path = u.pathname.replace(/\/(apply|application)(\/.*)?$/, '');
  return path !== u.pathname && path.split('/').filter(Boolean).length >= 2 ? `${u.origin}${path}` : '';
}

/** Where the job at `url` (the form's page, `doc`) is: the ATS's API, the page's posting data, the posting page's. '' if none says. */
export async function jobLocation(doc: Document, url: string, f: typeof fetch = fetch): Promise<string> {
  let u: URL;
  try { u = new URL(url); } catch { return ''; }
  const tries = [
    () => fromApi(u, f),
    async () => locationInDoc(doc),
    async () => {
      const p = postingUrl(u);
      const res = p ? await f(p) : null;
      return res?.ok ? locationInDoc(new DOMParser().parseFromString(await res.text(), 'text/html')) : '';
    },
    async () => (await avatureFields(u, f)).find(([label]) => /^location$/i.test(label))?.[1] ?? '',
  ];
  for (const t of tries) {
    const loc = await t().catch(() => ''); // a site down or changed is no location, never a lost log entry
    if (loc) return loc.slice(0, MAX);
  }
  return '';
}
