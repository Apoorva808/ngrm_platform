# GRM Platform: pilot build

Working frontend and backend for the Graduate Readiness Mission pilot. It covers an explainable readiness score,
a plan the student controls, mentor review, college cohort views, and aggregated employer insight.

The goal is a pilot that a university can run with real students once the items under "Before real students" are done.

**To go live:** follow [`deploy/README.md`](deploy/README.md). It sets up the pilot on one server in an Indian data centre, with HTTPS and daily backups, in about ten minutes.

## Run it

Requires Node.js 22.13 or newer (tested on 22.13, 22.23 and 24). Nothing else is needed: the local database is built into Node.

```bash
npm install
cp .env.example .env      # demo settings are already on
npm start                 # http://localhost:3000
npm test                  # 99 tests
npm run walkthrough       # browser check of every page (needs Playwright; see test/browser/walkthrough.js)
npm run day-one           # a real pilot's first day on an empty database in live mode (needs Playwright)
npm run seed              # wipe and reload the sample data
```

The first start creates `data/ngrm.sqlite` and loads sample data. All names, colleges and employers in it are invented.

## Demo accounts

With `DEMO_MODE=true` the sign-in page shows one-click accounts. All end in `@demo.grm.in`.

| Account | Role | What to try |
|---|---|---|
| ananya@ | Student (BA Psychology, year 2, aiming for HR) | Score, plan, accept or decline steps, add evidence, export or delete data |
| kavya@ | Mentor | Review queue, approve or comment on plans, verify evidence, record college assessment results, cohort view |
| volunteer@ | Volunteer mentor (industry, no college) | Mentees who asked for a volunteer, review queue, skill assessments (no marks), mentoring hours and a certificate |
| placement@ | College placement cell | Cohort readiness by programme (groups under 5 hidden), which roles each programme leads to, students interested in introduction requests |
| recruiter@ | Employer | Skill supply by college, post demand, request introductions, see how many replied |
| research@ | Researcher | Pseudonymous export of students who agreed to the study |
| admin@ | Admin | Add colleges, employers and people; switch rules on or off, adjust thresholds; audit log |

The other sample students (`student1@sample.grm.in` onwards) fill the totals; they have no passwords. An admin can give any of them one with "Reset password".

**Sign-up and sign-in use an email and a password. No codes are sent.**

- **Sign-up.** Anyone can create an account on the sign-up page with their name, email and a password. Students choose their college from the list and are in straight away. Mentors, placement cells, employers and researchers can sign up too, but their account waits on the Admin page until an admin approves it, because those roles see information about students. Admin accounts are never created by sign-up. Set `SIGNUP=off` to close sign-up, and `SIGNUP_DOMAINS` to limit student sign-up to college email addresses.
- **Admin-added accounts.** An admin can add people on the Admin page, one per line: `name, email, role, college or employer, mentor email`. Nothing is saved if any line has a mistake. Each new person gets a temporary password, shown once to the admin to hand over; the person must choose their own at first sign-in.
- **Forgotten password.** The admin clicks "Reset password" beside the person and hands over the new temporary password. The old one stops working and open sessions end.
- **Passwords** are stored only as salted scrypt hashes, need at least 10 characters, refuse common choices, and lock for 15 minutes after five wrong tries.
- **What this does not check.** With no code, nothing proves that a person owns the email they type. Someone could sign up as a student with another person's address. Staff roles are protected by admin approval; for students, set `SIGNUP_DOMAINS` and have mentors confirm who their students are. To add an emailed 6-digit code at sign-up (and as a second way to sign in and reset a password), set `EMAIL_CODES=on` with `MAIL_FROM` and a Brevo or Resend key.

Codes are limited to one every 30 seconds and five an hour per email, and lock after five wrong tries.
Admins can search for an account and remove it (for example when someone leaves or asks to be erased). A mentor's past reviews stay with the student.

## How it is built

```
server/
  index.js     start-up, .env loading, refuses unsafe production settings
  app.js       all API routes, role checks, consent checks, audit logging
  library.js   kinds of work and disciplines used to place typed roles and programmes
  domain.js    scoring formula v0.4, Mini-IPIP items, bands, rule library, what-if projections
  auth.js      passwords, sign-up, sessions (and optional email codes)
  ai.js        optional Gemini rewording, with a safety check
  db.js        SQLite helpers
  backup.js    daily backups of the database and proof files
  schema.sql   local database tables
  seed.js      invented sample data
public/        the pages (plain HTML, CSS, JavaScript, no build step)
deploy/        live pilot on one server in India: Docker Compose, HTTPS (Caddy), setup, update, restore, off-server backups
db/postgres/   Postgres scripts for a later move to Supabase (behind the current tables; not needed for the pilot)
test/          scoring and API tests; test/browser/ has the page-by-page browser walk-through
```

One dependency (Express). The scoring and rules live on the server only, so the browser cannot change a score.

## How the five pilot rules are enforced

1. **Same answer every time.** The score is a fixed formula (`server/domain.js`, version `v0.4`). Every saved score stores its inputs, each factor and the formula version, so any number can be traced and re-checked. Students can attach a proof file (PDF, PNG or JPEG, up to 5 MB); only the student and their own mentor can open it, and it is deleted with the item or the account. Evidence counts at half while it waits for a mentor and in full once verified. A mentor records assessment results (a role skill or a transversal skill); that score is then locked and the student cannot change or delete it.
2. **Students decide.** Recommendations come from a rule library, ranked by how much each would raise the score. Students accept or decline each one. A mentor cannot override a decline (the API returns 409).
3. **Consent first.** Each use needs its own consent: profile, personality questions, AI wording, employer introductions, research study. Under-18s must name a guardian, and that status is kept on every later consent change. Consent can be withdrawn and is stored as a history. Withdrawing questionnaire consent removes the answers everywhere, including earlier recorded scores and the study baseline. The personality questionnaire is answered inside the platform; answers save as they are given and count only once all 20 are in. Nothing is pre-selected.
4. **No individual data for employers or colleges.** Employers and placement cells see counts only. Any group under 5 is hidden, and employer counts are rounded to the nearest 5 so one total cannot be subtracted from another to find a small group. Colleges never see programmes with fewer than 5 students, for the same reason, and college counts are also rounded to 5, averages to whole numbers, and percentages shown only when both sides have 5 or more students, so comparing views over time cannot reveal one student. Introduction requests need at least 5 students who opted in. Students who opted in see the request and choose "I'm interested"; only their own placement cell then sees their name, and puts them in touch. The employer sees only how many replied.
5. **Everything is logged and reversible.** Sign-ins, score runs, consent changes, reviews, verifications, exports and deletions are written to an audit log. Students can download all their data or delete their account.

AI is optional. When switched on (`GEMINI_API_KEY` and the student's AI consent), Gemini only rewords the reason for a step. The new wording is rejected if it adds a number, a link or changes length too much, and the original is used instead. AI never changes a score or a ranking.

## Typed roles and programmes

Aspired roles and programmes are not limited to a list. Anyone can pick a suggestion or type their own, on every kind of account.

- **A typed role** ("Data Scientist", "Chartered Accountant", "IAS officer") is matched by keywords to one of 28 kinds of work in `server/library.js` and takes that kind's four skills, target levels, project idea and internship wording. No AI model is involved, so the same text always gives the same result. A role GRM cannot place starts with four general workplace skills and is flagged for the admin.
- **A typed programme** ("B.E. Mechanical Engineering") is matched to a discipline and a usual length in years.
- **Personalised by both.** The programme's discipline and the role's kind of work decide whether the student is on a direct path, a related path or a career switch. The score page and the plan say which, and the course, project, internship and clarity steps are worded for that role and that programme. This changes wording and suggestions only, never the score.
- **Students** also see roles commonly chosen after their programme, as one-tap suggestions.
- **Mentors** assess the typed role's own skills, and can find mentees by typing a name, programme or role.
- **Placement cells** type a programme or role to narrow the cohort view; for a role they see what share of students are assessed at the level each skill expects. Groups under 5 are never shown on their own, and only one filter applies at a time.
- **Employers** type the job title they use, get its skills to post a requirement against, and are pointed to how students word the same job when few chose that exact title.
- **Researchers** narrow the records and averages by typing a programme or role; groups under 5 show nothing.
- **Admins** see every typed role and programme with how much it is used, correct a role's skills and target levels, list it for everyone, or remove it when unused. A student's typed entries are visible only to them and to staff until an admin lists them. Skills lock once students have been assessed on them.
- **Limits.** Matching is by keyword, so an unusual title can land in the wrong kind of work until the admin corrects it. The same job typed two ways ("Software Engineer", "Software Developer") is two roles; employers are pointed to the nearby one, but the two are not merged.

## How the plan is personalised

The plan is what makes GRM different, so every step is built from the student's own data rather than a template with the role name swapped in. Two students aiming for the same role get different plans.

- **Which skill to work on.** Not simply the lowest number: the biggest gap to the role's target level, weighted up by how many openings employers posted for that skill. The card says so ("Employers on GRM asked for it in 4 openings…"), and claims a skill is the most asked-for only when it is.
- **Proof first.** Evidence the mentor asked proof for comes straight after confirmation ("Add proof for “Summer internship”"), with the points it is worth once verified. Evidence still waiting is a step of its own, ranked by what it adds.
- **Time left.** A final-year student is told to line up an internship or placement before graduating, this semester; first-years are pointed to a short first internship or job-shadowing; CGPA advice changes in the final year.
- **Where they want to work.** The internship step names organisations with openings for the role in the student's typed cities, crediting the source, or says plainly that there are none on GRM yet.
- **What they wrote.** The project, co-curricular and transversal-skill steps are built around the student's typed interests and goal. If the goal points to a different kind of work from the aspired role ("I want to teach…" with Data Analyst), a step suggests adding it as another role to compare.
- **Other roles.** A student can add up to two more roles they are considering. My score shows each side by side: path from their programme, which of the role's skills they already show (matched by name), and openings in the last 90 days. One tap makes another role the main one; the two swap.
- **What employers typed.** A skill an employer typed in their own words becomes a step: learn it, or, if the student already listed it, add proof of it. These never change the score and say so.
- **Peers.** Where 5 or more students at the same college aim for the same role (or are on the same programme), steps say what share of them have a verified internship, project or role. Rounded to 5%, shown only when the rest of the group is also 5 or more, never with names.
- **Programme and role.** Course, project and internship wording follows whether the student is on a direct path, a related path or a career switch.
- **Bands.** A step that alone would move the student into the next band says so.
- **Built from.** Every step lists the facts it was built from, on the student's plan and in the mentor's review queue, so both can see why it is there.
- **Ranking.** Confirmation and requested proof first; then up to five steps that raise the score, largest gain first (the role-skill course is always kept); then the personal steps that do not change the score; then the human counsellor.
- **Assumptions are stated.** A course is assumed to lift a rated skill by 15, or to bring an unrated skill to 50; the card says which.
- **Limits.** Keyword matching decides what a typed goal "sounds like", so it can misread unusual wording. Peer shares describe what others have done, not what caused their scores. Demand counts only openings on GRM: those employers posted and those the team added from public sources.

## Typed and personal, everywhere

- **Nothing is filled in for anyone.** A new student has no profile until they type their programme, their year and the job they are aiming for; there is no default programme, role or year. Skill ratings, CGPA, personality, career clarity and every own-words box start empty, and a blank rating stays blank ("Not rated yet"). Every other typed box on the site starts empty too (kind of evidence, account type at sign-up, the mentor's student and skill boxes, the employer's role, openings and city, the admin's choices), and a form cannot be sent while one of its typed boxes is empty, so nothing is ever assumed.
- **Every student has a mentor.** A student who signs up, or is added without a named mentor, is given the mentor at their college with the fewest students. When a mentor account is approved or added, students at that college who have nobody are shared among the mentors. The placement cell sees each mentor's load (counts only, no student names) and can share out anyone still waiting with one button. If a college has no mentor yet, its students wait and the placement cell is told so.
- **Nothing drops down.** There are no dropdowns, suggestion lists, sliders or date pickers anywhere. The one exception is the personality questionnaire, which keeps its published five-point answer scale as a row of choices. Every answer is typed into a plain box, and the words the box understands are shown as ordinary text beside it ("Type one of: 1st year · 2nd year · 3rd year"). A few letters are enough when they fit only one answer, and "2" or "second" both mean 2nd year. Where the answers are fixed because the score or access depends on them (year, kind of evidence, kind of account), typing must match one of them and the box says so if it does not. Dates are typed as 5 Oct 2026, 05-10-2026 or Oct 2026. For roles and programmes the box says, as text, which wording GRM already has, so the same job is not added twice.
- **College at sign-up** is typed. A few words that fit one known college are enough; words that fit several ask for the full name. A college not in the list is added as "typed at sign-up" and the student gets in; it is offered to others only after the admin confirms it.
- **In the student's own words.** On the score page a student can type their goal, interests, where they want to work, and up to eight other skills with their own rating. GRM uses these to suggest roles ("From what you wrote"), to show how many openings are in their cities, and to tell them when an employer has asked for a skill they listed. The mentor sees all of it and can search mentees by any of it. None of it changes the score.
- **Steps of their own.** A student can type any step into their plan, give it a time, and tick it off. It appears on the roadmap and to the mentor, and does not change the score.
- **Employers** can type further skills they need, in their own words, on each requirement.
- **A personal line on every page** greets the signed-in person by name and says what is theirs and what is waiting: for a student their programme, role, path and score and what the mentor still has to confirm; for a mentor what is waiting to verify, confirm and assess; for a placement cell, employer, researcher and admin their own counts.
- **Limits.** Role ideas from typed text use keyword matching, so they can miss or misread unusual wording. Typed skills are matched to employer wording by exact words only ("Tally" matches "tally", not "Tally Prime").

## Scoring formula v0.4

Set from the advisers' review in November 2026. Eight parts, weights out of 100:

| Part | Weight |
|---|---|
| Academic excellence: CGPA 15, internships 10, projects and dissertation 10 | 35 |
| Technical skills for the aspired role (four skills) | 20 |
| Transversal skills: communication, leadership, creativity, problem solving, teamwork | 20 |
| Social-emotional: conscientiousness and emotional stability from the Mini-IPIP | 10 |
| Co-curricular achievements: hackathons, competitions, NSS, NCC, clubs, volunteering | 10 |
| Career clarity | 5 |

- **Students never wait.** What a student reports about themselves counts at half straight away and in full once confirmed: a CGPA once the mentor confirms it against college records (a later change sends it back), a role skill once the college assesses it, a transversal skill once the mentor assesses it, and evidence once the mentor verifies it. Evidence the mentor asked proof for counts nothing until the proof is added. Mentor review never blocks a step. The page also shows a "confirmed only" score.
- **Unchecked claims are capped.** Items waiting for a mentor can add at most half of a factor (internships, projects, co-curricular), and at most 10 points to technical skills, so a list of invented items can never fill a factor. A student can have at most 10 items waiting and 60 in total.
- **Personality.** The 20-item Mini-IPIP (Donnellan, Oswald, Baird & Lucas, 2006), public-domain IPIP items answered from very inaccurate to very accurate, with the published reverse keying. Only conscientiousness and emotional stability (100 − neuroticism) count, as the traits with the most evidence for job performance; the full five-trait profile is shown to the student only, never to mentors, employers or in the one-page report. It is self-report, and the outcome study will test whether it predicts anything.
- **Unanswered is left out, never guessed.** A part with no answer (CGPA not entered, questionnaire not finished or consent withdrawn, no transversal skill rated, clarity not rated) is "not yet rated". The score is the weighted average of the rated parts, and the page shows what share of the formula it covers.
- **Limits against flooding.** An employer can post at most 3 requirements and 500 openings per role in 90 days, and can withdraw a post. Passwords need 10 characters and common ones ("password123") are refused. A CGPA outside 0 to 10 is refused, not adjusted.
- **Research export.** Pseudonyms, month-only dates, scores rounded to 5, CGPA-based score in wide bands. Where fewer than 5 participants share a programme, year and aspired role, the role, then year, then programme is withheld; rare CGPA bands are withheld too.
- **CGPA and career clarity** can be corrected but not cleared once entered, so a low value cannot be hidden.
- **Class 12 marks for first-years.** A student with no CGPA yet can enter their Class 12 percentage. It stands in for the CGPA on the same terms (half until the mentor confirms it from the marks card, full after) and is replaced by the first CGPA.
- **Openings from public sources.** Most employers will not post on a new platform, so an admin can add openings found on company career pages, government recruitment notices, Employment News, partner organisations, job portal listings (where the portal's terms allow) or recruitment agencies (only with the agency's client's agreement, which the admin must confirm). Each has its kind and source named and linked. Many can be added at once, one per line; nothing is saved if any line has a mistake. They count in live demand for 90 days alongside employers' own posts, and students see where each came from.

## Added after the advisers' review (November 2026)

- **Volunteer mentors.** People from industry, government and education can sign up as volunteer mentors (sector, organisation, up to 5 areas, how many students they can take). The admin approves them like any mentor. A volunteer is never assigned automatically: a student asks for one on the My plan page and is matched by their aspired role, its skills and their goal. One volunteer per student, on top of the college mentor; the student can end it at any time. Volunteers review plans, check proof and assess skills, but only a mentor at the student's college can confirm CGPA or Class 12 marks, and the college views are closed to them.
- **Mentoring hours and certificate.** Every mentor can log time (one-to-one, group, or reviewing work), and after an hour or more get a certificate with a code. Anyone can check the certificate at `certificate.html?code=…` without signing in. It shows hours, sessions and the number of students, never their names. It is a snapshot: later changes to the log do not alter it.
- **Programme-to-role map.** The placement cell types, for each programme, up to 5 roles its students usually go into. Students of that programme at that college see them beside "Other roles you are considering" and can add one to compare with a click. They are ideas only and never touch the score.
- **AI first look at proof files.** A separate consent, off by default. With it and `GEMINI_API_KEY` set, an uploaded proof file is sent to Gemini, which answers whether the name and title seem to match, the issuer and date, and a one-line summary. The mentor sees this as a hint beside the item. It never verifies anything. Links are stripped from the answer; withdrawing the consent deletes every such note. Not yet tried against the live Gemini service.
- **Not changed.** The skill check stays as it is (self-rating at half until a mentor assesses it). One-on-one paid talks were dropped. Automated search of job portals remains for later; openings from portals are added by the team, with the link.
- **One-page report.** A student can print or save a one-page summary for employers: score and band, confirmed-only score, each part, skills marked assessed or self-rated, and verified evidence. Personality data is never included.
- **Known limits.** The weights are a starting point, not yet validated against outcomes. Skill matching between roles is by exact skill name. Because unanswered parts are left out, a student who never answers the questionnaire is scored without it; completeness is shown beside every score.
- Every recorded score stores its inputs and formula version. Scores recorded under v0.1 to v0.3 keep that label.

## Added for the pilot launch (December 2026)

- **Guardian consent that can be verified.** DPDP Act section 9 and Rule 10 of the DPDP Rules 2025 (in force from 13 May 2027) need a parent's or guardian's verifiable consent before a child's data is processed. A student who says they are under 18 chooses their consents, names their parent or guardian and how they are related, and gets a link (also emailed to the guardian, if an email is given and email is set up). The guardian opens it, reads the notice, says yes or no to each use, declares that they are an adult and the student's parent or lawful guardian, and types their name as a signature. Until then none of the student's choices take effect; afterwards only the uses the guardian allowed do. The guardian can change or withdraw with the same link for a year. A college mentor or admin can instead record a signed paper form (`guardian-form.html`), which the college keeps. Links work for 14 days, are stored only as hashes, are replaced by newer ones, and are limited to five a day per student. Students waiting for a guardian are listed for their mentor and the admin.
- **Invitations and forgotten passwords by email.** With an email provider set up (and emailed codes off), people an admin adds are emailed a one-time link to choose their password (valid 7 days), and "Forgot it?" on the sign-in page emails a link valid for one hour (at most three an hour per account; the answer never reveals whether an email has an account). An admin's "Reset password" also sends a link. Without email, temporary passwords work as before.
- **Daily backups.** A full copy of the database (made with SQLite's `VACUUM INTO`, safe while the app runs) and a mirror of proof files, every day, kept 14 days by default. The Admin page lists them and has "Back up now". `deploy/offsite-backup.sh` copies them off the server.
- **Health check.** `GET /api/health` answers whether the database works and whether a backup is overdue, for the host and an uptime monitor.
- **Request ceiling.** 900 requests per 5 minutes per signed-in person, and half that per network address when signed out, on top of the existing sign-in limits. Counted per person because a whole college may share one address.
- **Help and feedback.** `help.html` answers common questions for each role and parents. Signed-in people can send a problem, question or idea; admins see them on the Admin page and mark them done.
- **Pilot progress.** The Admin page shows, for each college, students, consent given, profiles filled, mentor coverage, weekly activity, evidence added, verified and waiting, under-18s waiting for a guardian, and mentors, with a CSV download. Exact counts, for the pilot team only.
- **Clean shutdown.** On a restart the server finishes requests in progress and closes the database.

## Real courses and live updates

- **Checked courses.** The step for a student's weakest skill names real courses with links (NPTEL/SWAYAM, Kaggle, freeCodeCamp, Coursera, Google, HubSpot, Poynter, Figma). The starter list is in `server/courses.js`; each title and link was checked on 10 Nov 2026. Admins add and remove courses on the Admin page, and students see changes at once. Providers move and retire courses, so open the links at the start of each semester.
- **Live search.** Each course step also links to a live search for that exact skill on SWAYAM, Class Central and Coursera, so students always see what is running now. Admins can change the sites.
- **Live screens.** The plan, evidence, mentor queue and employer pages refresh on their own every 30 seconds (paused while someone is typing or the tab is hidden).
- **Live course feed.** Each course step also lists courses fetched from Coursera's catalogue for that exact skill, refreshed once a day per skill. Only the skill name is sent. The Admin page shows whether the feed is working and has a test box. If the feed is down or changes, students still see the checked courses and search links. Set `COURSE_FEED=off` to switch it off. This feed was built and tested against a stand-in; confirm it on the hosted site with the test box, and check Coursera's terms before relying on it.
- **Skills in demand.** The plan page ranks the skills partner employers are asking for (openings in the last 90 days) against the student's own level, and the course step says when its skill is in demand. This is demand posted on GRM, not a national job count.
- **Live activity.** Admins see people active today, sign-ins, student actions, evidence waiting, and a 14-day chart, exact and without names. Placement cells see their own college's last 7 days, hidden under 5 and rounded to 5.
- **Not included.** There is no feed from SWAYAM (no public feed we could rely on) and no outside job-market data: the open jobs feed we looked at (Adzuna) restricts republishing its data in aggregated form without written consent. Demand shown to students is what employers post on this platform.

## Quality checks done

- 99 automated tests (`npm test`) covering scoring, sign-in limits, access between roles, consent, small-group protection, introductions, assessments, admin tools, data rights, and the AI wording path (with a stand-in for Google's service).
- The tests pass on Node 22.13, 22.23 and 24. Node 22.12 and older cannot run the built-in database, and the server says so.
- A browser walk-through of every page for all six roles, signed out, and the new guardian and password pages, at desktop and phone widths (`npm run walkthrough`): no page errors, no console errors, no server errors, no page wider than the screen, and no WCAG 2.1 AA violations found by axe-core. It also walks the under-18 path end to end: sign-up, guardian link, guardian confirms on another phone, student starts.
- A first-day check in live mode on an empty database (`npm run day-one`): no sample data or demo accounts appear; the first admin signs in with `ADMIN_PASSWORD` and must change it; adds a college, a mentor and a student; the student and mentor sign in on phones with their temporary passwords, choose their own, and the student gives consent and reaches the start form; the mentor sees the student; the admin sees the college in pilot progress and makes a backup.
- An automated accessibility scan (axe-core, WCAG 2.1 AA) of every page in normal and high-contrast mode: no violations. Keyboard-only use works.
- Speed with 20,000 extra students: every page answers in under 0.2 seconds.
- The Postgres scripts were applied to Postgres 16 and their access rules tested role by role.

- An independent review by a separate reviewer who had not seen the build. All of its confirmed findings are fixed and covered by tests.

Not yet tested, because they need real services or accounts: email delivery, the live Gemini service, the Docker image and HTTPS on a real server (the app was run in live mode, but the image could not be built here), and a review with screen-reader users.

## Main API routes

| Area | Routes |
|---|---|
| Sign-in | `POST /api/auth/sign-up`, `POST /api/auth/sign-up/verify`, `POST /api/auth/request-code`, `POST /api/auth/verify`, `POST /api/auth/password`, `POST /api/me/password`, `POST /api/admin/users/:id/reset-password`, `POST /api/auth/sign-out`, `GET /api/me` |
| Student | `GET/PUT /api/me/profile`, `POST /api/me/score`, `GET /api/me/score-history`, `GET/POST/PATCH/DELETE /api/me/evidence`, `GET/POST /api/me/intro-requests`, `GET /api/me/recommendations`, `PATCH /api/me/recommendations/:ruleId`, `GET/POST /api/me/consents`, `PATCH /api/me/intro-opt-in`, `POST /api/me/baseline`, `GET /api/me/export`, `DELETE /api/me` |
| Mentor | `GET /api/mentor/mentees`, `GET /api/mentor/queue`, `POST /api/mentor/assessments`, `PATCH /api/mentor/reviews/:studentId/:ruleId`, `POST /api/mentor/evidence/:id`, `GET/POST /api/mentor/sessions`, `DELETE /api/mentor/sessions/:id`, `POST /api/mentor/certificate`, `GET /api/certificates/:code` (public) |
| Guardian consent | `POST /api/me/guardian`, `POST /api/guardian/lookup`, `POST /api/guardian/confirm`, `POST /api/guardian/withdraw` (the guardian's link; no sign-in), `GET /api/guardian/waiting`, `POST /api/guardian/paper` |
| Passwords by link | `POST /api/auth/forgot`, `POST /api/auth/link/check`, `POST /api/auth/link/use` |
| Running the pilot | `GET /api/health`, `POST /api/feedback`, `GET /api/admin/feedback`, `PATCH /api/admin/feedback/:id`, `GET /api/admin/pilot`, `GET /api/admin/pilot.csv`, `GET` and `POST /api/admin/backups` |
| Volunteer mentors | `GET /api/me/mentors`, `POST` and `DELETE /api/me/volunteer-mentor`, `GET /api/admin/volunteers` |
| College | `GET /api/college/cohort?programme=`, `GET /api/college/intro-requests`, `GET/PUT /api/college/programme-roles` |
| Employer | `GET /api/employer/supply?role=`, `POST /api/employer/demand`, `DELETE /api/employer/demand/:id`, `GET/POST /api/employer/intros`, `GET /api/demand` |
| Research | `GET /api/research/export` |
| Typed details | `POST`, `PATCH`, `DELETE /api/me/steps`, `GET /api/me/today`, `POST /api/admin/orgs/:id/confirm` |
| Typed roles and programmes | `POST /api/library/role`, `POST /api/library/programme`, `GET /api/library/suggest?programme=`, `GET /api/admin/library`, `PUT` and `DELETE /api/admin/library/roles/:key`, `PUT` and `DELETE /api/admin/library/programmes/:id` |
| Admin | `GET /api/admin/people?q=`, `POST /api/admin/orgs`, `POST /api/admin/users`, `DELETE /api/admin/users/:id`, `GET /api/admin/audit`, `GET /api/admin/rules`, `PATCH /api/admin/rules/:id`, `GET/POST /api/admin/openings`, `POST /api/admin/openings/import`, `DELETE /api/admin/openings/:id` |

## Settings (.env)

| Name | Meaning |
|---|---|
| `PORT` | Port, default 3000 |
| `SESSION_SECRET` | Long random string. Required in production |
| `DEMO_MODE` | One-click sample accounts. Must be `false` in production |
| `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` | The first admin account. `ADMIN_PASSWORD` is the password for the first sign-in; the admin is then asked to choose their own, and the setting is ignored from then on |
| `EMAIL_CODES` | `on` adds emailed 6-digit codes (to confirm an email at sign-up and as a second way to sign in). Needs the mail settings below. Default: off, password only |
| `DEV_SHOW_OTP` | With `EMAIL_CODES=on`, shows codes on screen for testing. Must be `false` in production |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Optional AI rewording |
| `DB_FILE` | Local database path |
| `MAIL_FROM`, `RESEND_API_KEY` or `BREVO_API_KEY` | Optional. Sends the codes when `EMAIL_CODES=on`, and a note to staff when their sign-up is approved |
| `SIGNUP` | `off` closes sign-up, so only admins add accounts. Default: open |
| `SIGNUP_DOMAINS` | Optional. Comma-separated email domains students must sign up with, for example `college.edu.in` |
| `COURSE_FEED` | `coursera` (default) or `off`. Controls the live course feed |
| `UPLOAD_DIR` | Where proof files are kept. Default: an `uploads` folder beside the database |
| `ORG_NAME`, `PRIVACY_CONTACT` | Required in production. Shown on the privacy notice: who runs the pilot and whom to write to |
| `NODE_ENV` | Set to `production` when live. The server will not start in production with demo settings on |
| `ADMIN_EMAIL`, `ADMIN_NAME` | Production: the first admin account, created on start-up. Production starts with no sample people |
| `PUBLIC_URL` | The site's address, such as `https://pilot.navdrishti.in`. Used in links sent to guardians and in invitations. Default: worked out from the request |
| `BACKUPS`, `BACKUP_DIR`, `BACKUP_KEEP_DAYS` | Daily backups: `off` to switch them off (only if the host snapshots the disk), where they go (default: `backups` beside the database), and how many days to keep (default 14) |
| `TRUST_PROXY` | `true` when running behind a hosting proxy, so the per-network sign-in limit sees real visitor addresses |
| `SEED_SAMPLE` | `true` only for a public demo server that should load the sample data in production mode |

## Later: moving to Postgres (Supabase)

The pilot runs on the built-in SQLite database, which is ample for ten colleges on one server. A move to Postgres is for after the pilot, if GRM grows past one server.

`db/postgres/001_schema.sql` and `002_rls.sql` are the production version of the database for Supabase. They do not yet include the tables added since (sign-up requests, openings from public sources, volunteer mentors, mentoring hours, certificates, the programme-to-role map); add those before moving.
Students can only add consent rows (never edit or delete the history), and profile changes, scores, reviews and verifications go through the API. Helper checks sit in a `private` schema that Supabase does not publish. They have been applied to Postgres 16 and tested: a student sees only their own rows, a mentor sees only their mentees,
an employer and a placement cell see no student rows, students cannot mark their own evidence as verified or reply on
someone else's behalf, a placement cell sees introduction replies only from its own college, and the employer supply
function hides groups under 5 and rounds the rest.

Changing the aspired role clears that student's accepted steps and mentor reviews, since the plan is for a different role.

Steps: create the Supabase project in the Mumbai region, run the two scripts, switch sign-in to Supabase Auth,
and replace `server/db.js` queries with Supabase calls. The API routes and pages stay the same.

## Before real students

- Decide whether to turn on emailed codes (`EMAIL_CODES=on`) so that sign-up proves the person owns the email. Without it, set `SIGNUP_DOMAINS` and rely on mentors knowing their students.
- Hosting in India with HTTPS and backups: `deploy/` does this; copy backups off the server too. (Sign-in and request limits are built in.)
- An email provider (Brevo or Resend) with your domain verified, so guardians, new people and forgotten passwords get their links by email.
- Legal review of consent text, the privacy notice and the guardian process against the DPDP Act 2023 and its Rules (most of which apply from 13 May 2027).
- Ethics approval for the research study, and university data-sharing agreements.
- Validation of the score weights with the pilot cohort before any decisions rely on them.
- Later: DigiLocker and APAAR linking for verified credentials.

## Launching the pilot with real students

**Recommended: your own server in India.** Follow [`deploy/README.md`](deploy/README.md).

**Alternative: Render.** `render.yaml` sets up the live pilot there. Render has no Indian region (the nearest is Singapore), so data would be stored outside India; check that this is acceptable to your colleges and under the DPDP Act before choosing it. You need two accounts: GitHub (done) and Render.

1. **Host.** On render.com choose New > Blueprint and pick this repository. Fill in what it asks for: `ORG_NAME` (who runs the pilot), `PRIVACY_CONTACT` (an email students can write to), `ADMIN_EMAIL` and `ADMIN_NAME` (you), and `ADMIN_PASSWORD` (a password for your first sign-in). It needs the Starter plan, because the disk keeps the database and proof files.
2. **Sign in.** Open the site and sign in with your admin email and `ADMIN_PASSWORD`. You are asked to choose your own password straight away.
3. **Add colleges.** On the Admin page add each college (students can only sign up to a listed college), then add or approve mentors and link students to mentors.
4. **Read the privacy notice** at `/privacy.html` and edit `public/privacy.html` if anything differs from how you will run the pilot (retention, contact, who the responsible organisation is).
5. **Tell students** the address. They create an account with their email and a password, read the notice, and choose their consents.
6. **Tell mentors** that what students report counts at half until they confirm it on the mentor page, and in full after. Only a mentor at the student's own college can confirm CGPA or Class 12 marks.

The server refuses to start in live mode without the operator name, privacy contact and a strong session secret. Keep backups: check your host's disk snapshot settings before students start, and take a copy of `/data` before any upgrade.

## Hosting a demo

The repository includes a `Dockerfile` and a Render blueprint (`render.yaml`).

1. Put this folder in a GitHub repository.
2. On render.com choose New > Web Service, pick the repository, choose the Free instance type, and add `DEMO_MODE=true`. Data resets whenever the free service sleeps or restarts.
3. Open the address Render gives you. The sign-in page shows the sample accounts.

**On Vercel.** The project builds from the `Dockerfile` (framework: Container). Set `DEMO_MODE=true`, `BACKUPS=off`, `TRUST_PROXY=true` and a long random `SESSION_SECRET` in the project's environment variables. Vercel can start a fresh copy of the server at any time, and each copy loads the sample data again, and several copies run at once, each with its own database. Set `DEMO_SANDBOX=true` too: each browser then gets its own copy of the sample data, the browser keeps the list of changes it made, and whichever server copy answers rebuilds that browser's data from it (see `server/sandbox.js`). Visitors never see each other's changes, and "Start again with fresh sample data" on the sign-in page clears them. An uploaded proof file stays on the copy that received it, so it may not open from another copy. Sample-account sign-ins carry their own signature, so the person stays signed in throughout.

This runs in demo mode with sample data. Any host that runs Docker with a persistent volume mounted at `/data` works the same way (Railway, Fly.io, a VPS). Before real students use it, follow "Before real students": production mode and the legal checks.
