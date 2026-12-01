// Daily backups of the database and proof files, kept on the same disk for BACKUP_KEEP_DAYS days (default 14).
// A backup is a complete, consistent copy of the database made with SQLite's VACUUM INTO, safe while the app runs.
// Proof files never change once uploaded, so they are mirrored: new files are copied, nothing is rewritten.
// Copy the backups folder off the server too (see deploy/README.md): a disk failure takes both with it.
const fs = require('node:fs');
const path = require('node:path');

function makeBackups(db, { dbFile, uploadDir, dir, keepDays } = {}) {
  dbFile = dbFile || process.env.DB_FILE || path.join(__dirname, '..', 'data', 'ngrm.sqlite');
  dir = dir || process.env.BACKUP_DIR || path.join(path.dirname(dbFile), 'backups');
  uploadDir = uploadDir || process.env.UPLOAD_DIR || path.join(path.dirname(dbFile), 'uploads');
  keepDays = Number(keepDays || process.env.BACKUP_KEEP_DAYS || 14);
  const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 23) + 'Z';

  function list() {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((f) => /^ngrm-.*\.sqlite$/.test(f)).sort().reverse()
      .map((f) => { const st = fs.statSync(path.join(dir, f)); return { name: f, bytes: st.size, at: st.mtime.toISOString() }; });
  }
  function run() {
    if (dbFile === ':memory:') return null;
    fs.mkdirSync(dir, { recursive: true });
    const name = 'ngrm-' + stamp() + '.sqlite', target = path.join(dir, name);
    if (/['\0]/.test(target)) throw new Error('The backup folder path cannot contain quotes.');
    db.exec(`VACUUM INTO '${target}'`);
    // Proof files: copy any not yet in the mirror.
    let files = 0;
    if (fs.existsSync(uploadDir)) {
      const mirror = path.join(dir, 'uploads'); fs.mkdirSync(mirror, { recursive: true });
      for (const f of fs.readdirSync(uploadDir)) {
        const to = path.join(mirror, f);
        if (!fs.existsSync(to)) { fs.copyFileSync(path.join(uploadDir, f), to); files++; }
      }
    }
    // Keep the last keepDays days, and always the newest three.
    const cutoff = Date.now() - keepDays * 864e5;
    list().slice(3).forEach((b) => { if (Date.parse(b.at) < cutoff) fs.rmSync(path.join(dir, b.name), { force: true }); });
    return { name, files };
  }
  // Checks every hour; makes a backup when the newest is more than a day old (and once at start-up if there is none).
  function schedule() {
    const tick = () => {
      try {
        const last = list()[0];
        if (!last || Date.now() - Date.parse(last.at) > 23.5 * 36e5) { const r = run(); if (r) console.log(`Backup made: ${r.name}` + (r.files ? `, ${r.files} new proof file${r.files === 1 ? '' : 's'}` : '')); }
      } catch (e) { console.error('Backup failed:', e.message); }
    };
    setTimeout(tick, 60 * 1000).unref();
    setInterval(tick, 60 * 60 * 1000).unref();
  }
  return { run, list, schedule, dir };
}

module.exports = { makeBackups };
