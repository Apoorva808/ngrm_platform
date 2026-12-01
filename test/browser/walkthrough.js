// Browser walk-through of every page, for every role, at desktop and phone widths.
// Fails on any page error, console error, server error (5xx), page wider than the screen, or accessibility violation.
// Also walks the under-18 path end to end: the student asks, the guardian confirms from the link, the student starts.
//
// Needs Playwright with Chromium, and optionally axe-core for the accessibility scan:
//   npm i --no-save playwright axe-core && npx playwright install chromium
//   node test/browser/walkthrough.js            (screenshots go to test/browser/shots/)
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');

const PORT = 3400 + Math.floor(Math.random() * 400);
const BASE = `http://localhost:${PORT}`;
const SHOTS = path.join(__dirname, 'shots');
let AXE = null; try { AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); } catch { console.log('axe-core not found: skipping the accessibility scan.'); }

const PAGES = {
  public: ['index.html', 'login.html', 'signup.html', 'privacy.html', 'help.html', 'guardian-form.html', 'certificate.html', 'guardian.html', 'set-password.html', 'no-such-page'],
  'ananya@demo.grm.in': ['readiness-index.html', 'student-roadmap.html', 'skill-credentials.html', 'student-report.html', 'account.html', 'help.html'],
  'kavya@demo.grm.in': ['mentor-dashboard.html', 'account.html'],
  'volunteer@demo.grm.in': ['mentor-dashboard.html'],
  'placement@demo.grm.in': ['mentor-dashboard.html'],
  'recruiter@demo.grm.in': ['employer-portal.html'],
  'research@demo.grm.in': ['research.html'],
  'admin@demo.grm.in': ['admin.html'],
};
const WIDTHS = [[1280, 900, 'desktop'], [390, 844, 'phone']];

const problems = [];
const note = (where, what) => { problems.push(`${where}: ${what}`); console.log('  PROBLEM', where, what); };

async function startServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grm-walk-'));
  const env = { ...process.env, PORT: String(PORT), DB_FILE: path.join(dir, 'grm.sqlite'), DEMO_MODE: 'true', COURSE_FEED: 'off', SESSION_SECRET: 'walkthrough-secret-not-for-production-use', NODE_ENV: 'development', BACKUPS: 'off' };
  const srv = spawn(process.execPath, ['--no-warnings', path.join(__dirname, '..', '..', 'server', 'index.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', (d) => { log += d; }); srv.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + '/api/health')).ok) return { srv, log: () => log }; } catch {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('Server did not start:\n' + log);
}

async function watch(page, where) {
  page.on('pageerror', (e) => note(where(), 'page error: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 4\d\d|favicon/.test(m.text())) note(where(), 'console error: ' + m.text()); });
  page.on('response', (r) => { if (r.status() >= 500) note(where(), `server error ${r.status()} on ${r.url().replace(BASE, '')}`); });
}

async function check(page, label) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(300);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (wide > 1) note(label, `page is ${wide}px wider than the screen`);
  if (AXE) {
    await page.addScriptTag({ content: AXE });
    const res = await page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] })).violations.map((v) => `${v.id} (${v.nodes.length})`));
    if (res.length) note(label, 'accessibility: ' + res.join(', '));
  }
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, label.replace(/[^a-z0-9]+/gi, '_') + '.jpg'), type: 'jpeg', quality: 70, fullPage: true });
}

async function signIn(page, email) {
  await page.goto(BASE + '/login.html');
  await page.click(`[data-email="${email}"]`);
  await page.waitForURL((u) => !/login\.html/.test(u.toString()));
}

async function guardianPath(browser) {
  console.log('Under-18 path');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const p = await ctx.newPage(); let where = 'under-18 student';
  await watch(p, () => where);
  await p.goto(BASE + '/signup.html');
  await p.fill('#name', 'Riya Test');
  await p.fill('#email', 'riya.test@example.in');
  await p.fill('#password', 'seven blue kites flying'); await p.fill('#password2', 'seven blue kites flying');
  // The college box is typed; pick the first listed college.
  const firstCollege = await p.evaluate(async () => (await (await fetch('/api/auth/sign-up-options')).json()).institutions[0].name);
  await p.fill('#roleText', 'Student'); await p.press('#roleText', 'Tab');
  await p.fill('#instText', firstCollege); await p.press('#instText', 'Tab');
  await p.click('button[type=submit]');
  await p.waitForURL(/readiness-index/, { timeout: 10000 }).catch(() => {});
  if (!/readiness-index/.test(p.url())) { note(where, 'sign-up did not reach My score: ' + (await p.evaluate(() => (document.querySelector('[role=alert]:not([hidden]), #err:not([hidden])') || {}).textContent || document.body.innerText.slice(0, 300)))); await ctx.close(); return; }
  await p.waitForSelector('#adult-n');
  await p.check('#adult-n'); await p.check('#c-profile');
  await p.fill('#g-name', 'Sunita Test'); await p.fill('#g-rel', 'Mother');
  await p.click('#consentSave');
  await p.waitForSelector('#gLinkText', { timeout: 8000 });
  const link = await p.inputValue('#gLinkText');
  await check(p, 'under18_waiting_phone');
  // The guardian, on their own phone.
  const g = await browser.newContext({ viewport: { width: 390, height: 844 } }); const gp = await g.newPage(); where = 'guardian page';
  await watch(gp, () => where);
  await gp.goto(link);
  await gp.waitForSelector('#gForm:not([hidden])');
  if (/#t=/.test(gp.url())) note(where, 'the token stays in the address bar');
  await check(gp, 'guardian_confirm_phone');
  await gp.check('[data-k="profile"]'); await gp.check('#dAdult'); await gp.check('#dGuardian'); await gp.fill('#gName', 'Sunita Test');
  await gp.click('#saveBtn');
  await gp.waitForSelector('.note.success');
  await check(gp, 'guardian_done_phone');
  // Back to the student: the profile form opens.
  where = 'under-18 student';
  await p.reload(); await p.waitForFunction(() => !document.querySelector('#consentForm') && /Tell GRM what you study/.test(document.body.innerText), null, { timeout: 8000 }).catch(() => note(where, 'the start form did not open after the guardian confirmed'));
  await check(p, 'under18_started_phone');
  await g.close(); await ctx.close();
}

(async () => {
  fs.rmSync(SHOTS, { recursive: true, force: true });
  const { srv, log } = await startServer();
  const browser = await chromium.launch();
  try {
    for (const [w, hgt, kind] of WIDTHS) {
      for (const [who, pages] of Object.entries(PAGES)) {
        const ctx = await browser.newContext({ viewport: { width: w, height: hgt } });
        const page = await ctx.newPage(); let where = '';
        await watch(page, () => where);
        if (who !== 'public') await signIn(page, who);
        for (const pg of pages) {
          where = `${kind} ${who === 'public' ? 'signed out' : who.split('@')[0]} ${pg}`;
          console.log(where);
          await page.goto(BASE + '/' + pg);
          await check(page, where);
        }
        await ctx.close();
      }
    }
    await guardianPath(browser);
  } finally {
    await browser.close(); srv.kill();
  }
  if (/Error|error:/.test(log()) && !/Could not email/.test(log())) console.log('Server log:\n' + log());
  console.log(problems.length ? `\n${problems.length} problem(s) found.` : '\nNo problems found.');
  process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
