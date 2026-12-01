// Day one of a real pilot, in the browser, on a fresh database in production mode:
// no sample data, the first admin signs in with ADMIN_PASSWORD and must change it,
// adds a college and its people, then a student and a mentor sign in for the first time.
// Run: npm run day-one (needs Playwright). Reports page errors, console errors and server errors.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'); const os = require('os'); const path = require('path'); const crypto = require('crypto');
const PORT = 3400 + Math.floor(Math.random() * 400), BASE = 'http://localhost:' + PORT;
const SHOTS = path.join(__dirname, 'shots-day-one');
const problems = []; const note = (w, m) => { problems.push(w + ': ' + m); console.log('  PROBLEM ' + w + ': ' + m); };

async function watch(page, where) {
  page.on('pageerror', (e) => note(where(), 'page error ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|status of 404/.test(m.text())) note(where(), 'console ' + m.text()); });
  page.on('response', (r) => { if (r.status() === 404 && !/\/api\/me\/(recommendations|report)$/.test(r.url())) note(where(), '404 ' + r.url()); if (r.status() >= 500) note(where(), r.status() + ' ' + r.url()); });
}
const shot = (p, name) => p.screenshot({ path: path.join(SHOTS, name + '.jpg'), type: 'jpeg', quality: 70, fullPage: true });
async function signIn(p, email, password) {
  await p.goto(BASE + '/login.html'); await p.fill('#email', email);
  if (!(await p.isVisible('#password'))) await p.click('#emailForm button[type=submit]');
  await p.fill('#password', password); await p.click('#pwForm button[type=submit]');
  await p.waitForTimeout(800); const e = await p.$eval('#err', (x) => x.hidden ? '' : x.textContent).catch(() => ''); if (e) console.log('  sign-in message: ' + e); await p.waitForURL((u) => !/login\.html/.test(u.toString()), { timeout: 8000 });
}
async function choosePassword(p, pw) {
  await p.waitForURL(/account\.html/, { timeout: 8000 });
  await p.fill('#pw1', pw); await p.fill('#pw2', pw); await p.click('#pwBtn');
  await p.waitForTimeout(800); const e = await p.$eval('#pwErr', (x) => x.hidden ? '' : x.textContent).catch(() => ''); if (e) console.log('  password message: ' + e);
  await p.waitForURL((u) => !/account\.html/.test(u.toString()), { timeout: 8000 });
}

(async () => {
  fs.rmSync(SHOTS, { recursive: true, force: true }); fs.mkdirSync(SHOTS, { recursive: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grm-day1-'));
  const env = { ...process.env, PORT: String(PORT), NODE_ENV: 'production', DB_FILE: path.join(dir, 'grm.sqlite'), BACKUP_DIR: path.join(dir, 'backups'),
    SESSION_SECRET: crypto.randomBytes(32).toString('hex'), ADMIN_EMAIL: 'pilot.admin@college.test', ADMIN_NAME: 'Pilot Admin', ADMIN_PASSWORD: 'first temporary admin pass',
    COURSE_FEED: 'off', DEMO_MODE: '', DEV_SHOW_OTP: '', ORG_NAME: 'Navdrishti', PRIVACY_CONTACT: 'privacy@college.test' };
  let log = ''; const srv = spawn('node', ['server/index.js'], { cwd: path.join(__dirname, '..', '..'), env });
  srv.stdout.on('data', (d) => (log += d)); srv.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }
  const browser = await chromium.launch(); let where = 'start';
  try {
    const opts = await (await fetch(BASE + '/api/auth/sign-up-options')).json();
    if ((opts.institutions || []).length) note('fresh start', 'sample colleges were loaded in production');
    const demo = await fetch(BASE + '/api/auth/demo-users'); if (demo.ok && ((await demo.json()).users || []).length) note('fresh start', 'demo accounts are offered in production');

    // The admin, on a laptop.
    const actx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); const a = await actx.newPage(); await watch(a, () => where);
    where = 'admin first sign-in'; await signIn(a, env.ADMIN_EMAIL, env.ADMIN_PASSWORD); await choosePassword(a, 'admin keeps four words safe');
    where = 'admin page'; await a.goto(BASE + '/admin.html'); await a.waitForSelector('#orgForm');
    await a.fill('#o-kindText', 'College'); await a.press('#o-kindText', 'Tab'); await a.fill('#o-name', 'Government First Grade College, Tumakuru'); await a.fill('#o-city', 'Tumakuru');
    await a.click('#orgForm button[type=submit]');
    await a.fill('#p-rows', ['Meera Shetty, meera.shetty@college.test, mentor, Government First Grade College, Tumakuru',
      'Kiran Gowda, kiran.gowda@college.test, student, Government First Grade College, Tumakuru, meera.shetty@college.test'].join('\n'));
    await a.click('#peopleForm button[type=submit]'); await a.waitForSelector('#tempBox:not([hidden]) #tempRows tr', { timeout: 8000 });
    const temps = await a.$$eval('#tempRows tr', (rows) => rows.map((r) => ({ email: r.cells[1].innerText.trim(), pw: r.cells[2].innerText.trim() })));
    if (temps.length !== 2) note(where, 'expected two temporary passwords, got ' + temps.length);
    await shot(a, 'admin_after_adding');

    // The student, on a phone.
    const sctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const s = await sctx.newPage(); await watch(s, () => where);
    where = 'student first sign-in'; const st = temps.find((t) => /kiran/.test(t.email));
    await signIn(s, st.email, st.pw); await choosePassword(s, 'kiran picks green mango trees');
    where = 'student consent'; if (!/readiness-index/.test(s.url())) await s.goto(BASE + '/readiness-index.html');
    await s.waitForSelector('#adult-y'); await s.check('#adult-y'); await s.check('#c-profile'); await s.click('#consentSave');
    await s.waitForFunction(() => /Tell GRM what you study/.test(document.body.innerText), null, { timeout: 8000 }).catch(() => note(where, 'the start form did not open after consent'));
    await shot(s, 'student_start_phone');
    for (const pg of ['student-roadmap', 'skill-credentials', 'student-report', 'help']) { where = 'student ' + pg; await s.goto(BASE + '/' + pg + '.html'); await s.waitForLoadState('networkidle'); await shot(s, 'student_before_profile_' + pg); }

    // The mentor, on a phone.
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const m = await mctx.newPage(); await watch(m, () => where);
    where = 'mentor first sign-in'; const mt = temps.find((t) => /meera/.test(t.email));
    await signIn(m, mt.email, mt.pw); await choosePassword(m, 'meera reviews plans on fridays');
    where = 'mentor dashboard'; if (!/mentor-dashboard/.test(m.url())) note(where, 'mentor landed on ' + m.url());
    await m.waitForLoadState('networkidle');
    const mtext = await m.evaluate(() => document.body.innerText); if (!/Kiran Gowda/.test(mtext)) { note(where, 'the mentor does not see their student'); console.log(mtext.slice(0, 1500)); }
    await shot(m, 'mentor_dashboard_phone');

    where = 'admin pilot progress'; await a.goto(BASE + '/admin.html'); await a.waitForFunction(() => /Tumakuru/.test(document.querySelector('#pilot').innerText), null, { timeout: 8000 }).catch(() => note(where, 'the college is missing from pilot progress'));
    await a.click('#bkNow'); await a.waitForFunction(() => /ngrm-/.test(document.querySelector('#bkList').innerText), null, { timeout: 8000 }).catch(() => note(where, 'Back up now did not list a backup'));
    await shot(a, 'admin_end');
  } catch (e) { note(where, 'stopped: ' + e.message.split('\n')[0]); for (const c of browser.contexts()) for (const pg of c.pages()) { console.log('  open page: ' + pg.url()); await pg.screenshot({ path: path.join(SHOTS, 'failed_' + Date.now() + '.jpg'), type: 'jpeg', quality: 60 }).catch(() => {}); } }
  await browser.close(); srv.kill();
  if (problems.length || /Error|error/.test(log)) console.log('Server log:\n' + log);
  console.log(problems.length ? `\n${problems.length} problem(s).` : '\nDay one: no problems found.');
  process.exit(problems.length ? 1 : 0);
})();
