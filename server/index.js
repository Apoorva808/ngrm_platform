// Start the GRM server: opens the database, seeds sample data on first run, serves the API and frontend.
// The built-in database (node:sqlite) works without extra flags from Node 22.13.
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`GRM needs Node.js 22.13 or newer. This computer has ${process.versions.node}. Install the current LTS from nodejs.org and try again.`);
  process.exit(1);
}
const fs = require('node:fs');
const path = require('node:path');

// Minimal .env loader (no extra dependency).
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
if (process.env.NODE_ENV === 'production' && (!process.env.ORG_NAME || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(process.env.PRIVACY_CONTACT || ''))) {
  console.error('Refusing to start in production: set ORG_NAME (who runs this pilot) and PRIVACY_CONTACT (an email students can write to about their data). They appear on the privacy notice.');
  process.exit(1);
}
if (process.env.NODE_ENV === 'production' && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32 || /change-me/.test(process.env.SESSION_SECRET) || process.env.DEMO_MODE === 'true' || process.env.DEV_SHOW_OTP === 'true')) {
  console.error('Refusing to start in production: set SESSION_SECRET to a long random value (32+ characters, not the example), and turn off DEMO_MODE and DEV_SHOW_OTP.');
  process.exit(1);
}

const { open } = require('./db');
const { seed, bootstrap } = require('./seed');
const { createApp } = require('./app');

const db = open();
const production = process.env.NODE_ENV === 'production';
// Sample data only outside production (or when asked for explicitly with SEED_SAMPLE=true, for a demo server).
if ((!production || process.env.SEED_SAMPLE === 'true') && seed(db)) console.log('First run: loaded sample data (all people, colleges and employers are fictional).');
const admin = bootstrap(db);
if (admin) console.log(`Created the first admin account: ${admin}` + (process.env.ADMIN_PASSWORD ? '. Sign in with ADMIN_PASSWORD; you will be asked to choose a new password.' : ''));
const codes = process.env.EMAIL_CODES === 'on';
if (!codes && process.env.ADMIN_EMAIL && !db.prepare('SELECT 1 FROM passwords p JOIN users u ON u.id = p.user_id WHERE u.email = ?').get(String(process.env.ADMIN_EMAIL).trim().toLowerCase())) console.warn('The admin account has no password yet, so nobody can sign in to it. Set ADMIN_PASSWORD and restart.');
if (production && !db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) console.warn('No admin account yet. Set ADMIN_EMAIL (and ADMIN_NAME) and restart.');
const mailer = require('./mail').provider();
if (!codes) console.log('Sign-in is by email and password. No codes are emailed (set EMAIL_CODES=on to add them).');
else console.log(mailer ? `Emailed codes are on, sent through ${mailer}.` : 'EMAIL_CODES=on but no email provider is set (MAIL_FROM plus RESEND_API_KEY or BREVO_API_KEY).' + (production ? ' Codes cannot be delivered until one is set.' : ' Codes appear in this log.'));
const port = Number(process.env.PORT) || 3000;
// Daily backups beside the database, unless BACKUPS=off (for example when the host already snapshots the disk hourly).
const backups = process.env.BACKUPS === 'off' ? null : require('./backup').makeBackups(db);
if (backups) { backups.schedule(); console.log(`Daily backups go to ${backups.dir} and are kept ${process.env.BACKUP_KEEP_DAYS || 14} days. Copy them off the server too.`); }
// On hosts that run several copies of the server at once (Vercel), DEMO_SANDBOX=true gives each visitor's browser
// its own copy of the sample data that every server copy can rebuild (see server/sandbox.js).
let app;
if (process.env.DEMO_SANDBOX === 'true' && process.env.DEMO_MODE === 'true') {
  app = require('./sandbox').sandboxApp(db, createApp);
  console.log('Demo sandbox is on: each visitor gets their own copy of the sample data.');
} else app = createApp(db, { backups });
// Behind a hosting proxy (Render, Railway, nginx), trust it so per-address limits see the real visitor address.
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);
const server = app.listen(port, () => {
  console.log(`GRM running at http://localhost:${port}`);
  if (process.env.DEMO_MODE === 'true') console.log('Demo mode is on: the sign-in page offers one-click sample accounts.');
});

// On a restart or redeploy, finish requests in progress and close the database cleanly.
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => {
  console.log(`${sig} received: shutting down.`);
  server.close(() => { try { db.close(); } catch {} process.exit(0); });
  setTimeout(() => process.exit(0), 8000).unref();
});
