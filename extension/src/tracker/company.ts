// The company an application is with, read from its address: the ATS's company slug, else the site's own domain.
// shortcut: ATSes that keep the company out of the address (Oracle, ADP, SuccessFactors) give '', so Company stays
// blank to type in; read the page (og:site_name, the posting's header) if that gets tedious.

// Hosts whose path names the company, and which segment: jobs.lever.co/<company>/…, myworkdaysite.com/recruiting/<company>/…
const IN_PATH: Array<[RegExp, number]> = [
  [/(^|\.)greenhouse\.io$/, 0], [/(^|\.)lever\.co$/, 0], [/^jobs\.ashbyhq\.com$/, 0], [/^jobs\.smartrecruiters\.com$/, 0],
  [/(^|\.)myworkday\.com$/, 0], [/(^|\.)myworkdaysite\.com$/, 1], [/^jobs\.dayforcehcm\.com$/, 1],
  [/^apply\.workable\.com$/, 0], [/^jobs\.jobvite\.com$/, 0], [/^jobs\.gem\.com$/, 0], [/^ats\.rippling\.com$/, 0],
  [/^jobs\.homerun\.co$/, 0], [/^careers\.jobscore\.com$/, 1], [/^(www\.)?comeet\.(co|com)$/, 1],
];
// Hosts that are the company: cmegroup.wd1.myworkdayjobs.com, careers-acme.icims.com (uscareers-medpace too), acme.eightfold.ai,
// cloudfitsoftware.applytojob.com (JazzHR), and the other hosted boards named <company>.<board>.
const IN_HOST = /^(?:[a-z]*careers-|jobs-)?([a-z0-9-]+)\.(?:wd\d+\.myworkdayjobs\.com|icims\.com|eightfold\.ai|applytojob\.com|breezy\.hr|recruitee\.com|teamtailor\.com|bamboohr\.com|pinpointhq\.com|freshteam\.com|homerun\.co|jobs\.personio\.(?:de|com)|csod\.com|taleo\.net|avature\.net|zohorecruit\.com|careers-page\.com)$/;
// Boards that keep the company out of the address altogether: their own name is never the employer (a "Taleo" or
// "Indeed" read here once tied unrelated applications together as "applied here before").
const NOWHERE = /(^|\.)(oraclecloud\.com|adp\.com|successfactors\.(com|eu)|sapsf\.com|indeed\.com|brassring\.com|paylocity\.com|paycomonline\.net|ultipro\.com|jobs\.jobvite\.com)$/;
// A host or path word that names no one: jobs.homerun.co read "Jobs", and "Jobs" is in "JobScore".
const GENERIC = /^(jobs?|careers?|apply|recruiting|hire|talent|www|en|en-us)$/i;

// careers.tesla.com → tesla; careers.acme.co.uk → acme.
function ownDomain(host: string): string {
  const labels = host.replace(/^www\./, '').split('.');
  const i = labels.length >= 3 && /^(co|com|org|net|ac)$/.test(labels.at(-2)!) ? labels.length - 3 : labels.length - 2;
  return labels[i] ?? '';
}

// A page picks its own address: a stray % must not break every list that names companies.
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
const pretty = (slug: string) => decode(slug).replace(/[-_+]+/g, ' ').trim().replace(/\b\p{Ll}/gu, (c) => c.toUpperCase());

export function companyFromUrl(url: string): string {
  let u: URL;
  try { u = new URL(url); } catch { return ''; }
  const host = u.hostname.toLowerCase();
  const segs = u.pathname.split('/').filter(Boolean);
  // Greenhouse's embedded form: boards.greenhouse.io/embed/job_app?for=<company>
  if (/(^|\.)greenhouse\.io$/.test(host) && segs[0] === 'embed') return pretty(u.searchParams.get('for') ?? '');
  // SmartRecruiters' one-click form: /oneclick-ui/company/<company>/publication/<uuid>
  if (host === 'jobs.smartrecruiters.com' && segs[0] === 'oneclick-ui') return pretty(segs[segs.indexOf('company') + 1] ?? '');
  const path = IN_PATH.find(([re]) => re.test(host));
  const name = path ? segs[path[1]] ?? '' : IN_HOST.exec(host)?.[1] ?? (NOWHERE.test(host) ? '' : ownDomain(host));
  return GENERIC.test(name) ? '' : pretty(name);
}

/** For picking the employer's own site from a list: the company, else the slug ADP's address carries (ncsp=confidentialwwt). */
export function employerHint(url: string): string {
  const name = companyFromUrl(url);
  if (name) return name;
  try { return new URL(url).searchParams.get('ncsp') ?? ''; } catch { return ''; }
}

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * The company as the page spells it: a slug runs its words together ("Cloudfitsoftware"), the page's text has
 * "CloudFit Software". Only a run of up to four words that squashes to the slug counts; else the address's reading.
 */
export function companyFromPage(url: string, text: string): string {
  const fromUrl = companyFromUrl(url);
  const target = squash(fromUrl);
  if (!target) return fromUrl;
  const words = text.match(/[\p{L}\p{N}&]+/gu) ?? [];
  for (let i = 0; i < words.length; i++) {
    let acc = '';
    for (let j = i; j < Math.min(i + 4, words.length); j++) {
      acc += squash(words[j]!);
      if (!target.startsWith(acc)) break;
      const name = words.slice(i, j + 1).join(' ');
      // A heading in capitals or a lower-case slug in a link says nothing about how the name is written.
      if (acc === target && name !== name.toUpperCase() && name !== name.toLowerCase()) return name;
    }
  }
  return fromUrl;
}
