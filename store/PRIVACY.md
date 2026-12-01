# Job Application Filler — Privacy Policy

Last updated: 2026-11-29

Job Application Filler is a browser extension that fills job application forms from a profile you build and review
yourself. This policy says what data the extension handles, where it goes, and why.

## What stays in your browser

Everything you give the extension is kept in the browser's extension storage on your device:

- your profile (name, contact details, address, education, work history, skills, and the answers you choose to enter for
  work authorization, sponsorship, salary, demographic/EEO questions and date of birth);
- the resume files you add;
- your Google Gemini or Anthropic Claude API key;
- answers you type into highlighted fields, saved so the same question can be answered again;
- the log of applications you filled (job title, company, date, link, and the status you set);
- if you save them, a job-site account password and the job loop's sign-in email and password (stored unencrypted unless you
  set a passphrase under Settings, which encrypts them and your Gemini API key);
- a cache of which form labels map to which profile fields.

None of this is sent to the developer. **Export backup** under Settings saves a copy to a file on your computer, encrypted with a
passphrase you choose; it goes nowhere else. **Delete all my data** on the setup page, or uninstalling the extension, deletes it.

## What leaves your browser, and to whom

**Google Gemini (under your own API key).** To build your profile, your resume files are sent to Google's Gemini API.
When a form asks a question no profile field covers, the question, its answer options and your profile are sent, except
the answers you enter by hand for work authorization, sponsorship, salary, demographic/EEO questions and date of birth,
which are never sent. To draft an answer to an open question ("Why do you want to work here?"), your profile, your
stored resume files, the page title and up to 8,000 characters of the job posting (from the job sites' public APIs
below, else the posting's data on the page, else the job page's text) are sent; the same job text goes along with a
question asking whether you are based near the job's location. When a job page says
nowhere in its data where the job is, up to 8,000 characters of its text (nothing from your profile) are sent to ask
for the location, which the application log marks "(guessed)". These requests go
directly from your browser to Google under your key and are governed by Google's Gemini API terms. If you enter a
Claude API key instead, the same requests go directly from your browser to Anthropic's API under that key, governed by
Anthropic's commercial terms, and none go to Google. On Google's free tier,
Google may use submitted content to improve its products.

**The mapping server (operated by the developer on Cloudflare Workers).** To decide which profile field each form box
wants, the extension sends the form's field labels, field types, section headings and answer option texts. When a
list words a fixed answer its own way ("I am not a protected veteran"), it sends that question, its options and the
extension's built-in list of possible answers (such as yes, no, veteran, decline), and picks yours itself. It never
sends your profile values, your resume or anything you typed. Cloudflare processes your IP address to apply a rate
limit. The server keeps no record of requests; if the AI model fails, an error message without the request content is
written to the server's error log.

**Greenhouse's public job API.** On Greenhouse application pages, the extension asks Greenhouse's public API for the job
description. The request contains only the employer's board name and the job id from the page address.

**Job locations, from the job sites' public APIs.** When it logs an application, the extension asks where the job is:
the application site's own public job API (Workday, Oracle, Dayforce, ADP), Greenhouse's or SmartRecruiters' public
API, or the job's posting page (on Avature, the job's page on the same site). Each request contains only the employer and
job id from the page address.

**The job sites you apply to.** When you press Auto-fill (and on the steps it moves to, or while the job loop runs), your profile
values, the answers above and your selected resume file are entered into the application form on that site. A saved
account or loop password is typed only into the sign-in form of a supported application site, over https. The extension
submits an application only if you turn on **Submit applications for me** for the job loop.

## What the extension does not do

- It does not sell or share your data, and it does not use it for advertising, credit or lending decisions, or anything
  unrelated to filling your applications.
- It has no analytics, tracking or telemetry.
- It does not read pages you browse other than to fill application forms there, and it reaches sites beyond the
  supported application sites only when you press its toolbar button or grant the optional "all sites" permission.

## Your choices

You can view and change your profile, resumes, API key and saved passwords on the extension's setup page, and your
application log on its Applications page. **Delete all my data**, under Settings on the setup page, removes everything the
extension stored in your browser, including saved answers and the mapping cache. Uninstalling the extension does the same.

## Changes

If this policy changes, the new version will be published with an updated date before the extension changes how it
handles data.

## Contact

Questions: worktodaysupport@gmail.com
