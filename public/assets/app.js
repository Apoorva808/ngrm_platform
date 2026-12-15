/* GRM frontend — shared client: API calls, page chrome by role, consent panel, small helpers. */
(function () {
  'use strict';
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var f1 = function (n) { return (Math.round(n * 10) / 10).toFixed(1); };
  var f0 = function (n) { return String(Math.round(n)); };
  var ordinal = function (n) { return n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'); };
  var bandCls = { building: 'warning', progressing: 'accent', ready: 'success' };

  // Keep a section up to date without a page refresh. Runs only while the tab is visible and the person
  // is not typing, so nothing they are writing is replaced.
  function live(fn, seconds, stampEl) {
    var stamp = function () { if (stampEl) stampEl.textContent = 'Live · updated ' + new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }); };
    stamp();
    setInterval(function () {
      var a = document.activeElement, typing = a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
      if (document.hidden || typing) return;
      Promise.resolve(fn()).then(stamp, function () {});
    }, (seconds || 30) * 1000);
  }
  // An identical change already on its way (for example after a double-click) is not sent twice.
  var inflight = {};
  function api(method, url, body) {
    var key = method !== 'GET' ? method + ' ' + url + ' ' + JSON.stringify(body || null) : null;
    if (key && inflight[key]) return inflight[key];
    var p = send(method, url, body);
    if (key) { inflight[key] = p; var done = function () { delete inflight[key]; }; p.then(done, done); }
    return p;
  }
  // Demo sandbox (only on hosts that run several copies of the server): this browser keeps the list of
  // changes it made, so any copy of the server can rebuild this visitor's own sample data.
  var SBK = 'grmDemoChanges';
  function sbLoad() { try { var x = JSON.parse(localStorage.getItem(SBK)); if (x && x.id && Array.isArray(x.e)) return x; } catch (e) {} return { id: null, e: [] }; }
  function sbSave(x) { try { localStorage.setItem(SBK, JSON.stringify(x)); } catch (e) {} }
  function sbLen(x) { var n = 0; while (x.e[n] != null) n++; return n; }
  function sbJson(b64) { var t = atob(b64.replace(/-/g, '+').replace(/_/g, '/')), a = new Uint8Array(t.length); for (var i = 0; i < t.length; i++) a[i] = t.charCodeAt(i); return JSON.parse(new TextDecoder().decode(a)); }
  function sbKeep(id, pairs) { var x = sbLoad(); if (x.id !== id) x = { id: id, e: [] }; pairs.forEach(function (p) { x.e[p[0]] = p[1]; }); sbSave(x); }
  function sbTake(r) {
    var id = r.headers.get('x-grm-sb'); if (!id) return Promise.resolve();
    var x = sbLoad(); if (x.id !== id) sbSave({ id: id, e: [] });
    var add = r.headers.get('x-grm-sb-add'), more = r.headers.get('x-grm-sb-more');
    if (add) { try { sbKeep(id, sbJson(add)); } catch (e) {} return Promise.resolve(); }
    if (more == null) return Promise.resolve();
    return fetch('/api/_sandbox/entries?from=' + encodeURIComponent(more), { credentials: 'same-origin' }).then(function (q) { return q.json(); })
      .then(function (j) { sbKeep(id, j.entries.map(function (e, i) { return [j.from + i, e]; })); }, function () {});
  }
  function sbReplay(have, tries) {
    var x = sbLoad(), n = sbLen(x);
    return fetch('/api/_sandbox/replay', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ from: have, entries: x.e.slice(have, n) }) })
      .then(function (r) { return r.json().then(function (j) { if (r.status === 409 && tries < 3) return sbReplay(j.have, tries + 1); }); });
  }
  // fetch, plus the sandbox bookkeeping. Pages that send files use it too.
  function b64url(bytes) { var t = ''; for (var i = 0; i < bytes.length; i++) t += String.fromCharCode(bytes[i]); return btoa(t).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  // The list of changes, packed small enough to ride along in a request header.
  function sbPack() {
    var x = sbLoad(), raw = new TextEncoder().encode(JSON.stringify({ from: 0, entries: x.e.slice(0, sbLen(x)) }));
    if (typeof CompressionStream === 'undefined') return Promise.resolve({ v: b64url(raw), z: '0' });
    return new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()
      .then(function (b) { return { v: b64url(new Uint8Array(b)), z: '1' }; }, function () { return { v: b64url(raw), z: '0' }; });
  }
  function sbFetch(url, opts, tries, carry) {
    opts = opts || {}; tries = tries || 0;
    var h = {}; Object.keys(opts.headers || {}).forEach(function (k) { h[k] = opts.headers[k]; });
    h['x-grm-sb-len'] = String(sbLen(sbLoad()));
    if (carry) { h['x-grm-sb-replay'] = carry.v; h['x-grm-sb-z'] = carry.z; }
    return fetch(url, Object.assign({}, opts, { credentials: 'same-origin', headers: h })).then(function (r) {
      if (r.status === 428 && tries < 3) {
        // This server copy hasn't seen this browser's changes yet: send them with the retry.
        return r.json().then(function (j) {
          return sbPack().then(function (p) {
            if (p.v.length <= 12000) return sbFetch(url, opts, tries + 1, p);
            return sbReplay(j.have, 0).then(function () { return sbFetch(url, opts, tries + 1); });
          });
        });
      }
      return sbTake(r).then(function () { return r; });
    });
  }
  // Start the sample data afresh in this browser.
  function resetDemo() { try { localStorage.removeItem(SBK); } catch (e) {} return fetch('/api/_sandbox/reset', { method: 'POST', credentials: 'same-origin' }).catch(function () {}); }
  function send(method, url, body) {
    return sbFetch(url, { method: method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) { var e = new Error(j.error || 'Request failed'); e.status = r.status; throw e; }
          return j;
        });
      });
  }
  function toast(msg) {
    var box = $('#toasts'); if (!box) return;
    var t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; box.appendChild(t);
    setTimeout(function () { t.remove(); }, 4500);
  }

  var NAV = {
    student: [['readiness-index.html', 'My score', 'score'], ['student-roadmap.html', 'My plan', 'plan'], ['skill-credentials.html', 'Evidence & privacy', 'evidence']],
    mentor: [['mentor-dashboard.html', 'Mentor dashboard', 'mentor']],
    college_admin: [['mentor-dashboard.html', 'College dashboard', 'mentor']],
    employer: [['employer-portal.html', 'Skill supply', 'employer']],
    researcher: [['research.html', 'Outcome study', 'research']],
    admin: [['admin.html', 'Admin', 'admin']],
  };
  var HOME = { student: 'readiness-index.html', mentor: 'mentor-dashboard.html', college_admin: 'mentor-dashboard.html', employer: 'employer-portal.html', researcher: 'research.html', admin: 'admin.html' };
  var EYE = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M3 16c4.2-7 8.6-10 13-10s8.8 3 13 10c-4.2 7-8.6 10-13 10S7.2 23 3 16z" fill="none" stroke="#F4F6FB" stroke-width="2.2" stroke-linejoin="round"/><circle cx="16" cy="16" r="4.6" fill="#02C39A"/></svg>';

  function chrome(page, me, meta) {
    var demo = !meta || meta.demoMode;
    var links = [['index.html', 'Home', 'home']].concat(me ? NAV[me.role] || [] : [['login.html', 'Sign in', 'login']]).concat([['help.html', 'Help', 'help']]);
    var top = document.createElement('div');
    top.innerHTML =
      '<a class="skip-link" href="#main" id="skipLink">Skip to main content</a>' +
      '<div class="utility-bar" role="region" aria-label="Pilot status and display settings"><div class="container"><span class="pilot-note"><span class="pilot-dot" aria-hidden="true"></span>' + (demo ? 'Pilot · sample data only' : 'Pilot') + '</span>' +
      '<div class="a11y-controls" role="group" aria-label="Display settings">' +
      '<button class="a11y-btn" type="button" data-size="normal" aria-label="Normal text size">A</button><button class="a11y-btn" type="button" data-size="large" aria-label="Text size plus 15 percent">A+</button>' +
      '<button class="a11y-btn" type="button" data-size="xlarge" aria-label="Text size plus 30 percent">A++</button><button class="a11y-btn" type="button" id="contrastBtn">High contrast</button></div></div></div>' +
      '<header class="site-header"><div class="container header-inner">' +
      '<a class="brand" href="index.html" aria-label="GRM home"><span class="brand-mark">' + EYE + '</span><span><b>GRM</b><small>Graduate Readiness Mission</small></span></a>' +
      '<button class="menu-btn" type="button" id="menuBtn" aria-expanded="false" aria-controls="mainNav">Menu</button>' +
      '<nav class="main-nav" id="mainNav" aria-label="Main">' +
      links.map(function (n) { return '<a class="nav-link" href="' + n[0] + '"' + (n[2] === page ? ' aria-current="page"' : '') + '>' + n[1] + '</a>'; }).join('') +
      (me ? '<span class="user-menu"><a class="who" href="account.html" title="Your account: ' + esc(me.email) + '">' + esc(me.name) + '</a><button class="btn btn-secondary btn-sm" type="button" id="signOut">Sign out</button></span>' : '') +
      '</nav></div></header>';
    document.body.insertBefore(top, document.body.firstChild);
    // The page title belongs inside the main region, so screen-reader users land on it.
    var banner = $('.page-banner'), main = $('#main');
    if (banner && main && banner.parentNode !== main) main.insertBefore(banner, main.firstChild);
    var foot = document.createElement('footer'); foot.className = 'site-footer';
    foot.innerHTML = '<div class="container"><div><p><b>GRM · Graduate Readiness Mission</b></p><p class="muted">Built by Team NAVDRISHTI. An independent, student-founded project. Not a government service.</p></div>' +
      '<div><p class="muted">' + (demo ? 'Pilot. All people, colleges, employers and figures are sample data. ' : 'Pilot. ') + 'Scoring formula ' + esc(meta ? meta.formulaVersion : 'v0.1') + '. Designed for the Digital Personal Data Protection Act, 2023. <a href="privacy.html">Privacy notice</a> · <a href="help.html">Help and feedback</a></p></div></div>';
    document.body.appendChild(foot);
    var t = document.createElement('div'); t.id = 'toasts'; t.setAttribute('role', 'status'); t.setAttribute('aria-live', 'polite'); document.body.appendChild(t);

    var prefs = { size: 'normal', hc: false };
    try { prefs = JSON.parse(localStorage.getItem('ngrm:prefs') || 'null') || prefs; } catch (e) {}
    function apply() {
      document.documentElement.setAttribute('data-font-size', prefs.size); document.documentElement.classList.toggle('high-contrast', !!prefs.hc);
      $$('.a11y-btn[data-size]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.size === prefs.size)); });
      $('#contrastBtn').setAttribute('aria-pressed', String(!!prefs.hc));
      try { localStorage.setItem('ngrm:prefs', JSON.stringify(prefs)); } catch (e) {}
    }
    $$('.a11y-btn[data-size]').forEach(function (b) { b.addEventListener('click', function () { prefs.size = b.dataset.size; apply(); }); });
    $('#contrastBtn').addEventListener('click', function () { prefs.hc = !prefs.hc; apply(); });
    apply();
    $('#menuBtn').addEventListener('click', function () { var o = $('#mainNav').classList.toggle('open'); this.setAttribute('aria-expanded', String(o)); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { $('#mainNav').classList.remove('open'); $('#menuBtn').setAttribute('aria-expanded', 'false'); } });
    $('#skipLink').addEventListener('click', function (e) { e.preventDefault(); var m = $('#main'); if (m) m.focus(); });
    var so = $('#signOut'); if (so) so.addEventListener('click', function () { api('POST', '/api/auth/sign-out').then(function () { location.href = 'login.html'; }); });
  }

  /** Load meta and the signed-in user; send people to sign-in or their own home if they lack the role. */
  function boot(page, roles) {
    return Promise.all([api('GET', '/api/meta').then(function (m) {
      // A role typed by someone after this page loaded is not in the list yet: show a stand-in, never break the page.
      m.roles = new Proxy(m.roles, { get: function (t, k) { return typeof k !== 'string' || k in t ? t[k] : { label: 'A newly added role (reload to see it)', skills: ['Skill 1', 'Skill 2', 'Skill 3', 'Skill 4'], target: [65, 65, 65, 65], family: 'general' }; } });
      return m;
    }), api('GET', '/api/me').then(function (m) { return m.user ? m : null; })])
      .then(function (r) {
        var meta = r[0], me = r[1];
        if (roles && !me) { location.href = 'login.html?next=' + encodeURIComponent(location.pathname.split('/').pop()); return new Promise(function () {}); }
        if (roles && roles.indexOf(me.user.role) < 0) { location.href = HOME[me.user.role] || 'index.html'; return new Promise(function () {}); }
        // On a temporary password, the only place to go is the Account page, to choose a real one.
        if (me && me.user.mustChangePassword && page !== 'account') { location.href = 'account.html'; return new Promise(function () {}); }
        chrome(page, me && me.user, meta);
        // A personal line under the header: who you are here and what is waiting for you.
        window.NGRM.today = function () {
          if (!me || page === 'account' || page === 'home') return;
          api('GET', '/api/me/today').then(function (t) {
            var main = document.getElementById('main'); if (!main || !t.lines.length) return;
            var d = document.querySelector('.for-you'); if (!d) { d = document.createElement('div'); d.className = 'for-you'; d.setAttribute('role', 'status'); main.parentNode.insertBefore(d, main); }
            // The first line always shows; the rest folds away on phones so the page itself starts on the first screen.
            var rest = t.lines.slice(1), wide = window.matchMedia && window.matchMedia('(min-width: 900px)').matches;
            d.innerHTML = '<div class="container"><p><b>Hello, ' + esc(t.first) + '.</b> ' + esc(t.lines[0]) + '</p>' +
              (rest.length ? '<details' + (wide ? ' open' : '') + '><summary>What is waiting for you (' + rest.length + ')</summary><ul>' + rest.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul></details>' : '') + '</div>';
          }).catch(function () {});
        };
        window.NGRM.today();
        return { meta: meta, me: me && me.user, consents: me && me.consents };
      });
  }

  /** Consent panel for students: per purpose. Under 18, a parent or guardian confirms through a link (or a signed paper form). */
  function consentPanel(el, meta, current, opts) {
    opts = opts || {};
    var keys = opts.keys || Object.keys(meta.consentPurposes);
    var g = current && current.guardian, own = (current && current.own) || current || {};
    el.innerHTML = '<form class="card" id="consentForm" novalidate style="display:grid;gap:0.85rem">' +
      '<header><h2>' + esc(opts.title || 'Before you start: your consent') + '</h2><span class="small muted">You can change any of these later</span></header>' +
      '<p class="muted">' + esc(opts.intro || 'GRM only stores what you agree to here. The first box is needed to use GRM; the others are optional.') + '</p>' +
      '<fieldset><legend class="small">Are you 18 or older?</legend><div style="display:flex;gap:1.25rem;flex-wrap:wrap"><label class="check"><input type="radio" name="adult" id="adult-y" value="y" checked> Yes</label><label class="check"><input type="radio" name="adult" id="adult-n" value="n"> No, I am under 18</label></div></fieldset>' +
      '<div id="guardianBox" hidden style="display:grid;gap:0.6rem">' +
        '<p class="note info" style="margin:0">Under 18, the law needs your parent or guardian to agree before GRM stores anything about you. You choose below; we then give you a link to send them. Nothing takes effect until they confirm.</p>' +
        '<div id="gStatus"></div>' +
        '<div class="grid-2" style="gap:0.6rem"><div class="field"><label for="g-name">Parent or guardian’s full name</label><input type="text" id="g-name" autocomplete="off"></div>' +
        '<div class="field"><label for="g-rel">How are they related to you?</label><input type="text" id="g-rel" placeholder="Mother, father, guardian…" autocomplete="off"></div></div>' +
        '<div class="field"><label for="g-email">Their email <span class="muted">(optional)</span></label><input type="email" id="g-email" autocomplete="off"><span class="small muted">' + (meta.emailOn ? 'We email them the link. You also get the link to send on WhatsApp or SMS.' : 'You get a link to send them on WhatsApp, SMS or email.') + ' Or they can sign the <a href="guardian-form.html" target="_blank" rel="noopener">paper form</a> and you give it to your college mentor.</span></div>' +
      '</div>' +
      keys.map(function (k) { return '<label class="check"><input type="checkbox" id="c-' + k + '"' + (own[k] ? ' checked' : '') + '> <span>' + esc(meta.consentPurposes[k]) + (k === 'profile' ? ' <b>(needed)</b>' : '') + '</span></label>'; }).join('') +
      '<p class="small">Before you choose, read the <a href="privacy.html" target="_blank" rel="noopener">privacy notice</a>: what is collected, who sees it, and how to take it back.</p><p class="small" id="consentErr" style="color:var(--danger)" hidden></p><div><button class="btn btn-primary" type="submit" id="consentSave">' + esc(opts.button || 'Save my choices') + '</button></div>' +
      '<div id="gLink" hidden></div></form>';
    function minor() { return $('#adult-n', el).checked; }
    function setMinor() { $('#guardianBox', el).hidden = !minor(); $('#consentSave', el).textContent = minor() ? 'Save and get the link for my guardian' : (opts.button || 'Save my choices'); }
    function statusHtml(g) {
      if (!g || g.status === 'none') return '';
      var allowedTxt = (g.allowed || []).length ? g.allowed.map(function (k) { return meta.consentPurposes[k] ? '“' + meta.consentPurposes[k].split(/[.:(]/)[0] + '”' : k; }).join(', ') : 'nothing';
      if (g.status === 'confirmed') {
        var extra = keys.filter(function (k) { return own[k] && (g.allowed || []).indexOf(k) < 0; });
        return '<div class="note success" style="margin:0"><span><b>Confirmed by ' + esc(g.name) + (g.relationship ? ' (' + esc(g.relationship) + ')' : '') + '</b>' + (g.method === 'paper' ? ' on a signed paper form' : '') + '. They allowed: ' + esc(allowedTxt) + '.' +
          (extra.length ? ' Some of your choices are not allowed yet; save to send them a new link.' : '') + '</span></div>';
      }
      return '<div class="note warning" style="margin:0"><span><b>Waiting for ' + esc(g.name) + ' to confirm.</b> ' + (g.emailedTo ? 'We emailed ' + esc(g.emailedTo) + '. ' : '') + 'Lost the link? Save again to make a new one; the old one stops working.</span></div>';
    }
    function showLink(r) {
      var box = $('#gLink', el), msg = 'Please read this and give your consent for me to use GRM: ' + r.link;
      box.hidden = false;
      box.innerHTML = '<div class="note info" style="display:grid;gap:0.5rem;margin:0"><b>Send this link to your parent or guardian</b>' +
        '<div style="display:flex;gap:0.4rem;flex-wrap:wrap"><input type="text" readonly id="gLinkText" value="' + esc(r.link) + '" style="flex:1;min-width:12rem" aria-label="Link for your guardian">' +
        '<button class="btn btn-secondary btn-sm" type="button" id="gCopy">Copy</button>' +
        '<a class="btn btn-secondary btn-sm" href="https://wa.me/?text=' + encodeURIComponent(msg) + '" target="_blank" rel="noopener">Send on WhatsApp</a></div>' +
        '<span class="small">' + (r.emailed ? 'We have also emailed it to them. ' : '') + 'It works for ' + r.expiresInDays + ' days. When they confirm, come back to this page and start.</span></div>';
      $('#gCopy', el).addEventListener('click', function () {
        var t = $('#gLinkText', el);
        try { navigator.clipboard.writeText(t.value).then(function () { toast('Link copied.'); }, function () { t.select(); }); } catch (e) { t.select(); }
      });
      box.scrollIntoView({ block: 'nearest' });
    }
    if (current && current.isAdult === false) {
      $('#adult-n', el).checked = true;
      $('#g-name', el).value = (g && g.name) || current.guardianName || ''; $('#g-rel', el).value = (g && g.relationship) || '';
      $('#gStatus', el).innerHTML = statusHtml(g);
    }
    setMinor();
    $$('input[name=adult]', el).forEach(function (r) { r.addEventListener('change', setMinor); });
    $('#consentForm', el).addEventListener('submit', function (e) {
      e.preventDefault();
      var purposes = {}; keys.forEach(function (k) { purposes[k] = $('#c-' + k, el).checked; });
      var adult = !minor(), err = $('#consentErr', el), gName = $('#g-name', el).value.trim(), gRel = $('#g-rel', el).value.trim(), gEmail = $('#g-email', el).value.trim();
      if (opts.requireProfile && !purposes.profile) { err.hidden = false; err.textContent = 'Tick the first box to use GRM. Everything else is optional.'; return; }
      if (!adult && (gName.length < 2 || !gRel)) { err.hidden = false; err.textContent = 'Under 18: add your parent or guardian’s name and how they are related to you.'; return; }
      api('POST', '/api/me/consents', { purposes: purposes, isAdult: adult, guardianName: gName })
        .then(function (c) {
          err.hidden = true;
          if (adult) { toast('Your choices are saved.'); if (opts.onDone) opts.onDone(c); return; }
          var gg = c.guardian || {}, needs = keys.some(function (k) { return purposes[k] && (gg.allowed || []).indexOf(k) < 0; });
          if (gg.status === 'confirmed' && !needs) { toast('Your choices are saved.'); if (opts.onDone) opts.onDone(c); return; }
          return api('POST', '/api/me/guardian', { name: gName, relationship: gRel, email: gEmail }).then(function (r) {
            current = r.consents; $('#gStatus', el).innerHTML = statusHtml(r.consents.guardian); showLink(r); toast('Saved. Now send the link to your guardian.');
            if (opts.onGuardian) opts.onGuardian(r.consents);
          });
        })
        .catch(function (x) { err.hidden = false; err.textContent = x.message; });
    });
  }

  /** For college mentors and admins: under-18 students still waiting for a guardian, with a way to record a signed paper form. */
  function guardianWaiting(el, meta) {
    api('GET', '/api/guardian/waiting').then(function (list) {
      el.hidden = !list.length; if (!list.length) return;
      el.innerHTML = '<header><h2 id="gwTitle">Under-18 students waiting for a guardian</h2><span class="small muted">Nothing about them is stored until a parent or guardian confirms</span></header>' +
        '<p class="small muted">Their guardian can confirm with the link the student sends, or sign the <a href="guardian-form.html" target="_blank" rel="noopener">paper form</a>. When you have a signed form in hand, record it here and keep the form with the college.</p>' +
        list.map(function (s) {
          return '<div class="ev"><div style="min-width:0"><b>' + esc(s.name) + '</b><p class="meta">' + esc(s.college || '') + (s.guardian ? ' · Guardian: ' + esc(s.guardian) + (s.relationship ? ' (' + esc(s.relationship) + ')' : '') : '') + ' · ' + (s.status === 'pending' ? 'Link sent, not confirmed yet' : 'No link sent yet') + '</p>' +
            '<form data-paper="' + s.id + '" hidden novalidate style="display:grid;gap:0.5rem;margin-top:0.5rem">' +
              '<div class="grid-2" style="gap:0.5rem"><div class="field"><label for="pg-n-' + s.id + '">Guardian’s name, as signed</label><input type="text" id="pg-n-' + s.id + '" value="' + esc(s.guardian || '') + '"></div><div class="field"><label for="pg-r-' + s.id + '">Relationship</label><input type="text" id="pg-r-' + s.id + '" value="' + esc(s.relationship || '') + '"></div></div>' +
              '<fieldset><legend class="small">Uses the guardian ticked Yes on the form</legend>' + Object.keys(meta.consentPurposes).map(function (k) { return '<label class="check"><input type="checkbox" data-p="' + k + '"> <span class="small">' + esc(meta.consentPurposes[k]) + '</span></label>'; }).join('') + '</fieldset>' +
              '<label class="check"><input type="checkbox" data-seen> <span class="small">I have the signed form in hand, and the college will keep it.</span></label>' +
              '<p class="small" data-err style="color:var(--danger)" hidden></p><div><button class="btn btn-primary btn-sm" type="submit">Record the signed form</button></div></form></div>' +
            '<div class="side"><button class="btn btn-secondary btn-sm" type="button" data-open-paper="' + s.id + '">Record signed form</button></div></div>';
        }).join('');
      $$('[data-open-paper]', el).forEach(function (b) { b.addEventListener('click', function () { var f = $('[data-paper="' + b.dataset.openPaper + '"]', el); f.hidden = !f.hidden; if (!f.hidden) f.querySelector('input').focus(); }); });
      $$('[data-paper]', el).forEach(function (f) {
        f.addEventListener('submit', function (e) {
          e.preventDefault(); var id = f.dataset.paper, purposes = {}, err = $('[data-err]', f);
          $$('[data-p]', f).forEach(function (c) { purposes[c.dataset.p] = c.checked; });
          api('POST', '/api/guardian/paper', { studentId: +id, guardianName: $('#pg-n-' + id, f).value, relationship: $('#pg-r-' + id, f).value, purposes: purposes, formSeen: $('[data-seen]', f).checked })
            .then(function () { toast('Recorded. The student can start now.'); guardianWaiting(el, meta); })
            .catch(function (x) { err.hidden = false; err.textContent = x.message; });
        });
      });
    }).catch(function () { el.hidden = true; });
  }

  function ring(el, value) {
    var r = 62, c = 2 * Math.PI * r, off = c * (1 - Math.max(0, Math.min(100, value)) / 100);
    el.innerHTML = '<svg viewBox="0 0 150 150" aria-hidden="true"><circle cx="75" cy="75" r="' + r + '" fill="none" stroke="var(--surface-subtle)" stroke-width="12"/><circle cx="75" cy="75" r="' + r + '" fill="none" stroke="var(--mint)" stroke-width="12" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"/></svg><div class="val"><b>' + f1(value) + '</b><span>out of 100</span></div>';
    el.setAttribute('role', 'img'); el.setAttribute('aria-label', 'Readiness score ' + f1(value) + ' out of 100');
  }
  function showError(el, e) {
    // Not an error: a new student has not told GRM their programme and role yet. Point them to where they start.
    if (e && e.status === 404 && /on My score first/.test(e.message || '')) { el.innerHTML = '<div class="note info"><span>' + esc(e.message) + ' <a href="readiness-index.html">Go to My score</a></span></div>'; return; }
    el.innerHTML = '<div class="error-box">' + esc((e && e.message) || 'Something went wrong.') + '</div>';
  }

  // Typed boxes. Nothing on the site drops down: every answer is typed into a plain box, and the words the box
  // understands are shown as ordinary text beside it.

  // Loose matching of typed words to a set of choices [{ v, t }]: exact words, the choice's number ("2", "second"),
  // or any part of it that fits only one choice.
  var ORD = { first: '1', second: '2', third: '3', fourth: '4', fifth: '5', sixth: '6', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6' };
  function matchChoice(text, choices) {
    var t = String(text || '').replace(/\s+/g, ' ').trim().toLowerCase(); if (!t) return null;
    var low = function (x) { return x.t.toLowerCase(); };
    var hit = choices.filter(function (x) { return low(x) === t || String(x.v).toLowerCase() === t; })[0]; if (hit) return hit;
    var n = ORD[t.split(' ')[0]] || (t.match(/^\d+/) || [])[0];
    if (n) { var byNum = choices.filter(function (x) { return String(x.v) === n || low(x).indexOf(n) === 0; }); if (byNum.length === 1) return byNum[0]; }
    var starts = choices.filter(function (x) { return low(x).indexOf(t) === 0; }); if (starts.length === 1) return starts[0];
    var has = choices.filter(function (x) { return low(x).indexOf(t) >= 0; }); if (has.length === 1) return has[0];
    var words = t.split(' '), all = choices.filter(function (x) { return words.every(function (w) { return low(x).indexOf(w) >= 0; }); });
    return all.length === 1 ? all[0] : null;
  }
  function near(text, choices, max) {
    var t = String(text || '').trim().toLowerCase(); if (t.length < 2) return [];
    return choices.filter(function (x) { return x.t.toLowerCase().indexOf(t) >= 0; }).slice(0, max || 5);
  }

  // Aspired roles and programmes: type anything. Wording that is already on GRM is reused; anything new is added
  // (the server matches it to a kind of work or a discipline).
  //   typeable(input, { kind: 'role' | 'programme', meta, onPick(key, created), note: element for a status line })
  function typeable(input, o) {
    input.setAttribute('autocomplete', 'off'); input.removeAttribute('list');
    function options() { return o.kind === 'role' ? Object.keys(o.meta.roles).map(function (k) { return [k, o.meta.roles[k].label, o.meta.roles[k].listed]; }) : o.meta.programmes.map(function (p) { return [p.id, p.label, p.listed]; }); }
    function label(key) { var m = options().filter(function (x) { return x[0] === key; })[0]; return m ? m[1] : ''; }
    function set(key) { input.dataset.key = key || ''; input.value = label(key); }
    function say(t) { if (o.note) o.note.textContent = t || ''; }
    function choose(text) {
      text = String(text || '').replace(/\s+/g, ' ').trim();
      if (!text) { input.value = label(input.dataset.key); say(''); return Promise.resolve(); }
      var hit = options().filter(function (x) { return x[1].toLowerCase() === text.toLowerCase(); })[0];
      if (hit) { if (hit[0] !== input.dataset.key) { set(hit[0]); say(''); o.onPick(hit[0], false); } else { input.value = hit[1]; say(''); } return Promise.resolve(); }
      if (text.length < 2) { input.value = label(input.dataset.key); say(''); return Promise.resolve(); }
      input.disabled = true; say('Adding “' + text + '”…');
      return api('POST', '/api/library/' + o.kind, { text: text }).then(function (r) {
        var key = o.kind === 'role' ? r.key : r.id;
        if (o.kind === 'role') o.meta.roles[key] = r.role; else if (!o.meta.programmes.some(function (p) { return p.id === key; })) o.meta.programmes.push(r.programme);
        var changed = key !== input.dataset.key; set(key);
        say(!r.created ? '' : o.kind === 'role' ? (r.role.needsReview ? 'Added “' + r.role.label + '”. GRM does not know this role yet, so it starts with general workplace skills until the GRM admin sets the specific ones.' : 'Added “' + r.role.label + '” with the skills this kind of role usually needs. The GRM admin can adjust them.') : 'Added “' + r.programme.label + '” as a ' + r.programme.years + '-year programme.');
        if (changed) o.onPick(key, r.created);
      }).catch(function (e) { input.value = label(input.dataset.key); say(e.message); }).then(function () { input.disabled = false; });
    }
    // While typing, say in plain text which wording GRM already has, so the same job is not added twice.
    input.addEventListener('input', function () {
      var t = input.value.trim(), m = near(t, options().filter(function (x) { return x[2] || x[0] === input.dataset.key; }).map(function (x) { return { v: x[0], t: x[1] }; }), 4);
      say(!t || t.toLowerCase() === label(input.dataset.key).toLowerCase() ? '' : m.length ? 'Already on GRM: ' + m.map(function (x) { return x.t; }).join(' · ') + '. Type one of these in full to use it, or keep your own wording.' : 'New to GRM. It will be added when you leave this box.');
    });
    // Leaving the box settles the answer a moment later, not at once: the text under the box changes when it does, and
    // if that moved the page while a button was being pressed, the press would miss the button.
    input.addEventListener('change', function () { setTimeout(function () { choose(input.value); }, 220); });
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
    input.addEventListener('focus', function () { input.select(); });
    return { set: set, choose: choose, refresh: function () {}, key: function () { return input.dataset.key; } };
  }

  // A fixed set of answers (year, kind of evidence, which student) is also typed. The original <select> stays in the
  // page, hidden, as the source of truth so the rest of the code is unchanged. The accepted words are listed as text.
  function typePick(sel) {
    if (sel.dataset.typed) return; sel.dataset.typed = '1';
    var input = document.createElement('input'), note = document.createElement('span');
    input.type = 'text'; input.id = sel.id + 'Text'; input.setAttribute('autocomplete', 'off'); input.className = 'typed-pick';
    note.className = 'hint'; note.id = sel.id + 'Words'; input.setAttribute('aria-describedby', note.id);
    var lab = sel.id && document.querySelector('label[for="' + sel.id + '"]'); if (lab) lab.setAttribute('for', input.id); else if (sel.getAttribute('aria-label')) input.setAttribute('aria-label', sel.getAttribute('aria-label'));
    sel.hidden = true; sel.setAttribute('aria-hidden', 'true'); sel.tabIndex = -1;
    sel.parentNode.insertBefore(input, sel); sel.parentNode.insertBefore(note, sel.nextSibling);
    var sig = '', prev = null, bound = sel.hasAttribute('data-bound');
    // Nothing is filled in for the person: the box starts empty and stays empty until they type an answer.
    // (A box marked data-bound shows a saved answer and is managed by its page.) The page may rebuild the answers at any
    // time; an answer already typed is kept if it is still there, otherwise the box is empty again.
    function isBlank() { var o = sel.options[sel.selectedIndex]; return !o || o.hasAttribute('data-blank'); }
    function ensureBlank() {
      if (bound || sel.querySelector('option[data-blank]')) return;
      var b = document.createElement('option'); b.value = ''; b.setAttribute('data-blank', ''); sel.insertBefore(b, sel.firstChild);
      if (prev === null || sel.value !== prev) b.selected = true;
    }
    function opts() { return Array.prototype.filter.call(sel.options, function (o) { return !o.hasAttribute('data-blank'); }).map(function (o) { return { v: o.value, t: o.textContent.trim() }; }).filter(function (x) { return x.t; }); }
    function words(o, typed) {
      var m = typed ? near(typed, o, 6) : [];
      if (o.length <= 6) return 'Type one of: ' + o.map(function (x) { return x.t; }).join(' · ');
      return m.length ? 'Matches: ' + m.map(function (x) { return x.t; }).join(' · ') : typed && typed.trim().length >= 2 ? 'Nothing here matches “' + typed.trim() + '”.' : 'Type a few letters of the one you want (' + o.length + ' to choose from, such as ' + o.slice(0, 3).map(function (x) { return x.t; }).join(', ') + ').';
    }
    function sync() {
      ensureBlank(); prev = isBlank() ? null : sel.value;
      var o = opts(), cur = sel.options[sel.selectedIndex], s = o.map(function (x) { return x.v + '=' + x.t; }).join('|') + '#' + sel.selectedIndex + '#' + sel.value + '#' + sel.disabled;
      if (s === sig) return; sig = s;
      input.disabled = sel.disabled; note.hidden = !o.length;
      if (document.activeElement !== input) { input.value = cur ? cur.textContent.trim() : ''; note.textContent = words(o, ''); }
    }
    function commit() {
      var o = opts(), cur = sel.options[sel.selectedIndex], typed = input.value.trim(), hit = matchChoice(typed, o);
      if (!hit) { note.textContent = typed ? '“' + typed + '” is not one of the answers here. ' + words(o, typed) : words(o, ''); input.value = cur ? cur.textContent.trim() : ''; return; }
      note.textContent = words(o, ''); input.value = hit.t;
      var target = Array.prototype.filter.call(sel.options, function (x) { return !x.hasAttribute('data-blank') && x.value === hit.v && x.textContent.trim() === hit.t; })[0];
      if (target && !target.selected) { target.selected = true; prev = sel.value; sig = ''; sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true })); }
    }
    input.addEventListener('input', function () { var o = opts(); if (o.length > 6) note.textContent = words(o, input.value); });
    sel.typedBlank = function () { return !bound && !sel.disabled && input.offsetParent !== null && isBlank(); };
    sel.typedCommit = function () { if (!bound && input.value.trim()) commit(); };
    sel.typedAsk = function () { note.hidden = false; note.textContent = 'Type your answer here first. ' + words(opts(), ''); input.focus(); };
    input.addEventListener('change', function () { setTimeout(commit, 220); });
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
    input.addEventListener('focus', function () { input.select(); });
    // The page's own code may change the choices or the value at any time; keep the box in step.
    new MutationObserver(sync).observe(sel, { childList: true, subtree: true, attributes: true });
    setInterval(sync, 400); sync();
  }
  // Dates are typed too: 5 Oct 2026, 05-10-2026, 5/10/26 or 2026-10-05. Returns YYYY-MM-DD, '' for blank, or null.
  var MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function typedDate(text) {
    var t = String(text || '').trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1').replace(/,/g, ' ').replace(/\s+/g, ' '); if (!t) return '';
    if (t === 'today' || t === 'yesterday') { var n = new Date(Date.now() - (t === 'today' ? 0 : 864e5)); return n.getFullYear() + '-' + ('0' + (n.getMonth() + 1)).slice(-2) + '-' + ('0' + n.getDate()).slice(-2); }
    var y, m, d, x;
    if ((x = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) { y = +x[1]; m = +x[2]; d = +x[3]; }
    else if ((x = t.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})$/))) { d = +x[1]; m = +x[2]; y = +x[3]; }
    else if ((x = t.match(/^(\d{1,2}) ([a-z]{3,9}) (\d{2}|\d{4})$/))) { d = +x[1]; m = MONTHS.indexOf(x[2].slice(0, 3)) + 1; y = +x[3]; }
    else if ((x = t.match(/^([a-z]{3,9}) (\d{1,2}) (\d{4})$/))) { d = +x[2]; m = MONTHS.indexOf(x[1].slice(0, 3)) + 1; y = +x[3]; }
    else if ((x = t.match(/^([a-z]{3,9}) (\d{4})$/))) { d = 1; m = MONTHS.indexOf(x[1].slice(0, 3)) + 1; y = +x[2]; }
    else return null;
    if (y < 100) y += 2000;
    var dt = new Date(Date.UTC(y, m - 1, d));
    if (!m || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return y + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2);
  }
  function typeEverything() {
    $$('select').forEach(typePick);
    // A form cannot be sent while one of its typed boxes is still empty: nothing is ever assumed for the person.
    document.addEventListener('submit', function (e) {
      // Someone who types an answer and presses the button straight away has answered: take what they typed first.
      $$('select[data-typed]', e.target).forEach(function (s) { if (s.typedCommit) s.typedCommit(); });
      var empty = $$('select[data-typed]', e.target).filter(function (s) { return s.typedBlank && s.typedBlank(); })[0];
      if (empty) { e.preventDefault(); e.stopImmediatePropagation(); empty.typedAsk(); }
    }, true);
    new MutationObserver(function () { $$('select:not([data-typed])').forEach(typePick); }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', typeEverything); else typeEverything();
  // Tables that scroll sideways on a phone must be reachable by keyboard: give every scrolling table box a focus stop and a name.
  function focusableTables(root) {
    $$('.table-wrap:not([tabindex])', root || document).forEach(function (w) {
      w.setAttribute('tabindex', '0'); w.setAttribute('role', 'region');
      var cap = w.closest('section, .card'), h = cap && cap.querySelector('h2, h3');
      w.setAttribute('aria-label', (h ? h.textContent.trim() + ': ' : '') + 'table, scroll sideways to see more');
    });
  }
  if (window.MutationObserver) new MutationObserver(function () { focusableTables(); }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', function () { focusableTables(); });

  window.NGRM = { sbFetch: sbFetch, resetDemo: resetDemo, sandboxOn: function () { return !!sbLoad().id; }, typePick: typePick, typeable: typeable, typedDate: typedDate, matchChoice: matchChoice, near: near, $: $, $$: $$, esc: esc, f1: f1, f0: f0, ordinal: ordinal, bandCls: bandCls, api: api, toast: toast, live: live, boot: boot, consentPanel: consentPanel, guardianWaiting: guardianWaiting, ring: ring, showError: showError, HOME: HOME };
})();
