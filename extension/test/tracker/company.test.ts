import { describe, it, expect } from 'vitest';
import { companyFromPage, companyFromUrl } from '../../src/tracker/company';

describe('companyFromUrl', () => {
  it('never throws on a malformed escape', () => {
    expect(companyFromUrl('https://boards.greenhouse.io/embed/job_app?for=%25')).toBe('%');
    expect(() => companyFromUrl('https://jobs.lever.co/%E0%A4%A/apply')).not.toThrow();
    expect(companyFromUrl('https://evilgreenhouse.io/embed/job_app?for=Acme')).not.toBe('Acme');
  });
  it.each([
    ['https://cmegroup.wd1.myworkdayjobs.com/en-US/cme_careers/job/Chicago/Intern_35062-1/apply', 'Cmegroup'],
    ['https://wd5.myworkday.com/acme/d/inst/job.htmld', 'Acme'],
    ['https://wd1.myworkdaysite.com/recruiting/acme_corp/External/job/1', 'Acme Corp'],
    ['https://job-boards.greenhouse.io/stripe/jobs/123', 'Stripe'],
    ['https://boards.greenhouse.io/embed/job_app?for=ramp&token=1', 'Ramp'],
    ['https://jobs.lever.co/palantir/abc/apply', 'Palantir'],
    ['https://jobs.ashbyhq.com/openai/123/application', 'Openai'],
    ['https://jobs.smartrecruiters.com/Visa/7444/apply', 'Visa'],
    ['https://jobs.smartrecruiters.com/oneclick-ui/company/LinkedIn3/publication/6662d78e-5423-4c62-956b-f6aac5502c2a?dcr_ci=LinkedIn3', 'LinkedIn3'],
    ['https://careers-acme.icims.com/jobs/1/job', 'Acme'],
    ['https://uscareers-medpace.icims.com/jobs/14180/login', 'Medpace'],
    ['https://jobs.dayforcehcm.com/en-US/tenet/CANDIDATEPORTAL/jobs/1', 'Tenet'],
    ['https://www.tesla.com/careers/search/job/apply/1', 'Tesla'],
    ['https://careers.acme.co.uk/apply', 'Acme'],
    ['https://cloudfitsoftware.applytojob.com/apply/oaG5GcybAo/Future-Intern-2027', 'Cloudfitsoftware'],
    ['https://victory.breezy.hr/p/72dd7a10bea3-staff-software-engineer/apply', 'Victory'],
    ['https://eofe.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX/job/1/apply', ''],
    ['https://cornerstone.csod.com/ux/ats/careersite/2/requisition/11905/application', 'Cornerstone'],
    ['https://cu.taleo.net/careersection/cu_ext_system/jobdetail.ftl', 'Cu'],
    ['https://bloomberg.avature.net/careers/ApplicationMethods', 'Bloomberg'],
    ['https://jobs.homerun.co/acme/en/open-application', 'Acme'],
    ['https://careers.jobscore.com/careers/finalsite/jobs/x', 'Finalsite'],
    ['https://smartapply.indeed.com/beta/indeedapply/form/review-module', ''],
    ['https://sjobs.brassring.com/TGnewUI/Search/Home/Home', ''],
    ['https://jobs.example.com/', 'Example'],
    ['https://jobs.homerun.co/', ''],
    ['not a url', ''],
  ])('%s → %s', (url, company) => expect(companyFromUrl(url)).toBe(company));
});

describe('companyFromPage', () => {
  const url = 'https://cloudfitsoftware.applytojob.com/apply/oaG5GcybAo/Future-Intern-2027';
  it('spaces the run-together slug as the page writes it, skipping capitals and lower-case mentions', () => {
    expect(companyFromPage(url, 'CLOUDFIT SOFTWARE careers · cloudfit software · Future Internship – CloudFit Software (Summer 2027)')).toBe('CloudFit Software');
    expect(companyFromPage('https://cmegroup.wd1.myworkdayjobs.com/en-US/cme_careers/job/1', 'Join CME Group today')).toBe('CME Group');
  });
  it("keeps the address's reading when the page never names the company so", () => {
    expect(companyFromPage(url, 'CloudFit is hiring. Software Engineers at Cloud Fit')).toBe('Cloudfitsoftware');
    expect(companyFromPage('https://eofe.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX/job/1', 'Acme')).toBe('');
  });
});
