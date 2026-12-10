import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { fillAllowed, fillReleased, markSubmitted, trackApplication, syncSheet } from '../../src/sheets/track';
import { getApplications as getTracked } from '../../src/tracker/store';
import { getApplications, getSheet, saveSheet } from '../../src/storage/store';
import { HEADER } from '../../src/sheets/sheets';

const day = new Date(2026, 10, 13, 23, 30); // local time: late evening must still be the 13th
const connected = () => saveSheet({ id: 'S1', url: 'https://docs.google.com/spreadsheets/d/S1', token: 'T', expires: Date.now() + 3_600_000, cols: 4 });
const stubFetch = (status = 200) => {
  const f = vi.fn().mockImplementation(async () => new Response('{}', { status }));
  vi.stubGlobal('fetch', f);
  return f;
};

beforeEach(() => {
  fakeBrowser.reset();
  vi.unstubAllGlobals();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('trackApplication', () => {
  it('logs an application once per URL, with the local date; other schemes are refused', async () => {
    await trackApplication('  Engineer  -  Acme ', 'https://acme.com/jobs/1#step-2', day);
    await trackApplication('Engineer - Acme', 'https://acme.com/jobs/1#review', day);
    await trackApplication('', 'https://acme.com/jobs/2', day);
    await trackApplication('x', 'javascript:alert(1)', day);
    expect(await getApplications()).toEqual([
      { name: 'Engineer - Acme', url: 'https://acme.com/jobs/1', date: '2026-11-13', at: day.getTime() },
      { name: 'acme.com', url: 'https://acme.com/jobs/2', date: '2026-11-13', at: day.getTime() },
    ]);
  });

  it('two logged together are both kept', async () => {
    await Promise.all([trackApplication('A', 'https://a.com/1', day), trackApplication('B', 'https://b.com/1', day)]);
    expect((await getApplications()).map((a) => a.name)).toEqual(['A', 'B']);
  });

  it('with a sheet connected, appends each new row once, as plain text', async () => {
    await connected();
    const f = stubFetch();
    await trackApplication('=HYPERLINK("evil")', 'https://acme.com/jobs/1', day);
    await trackApplication('Analyst', 'https://acme.com/jobs/2', day);
    expect(f).toHaveBeenCalledTimes(2);
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('https://sheets.googleapis.com/v4/spreadsheets/S1/values/A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS');
    expect(init.headers.authorization).toBe('Bearer T');
    expect(JSON.parse(init.body)).toEqual({ values: [['=HYPERLINK("evil")', '2026-11-13', 'https://acme.com/jobs/1', '']] });
    expect(JSON.parse(f.mock.calls[1]![1].body).values).toEqual([['Analyst', '2026-11-13', 'https://acme.com/jobs/2', '']]);
    expect((await getApplications()).every((a) => a.synced)).toBe(true);
    await syncSheet();
    expect(f).toHaveBeenCalledTimes(2); // nothing waiting, nothing sent
  });

  it('keeps the company the page named', async () => {
    await trackApplication('Intern', 'https://cloudfitsoftware.applytojob.com/apply/1', day, undefined, 'CloudFit Software');
    expect((await getApplications())[0]!.company).toBe('CloudFit Software');
  });

  it('a sheet failure keeps the row for the next sync; a deleted sheet is forgotten', async () => {
    await connected();
    stubFetch(500);
    await trackApplication('Engineer', 'https://acme.com/jobs/1', day);
    expect(await getApplications()).toEqual([{ name: 'Engineer', url: 'https://acme.com/jobs/1', date: '2026-11-13', at: day.getTime() }]);
    await expect(syncSheet()).rejects.toThrow('Google Sheets error (HTTP 500).');

    const ok = stubFetch();
    await syncSheet();
    expect(ok).toHaveBeenCalledTimes(1);
    expect((await getApplications())[0]!.synced).toBe(true);

    await trackApplication('Analyst', 'https://acme.com/jobs/2', day); // sent, but the sheet is gone
    stubFetch(404);
    await trackApplication('Manager', 'https://acme.com/jobs/3', day);
    expect((await getSheet()).id).toBeUndefined();
    expect((await getApplications())[2]!.synced).toBeUndefined();
  });
});

describe('one application at several addresses', () => {
  const rows = async () => (await getApplications()).map((a) => [a.url, a.seen ?? []]);
  const later = (min: number) => new Date(day.getTime() + min * 60_000);

  it('the next step of the same job is the same row', async () => {
    await trackApplication('Engineer', 'https://acme.wd1.myworkdayjobs.com/en-US/ext/job/Chicago/Engineer_R0012345/apply', day);
    await trackApplication('Engineer', 'https://acme.wd1.myworkdayjobs.com/en-US/ext/job/Chicago/Engineer_R0012345/apply/applyManually?step=2', later(5));
    await trackApplication('Engineer', 'https://apply.workable.com/acme/j/616F2D0286/', day);
    await trackApplication('Engineer', 'https://apply.workable.com/acme/j/616F2D0286/apply/', later(1));
    expect(await rows()).toEqual([
      ['https://acme.wd1.myworkdayjobs.com/en-US/ext/job/Chicago/Engineer_R0012345/apply', ['https://acme.wd1.myworkdayjobs.com/en-US/ext/job/Chicago/Engineer_R0012345/apply/applyManually?step=2']],
      ['https://apply.workable.com/acme/j/616F2D0286/', ['https://apply.workable.com/acme/j/616F2D0286/apply/']],
    ]);
    expect((await getApplications())[0]!.at).toBe(later(5).getTime());
  });

  it('a company page and its ATS share the job id', async () => {
    await trackApplication('Engineer', 'https://www.acme.com/careers/job?gh_jid=4567890', day);
    await trackApplication('Engineer', 'https://job-boards.greenhouse.io/acme/jobs/4567890', later(2));
    expect(await rows()).toEqual([['https://www.acme.com/careers/job?gh_jid=4567890', ['https://job-boards.greenhouse.io/acme/jobs/4567890']]]);
  });

  it('a site the last application led from is the same one, for two hours', async () => {
    await trackApplication('Engineer', 'https://paycomonline.net/v4/ats/web.php/portal/ffa4c5ee7003c56e6918c33281b4ad02/jobs/140389', day);
    await trackApplication('Engineer', 'https://careers.acme.com/apply/form', later(10), 'https://paycomonline.net/');
    await trackApplication('Analyst', 'https://careers.acme.com/apply/other', later(200), 'https://paycomonline.net/');
    expect((await rows()).map(([u]) => u)).toEqual([
      'https://paycomonline.net/v4/ats/web.php/portal/ffa4c5ee7003c56e6918c33281b4ad02/jobs/140389', 'https://careers.acme.com/apply/other']);
    expect((await getApplications())[0]!.seen).toEqual(['https://careers.acme.com/apply/form']);
  });

  it('a full referrer joins only the job it names; an origin-only one, the latest filled on that site', async () => {
    await trackApplication('A', 'https://www.acme.com/careers/jobs/11111', day);
    await trackApplication('A', 'https://boards.greenhouse.io/acme/apply/form', later(5), 'https://www.acme.com/careers/jobs/11111');
    await trackApplication('B', 'https://boards.greenhouse.io/acme/apply/other', later(10), 'https://www.acme.com/careers/jobs/22222');
    expect((await getApplications()).map((a) => a.name)).toEqual(['A', 'B']); // B: a second job, its own row
    expect((await getApplications())[0]!.seen).toEqual(['https://boards.greenhouse.io/acme/apply/form']);
    await trackApplication('C', 'https://jobs.lever.co/acme/apply', later(15), 'https://www.acme.com/');
    expect((await getApplications()).map((a) => a.name)).toEqual(['A', 'B']); // the referrer names only the site
  });

  it('different jobs stay apart: other ids, a shared portal hash, one path for every job', async () => {
    await trackApplication('A', 'https://paycomonline.net/v4/ats/web.php/portal/ffa4c5ee7003c56e6918c33281b4ad02/jobs/140389', day);
    await trackApplication('B', 'https://paycomonline.net/v4/ats/web.php/portal/ffa4c5ee7003c56e6918c33281b4ad02/jobs/140911', day);
    await trackApplication('C', 'https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=4368bc58-6c54-479e-b56b-f19037b54073&jobId=578942', day);
    await trackApplication('D', 'https://workforcenow.adp.com/mascsr/default/mdf/recruitment/recruitment.html?cid=4368bc58-6c54-479e-b56b-f19037b54073&jobId=578943', day);
    await trackApplication('E', 'https://apply.workable.com/acme/j/AAAA111111/apply/', day);
    await trackApplication('F', 'https://apply.workable.com/acme/j/BBBB222222/apply/', day, 'https://apply.workable.com/');
    expect((await getApplications()).map((a) => a.name)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
  });

  it('an embedded Greenhouse form is named by its token', async () => {
    await trackApplication('A', 'https://job-boards.greenhouse.io/embed/job_app?for=acme&token=6228304004&jr_id=6adf50985dc7953215a3dd50', day);
    await trackApplication('B', 'https://job-boards.greenhouse.io/embed/job_app?for=acme&token=6228309999', later(5));
    await trackApplication('A', 'https://job-boards.greenhouse.io/acme/jobs/6228304004', later(10));
    expect((await rows()).map(([u, seen]) => [u, seen?.length])).toEqual([
      ['https://job-boards.greenhouse.io/embed/job_app?for=acme&token=6228304004&jr_id=6adf50985dc7953215a3dd50', 1],
      ['https://job-boards.greenhouse.io/embed/job_app?for=acme&token=6228309999', 0]]);
  });

  it('an address with no job id joins only a row filled there in the last two hours', async () => {
    const sf = (s: string) => `https://career8.successfactors.com/portalcareer?_s.crb=${s}`;
    await trackApplication('A', sf('aaa'), day);
    await trackApplication('A', sf('bbb'), later(30)); // the next step of A
    await trackApplication('B', sf('ccc'), later(30 + 24 * 60)); // the next day: another job
    expect((await getApplications()).map((a) => a.name)).toEqual(['A', 'B']);
  });
});

describe('location', () => {
  const at = (where: Parameters<typeof trackApplication>[5], url = 'https://a.com/jobs/1') => trackApplication('A', url, day, undefined, undefined, where);

  it('keeps what the posting says; asks for a guess only for a new row without one', async () => {
    const guess = vi.fn().mockResolvedValue('Austin, TX (guessed)');
    await at({ location: ' Chicago,  IL ', guess });
    await at({ guess }, 'https://b.com/jobs/1');
    await at({ guess }, 'https://b.com/jobs/1');
    expect(guess).toHaveBeenCalledTimes(1);
    expect((await getApplications()).map((a) => a.location)).toEqual(['Chicago, IL', 'Austin, TX (guessed)']);
  });

  it('a row logged without one takes the first a later step finds; a failed guess still logs the row', async () => {
    await at({ guess: () => Promise.reject(new Error('Gemini free-tier limit hit.')) });
    expect((await getApplications())[0]!.location).toBeUndefined();
    await at({ location: 'Remote' });
    await at({ location: 'Elsewhere' });
    expect((await getApplications()).map((a) => a.location)).toEqual(['Remote']);
  });

  it('a sheet made before the Location column gets the longer header once, then rows with it', async () => {
    await saveSheet({ id: 'S1', token: 'T', expires: Date.now() + 3_600_000 });
    const f = stubFetch();
    await at({ location: 'Chicago, IL' });
    await at({}, 'https://b.com/jobs/1');
    const append = 'https://sheets.googleapis.com/v4/spreadsheets/S1/values/A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS';
    expect(f.mock.calls.map(([u, i]) => `${i.method} ${u}`)).toEqual([
      'PUT https://sheets.googleapis.com/v4/spreadsheets/S1/values/A1:D1?valueInputOption=RAW', `POST ${append}`, `POST ${append}`]);
    expect(JSON.parse(f.mock.calls[0]![1].body)).toEqual({ values: [HEADER] });
    expect(JSON.parse(f.mock.calls[1]![1].body).values).toEqual([['A', '2026-11-13', 'https://a.com/jobs/1', 'Chicago, IL']]);
    expect(JSON.parse(f.mock.calls[2]![1].body).values).toEqual([['A', '2026-11-13', 'https://b.com/jobs/1', '']]);
    expect((await getSheet()).cols).toBe(4);
  });
});

describe('markSubmitted', () => {
  const later = (h: number) => new Date(day.getTime() + h * 3600_000);
  it('dates the application just filled on that site to the day it was sent, in both logs', async () => {
    await trackApplication('Old', 'https://acme.wd1.myworkdayjobs.com/x/job/Old_R1/apply', new Date(2026, 10, 10));
    await trackApplication('A', 'https://acme.wd1.myworkdayjobs.com/x/job/A_R2/apply', day);
    await getTracked(); // copied into the Applications log with the fill date
    await markSubmitted('https://acme.wd1.myworkdayjobs.com/x/userHome', later(1)); // after midnight
    expect((await getApplications()).map((a) => a.date)).toEqual(['2026-11-10', '2026-11-14']);
    expect((await getTracked()).map((a) => a.date)).toEqual(['2026-11-10', '2026-11-14']);
  });
  it('the same job beats a newer one on the site', async () => {
    await trackApplication('A', 'https://boards.greenhouse.io/acme/jobs/1', day);
    await trackApplication('B', 'https://boards.greenhouse.io/acme/jobs/2', later(0.1));
    await markSubmitted('https://boards.greenhouse.io/acme/jobs/1#confirmation', later(1));
    expect((await getApplications()).map((a) => a.date)).toEqual(['2026-11-14', '2026-11-13']);
  });
  it('nothing for another site, or a fill over two hours old', async () => {
    await trackApplication('A', 'https://acme.com/jobs/1', day);
    await markSubmitted('https://other.com/thanks', later(1));
    await markSubmitted('https://acme.com/thanks', later(3));
    await markSubmitted('javascript:alert(1)', later(1));
    expect((await getApplications()).map((a) => a.date)).toEqual(['2026-11-13']);
  });
});

describe('fillAllowed (15 new applications a day)', () => {
  const job = (n: number) => `https://acme.com/jobs/${n}`;
  it('refuses a 16th new application today, but fills the steps of one already started, and starts again tomorrow', async () => {
    for (let n = 1; n <= 15; n++) {
      expect(await fillAllowed(job(n), undefined, day)).toEqual({ ok: true });
      await trackApplication('Engineer', job(n), day);
    }
    expect(await fillAllowed(job(16), undefined, day)).toMatchObject({ ok: false, message: expect.stringMatching(/15 applications today/) });
    expect(await fillAllowed(`${job(3)}#review`, undefined, day)).toEqual({ ok: true }); // a later step of the 3rd
    // Careers page's Apply led to another site: the same application, not a new one.
    expect(await fillAllowed('https://boards.greenhouse.io/acme/jobs/9', job(3), day)).toEqual({ ok: true });
    // Another job on that site led here: a new application.
    expect(await fillAllowed('https://boards.greenhouse.io/acme/jobs/9', job(16), day)).toMatchObject({ ok: false });
    expect(await fillAllowed(job(16), undefined, new Date(2026, 10, 14, 0, 5))).toEqual({ ok: true });
  });
  it('does not give a fill back when a row is deleted, nor count a step of a logged application', async () => {
    for (let n = 1; n <= 15; n++) await trackApplication('Engineer', job(n), day);
    await trackApplication('Engineer', `${job(1)}?step=2`, day);
    await fakeBrowser.storage.local.set({ applications: [] });
    expect(await fillAllowed(job(20), undefined, day)).toMatchObject({ ok: false });
    expect((await fakeBrowser.storage.local.get('dailyApplications')).dailyApplications).toEqual({ date: '2026-11-13', n: 15 });
  });
  it('lets only one of two tabs started together take the last application of the day', async () => {
    const later = new Date(2026, 10, 20, 12); // a week on: reservations the tests above left have expired
    for (let n = 30; n < 44; n++) await trackApplication('Engineer', job(n), later); // 14 started that day
    const [a, b] = await Promise.all([fillAllowed(job(50), undefined, later), fillAllowed(job(51), undefined, later)]);
    expect([a.ok, b.ok]).toEqual([true, false]);
    expect(await fillAllowed(`${job(50)}#step-2`, undefined, later)).toEqual({ ok: true }); // its own next step
    await trackApplication('Engineer', job(50), later); // its row: counted now, no longer reserved
    expect((await fakeBrowser.storage.local.get('dailyApplications')).dailyApplications).toEqual({ date: '2026-11-20', n: 15 });
    expect(await fillAllowed(job(51), undefined, later)).toMatchObject({ ok: false });
  });
  it('keeps reservations in storage.session, through a background restart; a fill that filled nothing gives its place back', async () => {
    const later = new Date(2026, 10, 21, 12);
    for (let n = 60; n < 74; n++) await trackApplication('Engineer', job(n), later); // 14 started
    expect(await fillAllowed(job(80), undefined, later)).toEqual({ ok: true });
    expect(Object.keys((await fakeBrowser.storage.session.get('reservedFills')).reservedFills as object)).toEqual([job(80)]);
    expect(await fillAllowed(job(81), undefined, later)).toMatchObject({ ok: false });
    await fillReleased(`${job(80)}#step-1`, later);
    expect(await fillAllowed(job(81), undefined, later)).toEqual({ ok: true });
    expect(await fillAllowed(job(82), undefined, new Date(later.getTime() + 11 * 60_000))).toEqual({ ok: true }); // 81's expired
  });
});
