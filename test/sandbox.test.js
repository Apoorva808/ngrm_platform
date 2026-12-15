// Demo sandbox: two server copies, each with its own database, and a browser (the real public/assets/app.js)
// whose requests land on either copy at random. Its changes must show whichever copy answers.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { open } = require('../server/db');
const { seed } = require('../server/seed');
const { createApp } = require('../server/app');
const { sandboxApp } = require('../server/sandbox');

process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'sandbox-test-secret-0123456789abcdef';
process.env.COURSE_FEED = 'off';
const servers = [];
let bases = [];
test.before(async () => {
  for (let i = 0; i < 2; i++) {
    const db = open(':memory:'); seed(db);
    const s = sandboxApp(db, createApp, { demoMode: true }).listen(0);
    await new Promise((r) => s.once('listening', r));
    servers.push(s); bases.push('http://localhost:' + s.address().port);
  }
});
test.after(() => servers.forEach((s) => s.close()));

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'assets', 'app.js'), 'utf8');
function browser() {
  const store = {}, jar = {};
  const fakeFetch = async (url, opts = {}) => {
    const headers = Object.assign({}, opts.headers || {});
    const c = Object.entries(jar).map(([k, v]) => k + '=' + v).join('; '); if (c) headers.cookie = c;
    const r = await fetch(bases[Math.random() < 0.5 ? 0 : 1] + url, { method: opts.method || 'GET', headers, body: opts.body });
    for (const sc of r.headers.getSetCookie()) { const [kv, ...rest] = sc.split(';'); const [k, v] = kv.split('='); if (/max-age=0/i.test(rest.join(';'))) delete jar[k]; else jar[k] = v; }
    return r;
  };
  const el = () => ({ addEventListener() {}, appendChild() {}, querySelector: () => null, querySelectorAll: () => [], classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, style: {} });
  const ctx = { console, fetch: fakeFetch, TextEncoder, TextDecoder, Response, Blob, CompressionStream, Promise, JSON, Object, Array, setTimeout, setInterval, encodeURIComponent, URLSearchParams,
    MutationObserver: class { observe() {} },
    atob: (s) => Buffer.from(s, 'base64').toString('binary'), btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    document: Object.assign(el(), { body: el(), documentElement: el(), cookie: '', createElement: el, readyState: 'complete' }), location: { pathname: '/', href: '/' }, navigator: {} };
  ctx.window = ctx; vm.createContext(ctx); vm.runInContext(SRC, ctx);
  return { api: ctx.NGRM.api, reset: ctx.NGRM.resetDemo, store };
}

test('demo changes carry across server copies, stay private to the browser, and reset', async () => {
  const A = browser();
  const users = await A.api('GET', '/api/auth/demo-users');
  const em = (re) => users.find((u) => re.test(u.name)).email;
  await A.api('POST', '/api/auth/demo', { email: em(/Ananya/) });
  const pick = (await A.api('GET', '/api/me/recommendations')).items.find((x) => !x.student);
  await A.api('PATCH', '/api/me/recommendations/' + pick.id, { action: 'accept' });
  for (let i = 0; i < 5; i++) assert.equal((await A.api('GET', '/api/me/recommendations')).items.find((x) => x.id === pick.id).student, 'accepted');
  const evl = await A.api('POST', '/api/me/evidence', { type: 'course', title: 'Sandbox test course' });
  const ev = (evl.items || evl.evidence || evl).find((e) => e.title === 'Sandbox test course');
  await A.api('POST', '/api/auth/sign-out');
  await A.api('POST', '/api/auth/demo', { email: em(/Kavya/) });
  let q;
  for (let i = 0; i < 5; i++) {
    q = await A.api('GET', '/api/mentor/queue');
    assert.equal(q.recommendations.find((x) => /Ananya/.test(x.studentName) && x.ruleId === pick.id).student, 'accepted');
    assert.ok(q.evidence.some((e) => e.id === ev.id));
  }
  const sid = q.recommendations.find((x) => x.ruleId === pick.id && /Ananya/.test(x.studentName)).studentId;
  await A.api('PATCH', '/api/mentor/reviews/' + sid + '/' + pick.id, { action: 'approve' });
  await A.api('POST', '/api/mentor/evidence/' + ev.id, { action: 'verify' });
  for (let i = 0; i < 5; i++) {
    q = await A.api('GET', '/api/mentor/queue');
    assert.equal(q.recommendations.find((x) => x.studentId === sid && x.ruleId === pick.id).mentor, 'approved');
    assert.ok(!q.evidence.some((e) => e.id === ev.id));
  }
  // Someone else on the same demo sees the sample data as it was.
  const B = browser();
  await B.api('POST', '/api/auth/demo', { email: em(/Ananya/) });
  assert.equal((await B.api('GET', '/api/me/recommendations')).items.find((x) => x.id === pick.id).student, null);
  // Starting again brings the sample data back.
  await A.reset();
  assert.equal(A.store.grmDemoChanges, undefined);
  await A.api('POST', '/api/auth/demo', { email: em(/Ananya/) });
  assert.equal((await A.api('GET', '/api/me/recommendations')).items.find((x) => x.id === pick.id).student, null);
});

test('a replayed change that reaches beyond the database is not run', async () => {
  const r = await fetch(bases[0] + '/api/_sandbox/replay', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ from: 0, entries: [["INSERT INTO audit_log (user_id, action) VALUES (1, 'x'); ATTACH DATABASE '/tmp/grm-evil.sqlite' AS e", null]] }) });
  assert.equal(r.status, 200);
  assert.equal(fs.existsSync('/tmp/grm-evil.sqlite'), false);
});
