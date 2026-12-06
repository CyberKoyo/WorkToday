import { describe, it, expect, vi } from 'vitest';
import { descriptionInDoc, jobDescription } from '../../src/tracker/description';

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const doc = (html: string) => new DOMParser().parseFromString(html, 'text/html');

describe('jobDescription', () => {
  it("Workday: the posting from the job API, from the apply step's address", async () => {
    const f = vi.fn().mockResolvedValue(json({ jobPostingInfo: { title: 'SWE Intern', jobDescription: '<p>Build <b>things</b>.</p>' } }));
    expect(await jobDescription(doc(''), 'https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/Austin-TX/SWE-Intern_R123/apply/applyManually', f))
      .toBe('SWE Intern\nBuild things.');
    expect(f).toHaveBeenCalledWith('https://acme.wd5.myworkdayjobs.com/wday/cxs/acme/Careers/job/Austin-TX/SWE-Intern_R123', expect.anything());
  });
  it('SmartRecruiters and Oracle APIs', async () => {
    let f = vi.fn().mockResolvedValue(json({ name: 'Analyst', jobAd: { sections: { jobDescription: { text: '<p>Analyze.</p>' }, qualifications: { text: 'SQL' } } } }));
    expect(await jobDescription(doc(''), 'https://jobs.smartrecruiters.com/oneclick-ui/company/Acme/publication/abc-123', f)).toBe('Analyst\nAnalyze.\nSQL');
    f = vi.fn().mockResolvedValue(json({ items: [{ Title: 'Engineer', ExternalDescriptionStr: '<div>Design reactors.</div>' }] }));
    expect(await jobDescription(doc(''), 'https://x.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX/job/42/apply/section/1', f)).toBe('Engineer\nDesign reactors.');
  });
  it("the page's JSON-LD, then the posting page's (Lever apply → posting); '' when nothing has it", async () => {
    const ld = '<script type="application/ld+json">{"@type":"JobPosting","title":"Designer","description":"&lt;p&gt;Draw.&lt;/p&gt;"}</script>';
    expect(descriptionInDoc(doc(ld))).toBe('Designer\nDraw.');
    const f = vi.fn().mockResolvedValue(new Response(ld, { status: 200 }));
    expect(await jobDescription(doc(''), 'https://jobs.lever.co/acme/1234-abcd/apply', f)).toBe('Designer\nDraw.');
    expect(f).toHaveBeenCalledWith('https://jobs.lever.co/acme/1234-abcd');
    expect(await jobDescription(doc(''), 'https://example.com/apply', vi.fn())).toBe('');
  });
  it("Avature: the job page's own fields, labelled (no posting data there)", async () => {
    const f = vi.fn().mockResolvedValue(new Response('<div class="article__content__view__field"><div class="article__content__view__field__value">Account Manager</div></div>'
      + '<div class="article__content__view__field"><div class="article__content__view__field__label">Location</div><div class="article__content__view__field__value">Hong Kong</div></div>', { status: 200 }));
    expect(await jobDescription(doc(''), 'https://acme.avature.net/careers/ApplicationForm?jobId=7', f)).toBe('Account Manager\nLocation: Hong Kong');
    expect(f).toHaveBeenCalledWith('https://acme.avature.net/careers/JobDetail?jobId=7');
  });
});
