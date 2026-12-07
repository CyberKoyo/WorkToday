# Store listing text

Copy these into the two store forms.

## Shared

**Name:** workToday

**Summary / short description** (AMO max 250 chars, Chrome max 132):

> Auto-fill job applications from your reviewed resume profile and keep a log of where you applied.

**Description:** (do not list every supported site: Chrome rejected that as keyword spam, 2026-11-24)

> workToday fills job application forms for you from a profile you build once and review yourself.
>
> How it works
> • Add your resume (PDF, DOCX or text). Google Gemini, under your own free API key, reads it into a profile: contact details, education, work history, skills. You check every field and fill in what only you can answer (work authorization, sponsorship, demographic questions).
> • On an application page, press Auto-fill. The extension reads the form's labels, matches each box to your profile, fills it, attaches your resume, and outlines anything it guessed (purple for its own choices, blue for Gemini's) so you can check it. It never overwrites a field that already has a value.
> • Open questions ("Why do you want to work here?") get a draft written from your profile and the job description, for you to edit.
> • Every application you fill is logged with the date, link and job location. Move each one along (Applied, Screen, Interview, Offer, Rejected), get follow-up reminders, and see your response rates from the toolbar button.
> • Free plan: one profile and up to 15 new applications a day.
>
> Works on most job application systems, including Workday, Greenhouse, Lever and iCIMS. On any other site, press Auto-fill in the toolbar popup to fill the form on the page.
>
> Your data
> • Your profile, resumes, saved answers and application log stay in your browser.
> • Resumes, job page text and the questions no profile field covers go to Google Gemini (or Anthropic Claude) under your own key. Work authorization, sponsorship, salary and demographic answers are never sent.
> • Only the form's labels and option texts (never your answers) go to the extension's mapping server, to decide which box is which.
> • An optional passphrase encrypts your saved API key and passwords.
> • No analytics, no tracking, no ads. Delete all my data (in Settings) clears everything the extension stored.
>
> You stay in control: the extension never submits an application. Read every filled form before you submit.
>
> Needs a free Google Gemini API key from Google AI Studio (or a Claude API key).

**Category:** Chrome: Productivity → Workflow & Planning. AMO: pick the closest category the form offers (for example
"Other").

**Support email:** worktodaysupport@gmail.com

**Privacy policy:** `store/PRIVACY.md`. Public URL, once the server is redeployed: https://worktoday.keikoyoter-ui.workers.dev/privacy
(AMO: paste the text or give the URL; Chrome: the URL).

**Store images:** icon `extension/public/icon/128.png`; small promo tile `store/promo-tile-440x280.png`; screenshots
(1280x800, in this order) `store/screenshots/1-banner.png` (the banner on an application form), `2-filled.png` (after
Auto-fill: filled fields, the one left for you outlined), `3-dashboard.png` (dashboard and application log),
`4-profile.png` (the profile you review). They show a demo form and a made-up profile.

## Firefox (addons.mozilla.org)

**Source code:** yes, required (the code is bundled by Vite). Upload `extension/.output/extension-1.1.0-sources.zip`.

**License:** All Rights Reserved (the repository is private), unless you choose an open-source license.

**Release notes (1.1.0):**

> New
> • Toolbar button: your applications log, stats and an Auto-fill button. Alt+Shift+J runs Auto-fill.
> • Application tracker: move applications through Applied, Screen, Interview, Offer and Rejected; filter by status;
>   follow-up reminders (counted on the toolbar icon); response rates; select rows and delete them together.
> • Fills Experience and Education entries, and asks which resume to upload when you have several.
> • Finds fields that appear after an answer, and matches answer lists beyond English.
> • Answers the extension chose itself are outlined in purple, Gemini's in blue, so you know what to check.
> • Optional passphrase lock for your saved API key and passwords.
> • Encrypted backup file, to move everything to another browser.
> • A Claude API key works in place of the Gemini key.
> • More application sites, including Taleo, BrassRing, Avature, Cornerstone, Bullhorn, Zoho Recruit and Indeed Apply.
>
> Free plan
> • One profile and up to 15 new applications a day. Applications you have already started keep filling.
>
> Fixes
> • Many fixes to how answers are matched and filled across sites.

**Notes to reviewer:** (AMO max 3000 characters; this is 2754)

> Build: Node.js 24 and npm 11. Unzip the source package and from its root run `npm ci && npm run build:firefox -w extension`. The output, `extension/.output/firefox-mv2`, is identical to the upload. No .env is needed: the build then uses the hosted mapping server (https://worktoday.keikoyoter-ui.workers.dev) and leaves out the optional Google Sheets and Gmail features.
>
> Testing without an API key: on the setup page (opens on install; later about:addons → workToday → Options), click Profile, enter a name and email and press "Save & mark reviewed". Open any public Greenhouse application form (job-boards.greenhouse.io) and press Auto-fill on the banner. Please do not submit. A key is only needed to read a resume and draft open answers.
>
> Changes since 1.0.0 that touch review:
> • Optional remote service api.anthropic.com, only when the user enters a Claude key instead of a Gemini key. It gets what Gemini would (resume, job text, open questions) under the user's own key, via Anthropic's official SDK.
> • One new mapping-server request: for an unrecognised dropdown it gets the question label, its option texts and generic words such as "yes" or "decline", and returns which option means which. The user's answer is never sent; it is picked locally.
> • Optional passphrase lock for saved secrets: PBKDF2-SHA256 (600,000 iterations) and AES-GCM via Web Crypto. The key lives only in storage.session, never in storage.local or a content script.
> • Backup file: encrypted the same way (passphrase of 10+ characters), saved only to the user's disk.
> • On some sites the extension presses a privacy or terms step for the user (ADP "Consent & Continue", Taleo "I Accept", Eightfold "I Agree", Workday's account terms box, Avature's EEO consent) and types the user's name and initials into e-signature steps. Each is shown on the banner. It never presses Submit.
> • Free-plan limits (one profile, 15 new applications a day) are counted in the browser. No account, payment or licence check.
> • Keyboard command Alt+Shift+J runs Auto-fill. Name and description localized (de, es, fr, pt_BR). Content script on more application sites (see manifest), https only.
>
> Remote services: generativelanguage.googleapis.com or api.anthropic.com (user's own key); the mapping server, which receives only field labels, types and option texts; boards-api.greenhouse.io (public job descriptions and locations); api.smartrecruiters.com and the job site's own public posting API on the form's origin (Workday, Oracle, Dayforce, ADP Workforce Now), sent only the employer and job id from the page address. No remote code is loaded.
>
> The optional <all_urls> permission is requested only from the setup page ("Allow on all sites"), to show the banner on employers' own careers sites.

## Chrome Web Store

**Test instructions** (Test instructions tab):

> No account or credentials are needed. The setup page opens on install (later: the gear in the toolbar popup). Click
> Profile, enter a name and email and press "Save & mark reviewed". Then open any public Greenhouse job application
> form (job-boards.greenhouse.io) and press Auto-fill on the banner at the top right, or Auto-fill in the toolbar popup.
> Please do not submit. An API key (a free Gemini key from Google AI Studio, or a Claude key) is only needed to read a
> resume and draft open answers.
>
> New in 1.1.0: the toolbar popup shows the applications log, stats and an Auto-fill button; a status tracker with
> follow-up reminders; an optional passphrase lock for saved secrets (PBKDF2 and AES-GCM, key kept only in
> storage.session); an encrypted backup file saved to the user's disk; an optional Claude key in place of Gemini
> (api.anthropic.com, the user's own key, Anthropic's official SDK); a keyboard command
> (Alt+Shift+J). The free-plan limits (one profile, 15 new applications a day) are counted in the browser: there is no
> account or payment. The permissions are those of 1.0.0, plus content script access to the new application sites
> (Taleo, BrassRing, Avature, Cornerstone, Zoho Recruit, Indeed Apply). On some sites the extension presses a privacy or terms
> step and types an e-signature for the user, shown on the banner. It never presses Submit.

**Single purpose:**

> Fill job application forms from the user's own reviewed profile and resume, and keep a log of where they applied.

**Permission justifications:**

- `storage`: keeps the user's profile, resume files, settings, saved answers and application log in the browser.
- `unlimitedStorage`: resume files (several versions, up to a few MB each) and the application log can exceed the
  default 10 MB storage quota.
- `activeTab`: when the user presses the toolbar button, the extension fills the application form on the current tab,
  on sites it has no standing access to.
- `scripting`: injects the form-filling script into the current tab after a toolbar press, and registers the banner
  script for all sites once the user presses "Allow on all sites".
- Host permission `https://worktoday.keikoyoter-ui.workers.dev/*`: the extension's mapping server, which receives form
  field labels (never the user's data) and returns which profile field each one asks for.
- Host permission `https://generativelanguage.googleapis.com/*`: Google Gemini, called with the user's own API key to read
  their resume and answer or draft application questions.
- Content script hosts (Workday, Greenhouse, iCIMS, Oracle, SuccessFactors, Ashby, ADP, Eightfold, Phenom, Lever,
  Dayforce, SmartRecruiters, Tesla careers, Workable, JazzHR, Recruitee, Paylocity, Gem, Breezy HR, Pinpoint, Rippling,
  Teamtailor, BambooHR, Personio, Jobvite, UKG Pro, ADP Workforce Now, Paycom, Freshteam, JobScore, Homerun, Manatal,
  Comeet, Taleo, BrassRing, Avature, Cornerstone, Zoho Recruit, Indeed Apply): shows the Auto-fill banner on these job
  application sites' application pages.
- Optional host permission `<all_urls>`: requested only when the user presses "Allow on all sites" on the setup page, so
  the banner appears on employers' own careers sites.

**Host permission justification** (one box, max 1000 characters; this is 849):

> worktoday.keikoyoter-ui.workers.dev: the extension's mapping server. It receives form field labels and option texts (never the user's answers) and returns which profile field each one asks for.
>
> generativelanguage.googleapis.com: Google Gemini, called with the user's own API key to read their resume and answer or draft application questions.
>
> Content script hosts: job application sites (Workday, Greenhouse, Lever, iCIMS, Oracle, SuccessFactors, SmartRecruiters, Ashby, ADP, UKG, Taleo, BrassRing, Avature, Cornerstone, Indeed Apply and the others in the manifest). The script shows the Auto-fill banner on their application pages and fills the form only after the user starts Auto-fill.
>
> Optional <all_urls>: requested only when the user presses "Allow on all sites" on the setup page, so the banner also appears on employers' own careers sites.

**Remote code:** No, I am not using remote code.

**Data usage (check these):**

- Personally identifiable information (name, email, phone, address, education and work history in the profile).
- Authentication information (an optional job-site password the user saves, typed only into that site's sign-in form).
- Website content (job descriptions and form labels sent to Gemini and the mapping server).

Then certify all three statements: not sold to third parties; not used or transferred for purposes unrelated to the
single purpose; not used to determine creditworthiness or for lending.
