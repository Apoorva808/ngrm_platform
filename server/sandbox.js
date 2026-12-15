// Demo sandbox, for hosts that run several short-lived copies of the server at once (Vercel).
// Each copy has its own database, so a change made on one copy was missing on the next. Here every
// browser gets its own copy of the sample data, the browser keeps the list of changes it made, and any
// server copy can rebuild that browser's data from the sample data plus that list. Visitors never see
// each other's changes. Turned on with DEMO_SANDBOX=true, and only together with DEMO_MODE.
const { AsyncLocalStorage } = require('node:async_hooks');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { open } = require('./db');

const WRITE = /^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i;
const COOKIE = 'grm_sb';
const HEADER_MAX = 7000; // larger lists are fetched separately
const REPLAY_MAX = 64 * 1024; // decoded size limit for a list sent back in a header
// Only plain single changes are taken back from a browser; nothing that reaches files or settings.
const UNSAFE = /\b(ATTACH|DETACH|VACUUM|PRAGMA|load_extension)\b|;\s*\S/i;

const enc = (v) => {
  if (typeof v === 'bigint') return { $n: String(v) };
  if (v instanceof Uint8Array) return { $b: Buffer.from(v).toString('base64') };
  if (v && typeof v === 'object') return { $o: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) };
  return v;
};
const dec = (v) => {
  if (v && typeof v === 'object') {
    if ('$n' in v) return BigInt(v.$n);
    if ('$b' in v) return Buffer.from(v.$b, 'base64');
    if ('$o' in v) return Object.fromEntries(Object.entries(v.$o).map(([k, x]) => [k, dec(x)]));
  }
  return v;
};

function makeSandbox(baseDb, { max = Number(process.env.DEMO_SANDBOX_MAX) || 40 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grm-sb-'));
  const baseFile = path.join(dir, 'base.sqlite');
  baseDb.exec(`VACUUM INTO '${baseFile.replace(/'/g, "''")}'`);
  const boxes = new Map(); // id -> { db, entries }, oldest first
  const als = new AsyncLocalStorage();

  function dropBox(id) {
    const b = boxes.get(id); if (!b) return;
    boxes.delete(id);
    try { b.db.close(); } catch {}
    for (const s of ['', '-wal', '-shm']) fs.rm(b.file + s, { force: true }, () => {});
  }
  function getBox(id) {
    let b = boxes.get(id);
    if (b) { boxes.delete(id); boxes.set(id, b); return b; }
    const file = path.join(dir, id + '.sqlite');
    fs.copyFileSync(baseFile, file);
    b = { db: open(file), file, entries: [] };
    boxes.set(id, b);
    while (boxes.size > max) dropBox(boxes.keys().next().value);
    return b;
  }
  function apply(b, entry) {
    try {
      const [sql, params] = entry;
      b.db.prepare(sql).run(...(params || []).map(dec));
    } catch (e) { /* keep the place in the list even if this change no longer fits */ }
    b.entries.push(entry);
  }

  // Stands in for the database the app was given: each request talks to its own visitor's copy and
  // every change it makes is written down.
  const db = {
    prepare(sql) {
      const s = als.getStore();
      // Work that outlives its request (a feed refresh, say) is the server's own, not this visitor's.
      if (!s || s.done) return baseDb.prepare(sql);
      const st = s.box.db.prepare(sql);
      if (!WRITE.test(sql)) return st;
      const rec = (m) => (...p) => { const r = st[m](...p); s.box.entries.push([sql, p.map(enc)]); s.mine.push(s.box.entries.length - 1); return r; };
      return { run: rec('run'), get: rec('get'), all: rec('all') };
    },
    exec(sql) {
      const s = als.getStore();
      if (!s || s.done) return baseDb.exec(sql);
      const t = sql.trim().toUpperCase();
      if (t === 'BEGIN') s.marks.push(s.box.entries.length);
      if (t === 'ROLLBACK') { const m = s.marks.pop() ?? s.box.entries.length; s.box.entries.length = m; s.mine = s.mine.filter((i) => i < m); }
      if (t === 'COMMIT') s.marks.pop();
      s.box.db.exec(sql);
      if (!['BEGIN', 'COMMIT', 'ROLLBACK'].includes(t) && WRITE.test(sql)) { s.box.entries.push([sql, null]); s.mine.push(s.box.entries.length - 1); }
    },
    close() {},
  };

  const readCookie = (req) => { const m = /(?:^|;\s*)grm_sb=([a-f0-9]{32})(?:;|$)/.exec(req.headers.cookie || ''); return m ? m[1] : null; };
  const okEntry = (e) => Array.isArray(e) && typeof e[0] === 'string' && WRITE.test(e[0]) && !UNSAFE.test(e[0].trim().replace(/;$/, '')) && (e[1] === null || Array.isArray(e[1]));
  // Keeps every place in the list lined up, even for a change that isn't taken.
  const take = (b, e) => (okEntry(e) ? apply(b, e) : b.entries.push(['-- skipped', null]));
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

  function middleware(req, res, next) {
    if (!req.path.startsWith('/api/')) return next();
    let id = readCookie(req);
    if (!id) {
      id = crypto.randomBytes(16).toString('hex');
      const secure = req.secure || String(req.headers['x-forwarded-proto'] || '').startsWith('https');
      res.append('Set-Cookie', `${COOKIE}=${id}; Path=/; Max-Age=2592000; SameSite=Lax; HttpOnly${secure ? '; Secure' : ''}`);
    }
    if (req.path === '/api/_sandbox/reset' && req.method === 'POST') {
      dropBox(id);
      res.append('Set-Cookie', `${COOKIE}=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly`);
      return res.json({ ok: true });
    }
    const box = getBox(id);
    res.setHeader('X-GRM-Sb', id);
    res.setHeader('Cache-Control', 'no-store');

    if (req.path === '/api/_sandbox/replay' && req.method === 'POST') {
      const from = Number(req.body && req.body.from);
      const list = Array.isArray(req.body && req.body.entries) ? req.body.entries : null;
      if (!Number.isInteger(from) || from < 0 || !list) return res.status(400).json({ error: 'Bad replay' });
      if (from > box.entries.length) return res.status(409).json({ have: box.entries.length });
      for (const e of list.slice(box.entries.length - from)) {
        take(box, e);
      }
      return res.json({ have: box.entries.length });
    }
    if (req.path === '/api/_sandbox/entries' && req.method === 'GET') {
      const from = Math.max(0, Number(req.query.from) || 0);
      return res.json({ from, entries: box.entries.slice(from) });
    }

    // A browser that was sent back with 428 resends its list with the request, so the copy that
    // answers can catch up whichever copy that is.
    const carried = req.get('x-grm-sb-replay');
    if (carried) {
      try {
        let raw = Buffer.from(carried, 'base64url');
        if (req.get('x-grm-sb-z') === '1') raw = zlib.inflateRawSync(raw, { maxOutputLength: REPLAY_MAX });
        if (raw.length <= REPLAY_MAX) {
          const j = JSON.parse(raw.toString('utf8'));
          const from = Number(j.from), list = j.entries;
          if (Number.isInteger(from) && from >= 0 && from <= box.entries.length && Array.isArray(list)) {
            for (const e of list.slice(box.entries.length - from)) take(box, e);
          }
        }
      } catch { /* fall through: the 428 below tells the browser where this copy stands */ }
    }
    const want = Number(req.get('x-grm-sb-len')) || 0;
    if (want > box.entries.length) return res.status(428).json({ error: 'sandbox-sync', have: box.entries.length });
    const s = { box, mine: [], marks: [], done: false };
    res.on('close', () => { s.done = true; });
    const writeHead = res.writeHead;
    res.writeHead = function (...a) {
      s.done = true;
      if (s.mine.length && !res.headersSent) {
        const pairs = s.mine.map((i) => [i, box.entries[i]]);
        let add = b64(pairs);
        // An uploaded file is too big to hand back; the browser keeps the row, without the file.
        if (add.length > HEADER_MAX) add = b64(pairs.map(([i, e]) => [i, [e[0], e[1] && e[1].map((v) => (v && v.$b && v.$b.length > 256 ? { $b: '' } : v))]]));
        if (add.length <= HEADER_MAX) res.setHeader('X-GRM-Sb-Add', add);
        else res.setHeader('X-GRM-Sb-More', String(s.mine[0]));
      }
      return writeHead.apply(this, a);
    };
    als.run(s, next);
  }

  return { db, middleware, size: () => boxes.size };
}

// The whole app, with each visitor on their own copy of `db`.
function sandboxApp(db, createApp, opts = {}) {
  const express = require('express');
  const sandbox = makeSandbox(db);
  const app = express();
  app.disable('x-powered-by');
  app.use('/api/_sandbox', express.json({ limit: '5mb' }));
  app.use(sandbox.middleware);
  app.use(createApp(sandbox.db, { ...opts, backups: null }));
  return app;
}

module.exports = { makeSandbox, sandboxApp };
