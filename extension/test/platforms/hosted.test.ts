// @vitest-environment happy-dom
// One harness for every hosted platform the generic reader handles (src/hosted): a live capture of its application form
// (test/fixtures/real-<id>-apply.html, 2026-11-22; iframes and image sources stripped), the URL that picks it, the
// fields it must read, and one fill of each widget kind the form uses.
import { describe, it, expect, vi, onTestFinished } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { pickAdapter } from '../../src/ats/registry';
import { CONTENT_MATCHES } from '../../src/ats/matches';
import { notApplication } from '../../src/generic/adapter';
import { clean, type ExtractedField } from '../../src/ats/field';
import { emptyProfile, type Profile } from '../../src/profile/profile';

import { PLATFORMS } from './platforms';

// Chrome's match-pattern rules, enough for the patterns in matches.ts.
const covers = (pattern: string, url: URL) => {
  const m = /^(https):\/\/([^/]+)(\/.*)$/.exec(pattern)!;
  const host = m[2]!.startsWith('*.') ? new RegExp(`(^|\\.)${m[2]!.slice(2).replace(/\./g, '\\.')}$`) : new RegExp(`^${m[2]!.replace(/\./g, '\\.')}$`);
  const path = new RegExp(`^${m[3]!.replace(/[.?+()]/g, '\\$&').replace(/\*/g, '.*')}$`);
  return url.protocol === `${m[1]}:` && host.test(url.hostname) && path.test(url.pathname + url.search);
};

// A saved shadow root comes back as <template shadowrootmode>, which innerHTML leaves as a template.
function hydrate(n: ParentNode) {
  for (const t of [...n.querySelectorAll<HTMLTemplateElement>('template[shadowrootmode]')]) {
    const host = t.parentElement!;
    if (host.shadowRoot) continue;
    const root = host.attachShadow({ mode: 'open' });
    root.append(t.content);
    t.remove();
    hydrate(root);
  }
}
// CANARY_DIR: pages scripts/canary.ts just captured live, checked in place of the saved fixtures. The canary captures
// each platform's first page only: later steps (cornerstone-questions) stay the saved ones.
const load = (id: string) => {
  const live = process.env.CANARY_DIR && `${process.env.CANARY_DIR}/real-${id}-apply.html`;
  // Browsers match an input's type case-insensitively (live Cornerstone: type="Text"); happy-dom does not.
  document.body.innerHTML = readFileSync(live && existsSync(live) ? live : `${__dirname}/../fixtures/real-${id}-apply.html`, 'utf8')
    .replace(/(<input\b[^>]*\stype=")(\w+)"/gi, (_, pre: string, t: string) => `${pre}${t.toLowerCase()}"`);
  hydrate(document.body);
};
const matches = (f: ExtractedField, l: string | RegExp) => (typeof l === 'string' ? f.label === l : l.test(f.label));

describe.each(PLATFORMS)('$id (live capture)', ({ id, url, fields, fill }) => {
  const u = new URL(url);
  const adapter = pickAdapter(u)!;

  it('is picked by its URL, and the content script runs there', () => {
    expect(adapter?.id).toBe(id);
    expect(CONTENT_MATCHES.some((p) => covers(p, u))).toBe(true);
  });
  it('shows the banner on the form', () => {
    load(id);
    expect(adapter.isFormPage(document)).toBe(true);
  });
  it('reads the fields that matter, in order', () => {
    load(id);
    const got = adapter.extract(document);
    let at = 0;
    for (const [label, kind, required] of fields) {
      const i = got.findIndex((f, n) => n >= at && matches(f, label));
      expect(i, `${String(label)} missing or out of order`).toBeGreaterThanOrEqual(0);
      expect([got[i]!.kind, required === undefined ? undefined : got[i]!.required]).toEqual([kind, required]);
      at = i + 1;
    }
    expect(new Set(got.map((f) => f.id)).size).toBe(got.length);
  });
  if (fill) {
    it.each(fill)('fills %s', async (label, v, check, expected) => {
      load(id);
      const f = adapter.extract(document).find((x) => label.test(x.label))!;
      expect(await adapter.fill(f, v, 200)).toBe('filled');
      expect(check(f)).toBe(expected);
    });
  }
});

describe('hosted listing', () => {
  // The question's <label> wraps the whole group: Chrome ignores a click that starts on a radio inside it, happy-dom
  // passes it on to the first radio, so the click itself is what is checked here.
  it('paylocity: clicks the radio that matches', async () => {
    load('paylocity');
    const a = pickAdapter(new URL('https://recruiting.paylocity.com/Recruiting/Jobs/Apply/4675098'))!;
    const f = a.extract(document).find((x) => /How did you hear/.test(x.label))!;
    const click = vi.spyOn(f.members![0]!, 'click'); // "Zekiah Company Website" (re-captured 2026-12-07)
    expect(await a.fill(f, 'Company Website', 200)).toBe('filled');
    expect(click).toHaveBeenCalledOnce();
  });
  it('paylocity: a field is read under its group title, a work entry\'s Start Date in its work entry', () => {
    load('paylocity');
    const a = pickAdapter(new URL('https://recruiting.paylocity.com/Recruiting/Jobs/Apply/4675098'))!;
    const fields = a.extract(document);
    expect(fields.find((x) => /^First Name/.test(x.label))!.section).toBe('Information');
    expect(fields.find((x) => /^Start Date/.test(x.label))!.section).toBe('Work History 1');
  });
  it('jazzhr: picks "Attach resume", which shows the file box; never once the applicant chose to paste', async () => {
    const a = pickAdapter(new URL('https://h2oai.applytojob.com/apply/QwA3SV58KB/Software-Engineer'))!;
    load('jazzhr');
    const pick = document.getElementById('resumator-choose-upload')!;
    const click = vi.fn(() => document.getElementById('resumator-resume-upload-wrapper')!.classList.remove('none')); // the site's own handler
    pick.addEventListener('click', click);
    await a.prepare!(document);
    expect(click).toHaveBeenCalledOnce();
    await a.prepare!(document); // the box is showing already
    expect(click).toHaveBeenCalledOnce();
    load('jazzhr');
    document.getElementById('resumator-resume-paste-wrapper')!.classList.remove('none');
    const again = vi.fn();
    document.getElementById('resumator-choose-upload')!.addEventListener('click', again);
    await a.prepare!(document);
    expect(again).not.toHaveBeenCalled();
  });
  it('is not picked on a job list without a form', () => {
    document.body.innerHTML = '<form role="search"><input name="q" placeholder="Search jobs"></form><a href="/jobs/1">Engineer</a>';
    expect(pickAdapter(new URL('https://ensek.teamtailor.com/jobs'))!.isFormPage(document)).toBe(false);
  });
  it('picks the untested listings by their URLs, and the content script runs there', () => {
    const urls: Array<[string, string]> = [
      ['https://acme.taleo.net/careersection/careersection/candidateacquisition/flow.jsf', 'taleo'],
      ['https://acme.taleo.net/careersection/application.jss?lang=en&type=1&csNo=2&reqNo=1', 'taleo'],
      ['https://sjobs.brassring.com/TGnewUI/Search/home/HomeWithPreLoad?partnerid=1&siteid=5', 'brassring'],
      ['https://acme.avature.net/careers/ApplicationMethods?jobId=1', 'avature'],
      ['https://acme.csod.com/ux/ats/careersite/4/requisition/3300/application?c=acme&jobboardid=0', 'cornerstone'],
      ['https://acme.zohorecruit.com/jobs/Careers/1/Engineer', 'zohorecruit'],
      ['https://smartapply.indeed.com/beta/indeedapply/form/questions/1', 'indeed'],
    ];
    for (const [url, id] of urls) {
      expect(pickAdapter(new URL(url))?.id).toBe(id);
      expect(CONTENT_MATCHES.some((p) => covers(p, new URL(url)))).toBe(true);
    }
    // Their job lists, job pages and sign-in pages have fields of their own; no banner there.
    for (const url of ['https://acme.taleo.net/home', 'https://acme.taleo.net/careersection/2/jobsearch.ftl',
      'https://acme.taleo.net/careersection/iam/accessmanagement/login.jsf', 'https://acme.csod.com/ux/ats/careersite/4/home/requisition/3300']) {
      expect(pickAdapter(new URL(url)), url).toBeNull();
    }
  });
  it('adpwfn: its privacy notice is a gate, Consent & Continue; once it closes the step changes (live 2026-12-07)', () => {
    document.body.innerHTML = '<h2>Software Engineer</h2><form><label>First Name <input name="first"></label><label>Email <input name="email"></label></form>'
      + '<sdf-focus-pane id="notice"><h4>Certain jurisdictions require notice of how we use and protect your personal information.</h4>'
      + '<sdf-button aria-label="Consent &amp; Continue" role="button">Consent &amp; Continue</sdf-button></sdf-focus-pane>';
    const a = pickAdapter(new URL('https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=1&jobId=2'))!;
    expect(a.id).toBe('adpwfn');
    expect(a.isFormPage(document)).toBe(true);
    expect(clean(a.gate!(document)?.textContent)).toBe('Consent & Continue');
    const before = a.stepKey(document);
    document.getElementById('notice')!.remove();
    expect(a.gate!(document)).toBeNull();
    expect(a.stepKey(document)).not.toBe(before);
  });
  it('adpwfn: the form behind the notice is filled once the page stops changing (live 2026-12-07: early values were cleared)', async () => {
    document.body.innerHTML = '<form><label>First Name <input name="first"></label></form>';
    const a = pickAdapter(new URL('https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=1&jobId=2'))!;
    let changes = 0;
    const t = setInterval(() => { if (++changes <= 4) document.body.insertAdjacentHTML('beforeend', '<p>setting up</p>'); }, 200);
    const started = Date.now();
    await a.prepare!(document);
    clearInterval(t);
    expect(changes).toBeGreaterThanOrEqual(4);
    expect(Date.now() - started).toBeGreaterThanOrEqual(800 + 1400); // the last change, then a quiet stretch
  });
  it("taleo: its privacy agreement shows the banner, and Auto-fill's one press there is I Accept", () => {
    document.body.innerHTML = '<h1>Privacy Agreement</h1><p>Please read…</p>'
      + '<input type="button" id="dialogTemplate-dialogForm-legalDisclaimerPage-legalDisclaimerContinueButton" value="I Accept">'
      + '<input type="button" id="dialogTemplate-LegalDisclaimerPage-CancelButton" value="I Decline">';
    const a = pickAdapter(new URL('https://cu.taleo.net/careersection/application.jss?lang=en&type=1&csNo=2&reqNo=1'))!;
    expect(a.isFormPage(document)).toBe(true);
    expect((a.gate!(document) as HTMLInputElement).value).toBe('I Accept');
    load('taleo');
    expect(a.gate!(document)).toBeNull();
  });
  it('avature: its resume-only first step shows the banner and reads the resume box', () => {
    load('avature-resume');
    const a = pickAdapter(new URL('https://bloomberg.avature.net/careers/ApplicationMethods?jobId=46368'))!;
    expect(a.isFormPage(document)).toBe(true);
    expect(a.extract(document).map((f) => [f.label, f.kind, f.profileKey])).toEqual([['Resume', 'file', 'resumeFile']]);
    expect(a.nextButton!(document)?.id).toBe('uploadFileResume'); // in the panel "From Device" opens, hidden until then
    load('avature');
    expect(a.isFormPage(document)).toBe(true);
    // Named by its group, not the page's job title: the mapper reads a work entry's dates only in "Work Experience".
    const section = (label: string) => a.extract(document).find((f) => f.label === label)?.section;
    expect([section('Start Date'), section('Graduation Month/Year'), section('Legal First Name')])
      .toEqual(['Work Experience', 'Education History', 'Personal Information']);
  });
  it('jobvite: reads the resume behind "Select" > File, sends it to that menu\'s file input, and waits for it to be listed', async () => {
    document.body.innerHTML = `<form><label for="fn">First Name</label><input id="fn"><label for="em">Email</label><input id="em" type="email">
      <h3>Add Resume*</h3><div id="attachResume"><button type="button" aria-required="true">Select</button><ul class="jv-file-list"></ul></div></form>
      <div class="jv-add-attachment" id="attachmentDropdown"><div class="jv-add-attachment-item">Dropbox</div><div class="jv-add-attachment-item">File<input type="file" id="c" style="position:absolute;width:1px"></div><div class="jv-add-attachment-item">Type or Paste Cover Letter</div></div>
      <div class="jv-add-attachment" id="attachmentDropdown"><div class="jv-add-attachment-item">Dropbox</div><div class="jv-add-attachment-item">File<input type="file" id="r" style="position:absolute;width:1px"></div><div class="jv-add-attachment-item">Type or Paste Resume</div></div>`;
    const a = pickAdapter(new URL('https://jobs.jobvite.com/nlight/job/oYw3AfwR/apply'))!;
    const resume = a.extract(document).find((f) => f.profileKey === 'resumeFile')!;
    expect([resume.label, resume.required]).toEqual(['Resume', true]);
    document.getElementById('r')!.addEventListener('change', () => { document.querySelector('.jv-file-list')!.innerHTML = '<li>cv.pdf</li>'; });
    expect(await a.fillFile(resume, new File(['x'], 'cv.pdf'))).toBe('filled');
    expect(await a.fillFile(resume, new File(['x'], 'cv.pdf'))).toBe('skipped_nonempty');
  });
  it('bamboohr: reads its resume by the text above it and picks State in the list its button opens (live 2026-12-04)', async () => {
    document.body.innerHTML = `<form><div><label for="fn">First Name</label><input id="fn"></div><div><label for="em">Email</label><input id="em" type="email"></div>
      <div data-fabric-component="SelectField InputWrapper"><div><label for="fab-select80">State<span aria-hidden="true"> *</span></label></div><div><div data-fabric-component="Select"><div><div>
        <button data-menu-id="fab-menu59" aria-expanded="false" aria-haspopup="listbox" aria-label="State Select" type="button"><div></div><div>Select</div></button></div></div>
        <select aria-hidden="true" id="fab-select80" readonly="" required="" tabindex="-1"></select></div></div></div>
      <div data-fabric-component="Flex"><p>Resume*</p><div data-fabric-component="FileUpload"><div><button type="button"><span>Choose File*</span></button><p>No file selected</p></div>
        <input aria-label="file-input" required="" tabindex="-1" type="file"></div></div></form>`;
    const btn = document.querySelector<HTMLButtonElement>('button[aria-haspopup]')!;
    btn.addEventListener('keydown', (e) => { // it opens on ArrowDown only
      if (e.key !== 'ArrowDown' || document.getElementById('fab-menu59')) return;
      const m = Object.assign(document.createElement('div'), { id: 'fab-menu59' });
      m.setAttribute('role', 'listbox');
      for (const n of ['New Jersey', 'New York']) {
        const o = Object.assign(document.createElement('div'), { textContent: n, onclick: () => { btn.lastElementChild!.textContent = n; m.remove(); } });
        o.setAttribute('role', 'option');
        m.append(o);
      }
      document.body.append(m);
    });
    const a = pickAdapter(new URL('https://semble.bamboohr.com/careers/216'))!;
    const fields = a.extract(document);
    expect(fields.map((f) => [f.label, f.kind, f.required])).toEqual([['First Name', 'text', false], ['Email', 'text', false], ['State', 'select', true], ['Resume', 'file', true]]);
    expect(await a.fill(fields[2]!, 'NY', 300, [])).toBe('filled');
    expect(btn.textContent).toBe('New York');
  });
  it('jobscore: its "Add Resume or CV" link, which opens an import page, is the resume field, left to the applicant', async () => {
    document.body.innerHTML = `<form><label for="fn">First Name</label><input id="fn"><label for="em">Email</label><input id="em" type="email">
      <div><a id="resume" class="js-btn" href="/apply_flow/resume_import/new">Add Resume or CV</a></div></form>`;
    const a = pickAdapter(new URL('https://careers.jobscore.com/apply_flow/standard_applications/apply?job_id=1'))!;
    const resume = a.extract(document).find((f) => f.profileKey === 'resumeFile')!;
    expect(resume.required).toBe(true);
    expect(await a.fillFile(resume, new File(['x'], 'cv.pdf'))).toBe('no_match');
  });
  it('paylocity: the resume goes in the form\'s own box, even under "Apply with resume", and the site does not refill the form from it', async () => {
    document.body.innerHTML = `<form><label for="fn">First Name</label><input id="fn"><label for="em">Email</label><input id="em" type="email">
      <div class="rounded-box"><div><div><input id="btn-resume" type="file" style="display: none"><button type="button">Select Resume to Upload</button></div></div>
      <div><input id="useAttachedResumeToFillOutApplication" type="checkbox" checked><label for="useAttachedResumeToFillOutApplication">Fill out application with my resume</label></div></div></form>
      <div aria-hidden="true" class="modal" id="forceUploadResumeModal" role="dialog"><div class="modal-footer"><div><input id="btn-forceResume" type="file" style="display: none"><button type="button">Upload Resume</button></div></div></div>`;
    const a = pickAdapter(new URL('https://recruiting.paylocity.com/Recruiting/Jobs/Apply/4642525'))!;
    const fields = a.extract(document);
    expect(fields.map((f) => [f.label, f.kind])).toEqual([['Resume', 'file'], ['First Name', 'text'], ['Email', 'text']]);
    expect(fields[0]!.container.closest('.modal')).not.toBeNull(); // the panel on screen is where it is seen
    const sent: string[] = [];
    document.getElementById('btn-resume')!.addEventListener('change', () => sent.push('btn-resume'));
    expect(await a.fillFile(fields[0]!, new File(['x'], 'cv.pdf'))).toBe('filled');
    expect(sent).toEqual(['btn-resume']);
    expect((document.getElementById('useAttachedResumeToFillOutApplication') as HTMLInputElement).checked).toBe(false);
  });
  it('rippling: its resume is named by the label past the upload status, not its help text (live 2026-12-05)', () => {
    document.body.innerHTML = `<form><div data-testid="field"><div><label for="fn">First name</label><input id="fn" type="text"></div></div>
      <div data-testid="field"><div><label for="em">Email</label><input id="em" type="email"></div></div>
      <div data-testid="field"><div><span id="field-4-label">Résumé</span><span>*</span></div><div><div id="file-input-6">Total 0 file selected</div>
        <label data-testid="resume" aria-labelledby="file-input-6 field-4-label" aria-describedby="field-4-helptext"><input accept=".pdf" type="File"><button type="button"><span>Drop or select (.doc / .docx / .pdf)</span></button></label>
        <span id="field-4-helptext">The résumé will be parsed to fill in the application details</span></div></div></form>`;
    const a = pickAdapter(new URL('https://ats.rippling.com/skillable-careers/jobs/84e7de11-6932-40d7-b900-b0f03415d339/apply'))!;
    expect(a.extract(document).find((f) => f.kind === 'file')?.label).toBe('Résumé');
  });
  it('avature: its Questions step, with no name or email, still shows the banner', () => {
    document.body.innerHTML = '<form class="form form--step2 tpt_wizard"><label for="q">Tell us how you first discovered this job</label>'
      + '<select id="q"><option></option><option>LinkedIn</option></select></form>';
    expect(pickAdapter(new URL('https://bloomberg.avature.net/careers/ApplicationForm?jobId=46368'))!.isFormPage(document)).toBe(true);
    document.body.innerHTML = '<form class="form"><label for="q">Keyword</label><select id="q"><option>All</option></select></form>';
    expect(pickAdapter(new URL('https://bloomberg.avature.net/careers/SearchJobs'))!.isFormPage(document)).toBe(false);
  });
  it('avature: a question about "the above requirement" is read with it', () => {
    document.body.innerHTML = '<form class="form tpt_wizard"><div class="fieldSpec JobVariableField">This role requires a: Bachelor\'s Degree or Equivalent Experience<input type="hidden"></div>'
      + '<div class="fieldSpec RadioButtonListFormField"><fieldset><legend>Do you meet the above experience requirement for this role?</legend>'
      + '<label><input type="radio" name="e" value="1">Yes</label><label><input type="radio" name="e" value="0">No</label></fieldset></div>'
      + '<div class="fieldSpec"><label for="n">First name</label><input id="n"></div></form>';
    const a = pickAdapter(new URL('https://bloomberg.avature.net/careers/ApplicationForm?jobId=46368'))!;
    expect(a.extract(document).map((f) => f.label)).toEqual([
      "This role requires a: Bachelor's Degree or Equivalent Experience Do you meet the above experience requirement for this role?", 'First name']);
  });
  it('avature: an existing account on the email: its Login link is the gate, the login page signs in (live Bloomberg)', async () => {
    const a = pickAdapter(new URL('https://bloomberg.avature.net/careers/Register?jobId=45248'))!;
    document.body.innerHTML = '<div class="error" style="display:none">There\'s an existing record with that email.</div>'
      + '<a href="/careers/Login?jobId=45248">Login</a><form class="tpt_wizard"><label for="n">First name</label><input id="n"></form>';
    history.pushState({}, '', '/careers/ApplicationForm?jobId=45248');
    onTestFinished(() => sessionStorage.clear());
    expect(a.gate!(document)).toBeNull(); // a hidden message template is no refusal
    document.querySelector<HTMLElement>('.error')!.style.display = '';
    expect(a.gate!(document)?.getAttribute('href')).toBe('/careers/Login?jobId=45248');
    // The Register form's own password and confirmation boxes are not a login page.
    expect(a.accountPage!(document)).toBeNull();
    history.pushState({}, '', '/careers/Login?jobId=45248');
    onTestFinished(() => history.pushState({}, '', '/'));
    document.body.innerHTML = '<form id="f"><label for="u">Email</label><input id="u" name="username" type="text">'
      + '<label for="p">Password</label><input id="p" type="password"><button type="submit">Login</button></form>';
    expect(a.accountPage!(document)).toBe('signin');
    expect(a.isFormPage(document)).toBe(true); // the banner shows on it, or nothing signs in (live 2026-12-06)
    const onAttempt = vi.fn();
    document.getElementById('f')!.addEventListener('submit', (e) => { e.preventDefault(); document.body.innerHTML = '<p>Welcome</p>'; });
    expect(await a.account!(document, 'ada@example.com', 'pw', onAttempt)).toBeNull();
    expect(onAttempt).toHaveBeenCalledTimes(1);
    // Signed in, it lands on the profile: the application it came from is opened again (live 2026-12-06).
    history.pushState({}, '', '/careers/Profile');
    expect(a.isFormPage(document)).toBe(true);
    expect((a.gate!(document) as HTMLAnchorElement).href).toMatch(/\/careers\/ApplicationForm\?jobId=45248$/);
    expect(a.gate!(document)).toBeNull(); // once
    expect(a.isFormPage(document)).toBe(false);
  });
  it('avature: a sign-in given up is not gone back to: too old, or on another posting (live Bloomberg)', () => {
    const a = pickAdapter(new URL('https://bloomberg.avature.net/careers/Profile'))!;
    const RETURN = 'wf:avature-return';
    const url = 'https://bloomberg.avature.net/careers/ApplicationForm?jobId=45248';
    onTestFinished(() => { sessionStorage.clear(); history.pushState({}, '', '/'); });
    document.body.innerHTML = '<p>Welcome</p>';
    history.pushState({}, '', '/careers/Profile');
    sessionStorage.setItem(RETURN, JSON.stringify({ url, at: Date.now() - 16 * 60 * 1000 }));
    expect(a.gate!(document)).toBeNull();
    expect(sessionStorage.getItem(RETURN)).toBeNull();
    sessionStorage.setItem(RETURN, JSON.stringify({ url, at: Date.now() }));
    history.pushState({}, '', '/careers/ApplicationForm?jobId=99999');
    expect(a.gate!(document)).toBeNull();
    expect(sessionStorage.getItem(RETURN)).toBeNull();
  });
  it('avature: the phone box gets digits only (live: "Please enter digits only")', async () => {
    load('avature');
    const a = pickAdapter(new URL('https://bloomberg.avature.net/careers/Register?jobId=46368'))!;
    const phone = a.extract(document).find((f) => f.label === 'Primary Phone Number')!;
    expect(await a.fill(phone, '(555) 010-0199')).toBe('filled');
    expect(phone.container.querySelector('input')!.value).toBe('5550100199');
    phone.container.querySelector('input')!.value = '(555) 010-0199'; // as its own resume reading fills it
    await a.fill(phone, '(555) 010-0199');
    expect(phone.container.querySelector('input')!.value).toBe('5550100199');
  });
  it("indeed: the overview before the first section shows the banner, and Auto-fill's press goes on", () => {
    document.body.innerHTML = '<main><h1>Complete your application</h1><ul><li>Contact information</li><li>Resume</li></ul>'
      + '<button type="button">Continue to contact information</button></main>';
    const a = pickAdapter(new URL('https://smartapply.indeed.com/beta/indeedapply/form/preflight-check'))!;
    expect(a.isFormPage(document)).toBe(true);
    expect(a.gate!(document)?.textContent).toBe('Continue to contact information');
    for (const [label, pressed] of [['Review details', true], ['Continue', true], ['Submit your application', false],
      ['Continue to submit', false], ['Continue to apply', false], ['Continue to send your application', false], ['Continue to 2/3', false]] as const) {
      document.body.innerHTML = `<main><h1>Step</h1><button type="button">Go back</button><button type="button">${label}</button></main>`;
      expect(a.gate!(document)?.textContent ?? null).toBe(pressed ? label : null);
    }
    load('indeed');
    expect(a.gate!(document)).toBeNull();
  });
  it('indeed: its resume step reads the hidden upload box behind "Upload a resume" as the resume', () => {
    (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL('https://smartapply.indeed.com/beta/indeedapply/form/resume-selection-module/resume-selection');
    load('indeed-resume');
    const a = pickAdapter(new URL(location.href))!;
    expect(a.isFormPage(document)).toBe(true);
    expect(a.extract(document).find((f) => f.kind === 'file')).toMatchObject({ label: 'Resume', profileKey: 'resumeFile' });
  });
  it("taleo: Required Documents ticks a resume the account holds, else attaches it (live 2026-11-30)", async () => {
    const a = pickAdapter(new URL('https://cu.taleo.net/careersection/careersection/candidateacquisition/flow.jsf'))!;
    const page = (rows: string) => {
      document.body.innerHTML = `<form><label for="up">Select the file to attach</label><input type="file" id="up">
        <input type="button" id="x-AttachedFilesBlock-attachFileCommand" value="Attach">${rows}</form>`;
    };
    page(`<table><tr><td><input type="checkbox" id="b:0:selectionid" title="Select the file: Ada.docx"></td>
      <td><input type="checkbox" id="b:0:resumeselectionid" title="Document is a resume"></td><td>Ada.docx</td></tr></table>`);
    await a.prepare!(document);
    expect([...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map((b) => b.checked)).toEqual([true, true]);
    const f = { id: 'wf-0', label: 'Select the file to attach', kind: 'file', required: false, groupIndex: 0, container: document.querySelector('form')! } as never;
    expect(await a.fillFile(f, new File(['x'], 'Ada.docx'))).toBe('skipped_nonempty');
    page('');
    const attach = vi.fn();
    document.getElementById('x-AttachedFilesBlock-attachFileCommand')!.addEventListener('click', attach);
    expect(await a.fillFile({ ...(f as object), container: document.querySelector('form')! } as never, new File(['x'], 'Ada.docx'))).toBe('filled');
    expect(attach).toHaveBeenCalledOnce();
    expect(a.resumeReloadsPage).toBe(true); // Attach reloads the page; the rows are ticked after it
  });
  it("taleo: with several documents only the one named as the resume is ticked, else none", async () => {
    const a = pickAdapter(new URL('https://cu.taleo.net/careersection/careersection/candidateacquisition/flow.jsf'))!;
    const row = (i: number, name: string) => `<tr><td><input type="checkbox" id="b:${i}:selectionid" title="Select the file: ${name}"></td>
      <td><input type="checkbox" id="b:${i}:resumeselectionid" title="Document is a resume"></td><td>${name}</td></tr>`;
    const ticks = () => [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map((b) => b.checked);
    for (const [name, want, result] of [['Ada.docx', [false, false, true, true], 'skipped_nonempty'], ['Other.pdf', [false, false, false, false], 'no_match']] as const) {
      document.body.innerHTML = `<form><input type="file" id="up"><table>${row(0, 'Cover letter.docx')}${row(1, 'Ada.docx')}</table></form>`;
      await a.prepare!(document);
      expect(ticks()).toEqual([false, false, false, false]);
      const f = { id: 'wf-0', label: 'Select the file to attach', kind: 'file', required: false, groupIndex: 0, container: document.querySelector('form')! } as never;
      expect(await a.fillFile(f, new File(['x'], name))).toBe(result);
      expect(ticks()).toEqual(want);
    }
  });
  it('cornerstone: a later step without name or email still shows the banner', () => {
    load('cornerstone-questions');
    const a = pickAdapter(new URL('https://utdgohcm.csod.com/ux/ats/careersite/4/requisition/3300/application?c=utdgohcm&jobboardid=0'))!;
    expect(a.isFormPage(document)).toBe(true);
    expect(a.extract(document).find((f) => /legally authorized to work/.test(f.label))?.kind).toBe('select');
    // Its resume box is aria-hidden itself, behind the "Upload Resume/CV" label.
    expect(a.extract(document).filter((f) => f.kind === 'file').map((f) => f.label)[0]).toMatch(/resume/i);
  });
  it("brassring: the resume goes in through its pop-up's file box", async () => {
    load('brassring');
    const a = pickAdapter(new URL('https://sjobs.brassring.com/TGnewUI/Search/Home/Home?partnerid=25539&siteid=5313'))!;
    const f = a.extract(document).find((x) => x.profileKey === 'resumeFile')!;
    expect(f.container.id).toBe('resumewidget');
    // "Add résumé/CV" opens the frame; its file box takes the file, and the form then shows the file's name.
    let sent: File | undefined;
    // happy-dom 21 loads no frame page, about:blank included, unless asked; only this test needs one.
    const settings = (window as unknown as { happyDOM: { settings: { enableIframePageLoading: boolean } } }).happyDOM.settings;
    settings.enableIframePageLoading = true;
    onTestFinished(() => { settings.enableIframePageLoading = false; });
    document.getElementById('AddResumeLink')!.addEventListener('click', () => {
      const frame = Object.assign(document.createElement('iframe'), { id: 'profileBuilder' });
      document.body.append(frame);
      const input = frame.contentDocument!.createElement('input');
      input.type = 'file';
      input.addEventListener('change', () => {
        sent = input.files?.[0];
        document.getElementById('resumewidget')!.insertAdjacentHTML('beforeend', '<div class="fileHolder">resume.pdf</div>');
      });
      frame.contentDocument!.body.append(input);
    });
    expect(await a.fillFile(f, new File(['x'], 'resume.pdf'))).toBe('filled');
    expect(sent?.name).toBe('resume.pdf');
    // Attached: the step no longer asks for it.
    document.getElementById('AddResumeLink')!.remove();
    expect(a.extract(document).some((x) => x.profileKey === 'resumeFile')).toBe(false);
  });
  it('brassring: a work or school row per profile entry, none where its account holds some; later steps are the form', async () => {
    load('brassring');
    const a = pickAdapter(new URL('https://sjobs.brassring.com/TGnewUI/Search/Home/Home?partnerid=25539&siteid=5313'))!;
    const rows = (sec: string) => document.querySelectorAll(`${sec} .widgetinner`).length;
    // Each press of Add opens one empty row (live 2026-12-01).
    for (const [add, sec] of [['addExp', '.experiencesection'], ['addEdu', '.educationsection']] as const) {
      document.getElementById(add)!.addEventListener('click', () =>
        document.querySelector(sec)!.insertAdjacentHTML('beforeend', '<div class="widgetinner"><input type="text"></div>'));
    }
    const p = { ...emptyProfile(), work: [{}, {}], education: [{}] } as unknown as Profile;
    await a.ensureGroups(document, p);
    expect([rows('.experiencesection'), rows('.educationsection')]).toEqual([2, 1]);
    // A saved entry shows as a read-only card: that section is left as it is.
    load('brassring');
    document.querySelector('.educationsection')!.insertAdjacentHTML('beforeend', '<div class="widgetinner readOnly">Saved school</div>');
    document.getElementById('addEdu')!.addEventListener('click', () => { throw new Error('pressed Add'); });
    await a.ensureGroups(document, { ...p, work: [] });
    expect(rows('.educationsection')).toBe(1);
    // Additional Questions asks no name or email; it is a step of the apply form all the same. The job list is not.
    document.body.innerHTML = '<form id="applyForm"><h1 id="ApplyPageHead">Additional Questions</h1>'
      + '<label for="q">Are you a U.S. Citizen?</label><select id="q"><option>Choose...</option><option>Yes</option></select></form>';
    expect(a.isFormPage(document)).toBe(true);
    document.querySelector('#ApplyPageHead')!.remove();
    expect(a.isFormPage(document)).toBe(false);
  });
  it('cornerstone: the resume upload ends once its own parse is done (the parse writes over the form)', async () => {
    load('cornerstone-questions');
    const a = pickAdapter(new URL('https://utdgohcm.csod.com/ux/ats/careersite/4/requisition/3300/application?c=utdgohcm&jobboardid=0'))!;
    const f = a.extract(document).find((x) => x.kind === 'file')!;
    const input = f.container.querySelector('input[type="file"]')!;
    let done = false;
    const run = a.fillFile(f, new File(['x'], 'resume.pdf', { type: 'application/pdf' })).then((r) => { done = true; return r; });
    // The site swaps the box for the file's name and shows its spinner while it reads the resume.
    const spinner = Object.assign(document.createElement('div'), { className: 'p-preloader' });
    document.body.append(spinner);
    input.parentElement!.replaceChildren('resume.pdf');
    await new Promise((r) => setTimeout(r, 200));
    expect(done).toBe(false);
    spinner.remove();
    expect(await run).toBe('filled');
  });
  it('a sign-in form is not the application, a long one with a password box is (Avature)', () => {
    document.body.innerHTML = '<form><label for="u">Email</label><input id="u" type="email"><label for="p">Password</label><input id="p" type="password"></form>';
    expect(notApplication(document.forms[0]!)).toBe(true);
    load('avature');
    expect(notApplication(document.querySelector<HTMLFormElement>('form.tpt_wizard')!)).toBe(false);
  });
  it('Indeed: a questions step with no name or email is still the form', () => {
    document.body.innerHTML = '<main><form><label for="q1">Years of Python experience</label><input id="q1" type="text"></form></main>';
    expect(pickAdapter(new URL('https://smartapply.indeed.com/beta/indeedapply/form/questions/1'))!.isFormPage(document)).toBe(true);
  });
  it('BambooHR only on its careers pages, not the app', () => {
    expect(pickAdapter(new URL('https://acme.bamboohr.com/home'))).toBeNull();
  });
});
