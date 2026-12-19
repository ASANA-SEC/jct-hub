// JCT Hub — single-page app. Every permission check here mirrors core.js, which the server enforces.
(function () {
  'use strict';

  const CFG = window.APP_CONFIG || {};
  const API = window.API;
  const can = Core.can;
  const APP = 'JCT Hub';

  const LEVEL_LABEL = { none: 'No access', viewer: 'Viewer', contributor: 'Contributor', editor: 'Editor', manager: 'Manager' };
  const LEVEL_HELP = {
    viewer: 'sees every JCT of the department and can download it',
    contributor: 'creates JCTs and edits the ones they created',
    editor: 'edits and deletes any JCT of the department',
    manager: 'everything an editor can do, plus changes and deletes drop-down entries and saved companies',
  };
  const DEFAULT_REMARK = 'JOB COMPLETED';

  // ------------------------------------------------------------ state

  const S = {
    me: null, users: [], depts: [], jcts: [], contracts: [], rates: [], images: [], clients: [], lists: [], access: [],
    loaded: false, drawer: null, form: null, hist: {}, preview: 'priced', img: {},
    f: { q: '', dept: 'all', contract: 'all', year: 'all', client: 'all', creator: 'all', sort: 'new' },
    listTab: 'clients', listQ: '', rateQ: '', rateSel: {},
  };
  try { Object.assign(S.f, JSON.parse(localStorage.getItem('jcthub_filters') || '{}') || {}); S.f.q = ''; } catch (e) { /* storage blocked */ }
  function saveF() { try { localStorage.setItem('jcthub_filters', JSON.stringify(S.f)); } catch (e) { /* blocked */ } }

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => [...(root || document).querySelectorAll(sel)];
  const app = $('#app');
  const drawerEl = $('#drawer');
  const toastEl = $('#toast');

  // ------------------------------------------------------------ helpers

  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  const nf2 = new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money = (n) => nf2.format(Number(n) || 0);
  const blank = (v) => v === '' || v === null || v === undefined;
  const num = (v) => { if (blank(v)) return ''; const n = Number(String(v).replace(/[,\s]/g, '').replace(/^(RM|USD)/i, '')); return isFinite(n) ? n : ''; };
  function pad(n) { return String(n).padStart(2, '0'); }
  function today() { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDate(s) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? +m[3] + ' ' + MON[+m[2] - 1] + ' ' + m[1] : '—'; }
  function fmtDT(iso) {
    const d = iso ? new Date(iso) : null;
    if (!d || isNaN(d)) return '—';
    return d.getDate() + ' ' + MON[d.getMonth()] + ' ' + d.getFullYear() + ', ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  const yearOf = (j) => '20' + ((/-JCT-(\d{2})-/.exec(j.baseNo || '') || [])[1] || '');

  const ctx = () => ({ me: S.me, access: S.access });
  const jct = (id) => S.jcts.find((j) => j.id === id);
  const contract = (id) => S.contracts.find((c) => c.id === id);
  const deptName = (id) => (Core.deptOf(id) || {}).name || id;
  const createDepts = () => Core.DEPTS.filter((d) => can.create(ctx(), d.id));
  function user(id) { return S.users.find((u) => u.id === id); }
  function userName(id) { if (!id) return '—'; if (id === 'system') return 'Starting list'; const u = user(id); return (u && u.name) || id; }
  function hue(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
  const USER_COLORS = ['#c0392b', '#d35400', '#b7950b', '#2e7d32', '#00897b', '#0277bd', '#283593', '#6a1b9a', '#ad1457', '#5d4037', '#455a64', '#212121'];
  function userColor(id) { const u = user(id); return (u && u.color) || `hsl(${hue(id)} 42% 40%)`; }
  function inkOn(color) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color || '');
    if (!m) return '#fff';
    const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.36 ? '#18222a' : '#fff';
  }
  function initials(id) {
    const parts = userName(id).replace(/\(.*?\)/g, '').trim().split(/[\s@._-]+/).filter(Boolean);
    return ((parts[0] || '?')[0] + (parts[1] ? parts[1][0] : '')).toUpperCase();
  }
  function avatar(id, lg) {
    if (!id) return '';
    const c = userColor(id);
    return `<span class="av${lg ? ' lg' : ''}" style="background:${c};color:${inkOn(c)}" title="${esc(userName(id))}">${esc(initials(id))}</span>`;
  }
  const listOf = (kind) => S.lists.filter((o) => o.kind === kind);
  const listHit = (kind, v) => listOf(kind).find((o) => Core.norm(o.value) === Core.norm(v));
  const deptChip = (id) => `<span class="chip dept d-${esc(id)}">${esc(deptName(id))}</span>`;
  const imagesOf = (kind) => S.images.filter((i) => i.kind === kind);
  const imgName = (id) => (S.images.find((i) => i.id === id) || {}).name || '';
  const ratesOf = (cid) => S.rates.filter((r) => r.contractId === cid);
  const curShort = (d) => Core.CURRENCIES[Core.currencyOf(d)].short;
  const curMoney = (j) => curShort(j.data) + ' ' + money(j.total);
  function sumByCur(list) {
    const sums = {};
    list.forEach((j) => { const c = Core.currencyOf(j.data); sums[c] = (sums[c] || 0) + (Number(j.total) || 0); });
    const parts = Object.keys(Core.CURRENCIES).filter((c) => c in sums).map((c) => Core.CURRENCIES[c].short + ' ' + money(sums[c]));
    return parts.length ? parts.join(' · ') : 'RM ' + money(0);
  }

  let toastTimer;
  function toast(msg, isErr) {
    toastEl.textContent = msg;
    toastEl.className = 'toast' + (isErr ? ' err' : '');
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, isErr ? 7000 : 2800);
  }
  const AUTH_CODES = ['AUTH_REQUIRED', 'AUTH_INVALID', 'AUTH_EXPIRED', 'NOT_INVITED'];
  function handleError(e) {
    if (e && AUTH_CODES.includes(e.code)) { closeDrawer(); S.form = null; signOut(e.message); return; }
    toast((e && e.message) || 'Something went wrong. Try again.', true);
  }
  async function busy(btn, label, fn) {
    const old = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.textContent = label; }
    try { return await fn(); } finally { if (btn && btn.isConnected) { btn.disabled = false; btn.innerHTML = old; } }
  }

  // ------------------------------------------------------------ pictures (logos, stamps, signatures)
  // Pictures are fetched once by id and kept in memory: a picture never changes, a new upload gets a new id.

  const imgWait = {};
  async function ensureImgs(ids) {
    ids = [...new Set((ids || []).filter(Boolean))];
    const miss = ids.filter((id) => !S.img[id] && !imgWait[id]);
    if (miss.length) {
      const p = API.call('images.get', { ids: miss })
        .then((res) => { (res.images || []).forEach((x) => { S.img[x.id] = x.data; }); })
        .catch(() => { /* shown as an empty box */ })
        .finally(() => miss.forEach((id) => { delete imgWait[id]; }));
      miss.forEach((id) => { imgWait[id] = p; });
    }
    await Promise.all(ids.map((id) => imgWait[id]).filter(Boolean));
  }
  const pic = (id, cls) => (id ? `<img class="${cls || ''}" data-img="${esc(id)}" alt="${esc(imgName(id))}"${S.img[id] ? ` src="${esc(S.img[id])}"` : ''}>` : `<span class="${cls || ''} noimg">none</span>`);
  /** Fill in every picture on the page that is not loaded yet. */
  function hydrate(root) {
    const els = $$('img[data-img]:not([src])', root);
    if (!els.length) return;
    ensureImgs(els.map((e) => e.dataset.img)).then(() => {
      $$('img[data-img]:not([src])').forEach((e) => { if (S.img[e.dataset.img]) e.src = S.img[e.dataset.img]; });
    });
  }
  function fileToDataURL(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(new Error('Could not read this file.'));
      r.readAsDataURL(file);
    });
  }
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('This file is not a picture the browser can read. Use PNG or JPEG.'));
      im.src = src;
    });
  }
  /**
   * Make a picture fit for storing and printing: on a white background (PDF tools print transparency as black),
   * at most maxDim pixels on its long side, and small enough for the database.
   */
  async function normalizeImage(src, maxDim) {
    const im = await loadImage(src);
    let k = Math.min(1, (maxDim || 900) / Math.max(im.naturalWidth, im.naturalHeight));
    const draw = () => {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(im.naturalWidth * k));
      c.height = Math.max(1, Math.round(im.naturalHeight * k));
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(im, 0, 0, c.width, c.height);
      return c;
    };
    let c = draw();
    let out = c.toDataURL('image/png');
    const LIMIT = Core.MAX_IMAGE - 20000;
    if (out.length > LIMIT) out = c.toDataURL('image/jpeg', 0.9);
    while (out.length > LIMIT && k > 0.1) { k *= 0.8; c = draw(); out = c.toDataURL('image/jpeg', 0.88); }
    return out;
  }
  async function uploadImage(kind, name, src, maxDim) {
    const data = await normalizeImage(src, maxDim);
    const res = await API.call('image.add', { kind, name, data });
    S.img[res.image.id] = data;
    if (!S.images.some((i) => i.id === res.image.id)) S.images.push(res.image);
    return res.image;
  }
  /** Ask for a picture file, then upload it. Resolves to the new picture, or null if cancelled. */
  function pickAndUpload(kind, name, maxDim) {
    return new Promise((resolve, reject) => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = 'image/png,image/jpeg';
      inp.onchange = async () => {
        const f = inp.files && inp.files[0];
        if (!f) { resolve(null); return; }
        try { resolve(await uploadImage(kind, name || f.name.replace(/\.[^.]+$/, ''), await fileToDataURL(f), maxDim)); } catch (e) { reject(e); }
      };
      inp.click();
    });
  }

  // ------------------------------------------------------------ sign-in (same as Project Hub)

  const SESSION_COOKIE = 'jcthub_session';
  function cookiePath() { return location.pathname.replace(/[^/]*$/, '') || '/'; }
  function getSession() {
    const m = document.cookie.match(new RegExp('(?:^|; )' + SESSION_COOKIE + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }
  function setSession(v) {
    const tail = '; path=' + cookiePath() + '; SameSite=Strict' + (location.protocol === 'https:' ? '; Secure' : '');
    document.cookie = SESSION_COOKIE + '=' + (v ? encodeURIComponent(v) + tail : tail + '; max-age=0');
  }
  function sessionExpired(t) {
    try {
      const p = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      return !p.x || p.x < Date.now() + 60000;
    } catch (e) { return true; }
  }

  async function boot() {
    if (API.mode === 'remote') {
      if (!CFG.GOOGLE_CLIENT_ID) { app.innerHTML = '<div class="boot">GOOGLE_CLIENT_ID is missing in config.js. See README.md.</div>'; return; }
      const t = getSession();
      if (t && !sessionExpired(t)) { API.token = t; await loadData(); } else showLogin();
    } else if (API.restore()) {
      await loadData();
    } else {
      showLogin();
    }
  }

  let gisLoading;
  function loadGis() {
    if (window.google && google.accounts) return Promise.resolve();
    if (!gisLoading) {
      gisLoading = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://accounts.google.com/gsi/client';
        s.async = true;
        s.onload = resolve;
        s.onerror = () => { gisLoading = null; reject(new Error('Could not load Google Sign-In. Check your connection.')); };
        document.head.appendChild(s);
      });
    }
    return gisLoading;
  }

  function showLogin(message) {
    S.loaded = false;
    document.title = 'Sign in · ' + APP;
    const demo = API.mode === 'demo';
    if (demo) S.users = API.accounts();
    app.innerHTML = `
      <div class="signin"><div class="box">
        <div class="brand"><span class="mark">JH</span><div><b style="color:var(--ink)">${esc(APP)}</b><small style="color:var(--ink-3)">${esc((CFG.COMPANY || {}).name || '')}</small></div></div>
        <div><h1>Sign in</h1><p>Job Completion Tickets. For authorised users only. Accounts are created by the super admin.</p></div>
        ${message ? `<div class="err">${esc(message)}</div>` : ''}
        ${demo ? `
          <div class="demo-note"><b>Demo mode.</b> Google sign-in starts working once the Google setup in README.md is done. Until then, pick an example account to see what each access level can do.</div>
          <div class="acct-list">${API.accounts().map((a) => `
            <button type="button" class="acct" data-act="demo-login" data-id="${esc(a.id)}">${avatar(a.id, true)}
              <span><b>${esc(a.name || a.id)}</b><small>${esc(a.note)}</small></span></button>`).join('')}</div>
          <button type="button" class="linkbtn" data-act="reset-demo">Reset example data</button>`
        : '<div id="gbtn"></div><p class="muted" style="font-size:12.5px">Use the Google account your super admin added.</p>'}
      </div></div>`;
    if (demo) return;
    loadGis().then(() => {
      google.accounts.id.initialize({
        client_id: CFG.GOOGLE_CLIENT_ID,
        callback: async (resp) => {
          try {
            const r = await API.startSession(resp.credential);
            API.token = r.session;
            setSession(r.session);
            loadData();
          } catch (e) {
            API.token = null;
            showLogin(e.message || 'Sign-in failed. Try again.');
          }
        },
        auto_select: !message,
      });
      const el = $('#gbtn');
      if (el) google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', text: 'signin_with', width: 300 });
      if (!message) google.accounts.id.prompt();
    }).catch((e) => toast(e.message, true));
  }

  function signOut(message) {
    if (API.mode === 'remote') {
      setSession(null);
      API.token = null;
      if (window.google && google.accounts) google.accounts.id.disableAutoSelect();
    } else {
      API.logout();
    }
    S.form = null;
    showLogin(message);
  }

  function absorb(res) {
    ['lists', 'clients', 'contracts', 'rates', 'images'].forEach((k) => { if (res[k]) S[k] = res[k]; });
    if (res.jct) {
      const i = S.jcts.findIndex((x) => x.id === res.jct.id);
      if (i >= 0) S.jcts[i] = res.jct; else S.jcts.push(res.jct);
      delete S.hist[res.jct.id];
    }
  }

  async function loadData(silent) {
    try {
      const res = await API.call('bootstrap');
      S.me = res.me;
      S.users = res.users || [];
      S.depts = res.depts || [];
      S.jcts = res.jcts || [];
      S.access = res.access || [];
      absorb(res);
      S.rev = res.rev;
      S.hist = {};
      if (!S.loaded) { S.loaded = true; renderShell(); }
      // Never redraw the editor under someone typing a JCT.
      if (S.form && silent) renderNav(); else render();
    } catch (e) {
      if (!silent || (e && AUTH_CODES.includes(e.code))) handleError(e);
    }
  }

  // Every 5 s, ask the server whether anything changed (a tiny call), and reload only if it did.
  let syncing = false;
  async function syncTick() {
    if (!S.loaded || syncing || document.visibilityState !== 'visible') return;
    syncing = true;
    try {
      const r = await API.call('sync.rev');
      const a = document.activeElement;
      const typing = a && a.closest && a.closest('#main') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
      if (r.rev !== S.rev && !typing && !S.drawer) await loadData(true);
    } catch (e) {
      if (e && AUTH_CODES.includes(e.code)) handleError(e);
    } finally { syncing = false; }
  }

  // ------------------------------------------------------------ shell

  const ICON = {
    jcts: '<path d="M7 3h8l4 4v14H7z"/><path d="M15 3v4h4M10 13l2 2 4-4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    lists: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    details: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11"/>',
    team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>',
  };
  const svg = (k) => `<svg viewBox="0 0 24 24">${ICON[k]}</svg>`;

  function renderShell() {
    app.innerHTML = `
      <div class="shell">
        <aside class="side">
          <div class="brand"><span class="mark">JH</span><div><b>${esc(APP)}</b><small>${esc((CFG.COMPANY || {}).short || '')}</small></div></div>
          <button type="button" class="gs-btn" data-act="search-open" aria-label="Search JCTs"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><span class="lbl">Search</span><kbd>Ctrl K</kbd></button>
          <nav class="nav" id="nav"></nav>
          <div class="side-foot">
            <div class="me">${avatar(S.me.id, true)}<div class="who"><b>${esc(S.me.name || S.me.id)}</b><small>${S.me.isSuper ? 'Super admin' : esc(S.me.id)}</small></div></div>
            <div class="links"><button type="button" data-act="refresh">Refresh</button><button type="button" data-act="signout">Sign out</button></div>
          </div>
        </aside>
        <main class="main" id="main"></main>
      </div>`;
  }

  function renderNav() {
    const r = route();
    const active = r.view === 'j' || r.view === 'edit' ? 'jcts' : r.view;
    const link = (href, key, label, icon, count) => `<a href="${href}" data-nav="${key}">${icon}<span class="lbl">${label}</span>${count ? `<span class="count">${count}</span>` : ''}</a>`;
    let html = link('#jcts', 'jcts', 'Job Completion Tickets', svg('jcts'));
    if (can.createAny(ctx())) html += link('#new', 'new', 'New JCT', svg('plus'));
    html += link('#lists', 'lists', 'Companies &amp; lists', svg('lists'));
    if (S.me.isSuper) html += '<div class="nav-h">Super admin</div>' + link('#details', 'details', 'JCT Details List', svg('details')) + link('#team', 'team', 'Users &amp; access', svg('team'));
    const nav = $('#nav');
    if (!nav) return;
    nav.innerHTML = html;
    nav.querySelectorAll('a').forEach((a) => a.classList.toggle('on', a.dataset.nav === active));
  }

  function demoBanner() {
    if (API.mode !== 'demo') return '';
    return `<div class="banner"><b>Demo mode</b><span>Signed in as ${esc(S.me.name)} with example data saved in this browser only.</span><button type="button" data-act="signout">Switch account</button></div>`;
  }

  function route() {
    const parts = decodeURIComponent((location.hash || '#jcts').slice(1)).split('/');
    return { view: parts[0] || 'jcts', id: parts[1], sub: parts[2], sub2: parts[3] };
  }

  function render() {
    if (!S.loaded) return;
    const main = $('#main');
    if (!main) return;
    const r = route();
    let html = '';
    let title = 'Job Completion Tickets';
    if (r.view === 'j' && r.id) { html = viewJct(r.id, r.sub === 'v' ? r.sub2 : null); title = (jct(r.id) || {}).jctNo || 'JCT'; }
    else if (r.view === 'new') { html = viewEditor(null); title = 'New JCT'; }
    else if (r.view === 'edit' && r.id) { html = viewEditor(r.id); title = 'Edit ' + ((jct(r.id) || {}).jctNo || ''); }
    else if (r.view === 'lists') { html = viewLists(); title = 'Companies & lists'; }
    else if (r.view === 'details') { html = r.id ? viewContract(r.id) : viewDetails(); title = 'JCT Details List'; }
    else if (r.view === 'team') { html = viewTeam(); title = 'Users & access'; }
    else { html = viewRegister(); }
    if (r.view !== 'new' && r.view !== 'edit') S.form = null;
    renderNav();
    const keepTop = window.scrollY;
    main.innerHTML = demoBanner() + html;
    if (S._last === location.hash) window.scrollTo(0, keepTop); else window.scrollTo(0, 0);
    S._last = location.hash;
    document.title = title + ' · ' + APP;
    if ((r.view === 'new' || r.view === 'edit') && S.form) afterEditorRender();
    if (r.view === 'j' && r.id && jct(r.id)) { loadHistory(r.id); loadPaper(r.id, r.sub === 'v' ? r.sub2 : null); }
    hydrate(main);
  }

  // ------------------------------------------------------------ register: search, filter, list

  function workSummary(d) {
    const items = d.items || [];
    if (!items.length) return '';
    const first = String(items[0].desc || '').split('\n')[0];
    return first + (items.length > 1 ? ' (+' + (items.length - 1) + ' more)' : '');
  }
  function hay(j) {
    const d = j.data || {};
    const c = d.ctr || {};
    const parts = [j.jctNo, j.baseNo, j.contractRef, deptName(j.dept), c.clientName, c.clientShort, c.contractNo, c.contractTitle, d.poNo,
      d.company, d.address, d.attention, d.repName, d.repTitle, d.remark, fmtDate(d.date), userName(j.updatedBy), userName(j.createdBy)];
    (d.contacts || []).forEach((x) => parts.push(x.name, x.email, x.phone));
    (d.items || []).forEach((x) => parts.push(x.desc, x.remarks));
    return parts.filter(Boolean).join('\n').toLowerCase();
  }

  function filtered() {
    const f = S.f;
    const terms = f.q.toLowerCase().split(/\s+/).filter(Boolean);
    const list = S.jcts.filter((j) => {
      const c = (j.data || {}).ctr || {};
      if (f.dept !== 'all' && j.dept !== f.dept) return false;
      if (f.contract !== 'all' && j.contractRef !== f.contract) return false;
      if (f.year !== 'all' && yearOf(j) !== f.year) return false;
      if (f.client !== 'all' && c.clientShort !== f.client) return false;
      if (f.creator !== 'all' && j.createdBy !== f.creator) return false;
      if (terms.length) { const h = hay(j); if (!terms.every((t) => h.includes(t))) return false; }
      return true;
    });
    const by = {
      new: (a, b) => (b.data.date || '').localeCompare(a.data.date || '') || (b.baseNo || '').localeCompare(a.baseNo || ''),
      no: (a, b) => (a.baseNo || '').localeCompare(b.baseNo || '') || a.rev - b.rev,
      modified: (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''),
      total: (a, b) => Core.currencyOf(a.data).localeCompare(Core.currencyOf(b.data)) || (Number(b.total) || 0) - (Number(a.total) || 0),
    }[f.sort] || ((a, b) => 0);
    return list.sort(by);
  }

  function kpi(value, label, sub, cls, act) {
    return `<${act ? `button type="button" data-act="${act}"` : 'div'} class="kpi ${cls || ''}"><b>${value}</b><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</${act ? 'button' : 'div'}>`;
  }

  function viewRegister() {
    const f = S.f;
    const list = filtered();
    const yr = today().slice(0, 4);
    const ym = today().slice(0, 7);
    const thisYear = S.jcts.filter((j) => yearOf(j) === yr);
    const thisMonth = S.jcts.filter((j) => (j.data.date || '').slice(0, 7) === ym);
    const mine = S.jcts.filter((j) => j.createdBy === S.me.id);
    const uniq = (arr) => [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const years = uniq(S.jcts.map(yearOf)).reverse();
    const contractsUsed = uniq(S.jcts.map((j) => j.contractRef));
    const clients = uniq(S.jcts.map((j) => ((j.data || {}).ctr || {}).clientShort));
    const creators = uniq(S.jcts.map((j) => j.createdBy));
    const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
    const active = f.q || f.dept !== 'all' || f.contract !== 'all' || f.year !== 'all' || f.client !== 'all' || f.creator !== 'all';
    return `
      <div class="head"><div><h1>Job Completion Tickets</h1><div class="sub">Every JCT you can open. Numbers run <span class="mono">&lt;No.&gt;-JCT-YY-001</span> per Project / Contract / Service No. and restart each year; revisions add -R1, -R2…</div></div>
        <div class="actions">${can.createAny(ctx()) ? '<a class="btn primary" href="#new">+ New JCT</a>' : ''}
          <button class="btn" data-act="register-export" title="Download the list below as Excel">Export list</button></div></div>
      <div class="kpis">
        ${kpi(thisMonth.length, 'This month', sumByCur(thisMonth), '', 'kpi-month')}
        ${kpi(thisYear.length, 'This year (' + yr + ')', sumByCur(thisYear), '', 'kpi-year')}
        ${kpi(mine.length, 'Created by me', 'all time', '', 'kpi-mine')}
        ${kpi(S.jcts.length, 'All JCTs', sumByCur(S.jcts), 'ok', 'kpi-all')}
      </div>
      <div class="filters">
        <label class="search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input id="qSearch" type="search" placeholder="Search JCT no, contract, client, PO, work description, people…" value="${esc(f.q)}" data-f="q" autocomplete="off"></label>
        <select data-f="dept" aria-label="Department">${opt('all', 'All departments', f.dept)}${Core.DEPTS.map((d) => opt(d.id, d.name, f.dept)).join('')}</select>
        <select data-f="contract" aria-label="Project / Contract / Service No.">${opt('all', 'Any Project / Contract / Service No.', f.contract)}${contractsUsed.map((c) => opt(c, c, f.contract)).join('')}</select>
        <select data-f="client" aria-label="Client">${opt('all', 'Any client', f.client)}${clients.map((c) => opt(c, c, f.client)).join('')}</select>
        <select data-f="year" aria-label="Year">${opt('all', 'Any year', f.year)}${years.map((y) => opt(y, y, f.year)).join('')}</select>
        <select data-f="creator" aria-label="Created by">${opt('all', 'Created by: anyone', f.creator)}${creators.map((c) => opt(c, 'Created by ' + userName(c), f.creator)).join('')}</select>
        <select data-f="sort" aria-label="Sort">${[['new', 'Newest JCT date first'], ['no', 'JCT number'], ['modified', 'Last modified'], ['total', 'Highest value']].map(([v, l]) => opt(v, 'Sort: ' + l, f.sort)).join('')}</select>
        ${active ? '<button class="btn ghost" data-act="f-clear">Clear</button>' : ''}
      </div>
      <div class="count-line">${list.length} of ${S.jcts.length} JCT${S.jcts.length === 1 ? '' : 's'}${list.length ? ' · total ' + sumByCur(list) : ''}</div>
      ${list.length ? jctTable(list) : `<div class="empty-state"><b>${S.jcts.length ? 'No JCT matches these filters' : 'No JCTs yet'}</b><span>${S.jcts.length ? 'Change the search or clear the filters.' : can.createAny(ctx()) ? 'Start with “New JCT”.' : 'JCTs of your departments will show here.'}</span></div>`}`;
  }

  function jctTable(list) {
    return `<div class="tablewrap"><table class="t qt"><thead><tr>
        <th>JCT No.</th><th>JCT date</th><th>Dept</th><th>Client</th><th>PO / RO / SO</th><th>Work</th><th class="r">Value</th><th>Created</th><th>Last modified</th></tr></thead>
      <tbody>${list.map((j) => {
        const d = j.data || {};
        const c = d.ctr || {};
        return `<tr data-act="open" data-id="${esc(j.id)}" tabindex="0">
          <td class="nw mono"><b>${esc(j.jctNo)}</b></td>
          <td class="nw">${esc(fmtDate(d.date))}</td>
          <td>${deptChip(j.dept)}</td>
          <td class="nw"><b>${esc(c.clientShort)}</b><br><span class="muted small">${esc(j.contractRef)}</span></td>
          <td class="nw">${esc(d.poNo)}</td>
          <td class="subj">${esc(workSummary(d))}</td>
          <td class="r nw mono">${esc(curMoney(j))}</td>
          <td class="nw small">${esc(userName(j.createdBy))}<br><span class="muted">${esc(fmtDT(j.createdAt))}</span></td>
          <td class="nw small">${esc(userName(j.updatedBy))}<br><span class="muted">${esc(fmtDT(j.updatedAt))}</span></td></tr>`;
      }).join('')}</tbody></table></div>`;
  }

  async function exportRegister(btn) {
    const list = filtered();
    await busy(btn, 'Preparing…', async () => {
      await Docs.need('excel');
      const wb = new window.ExcelJS.Workbook();
      const ws = wb.addWorksheet('JCTs', { views: [{ state: 'frozen', ySplit: 1 }] });
      ws.columns = [
        { header: 'JCT No.', key: 'no', width: 26 }, { header: 'JCT date', key: 'date', width: 12 }, { header: 'Department', key: 'dept', width: 11 },
        { header: 'Project / Contract / Service No.', key: 'ref', width: 16 }, { header: 'Client', key: 'cl', width: 40 }, { header: 'Client short', key: 'cs', width: 10 },
        { header: 'Client contract no.', key: 'cn', width: 30 }, { header: 'PO / RO / SO', key: 'po', width: 16 }, { header: 'Work', key: 'work', width: 50 },
        { header: 'Currency', key: 'cur', width: 9 }, { header: 'Value', key: 'tot', width: 15, style: { numFmt: '#,##0.00' } },
        { header: 'Representative', key: 'rep', width: 22 }, { header: 'Created by', key: 'cb', width: 16 }, { header: 'Created', key: 'ca', width: 18 },
        { header: 'Last modified by', key: 'ub', width: 16 }, { header: 'Last modified', key: 'ua', width: 18 },
      ];
      list.forEach((j) => {
        const d = j.data || {};
        const c = d.ctr || {};
        ws.addRow({ no: j.jctNo, date: d.date ? new Date(d.date + 'T00:00:00') : '', dept: deptName(j.dept), ref: j.contractRef, cl: c.clientName, cs: c.clientShort, cn: c.contractNo,
          po: d.poNo, work: workSummary(d), cur: Core.currencyOf(d), tot: Number(j.total) || 0, rep: d.repName, cb: userName(j.createdBy), ca: fmtDT(j.createdAt), ub: userName(j.updatedBy), ua: fmtDT(j.updatedAt) });
      });
      ws.getColumn('date').numFmt = 'd mmm yyyy';
      ws.getRow(1).font = { bold: true };
      ws.autoFilter = { from: 'A1', to: 'P1' };
      const buf = await wb.xlsx.writeBuffer();
      Docs.saveBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'JCT register ' + today() + '.xlsx');
    });
  }

  // ------------------------------------------------------------ one JCT

  async function loadHistory(id, force) {
    if (S.hist[id] && !force) return;
    S.hist[id] = { loading: true, list: [] };
    try {
      const res = await API.call('jct.history', { id });
      S.hist[id] = { list: res.history || [] };
    } catch (e) {
      S.hist[id] = { list: [], error: e.message };
    }
    const r = route();
    if (r.view === 'j' && r.id === id) {
      const box = $('#histBox');
      if (box) box.innerHTML = historyHtml(jct(id), r.sub === 'v' ? r.sub2 : null);
      if (r.sub === 'v' && !S._versionShown) render();
    }
  }

  function historyHtml(j, vid) {
    const h = S.hist[j.id];
    if (!h || h.loading) return '<div class="muted small">Loading history…</div>';
    if (h.error) return `<div class="muted small">${esc(h.error)}</div>`;
    const list = h.list.slice().sort((a, b) => (b.at || '').localeCompare(a.at || ''));
    const versions = list.filter((x) => x.kind === 'version');
    return `
      <div class="hist-cur${vid ? '' : ' on'}"><a href="#j/${esc(j.id)}"><b class="mono">${esc(j.jctNo)}</b> <span>current</span></a>
        <small>Last modified by ${esc(userName(j.updatedBy))} · ${esc(fmtDT(j.updatedAt))}</small></div>
      ${versions.map((v) => `<div class="hist-cur${vid === v.id ? ' on' : ''}"><a href="#j/${esc(j.id)}/v/${esc(v.id)}"><b class="mono">${esc(v.jctNo)}</b> <span>kept</span></a>
        <small>Last modified by ${esc(userName(v.by))} · ${esc(fmtDT(v.at))}</small></div>`).join('')}
      <div class="log">${list.filter((x) => x.kind === 'log').map((x) => `<div class="log-row">${avatar(x.by)}<div><b>${esc(userName(x.by))}</b> ${esc(x.text)}<small>${esc(fmtDT(x.at))}</small></div></div>`).join('') || '<div class="muted small">No activity yet.</div>'}</div>`;
  }

  /** The JCT itself, or a kept revision of it. */
  function sourceOf(j, vid) {
    if (!vid) return j;
    const v = ((S.hist[j.id] || {}).list || []).find((x) => x.id === vid);
    return v ? { jctNo: v.jctNo, rev: v.rev, data: v.data } : null;
  }

  function viewJct(id, vid) {
    const j = jct(id);
    if (!j) {
      return `<div class="empty-state"><b>This JCT is not available</b><span>It was deleted, or you do not have access to it. Ask a colleague with access to share it with you.</span><a class="btn" href="#jcts">Back to JCTs</a></div>`;
    }
    S._versionShown = false;
    let ver = null;
    if (vid) {
      const h = S.hist[id];
      ver = h && h.list ? h.list.find((x) => x.id === vid) : null;
      if (!ver) {
        if (!h || h.loading) return '<div class="boot">Loading revision…</div>';
        return `<div class="empty-state"><b>This revision is no longer in the history</b><a class="btn" href="#j/${esc(id)}">Back to ${esc(j.jctNo)}</a></div>`;
      }
      S._versionShown = true;
    }
    const c = ctx();
    const d = j.data || {};
    const cd = d.ctr || {};
    const shownNo = ver ? ver.jctNo : j.jctNo;
    const dl = (priced, fmt, label) => `<button type="button" class="menu-i" data-act="dl" data-priced="${priced ? 1 : 0}" data-fmt="${fmt}"${vid ? ` data-v="${esc(vid)}"` : ''}><b>${label}</b></button>`;
    const shared = (j.shared || []).map(userName);
    return `
      <div class="crumbs"><a href="#jcts">JCTs</a> / <span class="mono">${esc(j.baseNo)}</span></div>
      <div class="head"><div><h1 class="mono">${esc(shownNo)} ${vid ? '<span class="chip c-gray">Earlier revision</span>' : ''} ${deptChip(j.dept)}</h1>
          <div class="sub">${esc(cd.clientName)} — ${esc(cd.contractNo)} · PO/RO/SO ${esc(d.poNo)}</div></div>
        <div class="actions">
          ${!vid && can.edit(c, j) ? `<a class="btn primary" href="#edit/${esc(j.id)}">Edit</a>` : ''}
          <details class="menu"><summary class="btn">Download</summary><div class="menu-p">
            ${dl(true, 'pdf', 'PRICED — PDF')}${dl(true, 'xlsx', 'PRICED — Excel')}
            ${dl(false, 'pdf', 'UNPRICED — PDF')}${dl(false, 'xlsx', 'UNPRICED — Excel')}</div></details>
          ${vid ? '' : `<button class="btn" data-act="copy-link" title="Only people allowed to see this JCT can open the link">Copy link</button>`}
          ${!vid && can.edit(c, j) ? '<button class="btn" data-act="share">Share…</button>' : ''}
          ${can.createAny(c) ? `<button class="btn" data-act="duplicate"${vid ? ` data-v="${esc(vid)}"` : ''} title="Start a new JCT (new number) with the same details">Copy as new</button>` : ''}
          ${!vid && can.remove(c, j) ? `<button class="btn danger${S.armDelete === j.id ? ' armed' : ''}" data-act="j-delete">${S.armDelete === j.id ? 'Click again to delete' : 'Delete'}</button>` : ''}
        </div></div>
      ${vid ? `<div class="banner"><span>You are looking at <b>${esc(ver.jctNo)}</b> as it was last saved by ${esc(userName(ver.by))} on ${esc(fmtDT(ver.at))}. It is read-only; you can still download it.</span><a class="btn" href="#j/${esc(id)}">Back to current ${esc(j.jctNo)}</a></div>` : ''}
      <div class="qview">
        <div class="qdoc">
          <div class="seg" role="tablist"><button type="button" class="${S.preview === 'priced' ? 'on' : ''}" data-act="preview" data-k="priced">PRICED</button><button type="button" class="${S.preview === 'unpriced' ? 'on' : ''}" data-act="preview" data-k="unpriced">UNPRICED</button></div>
          <div class="paper-wrap" id="paperBox"><div class="boot">Loading the JCT…</div></div>
        </div>
        <aside class="qside">
          <div class="card-b"><h3>Record</h3>
            <dl class="facts">
              <dt>Department</dt><dd>${esc(deptName(j.dept))}</dd>
              <dt>Contract</dt><dd><b>${esc(j.contractRef)}</b><br><small>${esc(cd.contractTitle)}</small></dd>
              <dt>JCT date</dt><dd>${esc(fmtDate(d.date))}</dd>
              <dt>Value</dt><dd class="mono">${esc(curMoney(j))}</dd>
              <dt>Created</dt><dd>${esc(userName(j.createdBy))}<br><small>${esc(fmtDT(j.createdAt))}</small></dd>
              <dt>Last modified</dt><dd>${esc(userName(j.updatedBy))}<br><small>${esc(fmtDT(j.updatedAt))}</small></dd>
              <dt>Can edit</dt><dd>${(j.editors || []).map(userName).map(esc).join(', ') || '—'} <small>plus department editors and managers</small></dd>
              <dt>Shared with</dt><dd>${shared.length ? shared.map(esc).join(', ') : '<span class="muted">nobody extra</span>'}</dd>
            </dl></div>
          <div class="card-b"><h3>Revisions &amp; activity</h3><div id="histBox">${historyHtml(j, vid)}</div></div>
        </aside>
      </div>`;
  }

  /** Draw the JCT preview once its pictures are loaded. */
  async function loadPaper(id, vid) {
    const j = jct(id);
    const src = j && sourceOf(j, vid);
    if (!src) return;
    await ensureImgs(Docs.picIds(src.data));
    const r = route();
    const box = $('#paperBox');
    if (!box || r.view !== 'j' || r.id !== id || (r.sub === 'v' ? r.sub2 : null) !== (vid || null)) return;
    box.innerHTML = Docs.html(Docs.model(src, S.preview === 'priced', S.img));
  }

  async function download(priced, fmt, vid, btn) {
    const j = jct(route().id);
    const src = j && sourceOf(j, vid);
    if (!src) return;
    await busy(btn, 'Preparing…', async () => {
      try {
        await ensureImgs(Docs.picIds(src.data));
        const m = Docs.model(src, priced, S.img);
        if (fmt === 'pdf') await Docs.pdf(m); else await Docs.xlsx(m);
        toast(m.label + (fmt === 'pdf' ? ' PDF' : ' Excel') + ' downloaded');
      } catch (e) { handleError(e); }
    });
    const menu = btn && btn.closest('details');
    if (menu) menu.open = false;
  }

  async function copyLink() {
    const j = jct(route().id);
    const url = location.origin + location.pathname + '#j/' + encodeURIComponent(j.id);
    try { await navigator.clipboard.writeText(url); toast('Link copied. Only people allowed to see ' + j.jctNo + ' can open it.'); }
    catch (e) { window.prompt('Copy this link:', url); }
  }

  async function deleteJct() {
    const j = jct(route().id);
    if (S.armDelete !== j.id) { S.armDelete = j.id; render(); setTimeout(() => { if (S.armDelete === j.id) { S.armDelete = null; render(); } }, 5000); return; }
    S.armDelete = null;
    try {
      await API.call('jct.remove', { id: j.id });
      S.jcts = S.jcts.filter((x) => x.id !== j.id);
      toast(j.jctNo + ' deleted');
      location.hash = '#jcts';
    } catch (e) { handleError(e); }
  }

  function openShare() {
    const j = jct(route().id);
    S.drawer = { kind: 'share', id: j.id };
    const others = S.users.filter((u) => u.active && !Core.isSuperId(u.id)).sort((a, b) => (a.name || a.id).localeCompare(b.name || b.id));
    const row = (u) => {
      const ed = (j.editors || []).includes(u.id);
      const sh = (j.shared || []).includes(u.id);
      return `<tr><td>${avatar(u.id)} ${esc(u.name || u.id)}<br><small class="muted">${esc(u.id)}</small></td>
        <td><select name="role_${esc(u.id)}"><option value="">—</option><option value="view"${sh ? ' selected' : ''}>Can view</option><option value="edit"${ed ? ' selected' : ''}>Can edit</option></select></td></tr>`;
    };
    drawerEl.innerHTML = `
      <div class="scrim" data-act="close-drawer"></div>
      <div class="pane" role="dialog" aria-modal="true" aria-labelledby="paneTitle">
        <div class="pane-h"><div><div class="k">Share</div><h2 id="paneTitle">${esc(j.jctNo)}</h2></div><button type="button" class="x" data-act="close-drawer" aria-label="Close">×</button></div>
        <div class="pane-b"><form class="form" id="shareForm" novalidate>
          <p class="muted wide">Everyone with access to the <b>${esc(deptName(j.dept))}</b> department already sees this JCT. Add people outside it here, then send them the link (“Copy link”). Super admins see everything.</p>
          <div class="tablewrap wide"><table class="t"><thead><tr><th>Person</th><th>Access to this JCT</th></tr></thead><tbody>${others.map(row).join('')}</tbody></table></div>
          <div class="form-actions"><button type="submit" class="btn primary" id="saveBtn">Save</button><button type="button" class="btn" data-act="close-drawer">Cancel</button></div>
        </form></div></div>`;
    openDrawer();
  }
  async function saveShare(form) {
    const j = jct(S.drawer.id);
    const editors = [], shared = [];
    S.users.forEach((u) => {
      const sel = form.elements['role_' + u.id];
      if (!sel) { if ((j.editors || []).includes(u.id)) editors.push(u.id); return; }
      if (sel.value === 'edit') editors.push(u.id);
      if (sel.value === 'view') shared.push(u.id);
    });
    await busy($('#saveBtn'), 'Saving…', async () => {
      try { absorb(await API.call('jct.share', { id: j.id, editors, shared })); closeDrawer(); toast('Sharing saved'); render(); } catch (e) { handleError(e); }
    });
  }

  // ------------------------------------------------------------ editor

  function LINE(d) { return { desc: '', price: '', qty: '', uom: '', start: (d && d.defStart) || '', end: (d && d.defEnd) || '', remarks: DEFAULT_REMARK }; }
  const CONTACT = () => ({ name: '', email: '', phone: '' });
  const usableContracts = () => S.contracts.filter((c) => c.active !== false && can.create(ctx(), c.dept)).sort((a, b) => a.no.localeCompare(b.no));

  function startForm(id) {
    const j = id ? jct(id) : null;
    let data;
    if (j) data = JSON.parse(JSON.stringify(j.data));
    else if (S.copyFrom) { data = JSON.parse(JSON.stringify(S.copyFrom.data)); data.date = today(); data.poNo = ''; }
    else {
      const cs = usableContracts();
      data = {
        contractId: cs.length === 1 ? cs[0].id : '', date: today(), poNo: '', company: '', address: '', attention: '', tel: '', fax: '',
        currency: 'MYR', tax: 'SST', items: [], defStart: '', defEnd: '', stamp: '', repName: '', repTitle: '', repSig: '',
        contacts: [CONTACT()], support: {}, remark: '',
      };
    }
    delete data.ctr;
    data.currency = Core.currencyOf(data);
    data.items = (data.items || []).map((x) => Object.assign(LINE(), x));
    if (!data.items.length) data.items.push(LINE(data));
    data.contacts = (data.contacts || []).map((x) => Object.assign(CONTACT(), x));
    if (!data.contacts.length) data.contacts.push(CONTACT());
    data.support = Object.assign({}, data.support || {});
    S.form = { id: id || null, data, copiedFrom: !j && S.copyFrom ? S.copyFrom.jctNo : '', dirty: false, baseUpdatedAt: j ? j.updatedAt : '', missing: [], bad: {}, updateClient: false, newSignature: false };
    const c0 = data.company && findClient(data.company);
    S.form._lastClient = c0 ? c0.id : null;
    S.copyFrom = null;
    if (!j && data.contractId) applyContract(data.contractId, true);
  }

  /** Choosing the contract fills in its defaults: stamp and the company the JCT is submitted to. */
  function applyContract(cid, quiet) {
    const F = S.form;
    const c = contract(cid);
    F.data.contractId = cid;
    if (!c) return;
    if (c.stamp && !F.data.stamp) F.data.stamp = c.stamp;
    if (c.submitTo && !F.data.company) {
      F.data.company = c.submitTo;
      const k = findClient(c.submitTo);
      if (k) { F.data.address = k.address || ''; F.data.tel = k.tel || ''; F.data.fax = k.fax || ''; F._lastClient = k.id; }
    }
    if (!quiet) F.dirty = true;
  }

  function dl(id, values) { return `<datalist id="${id}">${values.map((v) => `<option value="${esc(v)}"></option>`).join('')}</datalist>`; }

  function contractCard(c) {
    if (!c) return '<div class="hint">Choose the Project / Contract / Service No. to load the client, contract details, logos and price list from the JCT Details List.</div>';
    return `<div class="ctr-card">
      <div class="ctr-logos">${pic(c.clientLogo, 'ctr-logo')}${pic(c.contractorLogo, 'ctr-logo')}</div>
      <dl class="facts"><dt>Client</dt><dd><b>${esc(c.clientName)}</b> (${esc(c.clientShort)})</dd>
        <dt>Contract No.</dt><dd>${esc(c.contractNo) || '<span class="muted">—</span>'}</dd>
        <dt>Contract title</dt><dd>${esc(c.contractTitle) || '<span class="muted">—</span>'}</dd>
        <dt>Price list</dt><dd>${ratesOf(c.id).length} work descriptions</dd></dl></div>`;
  }

  function viewEditor(id) {
    const j = id ? jct(id) : null;
    if (id && !j) return '<div class="empty-state"><b>This JCT is not available</b><a class="btn" href="#jcts">Back to JCTs</a></div>';
    if (id && !can.edit(ctx(), j)) return `<div class="empty-state"><b>You can view this JCT but not change it</b><a class="btn" href="#j/${esc(id)}">Open it</a></div>`;
    if (!id && !can.createAny(ctx())) return '<div class="empty-state"><b>You cannot create JCTs</b><span>Ask a super admin for Contributor access to your department.</span></div>';
    if (!id && !usableContracts().length) return `<div class="empty-state"><b>No Project / Contract / Service No. to choose from</b><span>${S.me.isSuper ? 'Add one in the JCT Details List first.' : 'A super admin adds them in the JCT Details List.'}</span>${S.me.isSuper ? '<a class="btn" href="#details">Open JCT Details List</a>' : ''}</div>`;
    if (!S.form || S.form.id !== (id || null)) startForm(id);
    const F = S.form;
    const d = F.data;
    const c = contract(d.contractId) || (j ? null : null);
    const miss = (k) => (F.missing.includes(k) ? ' miss' : '');
    const field = (k, label, inner, cls) => `<label class="fld${cls ? ' ' + cls : ''}${miss(k)}"><span>${label}</span>${inner}</label>`;
    const input = (k, attrs) => `<input type="text" data-k="${k}" value="${esc(d[k])}" ${attrs || ''}>`;
    const req = ' <i class="req">*</i>';
    const pickIn = (k, listId, ph) => input(k, `list="${listId}" autocomplete="off" placeholder="${esc(ph || 'Choose from the list or type')}"`);
    const yy = (d.date || today()).slice(2, 4);
    const noText = j ? j.jctNo : (c ? c.no + '-JCT-' + yy + '-XXX' : '—');
    const cdata = j ? (j.data.ctr || {}) : null;
    return `
      ${dl('dl-clients', S.clients.map((x) => x.name).sort((a, b) => a.localeCompare(b)))}
      ${Object.keys(Core.LIST_KINDS).map((k) => dl('dl-' + k, listOf(k).map((o) => o.value))).join('')}
      <div class="crumbs"><a href="#jcts">JCTs</a> / ${j ? `<a href="#j/${esc(j.id)}" class="mono">${esc(j.jctNo)}</a> / Edit` : 'New JCT'}</div>
      <div class="head"><div><h1>${j ? 'Edit <span class="mono">' + esc(j.jctNo) + '</span>' : 'New Job Completion Ticket'}</h1>
        <div class="sub">${j ? 'When you save, you choose whether the number gets the next revision (-R' + ((Number(j.rev) || 0) + 1) + ').' : 'The running number is assigned when you save.'}${F.copiedFrom ? ' Copied from ' + esc(F.copiedFrom) + '.' : ''} Fields marked <i class="req">*</i> are required.</div></div></div>
      <form id="jctForm" class="qform" novalidate autocomplete="off">
        <section class="card-b"><h3>Project / Contract / Service</h3><div class="grid2">
          ${j ? field('', 'Project / Contract / Service No.', `<input type="text" value="${esc(j.contractRef)}" disabled>`)
            : field('contractId', 'Project / Contract / Service No.' + req, `<select data-k="contractId"><option value="">— choose —</option>${usableContracts().map((x) => `<option value="${esc(x.id)}"${d.contractId === x.id ? ' selected' : ''}>${esc(x.no)} — ${esc(x.clientShort)} — ${esc((x.contractTitle || '').slice(0, 70))}</option>`).join('')}</select>`)}
          ${field('', 'JCT No.', `<input type="text" id="jctNoBox" class="mono" value="${esc(noText)}" disabled>`)}
          <div class="wide" id="ctrBox">${j && cdata ? contractCard(Object.assign({ id: j.contractId }, cdata)) : contractCard(c)}</div>
          ${field('date', 'JCT date' + req + ' <small>(sets the year YY in the number)</small>', `<input type="date" data-k="date" value="${esc(d.date)}">`)}
          ${field('poNo', 'Client PO / RO / SO No.' + req, input('poNo', 'placeholder="Filled in for each JCT"'))}
        </div></section>

        <section class="card-b"><h3>Submit to</h3><div class="grid2">
          ${field('company', 'Company' + req, pickIn('company', 'dl-clients', 'Choose a saved company or type a new one'), 'wide')}
          ${field('address', 'Address' + req, `<textarea data-k="address" rows="4" placeholder="Filled in when you choose a saved company">${esc(d.address)}</textarea>`, 'wide')}
          <div id="clientNote" class="wide"></div>
          ${field('attention', 'Attention' + req, pickIn('attention', 'dl-attention'), 'wide')}
          ${field('tel', 'Tel', input('tel', 'placeholder="Saved with the company the first time"'))}
          ${field('fax', 'Fax', input('fax', 'placeholder="Saved with the company the first time"'))}
        </div></section>

        <section class="card-b"><div class="sec-h"><h3>A. Notice of completion — line items</h3><span class="muted small">Every line needs a work description, price, quantity, unit and completion date. Price × Quantity = Value.</span></div>
          <div class="jl-opts">
            <div class="fld${miss('currency')}"><span>Contract currency${req}</span><div class="cur-pick" role="radiogroup" aria-label="Currency">${Object.keys(Core.CURRENCIES).map((x) => `<label><input type="radio" name="currency" data-k="currency" value="${x}"${d.currency === x ? ' checked' : ''}> ${esc(Core.CURRENCIES[x].label)}</label>`).join('')}</div></div>
            <label class="fld"><span>Value excluding</span><select data-k="tax">${Core.TAXES.map((t) => `<option${d.tax === t ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
            <label class="fld"><span>Default work start</span><input type="date" data-k="defStart" value="${esc(d.defStart)}"></label>
            <label class="fld"><span>Default completion</span><input type="date" data-k="defEnd" value="${esc(d.defEnd)}"></label>
            <button type="button" class="btn" data-act="dates-all" title="Put the default dates on every line">Apply dates to all lines</button>
          </div>
          <div id="itemsBox" class="${miss('items').trim()}">${itemsHtml()}</div>
          <div class="li-add"><button type="button" class="btn primary" data-act="rates-open">+ Add from price list…</button><button type="button" class="btn" data-act="li-add">+ Line (type it in)</button>
            <span class="sp"></span><span class="gt">TOTAL (<span class="cur-tag">${esc(curShort(d))}</span>) = <b id="grandTotal" class="mono">${money(Core.grandTotal(totalsData()))}</b></span></div>
          <p class="muted small">A work description typed by hand is added to this contract’s price list when you save, for next time.</p>
        </section>

        <section class="card-b"><h3>Contractor sign-off</h3><div class="grid2">
          <div class="fld${miss('stamp')}"><span>Contractor's stamp${req}</span>
            <div class="stamp-pick"><select data-k="stamp"><option value="">— choose —</option>${imagesOf('stamp').map((x) => `<option value="${esc(x.id)}"${d.stamp === x.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
              <span id="stampBox">${d.stamp ? pic(d.stamp, 'stamp-th') : ''}</span></div>
            ${imagesOf('stamp').length ? '' : '<small class="muted">No stamp yet. A super admin adds stamps in the JCT Details List.</small>'}</div>
          <div></div>
          ${field('repName', "Contractor's Representative — name" + req, pickIn('repName', 'dl-representative'))}
          ${field('repTitle', 'Job title' + req, pickIn('repTitle', 'dl-repTitle'))}
          <div class="fld wide${miss('repSig')}"><span>Signature${req} <small>(filled in when you choose a saved representative)</small></span><div id="sigBox">${sigHtml()}</div></div>
          <div class="fld wide${miss('contacts')}"><span>Contractor's Contract Person${req} <small>(name, email and phone — add more than one if needed)</small></span>
            <div id="contactsBox">${contactsHtml()}</div>
            <div><button type="button" class="btn sm" data-act="ct-add">+ Contract person</button></div></div>
        </div></section>

        <section class="card-b"><h3>Supporting documents &amp; remark</h3>
          <div class="sup-list">${Core.SUPPORT.map(([k, l]) => `<label class="mini"><input type="checkbox" data-sup="${k}"${d.support[k] ? ' checked' : ''}> ${esc(l)}</label>`).join('')}</div>
          ${field('remark', 'Remark <small>(optional — printed on the JCT below the supporting documents)</small>', `<textarea data-k="remark" rows="3">${esc(d.remark)}</textarea>`, 'wide')}
          <p class="muted small">Section B (Acceptance of Work) is printed the same on every JCT, for the client to fill in.</p>
        </section>

        <div class="savebar"><span class="gt">TOTAL (<span class="cur-tag">${esc(curShort(d))}</span>) = <b id="grandTotal2" class="mono">${money(Core.grandTotal(totalsData()))}</b></span><span class="sp"></span>
          <a class="btn" href="${j ? '#j/' + esc(j.id) : '#jcts'}" data-act="cancel-edit">Cancel</a>
          <button type="submit" class="btn primary" id="saveJct">${j ? 'Save…' : 'Save &amp; get JCT number'}</button></div>
      </form>`;
  }

  function sigHtml() {
    const d = S.form.data;
    return `<div class="sig-pick">${d.repSig ? pic(d.repSig, 'sig-th') : '<span class="sig-th noimg">No signature yet</span>'}
      <div class="sig-acts"><button type="button" class="btn sm" data-act="sig-upload">Upload picture…</button><button type="button" class="btn sm" data-act="sig-draw">Draw signature…</button>
        ${d.repSig ? '<button type="button" class="btn sm ghost" data-act="sig-clear">Remove</button>' : ''}</div></div>`;
  }
  function contactsHtml() {
    const F = S.form;
    return F.data.contacts.map((c, i) => `<div class="ct-row">
        <input type="text" data-c="${i}" data-k="name" value="${esc(c.name)}" list="dl-contactPerson" placeholder="Name" class="${F.bad['c' + i + 'name'] ? 'bad' : ''}" aria-label="Contract person ${i + 1} name">
        <input type="email" data-c="${i}" data-k="email" value="${esc(c.email)}" placeholder="Email" class="${F.bad['c' + i + 'email'] ? 'bad' : ''}" aria-label="Contract person ${i + 1} email">
        <input type="text" data-c="${i}" data-k="phone" value="${esc(c.phone)}" placeholder="Phone" class="${F.bad['c' + i + 'phone'] ? 'bad' : ''}" aria-label="Contract person ${i + 1} phone">
        <button type="button" class="ib x" data-act="ct-del" data-i="${i}" title="Remove" aria-label="Remove contract person">×</button></div>`).join('');
  }

  function itemsHtml() {
    const F = S.form;
    const cur = curShort(F.data);
    const bad = (i, k) => (F.bad['i' + i + k] ? ' bad' : '');
    return F.data.items.map((x, i) => `<div class="li jli">
        <div class="jl-top"><span class="li-no">${i + 1}</span>
          <textarea class="li-desc${bad(i, 'desc')}" rows="2" data-i="${i}" data-k="desc" placeholder="Work description / contract title (milestone, variation order, initial or final acceptance…)">${esc(x.desc)}</textarea>
          <span class="li-acts"><button type="button" class="ib" data-act="li-pick" data-i="${i}" title="Choose from the price list" aria-label="Choose from the price list">≡</button>
            <button type="button" class="ib" data-act="li-up" data-i="${i}" title="Move up" aria-label="Move up">↑</button>
            <button type="button" class="ib" data-act="li-down" data-i="${i}" title="Move down" aria-label="Move down">↓</button>
            <button type="button" class="ib" data-act="li-dup" data-i="${i}" title="Duplicate" aria-label="Duplicate">⧉</button>
            <button type="button" class="ib x" data-act="li-del" data-i="${i}" title="Delete" aria-label="Delete">×</button></span></div>
        <div class="jl-bot">
          <label><span>Price per unit (${esc(cur)})</span><input type="text" inputmode="decimal" class="li-n${bad(i, 'price')}" data-i="${i}" data-k="price" value="${esc(x.price)}"></label>
          <label><span>Quantity</span><input type="text" inputmode="decimal" class="li-n${bad(i, 'qty')}" data-i="${i}" data-k="qty" value="${esc(x.qty)}"></label>
          <label><span>Unit</span><input type="text" class="li-u${bad(i, 'uom')}" list="dl-uom" data-i="${i}" data-k="uom" value="${esc(x.uom)}"></label>
          <label><span>Work start</span><input type="date" class="li-d" data-i="${i}" data-k="start" value="${esc(x.start)}"></label>
          <label><span>Completion</span><input type="date" class="li-d${bad(i, 'end')}" data-i="${i}" data-k="end" value="${esc(x.end)}"></label>
          <label><span>Remarks <small>(UNPRICED)</small></span><input type="text" class="li-r" data-i="${i}" data-k="remarks" value="${esc(x.remarks)}"></label>
          <div class="li-val"><span>Value</span><b class="mono" id="t-${i}">${lineTot(x)}</b></div>
        </div></div>`).join('');
  }
  function lineTot(x) { const q = num(x.qty), p = num(x.price); return q === '' || p === '' ? '—' : money(q * p); }
  function autosize(ta) { ta.style.height = 'auto'; ta.style.height = (ta.scrollHeight + 2) + 'px'; }
  function totalsData() { return { items: S.form.data.items.map((x) => ({ qty: num(x.qty), price: num(x.price) })) }; }
  function rerenderItems(focusSel) {
    const box = $('#itemsBox');
    if (!box) return;
    box.innerHTML = itemsHtml();
    $$('textarea', box).forEach(autosize);
    updateTotals();
    if (focusSel) { const el = $(focusSel); if (el) el.focus(); }
  }
  function rerenderContacts() { const b = $('#contactsBox'); if (b) b.innerHTML = contactsHtml(); }
  function rerenderSig() { const b = $('#sigBox'); if (b) { b.innerHTML = sigHtml(); hydrate(b); } }
  function updateTotals() {
    const t = money(Core.grandTotal(totalsData()));
    ['#grandTotal', '#grandTotal2'].forEach((s) => { const el = $(s); if (el) el.textContent = t; });
  }
  function afterEditorRender() {
    $$('#jctForm textarea').forEach(autosize);
    clientNote();
  }
  const findClient = (name) => S.clients.find((c) => Core.norm(c.name) === Core.norm(name));
  function clientNote() {
    const el = $('#clientNote');
    if (!el) return;
    const d = S.form.data;
    const c = d.company && findClient(d.company);
    if (!d.company) { el.innerHTML = ''; return; }
    if (!c) { el.innerHTML = '<div class="hint">New company — it will be added to the company list with this address, Tel and Fax when you save.</div>'; return; }
    const diff = ['address', 'tel', 'fax'].filter((k) => d[k] && c[k] && d[k].trim() !== String(c[k]).trim());
    el.innerHTML = diff.length
      ? `<label class="hint chk"><input type="checkbox" data-k="_updateClient"${S.form.updateClient ? ' checked' : ''}> Also update the saved company details (${diff.map((k) => ({ address: 'address', tel: 'Tel', fax: 'Fax' }[k])).join(', ')} differ). Otherwise the change is for this JCT only.</label>`
      : (['tel', 'fax'].some((k) => d[k] && !c[k]) ? '<div class="hint">Saved company — the Tel / Fax you enter will be saved with it for next time.</div>'
        : (!c.tel && !c.fax ? '<div class="hint">Saved company with no Tel / Fax yet — enter them once and they are filled in automatically next time.</div>' : '<div class="hint">Saved company — details filled in from the company list. You can change them for this JCT.</div>'));
  }

  function onEditorInput(t) {
    const F = S.form;
    if (!F) return;
    if (t.dataset.sup) { F.data.support[t.dataset.sup] = t.checked; F.dirty = true; return; }
    const k = t.dataset.k;
    if (!k) return;
    F.dirty = true;
    if (k === '_updateClient') { F.updateClient = t.checked; return; }
    if (t.dataset.c !== undefined) {
      const c = F.data.contacts[Number(t.dataset.c)];
      if (!c) return;
      c[k] = t.value;
      t.classList.remove('bad');
      if (k === 'name') {
        const o = listHit('contactPerson', t.value);
        if (o) {
          const row = t.closest('.ct-row');
          if (o.extra) { c.email = o.extra; row.querySelector('[data-k=email]').value = o.extra; }
          if (o.extra2) { c.phone = o.extra2; row.querySelector('[data-k=phone]').value = o.extra2; }
        }
      }
      return;
    }
    if (t.dataset.i !== undefined) {
      const x = F.data.items[Number(t.dataset.i)];
      if (!x) return;
      x[k] = t.value;
      t.classList.remove('bad');
      if (t.tagName === 'TEXTAREA') autosize(t);
      if (k === 'desc') {
        // A description chosen from (or typed exactly as) the price list brings its unit and price.
        const r = ratesOf(F.data.contractId).find((y) => Core.norm(y.desc) === Core.norm(t.value));
        if (r && x.price === '' && x.qty === '') { x.price = blank(r.price) ? '' : String(r.price); x.uom = r.uom || x.uom; rerenderItems(`#itemsBox textarea[data-i="${t.dataset.i}"]`); }
      }
      if (k === 'qty' || k === 'price') {
        const el = $('#t-' + t.dataset.i);
        if (el) el.textContent = lineTot(x);
        updateTotals();
      }
      return;
    }
    F.data[k] = t.value;
    if (t.tagName === 'TEXTAREA') autosize(t);
    if (F.missing.includes(k) && t.value.trim()) { F.missing = F.missing.filter((x) => x !== k); const l = t.closest('.fld'); if (l) l.classList.remove('miss'); }
    if (k === 'contractId') {
      applyContract(t.value);
      const box = $('#ctrBox');
      if (box) { box.innerHTML = contractCard(contract(t.value)); hydrate(box); }
      const c = contract(t.value);
      const nb = $('#jctNoBox');
      if (nb) nb.value = c ? c.no + '-JCT-' + (F.data.date || today()).slice(2, 4) + '-XXX' : '—';
      ['company', 'address', 'tel', 'fax'].forEach((f) => { const el = $(`#jctForm [data-k="${f}"]`); if (el && el.value !== F.data[f]) { el.value = F.data[f]; if (el.tagName === 'TEXTAREA') autosize(el); } });
      const st = $('#jctForm [data-k="stamp"]');
      if (st) { st.value = F.data.stamp; renderStamp(); }
      clientNote();
    }
    if (k === 'date' && !F.id) { const c = contract(F.data.contractId); const nb = $('#jctNoBox'); if (nb && c) nb.value = c.no + '-JCT-' + (t.value || today()).slice(2, 4) + '-XXX'; }
    if (k === 'company') fillFromClient();
    if (k === 'currency') { $$('#jctForm .cur-tag').forEach((el) => { el.textContent = curShort(F.data); }); rerenderItems(); }
    if (k === 'stamp') renderStamp();
    if (k === 'repName') {
      const o = listHit('representative', t.value);
      if (o) {
        if (o.extra) setField('repTitle', o.extra);
        if (o.imageId) { F.data.repSig = o.imageId; F.newSignature = false; F.missing = F.missing.filter((x) => x !== 'repSig'); rerenderSig(); }
      }
    }
    if (['address', 'tel', 'fax'].includes(k)) clientNote();
  }
  function renderStamp() { const b = $('#stampBox'); if (b) { b.innerHTML = S.form.data.stamp ? pic(S.form.data.stamp, 'stamp-th') : ''; hydrate(b); } }
  function setField(k, v) {
    S.form.data[k] = v;
    const el = $(`#jctForm [data-k="${k}"]`);
    if (el) { el.value = v; if (el.tagName === 'TEXTAREA') autosize(el); const l = el.closest('.fld'); if (l && v) l.classList.remove('miss'); }
    S.form.missing = S.form.missing.filter((x) => !(x === k && v));
  }
  /** Choosing a saved company fills in its address, Tel and Fax (they can still be changed). */
  function fillFromClient() {
    const F = S.form;
    const c = findClient(F.data.company);
    if (c && F._lastClient !== c.id) {
      F._lastClient = c.id;
      setField('address', c.address || '');
      setField('tel', c.tel || '');
      setField('fax', c.fax || '');
      F.updateClient = false;
    } else if (!c) F._lastClient = null;
    clientNote();
  }

  function editorAction(act, d) {
    const F = S.form;
    const items = F.data.items;
    const i = Number(d.i);
    F.dirty = true;
    switch (act) {
      case 'li-add': items.push(LINE(F.data)); rerenderItems(`#itemsBox textarea[data-i="${items.length - 1}"]`); break;
      case 'li-up': if (i > 0) { [items[i - 1], items[i]] = [items[i], items[i - 1]]; rerenderItems(); } break;
      case 'li-down': if (i < items.length - 1) { [items[i + 1], items[i]] = [items[i], items[i + 1]]; rerenderItems(); } break;
      case 'li-dup': items.splice(i + 1, 0, JSON.parse(JSON.stringify(items[i]))); rerenderItems(); break;
      case 'li-del': items.splice(i, 1); if (!items.length) items.push(LINE(F.data)); rerenderItems(); break;
      case 'dates-all':
        if (!F.data.defStart && !F.data.defEnd) { toast('Enter a default work start and/or completion date first.', true); return; }
        items.forEach((x) => { if (F.data.defStart) x.start = F.data.defStart; if (F.data.defEnd) x.end = F.data.defEnd; });
        rerenderItems();
        toast('Dates applied to ' + items.length + ' line' + (items.length === 1 ? '' : 's'));
        break;
      case 'ct-add': F.data.contacts.push(CONTACT()); rerenderContacts(); { const el = $(`#contactsBox [data-c="${F.data.contacts.length - 1}"][data-k=name]`); if (el) el.focus(); } break;
      case 'ct-del': F.data.contacts.splice(i, 1); if (!F.data.contacts.length) F.data.contacts.push(CONTACT()); rerenderContacts(); break;
      case 'sig-clear': F.data.repSig = ''; F.newSignature = false; rerenderSig(); break;
    }
  }

  // ---- price list picker: add many lines at once, or fill one line
  function openRates(line) {
    const F = S.form;
    const c = contract(F.data.contractId);
    if (!c) { toast('Choose the Project / Contract / Service No. first.', true); return; }
    S.drawer = { kind: 'rates', line: line === undefined ? null : line, sel: {} };
    drawerEl.innerHTML = `
      <div class="scrim" data-act="close-drawer"></div>
      <div class="pane wide-pane" role="dialog" aria-modal="true" aria-labelledby="paneTitle">
        <div class="pane-h"><div><div class="k">${esc(c.no)} price list</div><h2 id="paneTitle">${line === undefined ? 'Add lines from the price list' : 'Choose the work description for line ' + (line + 1)}</h2></div><button type="button" class="x" data-act="close-drawer" aria-label="Close">×</button></div>
        <div class="pane-b">
          <label class="search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="rateSearch" type="search" placeholder="Search the work descriptions…" autocomplete="off"></label>
          <div id="rateList" class="rate-list"></div>
          ${line === undefined ? `<p class="muted small">New lines get the default work start / completion dates${F.data.defStart || F.data.defEnd ? '' : ' (none set yet)'} and the remark “${DEFAULT_REMARK}”. Fill in the quantity on each line.</p>
          <div class="form-actions"><button type="button" class="btn primary" data-act="rates-add" id="ratesAddBtn" disabled>Add selected lines</button><button type="button" class="btn" data-act="close-drawer">Cancel</button></div>` : ''}
        </div></div>`;
    renderRateList('');
    openDrawer('#rateSearch');
  }
  function renderRateList(q) {
    const F = S.form;
    const dr = S.drawer;
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const all = ratesOf(F.data.contractId);
    const list = all.filter((r) => { const h = (r.desc + ' ' + r.uom).toLowerCase(); return terms.every((t) => h.includes(t)); });
    const cur = curShort(F.data);
    const box = $('#rateList');
    if (!box) return;
    box.innerHTML = list.length ? list.map((r) => dr.line === null
      ? `<label class="rate-row"><input type="checkbox" data-rate="${esc(r.id)}"${dr.sel[r.id] ? ' checked' : ''}><span class="rd">${esc(r.desc)}</span><span class="ru">${esc(r.uom)}</span><span class="rp mono">${blank(r.price) ? '—' : cur + ' ' + money(r.price)}</span></label>`
      : `<button type="button" class="rate-row" data-act="rate-one" data-id="${esc(r.id)}"><span class="rd">${esc(r.desc)}</span><span class="ru">${esc(r.uom)}</span><span class="rp mono">${blank(r.price) ? '—' : cur + ' ' + money(r.price)}</span></button>`).join('')
      : `<div class="muted">${all.length ? 'No work description matches.' : 'This contract has no price list yet. Type the lines in; they are added to the price list when you save.'}</div>`;
    const n = Object.keys(dr.sel).filter((k) => dr.sel[k]).length;
    const b = $('#ratesAddBtn');
    if (b) { b.disabled = !n; b.textContent = n ? 'Add ' + n + ' selected line' + (n === 1 ? '' : 's') : 'Add selected lines'; }
  }
  function lineFromRate(r) {
    const F = S.form;
    return Object.assign(LINE(F.data), { desc: r.desc, uom: r.uom || '', price: blank(r.price) ? '' : String(r.price) });
  }
  function addRates() {
    const F = S.form;
    const ids = Object.keys(S.drawer.sel).filter((k) => S.drawer.sel[k]);
    const all = ratesOf(F.data.contractId);
    const add = all.filter((r) => ids.includes(r.id)).map(lineFromRate);
    const items = F.data.items;
    const emptyOnly = items.length === 1 && !items[0].desc && items[0].price === '' && items[0].qty === '';
    if (emptyOnly) items.splice(0, 1);
    items.push(...add);
    F.dirty = true;
    closeDrawer();
    rerenderItems();
    toast(add.length + ' line' + (add.length === 1 ? '' : 's') + ' added — fill in the quantities');
  }
  function pickRate(id) {
    const F = S.form;
    const r = ratesOf(F.data.contractId).find((x) => x.id === id);
    const x = F.data.items[S.drawer.line];
    if (r && x) { x.desc = r.desc; x.uom = r.uom || x.uom; if (!blank(r.price)) x.price = String(r.price); }
    F.dirty = true;
    closeDrawer();
    rerenderItems();
  }

  // ---- signature: upload a picture or draw it
  async function sigUpload() {
    const F = S.form;
    try {
      const im = await pickAndUpload('signature', 'Signature — ' + (F.data.repName || 'representative'), 700);
      if (!im) return;
      F.data.repSig = im.id; F.newSignature = true; F.dirty = true;
      F.missing = F.missing.filter((x) => x !== 'repSig');
      rerenderSig();
      toast('Signature added');
    } catch (e) { handleError(e); }
  }
  function openDraw() {
    S.drawer = { kind: 'draw' };
    drawerEl.innerHTML = `
      <div class="scrim" data-act="close-drawer"></div>
      <div class="pane" role="dialog" aria-modal="true" aria-labelledby="paneTitle">
        <div class="pane-h"><div><div class="k">Signature</div><h2 id="paneTitle">Draw the signature</h2></div><button type="button" class="x" data-act="close-drawer" aria-label="Close">×</button></div>
        <div class="pane-b">
          <p class="muted">Sign with the mouse, a touch screen or a pen inside the box.</p>
          <canvas id="sigPad" class="sig-pad" width="640" height="240"></canvas>
          <div class="form-actions"><button type="button" class="btn primary" data-act="draw-use" id="drawUse">Use this signature</button><button type="button" class="btn" data-act="draw-clear">Clear</button><button type="button" class="btn" data-act="close-drawer">Cancel</button></div>
        </div></div>`;
    openDrawer();
    const cv = $('#sigPad');
    const g = cv.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
    g.strokeStyle = '#13235f'; g.lineWidth = 3; g.lineCap = 'round'; g.lineJoin = 'round';
    let drawing = false, last = null;
    S.drawer.inked = false;
    const at = (e) => { const b = cv.getBoundingClientRect(); return { x: (e.clientX - b.left) * cv.width / b.width, y: (e.clientY - b.top) * cv.height / b.height }; };
    cv.addEventListener('pointerdown', (e) => { drawing = true; last = at(e); cv.setPointerCapture(e.pointerId); e.preventDefault(); });
    cv.addEventListener('pointermove', (e) => { if (!drawing) return; const p = at(e); g.beginPath(); g.moveTo(last.x, last.y); g.lineTo(p.x, p.y); g.stroke(); last = p; S.drawer.inked = true; });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => cv.addEventListener(ev, () => { drawing = false; }));
  }
  /** The drawn signature, cut down to the ink. */
  function trimmedPad() {
    const cv = $('#sigPad');
    const g = cv.getContext('2d');
    const { data, width, height } = g.getImageData(0, 0, cv.width, cv.height);
    let x0 = width, y0 = height, x1 = -1, y1 = -1;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i] < 200 || data[i + 1] < 200 || data[i + 2] < 200) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return null;
    const m = 8;
    x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(width - 1, x1 + m); y1 = Math.min(height - 1, y1 + m);
    const out = document.createElement('canvas');
    out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
    out.getContext('2d').drawImage(cv, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
    return out.toDataURL('image/png');
  }
  async function useDrawing(btn) {
    const src = trimmedPad();
    if (!src) { toast('Draw the signature first.', true); return; }
    const F = S.form;
    await busy(btn, 'Saving…', async () => {
      try {
        const im = await uploadImage('signature', 'Signature — ' + (F.data.repName || 'representative') + ' (drawn)', src, 700);
        F.data.repSig = im.id; F.newSignature = true; F.dirty = true;
        F.missing = F.missing.filter((x) => x !== 'repSig');
        closeDrawer();
        rerenderSig();
        toast('Signature added');
      } catch (e) { handleError(e); }
    });
  }

  // ---- checks before saving (the server checks the same)
  function validate() {
    const F = S.form;
    const d = F.data;
    const missing = Core.REQUIRED.filter(([k]) => !String(d[k] || '').trim()).map(([k]) => k);
    const bad = {};
    const labels = Core.REQUIRED.filter(([k]) => missing.includes(k)).map(([, l]) => l);
    const lines = d.items.filter((x) => x.desc.trim() || x.price !== '' || x.qty !== '');
    if (!lines.length) { missing.push('items'); labels.push('at least one line item'); }
    d.items.forEach((x, i) => {
      if (!(x.desc.trim() || x.price !== '' || x.qty !== '')) return;
      const gaps = [];
      if (!x.desc.trim()) { bad['i' + i + 'desc'] = 1; gaps.push('description'); }
      if (num(x.price) === '') { bad['i' + i + 'price'] = 1; gaps.push('price'); }
      if (num(x.qty) === '') { bad['i' + i + 'qty'] = 1; gaps.push('quantity'); }
      if (!x.uom.trim()) { bad['i' + i + 'uom'] = 1; gaps.push('unit'); }
      if (!x.end) { bad['i' + i + 'end'] = 1; gaps.push('completion date'); }
      if (gaps.length) labels.push('line ' + (i + 1) + ' ' + gaps.join(' / '));
    });
    const contacts = d.contacts.filter((c) => c.name.trim() || c.email.trim() || c.phone.trim());
    if (!contacts.length) { missing.push('contacts'); labels.push("at least one Contractor's Contract Person"); bad.c0name = bad.c0email = bad.c0phone = 1; }
    d.contacts.forEach((c, i) => {
      if (!(c.name.trim() || c.email.trim() || c.phone.trim())) return;
      const gaps = ['name', 'email', 'phone'].filter((k) => !c[k].trim());
      gaps.forEach((k) => { bad['c' + i + k] = 1; });
      if (gaps.length) labels.push('contract person ' + (i + 1) + ' ' + gaps.join(' / '));
    });
    F.missing = missing;
    F.bad = bad;
    $$('#jctForm .fld').forEach((l) => l.classList.remove('miss'));
    missing.forEach((k) => {
      const el = $(`#jctForm [data-k="${k}"]`);
      if (el && el.closest('.fld')) el.closest('.fld').classList.add('miss');
    });
    ['repSig', 'contacts', 'stamp'].forEach((k) => { if (missing.includes(k)) { const el = $('#' + { repSig: 'sigBox', contacts: 'contactsBox', stamp: 'stampBox' }[k]); if (el && el.closest('.fld')) el.closest('.fld').classList.add('miss'); } });
    rerenderItems();
    rerenderContacts();
    if (labels.length) {
      toast('Please fill in: ' + labels.join(', ') + '.', true);
      const first = $('#jctForm .miss input, #jctForm .miss select, #jctForm .miss textarea, #jctForm .bad, #jctForm .miss .btn');
      if (first) { first.focus(); first.scrollIntoView({ block: 'center' }); }
      return false;
    }
    return true;
  }

  function payloadData() {
    const d = JSON.parse(JSON.stringify(S.form.data));
    d.items = d.items.filter((x) => x.desc.trim() || x.price !== '' || x.qty !== '').map((x) => Object.assign(x, { qty: num(x.qty), price: num(x.price) }));
    d.contacts = d.contacts.filter((c) => c.name.trim() || c.email.trim() || c.phone.trim());
    return d;
  }

  async function submitJct() {
    if (!validate()) return;
    const F = S.form;
    if (!F.id) {
      await busy($('#saveJct'), 'Saving…', async () => {
        try {
          const res = await API.call('jct.create', { data: payloadData(), updateClient: F.updateClient, newSignature: F.newSignature, copiedFrom: F.copiedFrom });
          absorb(res);
          S.form = null;
          toast('Saved as ' + res.jct.jctNo);
          location.hash = '#j/' + res.jct.id;
        } catch (e) { handleError(e); }
      });
      return;
    }
    openRevisionDialog();
  }

  function openRevisionDialog() {
    const j = jct(S.form.id);
    const next = Core.jctNo(j.baseNo, (Number(j.rev) || 0) + 1);
    S.drawer = { kind: 'revision' };
    drawerEl.innerHTML = `
      <div class="scrim" data-act="close-drawer"></div>
      <div class="pane narrow" role="dialog" aria-modal="true" aria-labelledby="paneTitle">
        <div class="pane-h"><div><div class="k">Save changes</div><h2 id="paneTitle">Update the running number?</h2></div><button type="button" class="x" data-act="close-drawer" aria-label="Close">×</button></div>
        <div class="pane-b">
          <p>Do you want to save this as a new revision <b class="mono">${esc(next)}</b>?</p>
          <ul class="muted small"><li><b>Yes</b> — the number becomes <span class="mono">${esc(next)}</span>. <span class="mono">${esc(j.jctNo)}</span> stays in the history exactly as it is now, and can still be opened and downloaded.</li>
            <li><b>No</b> — keep <span class="mono">${esc(j.jctNo)}</span> and overwrite it (use this for corrections before it was sent).</li></ul>
          <div class="form-actions col">
            <button type="button" class="btn primary" data-act="save-rev" data-rev="1">Yes — save as ${esc(next)}</button>
            <button type="button" class="btn" data-act="save-rev" data-rev="0">No — keep ${esc(j.jctNo)}</button>
            <button type="button" class="btn ghost" data-act="close-drawer">Cancel — keep editing</button></div>
        </div></div>`;
    openDrawer('[data-rev="1"]');
  }
  async function saveRevision(newRevision, btn) {
    const F = S.form;
    await busy(btn, 'Saving…', async () => {
      try {
        const res = await API.call('jct.update', { id: F.id, data: payloadData(), newRevision, updateClient: F.updateClient, newSignature: F.newSignature, baseUpdatedAt: F.baseUpdatedAt });
        absorb(res);
        closeDrawer();
        S.form = null;
        toast('Saved as ' + res.jct.jctNo);
        location.hash = '#j/' + res.jct.id;
      } catch (e) { closeDrawer(); handleError(e); }
    });
  }

  // ------------------------------------------------------------ companies & drop-down lists

  const TABS = [['clients', 'Companies'], ['attention', 'Attention'], ['representative', 'Representatives'], ['contactPerson', 'Contract persons'], ['repTitle', 'Job titles'], ['uom', 'Units']];
  const EXTRA_LABEL = { representative: ['Job title', '', 'Signature'], contactPerson: ['Email', 'Phone', ''] };
  function viewLists() {
    const r = route();
    if (r.id && TABS.some((t) => t[0] === r.id)) S.listTab = r.id;
    const tab = S.listTab;
    const manage = can.manageLists(ctx());
    const add = can.createAny(ctx());
    const terms = S.listQ.toLowerCase().split(/\s+/).filter(Boolean);
    const match = (parts) => { const h = parts.join(' ').toLowerCase(); return terms.every((t) => h.includes(t)); };
    let body;
    if (tab === 'clients') {
      const list = S.clients.filter((c) => match([c.name, c.address, c.tel, c.fax])).sort((a, b) => a.name.localeCompare(b.name));
      body = `
        <div class="count-line">${list.length} of ${S.clients.length} companies</div>
        <div class="tablewrap"><table class="t"><thead><tr><th>Company</th><th>Address</th><th>Tel</th><th>Fax</th><th></th></tr></thead><tbody>
          ${list.map((c) => `<tr><td><b>${esc(c.name)}</b></td><td class="small pre">${esc(c.address)}</td><td class="nw">${esc(c.tel) || '<span class="muted">—</span>'}</td><td class="nw">${esc(c.fax) || '<span class="muted">—</span>'}</td>
            <td class="nw">${manage ? `<button class="btn sm" data-act="client-edit" data-id="${esc(c.id)}">Edit</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No companies yet. A super admin can import the company list from Excel.</td></tr>'}
        </tbody></table></div>`;
    } else {
      const ex = EXTRA_LABEL[tab] || ['', '', ''];
      const list = listOf(tab).filter((o) => match([o.value, o.extra, o.extra2])).sort((a, b) => a.value.localeCompare(b.value));
      body = `
        <div class="tablewrap"><table class="t"><thead><tr><th>${esc(Core.LIST_KINDS[tab])}</th>${ex[0] ? `<th>${ex[0]}</th>` : ''}${ex[1] ? `<th>${ex[1]}</th>` : ''}${ex[2] ? `<th>${ex[2]}</th>` : ''}<th>Added by</th><th></th></tr></thead><tbody>
          ${list.map((o) => `<tr><td><b>${esc(o.value)}</b></td>${ex[0] ? `<td>${esc(o.extra) || '<span class="muted">—</span>'}</td>` : ''}${ex[1] ? `<td class="nw">${esc(o.extra2) || '<span class="muted">—</span>'}</td>` : ''}${ex[2] ? `<td>${o.imageId ? pic(o.imageId, 'sig-mini') : '<span class="chip c-amber">no signature</span>'}</td>` : ''}
            <td class="small">${esc(userName(o.createdBy))}</td>
            <td class="nw">${manage ? `<button class="btn sm" data-act="list-edit" data-id="${esc(o.id)}">Edit</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Empty.</td></tr>'}
        </tbody></table></div>`;
    }
    return `
      <div class="head"><div><h1>Companies &amp; lists</h1><div class="sub">The drop-down choices on a JCT. Anything typed by hand on a JCT is added here automatically for next time.${manage ? '' : ' Super admins and department managers can change or delete entries.'}</div></div>
        <div class="actions">${S.me.isSuper ? '<button class="btn" data-act="import-open">Import from Excel…</button>' : ''}<button class="btn" data-act="lists-export">Export to Excel</button></div></div>
      <div class="tabs">${TABS.map(([k, l]) => `<a href="#lists/${k}" class="${tab === k ? 'on' : ''}">${esc(l)} <small>${k === 'clients' ? S.clients.length : listOf(k).length}</small></a>`).join('')}</div>
      <div class="filters"><label class="search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="listSearch" type="search" placeholder="Search this list…" value="${esc(S.listQ)}" autocomplete="off"></label>
        <span class="sp"></span>${add ? (tab === 'clients' ? '<button class="btn primary" data-act="client-new">+ Add company</button>' : `<button class="btn primary" data-act="list-new" data-kind="${tab}">+ Add</button>`) : ''}</div>
      ${body}`;
  }

  function openClient(id, armed) {
    const c = id ? S.clients.find((x) => x.id === id) : { name: '', address: '', tel: '', fax: '' };
    if (!c) return;
    S.drawer = { kind: 'client', id: id || null, armed: !!armed };
    drawerEl.innerHTML = `
      <div class="scrim" data-act="close-drawer"></div>
      <div class="pane" role="dialog" aria-modal="true" aria-labelledby="paneTitle">
        <div class="pane-h"><div><div class="k">Company</div><h2 id="paneTitle">${id ? esc(c.name) : 'Add company'}</h2></div><button type="button" class="x" data-act="close-drawer" aria-label="Close">×</button></div>
        <div class="pane-b"><form class="form" id="clientForm" novalidate>
          <label class="fld wide"><span>Company name *</span><input type="text" name="cname" value="${esc(c.name)}" required></label>
          <label class="fld wide"><span>Address</span><textarea name="address" rows="5">${esc(c.address)}</textarea></label>
          <label class="fld"><span>Tel</span><input type="text" name="tel" value="${esc(c.tel)}"></label>
          <label class="fld"><span>Fax</span><input type="text" name="fax" value="${esc(c.fax)}"></label>
          <div class="form-actions"><button type="submit" class="btn primary" id="saveBtn">${id ? 'Save changes' : 'Add company'}</button><button type="button" class="btn" data-act="close-drawer">Cancel</button><span class="sp"></span>
            ${id ? `<button type="button" class="btn danger${armed ? ' armed' : ''}" data-act="client-delete">${armed ? 'Click again to delete' : 'Delete'}</button>` : ''}</div>
        </form></div></div>`;
    openDrawer('input[name=cname]');
  }
  async function saveClient(form) {
    const p = { id: S.drawer.id || undefined, name: form.elements.cname.value, address: form.elements.address.value, tel: form.elements.tel.value, fax: form.elements.fax.value };
    await busy($('#saveBtn'), 'Saving…', async () => {
      try {
        const res = await API.call('client.save', p);
        const i = S.clients.findIndex((x) => x.id === res.client.id);
        if (i >= 0) S.clients[i] = res.client; else S.clients.push(res.client);
        closeDrawer(); toast('Company saved'); render();
      } catch (e) { handleError(e); }
    });
  }

  function openListItem(kind, id, armed) {
    const o = id ? S.lists.find((x) => x.id === id) : { kind, value: '', extra: '', extra2: '', imageId: '' };
    if (!o) return;
    kind = o.kind;
    S.drawer = { kind: 'listItem', listKind: kind, id: id || null, armed: !!armed, imageId: o.imageId || '' };
    const ex = EXTRA_LABEL[kind] || ['', '', ''];
    drawerEl.innerHTML = `
      <div class="scrim" data-act="close-drawer"></div>
      <div class="pane narrow" role="dialog" aria-modal="true" aria-labelledby="paneTitle">
        <div class="pane-h"><div><div class="k">${esc(Core.LIST_KINDS[kind])}</div><h2 id="paneTitle">${id ? esc(o.value) : 'Add entry'}</h2></div><button type="button" class="x" data-act="close-drawer" aria-label="Close">×</button></div>
        <div class="pane-b"><form class="form" id="listForm" novalidate>
          <label class="fld wide"><span>${kind === 'representative' || kind === 'contactPerson' ? 'Name' : esc(Core.LIST_KINDS[kind])} *</span><input type="text" name="lvalue" value="${esc(o.value)}" required></label>
          ${ex[0] ? `<label class="fld wide"><span>${ex[0]}</span><input type="${kind === 'contactPerson' ? 'email' : 'text'}" name="extra" value="${esc(o.extra)}"${kind === 'representative' ? ' list="dl-repTitle"' : ''}></label>` : ''}
          ${ex[1] ? `<label class="fld wide"><span>${ex[1]}</span><input type="text" name="extra2" value="${esc(o.extra2)}"></label>` : ''}
          ${ex[2] ? `<div class="fld wide"><span>${ex[2]}</span><div id="listSig" class="sig-pick">${o.imageId ? pic(o.imageId, 'sig-th') : '<span class="sig-th noimg">No signature yet</span>'}
              <div class="sig-acts"><button type="button" class="btn sm" data-act="list-sig-upload">Upload picture…</button></div></div></div>` : ''}
          ${kind === 'representative' ? dl('dl-repTitle', listOf('repTitle').map((x) => x.value)) : ''}
          <div class="form-actions"><button type="submit" class="btn primary" id="saveBtn">${id ? 'Save' : 'Add'}</button><button type="button" class="btn" data-act="close-drawer">Cancel</button><span class="sp"></span>
            ${id ? `<button type="button" class="btn danger${armed ? ' armed' : ''}" data-act="list-delete">${armed ? 'Click again to delete' : 'Delete'}</button>` : ''}</div>
        </form></div></div>`;
    openDrawer('input[name=lvalue]');
    hydrate(drawerEl);
  }
  async function saveListItem(form) {
    const dr = S.drawer;
    const el = form.elements;
    const p = { id: dr.id || undefined, kind: dr.listKind, value: el.lvalue.value, extra: el.extra ? el.extra.value : '', extra2: el.extra2 ? el.extra2.value : '', imageId: dr.imageId || '' };
    await busy($('#saveBtn'), 'Saving…', async () => {
      try {
        const res = await API.call('list.save', p);
        const i = S.lists.findIndex((x) => x.id === res.item.id);
        if (i >= 0) S.lists[i] = res.item; else S.lists.push(res.item);
        closeDrawer(); toast('Saved'); render();
      } catch (e) { handleError(e); }
    });
  }

  // ---- Excel import / export of the company list and drop-down lists
  const KIND_BY_LABEL = {};
  Object.keys(Core.LIST_KINDS).forEach((k) => { KIND_BY_LABEL[Core.norm(Core.LIST_KINDS[k])] = k; KIND_BY_LABEL[k.toLowerCase()] = k; });
  Object.assign(KIND_BY_LABEL, { representative: 'representative', 'contract person': 'contactPerson', 'contact person': 'contactPerson', 'job title': 'repTitle', unit: 'uom', uom: 'uom' });
  function cellText(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'object') {
      if (v.richText) return v.richText.map((t) => t.text).join('');
      if (v.text !== undefined) return String(v.text);
      if (v.result !== undefined) return String(v.result);
      if (v instanceof Date) return v.toISOString().slice(0, 10);
      return '';
    }
    return String(v);
  }
  const cleanLine = (s) => String(s || '').replace(/\t/g, ' ').replace(/[ \u00A0]+/g, ' ').trim();
  const cleanBlock = (s) => String(s || '').replace(/\r\n?/g, '\n').split('\n').map(cleanLine).filter(Boolean).join('\n');

  async function readImport(file) {
    await Docs.need('excel');
    const wb = new window.ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    const clients = [], lists = [];
    wb.eachSheet((ws) => {
      let hdr = 0, cols = null;
      for (let r = 1; r <= Math.min(8, ws.rowCount); r++) {
        const vals = [];
        ws.getRow(r).eachCell({ includeEmpty: true }, (c, n) => { vals[n] = Core.norm(cellText(c.value)); });
        const find = (...names) => vals.findIndex((v) => v && names.includes(v));
        if (find('company') > 0) { hdr = r; cols = { kind: 'clients', name: find('company'), address: find('client address', 'address'), tel: find('tel', 'tel no', 'telephone'), fax: find('fax', 'fax no') }; break; }
        if (find('list') > 0 && find('value') > 0) { hdr = r; cols = { kind: 'lists', list: find('list'), value: find('value'), extra: find('extra', 'job title', 'email'), extra2: find('extra2', 'phone') }; break; }
      }
      if (!cols) return;
      for (let r = hdr + 1; r <= ws.rowCount; r++) {
        const row = ws.getRow(r);
        const g = (n) => (n > 0 ? cellText(row.getCell(n).value) : '');
        if (cols.kind === 'clients') {
          const name = cleanLine(g(cols.name));
          if (name) clients.push({ name, address: cleanBlock(g(cols.address)), tel: cleanLine(g(cols.tel)), fax: cleanLine(g(cols.fax)) });
        } else {
          const kind = KIND_BY_LABEL[Core.norm(g(cols.list))];
          const value = cleanLine(g(cols.value));
          if (kind && value) lists.push({ kind, value, extra: cleanLine(g(cols.extra)), extra2: cleanLine(g(cols.extra2)) });
        }
      }
    });
    return { clients, lists };
  }
  function openImport() {
    S.drawer = { kind: 'import', data: null };
    drawerEl.innerHTML = `
      <div class="scrim" data-act="close-drawer"></div>
      <div class="pane" role="dialog" aria-modal="true" aria-labelledby="paneTitle">
        <div class="pane-h"><div><div class="k">Companies &amp; lists</div><h2 id="paneTitle">Import from Excel</h2></div><button type="button" class="x" data-act="close-drawer" aria-label="Close">×</button></div>
        <div class="pane-b"><form class="form" id="importForm" novalidate>
          <div class="wide muted"><p>Choose an Excel file (.xlsx) such as <b>OPTION LIST FOR COMPANY AND CLIENT ADDRESS.xlsx</b>:</p>
            <ul><li>A sheet with a header row <b>COMPANY · CLIENT ADDRESS</b> (optional <b>TEL · FAX</b>) adds companies. A company already in the list is matched by name and its details are updated.</li>
              <li>A sheet with <b>LIST · VALUE · EXTRA · EXTRA2</b> adds drop-down entries. LIST is Attention, Representative (EXTRA = job title), Contract person (EXTRA = email, EXTRA2 = phone), Job title or Unit.</li>
              <li>“Export to Excel” gives a file in exactly this layout.</li></ul></div>
          <label class="fld wide"><span>Excel file</span><input type="file" id="importFile" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
          <div class="wide" id="importInfo"></div>
          <div class="form-actions"><button type="submit" class="btn primary" id="saveBtn" disabled>Import</button><button type="button" class="btn" data-act="close-drawer">Cancel</button></div>
        </form></div></div>`;
    openDrawer();
  }
  async function previewImport(file) {
    const info = $('#importInfo');
    info.innerHTML = '<span class="muted">Reading…</span>';
    try {
      const data = await readImport(file);
      S.drawer.data = data;
      const known = data.clients.filter((c) => S.clients.some((x) => Core.norm(x.name) === Core.norm(c.name))).length;
      const names = new Set(data.clients.map((c) => Core.norm(c.name)));
      info.innerHTML = data.clients.length || data.lists.length
        ? `<div class="banner okb"><span>Found <b>${data.clients.length}</b> compan${data.clients.length === 1 ? 'y' : 'ies'} (${names.size} different names; ${known} already in the list) and <b>${data.lists.length}</b> drop-down entr${data.lists.length === 1 ? 'y' : 'ies'}.</span></div>`
        : '<div class="banner warn"><span>No COMPANY or LIST column found in this file.</span></div>';
      $('#saveBtn').disabled = !(data.clients.length || data.lists.length);
    } catch (e) {
      info.innerHTML = `<div class="banner warn"><span>${esc(e.message || 'Could not read this file. Save it as .xlsx and try again.')}</span></div>`;
    }
  }
  async function runImport() {
    const data = S.drawer.data;
    if (!data) return;
    await busy($('#saveBtn'), 'Importing…', async () => {
      try {
        const res = await API.call('lists.import', data);
        absorb(res);
        closeDrawer();
        const n = res.counts;
        toast(`Imported: ${n.added} new compan${n.added === 1 ? 'y' : 'ies'}, ${n.updated} updated, ${n.listAdded} new drop-down entr${n.listAdded === 1 ? 'y' : 'ies'}${n.listUpdated ? `, ${n.listUpdated} updated` : ''}`);
        render();
      } catch (e) { handleError(e); }
    });
  }
  async function exportLists(btn) {
    await busy(btn, 'Preparing…', async () => {
      await Docs.need('excel');
      const wb = new window.ExcelJS.Workbook();
      const ws = wb.addWorksheet('Sheet1');
      ws.columns = [{ header: 'OPTION', width: 9 }, { header: 'COMPANY', width: 48 }, { header: 'CLIENT ADDRESS', width: 52 }, { header: 'TEL', width: 18 }, { header: 'FAX', width: 18 }];
      S.clients.slice().sort((a, b) => a.name.localeCompare(b.name)).forEach((c, i) => {
        const row = ws.addRow([i + 1, c.name, c.address, c.tel, c.fax]);
        row.alignment = { vertical: 'top', wrapText: true };
      });
      ws.getRow(1).font = { bold: true };
      const ls = wb.addWorksheet('LISTS');
      ls.columns = [{ header: 'LIST', width: 26 }, { header: 'VALUE', width: 36 }, { header: 'EXTRA', width: 32 }, { header: 'EXTRA2', width: 20 }];
      S.lists.forEach((o) => ls.addRow([Core.LIST_KINDS[o.kind], o.value, o.extra, o.extra2]));
      ls.getRow(1).font = { bold: true };
      const buf = await wb.xlsx.writeBuffer();
      Docs.saveBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'OPTION LIST FOR COMPANY AND CLIENT ADDRESS.xlsx');
    });
  }

  // ------------------------------------------------------------ super admin: JCT Details List

  function viewDetails() {
    if (!S.me.isSuper) return '<div class="empty-state"><b>Super admin only</b><span>The JCT Details List can only be opened and changed by a super admin.</span></div>';
    const list = S.contracts.slice().sort((a, b) => a.no.localeCompare(b.no));
    const count = (cid) => S.jcts.filter((j) => j.contractId === cid).length;
    const lib = S.images.filter((i) => i.kind !== 'signature');
    return `
      <div class="head"><div><h1>JCT Details List</h1><div class="sub">One entry per Project / Contract / Service No. (a sheet of <b>JCT DETAILS LIST.xlsx</b>): client, contract details, logos, stamp and price list. Only super admins can open or change it.</div></div>
        <div class="actions"><button class="btn" data-act="details-import">Import JCT DETAILS LIST (Excel)…</button><button class="btn" data-act="details-export">Export to Excel</button><a class="btn primary" href="#details/new">+ Add</a></div></div>
      <div class="tablewrap"><table class="t"><thead><tr><th>No.</th><th>Dept</th><th>Client</th><th>Client contract no. / title</th><th>Pictures</th><th class="r">Price list</th><th class="r">JCTs</th><th>In use</th></tr></thead><tbody>
        ${list.map((c) => `<tr data-act="open-contract" data-id="${esc(c.id)}" tabindex="0">
          <td class="nw mono"><b>${esc(c.no)}</b></td><td>${deptChip(c.dept)}</td>
          <td><b>${esc(c.clientShort)}</b><br><span class="small muted">${esc(c.clientName)}</span></td>
          <td class="small">${esc(c.contractNo)}<br><span class="muted">${esc((c.contractTitle || '').slice(0, 120))}</span></td>
          <td class="nw">${pic(c.clientLogo, 'lib-mini')}${pic(c.contractorLogo, 'lib-mini')}${pic(c.stamp, 'lib-mini')}</td>
          <td class="r">${ratesOf(c.id).length}</td><td class="r">${count(c.id)}</td>
          <td>${c.active !== false ? '<span class="chip ok">In use</span>' : '<span class="chip">Not in use</span>'}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">Nothing yet. Import JCT DETAILS LIST.xlsx or add an entry.</td></tr>'}
      </tbody></table></div>
      <h2 class="h2">Logos &amp; stamps</h2>
      <div class="filters"><span class="muted small">Pictures to choose from on each entry. Signatures are kept with the representatives (Companies &amp; lists).</span><span class="sp"></span>
        <button class="btn" data-act="lib-upload" data-kind="logo">+ Upload logo…</button><button class="btn" data-act="lib-upload" data-kind="stamp">+ Upload stamp…</button></div>
      <div class="lib">${lib.map((i) => `<div class="lib-card">${pic(i.id, 'lib-img')}<div><b>${esc(i.name)}</b><small>${esc(Core.IMAGE_KINDS[i.kind])} · ${esc(userName(i.createdBy))}</small></div>
          <div class="lib-acts"><button class="btn sm" data-act="lib-rename" data-id="${esc(i.id)}">Rename</button><button class="btn sm danger" data-act="lib-delete" data-id="${esc(i.id)}">Delete</button></div></div>`).join('') || '<div class="muted">No logos or stamps yet.</div>'}</div>`;
  }

  function viewContract(id) {
    if (!S.me.isSuper) return '<div class="empty-state"><b>Super admin only</b></div>';
    const isNew = id === 'new';
    const c = isNew ? { no: '', dept: 'contract', clientName: '', clientShort: '', contractNo: '', contractTitle: '', submitTo: '', clientLogo: '', contractorLogo: '', stamp: '', active: true } : contract(id);
    if (!c) return '<div class="empty-state"><b>This entry is no longer in the JCT Details List</b><a class="btn" href="#details">Back</a></div>';
    const imgSel = (name, kind, cur) => `<div class="img-sel"><select name="${name}"><option value="">— none —</option>${imagesOf(kind).map((i) => `<option value="${esc(i.id)}"${cur === i.id ? ' selected' : ''}>${esc(i.name)}</option>`).join('')}</select>
      <button type="button" class="btn sm" data-act="ctr-upload" data-kind="${kind}" data-field="${name}">Upload…</button><span class="img-prev" data-prev="${name}">${cur ? pic(cur, 'lib-mini') : ''}</span></div>`;
    const terms = S.rateQ.toLowerCase().split(/\s+/).filter(Boolean);
    const rates = isNew ? [] : ratesOf(c.id).filter((r) => { const h = (r.desc + ' ' + r.uom).toLowerCase(); return terms.every((t) => h.includes(t)); });
    const nSel = rates.filter((r) => S.rateSel[r.id]).length;
    const used = !isNew && S.jcts.some((j) => j.contractId === c.id);
    return `
      ${dl('dl-clients', S.clients.map((x) => x.name).sort((a, b) => a.localeCompare(b)))}${dl('dl-uom', listOf('uom').map((o) => o.value))}
      <div class="crumbs"><a href="#details">JCT Details List</a> / <span class="mono">${esc(isNew ? 'New' : c.no)}</span></div>
      <div class="head"><div><h1>${isNew ? 'Add Project / Contract / Service No.' : '<span class="mono">' + esc(c.no) + '</span> ' + deptChip(c.dept)}</h1>
        ${isNew ? '' : `<div class="sub">Last changed by ${esc(userName(c.updatedBy))} · ${esc(fmtDT(c.updatedAt))}</div>`}</div></div>
      <form id="contractForm" class="card-b" novalidate autocomplete="off"><h3>Details</h3><div class="form">
        <label class="fld"><span>Project / Contract / Service No. * <small>(the sheet title, e.g. SCV-C085)</small></span><input type="text" name="no" value="${esc(c.no)}"${used ? ' disabled title="JCTs were issued under this number"' : ''}></label>
        <label class="fld"><span>Department *</span><select name="dept">${Core.DEPTS.map((d) => `<option value="${d.id}"${c.dept === d.id ? ' selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>
        <label class="fld"><span>Client company name *</span><input type="text" name="clientName" value="${esc(c.clientName)}"></label>
        <label class="fld"><span>Client short name * <small>(e.g. PCFSSB — printed as “PCFSSB RO/PO/SO” and “BY PCFSSB”)</small></span><input type="text" name="clientShort" value="${esc(c.clientShort)}"></label>
        <label class="fld"><span>Client contract no.</span><input type="text" name="contractNo" value="${esc(c.contractNo)}"></label>
        <label class="fld"><span>Default “Submit to” company <small>(from the company list)</small></span><input type="text" name="submitTo" value="${esc(c.submitTo)}" list="dl-clients"></label>
        <label class="fld wide"><span>Client contract title</span><textarea name="contractTitle" rows="3">${esc(c.contractTitle)}</textarea></label>
        <div class="fld"><span>Client company logo</span>${imgSel('clientLogo', 'logo', c.clientLogo)}</div>
        <div class="fld"><span>Contractor company logo</span>${imgSel('contractorLogo', 'logo', c.contractorLogo)}</div>
        <div class="fld"><span>Contractor's stamp <small>(default on new JCTs)</small></span>${imgSel('stamp', 'stamp', c.stamp)}</div>
        <label class="fld chk"><input type="checkbox" name="active"${c.active !== false ? ' checked' : ''}><span>In use (can be chosen on new JCTs)</span></label>
        <div class="form-actions"><button type="submit" class="btn primary" id="saveCtr">${isNew ? 'Add' : 'Save changes'}</button><a class="btn" href="#details">Back</a><span class="sp"></span>
          ${!isNew && !used ? `<button type="button" class="btn danger${S.armCtr === c.id ? ' armed' : ''}" data-act="ctr-delete">${S.armCtr === c.id ? 'Click again to delete' : 'Delete'}</button>` : ''}</div>
      </div></form>
      ${isNew ? '<p class="muted">Save the details first, then add the price list.</p>' : `
      <section class="card-b"><div class="sec-h"><h3>List of work descriptions and prices</h3><span class="muted small">${ratesOf(c.id).length} lines. Descriptions typed by hand on a JCT are added here automatically (marked “from JCT”).</span></div>
        <div class="filters"><label class="search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="rateFilter" type="search" placeholder="Search the price list…" value="${esc(S.rateQ)}" autocomplete="off"></label>
          <span class="sp"></span>${nSel ? `<button class="btn danger" data-act="rates-delete">Delete ${nSel} selected</button>` : ''}<button class="btn primary" data-act="rate-new">+ Add line</button></div>
        <div class="tablewrap"><table class="t"><thead><tr><th><input type="checkbox" data-act="rate-all" aria-label="Select all"${rates.length && nSel === rates.length ? ' checked' : ''}></th><th>Work description / contract title</th><th>Unit (UOM)</th><th class="r">Unit price</th><th>Source</th><th></th></tr></thead><tbody>
          ${rates.map((r) => `<tr><td><input type="checkbox" data-ratesel="${esc(r.id)}"${S.rateSel[r.id] ? ' checked' : ''} aria-label="Select"></td><td class="pre">${esc(r.desc)}</td><td class="nw">${esc(r.uom)}</td><td class="r mono">${blank(r.price) ? '—' : money(r.price)}</td>
            <td class="small nw">${r.source === 'jct' ? `<span class="chip c-blue">from JCT</span> ${esc(userName(r.createdBy))}` : 'List'}</td><td><button class="btn sm" data-act="rate-edit" data-id="${esc(r.id)}">Edit</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">No lines.</td></tr>'}
        </tbody></table></div></section>`}`;
  }

  async function saveContract(form) {
    const r = route();
    const el = form.elements;
    const p = {
      id: r.id === 'new' ? undefined : r.id, no: el.no.value, dept: el.dept.value, clientName: el.clientName.value, clientShort: el.clientShort.value, contractNo: el.contractNo.value,
      contractTitle: el.contractTitle.value, submitTo: el.submitTo.value, clientLogo: el.clientLogo.value, contractorLogo: el.contractorLogo.value, stamp: el.stamp.value, active: el.active.checked,
    };
    if (r.id !== 'new') { const c = contract(r.id); if (c && el.no.disabled) p.no = c.no; }
    await busy($('#saveCtr'), 'Saving…', async () => {
      try {
        const res = await API.call('contract.save', p);
        absorb(res);
        toast(res.contract.no + ' saved');
        if (r.id === 'new') location.hash = '#details/' + res.contract.id; else render();
      } catch (e) { handleError(e); }
    });
  }

  function openRate(id, armed) {
    const cid = route().id;
    const r = id ? S.rates.find((x) => x.id === id) : { desc: '', uom: '', price: '' };
    if (!r) return;
    S.drawer = { kind: 'rate', id: id || null, contractId: cid, armed: !!armed };
    drawerEl.innerHTML = `
      <div class="scrim" data-act="close-drawer"></div>
      <div class="pane narrow" role="dialog" aria-modal="true" aria-labelledby="paneTitle">
        <div class="pane-h"><div><div class="k">${esc((contract(cid) || {}).no || '')} price list</div><h2 id="paneTitle">${id ? 'Edit line' : 'Add line'}</h2></div><button type="button" class="x" data-act="close-drawer" aria-label="Close">×</button></div>
        <div class="pane-b"><form class="form" id="rateForm" novalidate>
          <label class="fld wide"><span>Work description / contract title *</span><textarea name="desc" rows="4">${esc(r.desc)}</textarea></label>
          <label class="fld"><span>Unit (UOM)</span><input type="text" name="uom" value="${esc(r.uom)}" list="dl-uom"></label>
          <label class="fld"><span>Unit price</span><input type="text" name="price" inputmode="decimal" value="${esc(r.price)}"></label>
          ${dl('dl-uom', listOf('uom').map((o) => o.value))}
          <div class="form-actions"><button type="submit" class="btn primary" id="saveBtn">${id ? 'Save' : 'Add'}</button><button type="button" class="btn" data-act="close-drawer">Cancel</button></div>
        </form></div></div>`;
    openDrawer('textarea[name=desc]');
  }
  async function saveRate(form) {
    const dr = S.drawer;
    const p = { id: dr.id || undefined, contractId: dr.contractId, desc: form.elements.desc.value, uom: form.elements.uom.value, price: form.elements.price.value };
    await busy($('#saveBtn'), 'Saving…', async () => {
      try {
        const res = await API.call('rate.save', p);
        const i = S.rates.findIndex((x) => x.id === res.rate.id);
        if (i >= 0) S.rates[i] = res.rate; else S.rates.push(res.rate);
        closeDrawer(); toast('Price list saved'); render();
      } catch (e) { handleError(e); }
    });
  }

  // ---- reading JCT DETAILS LIST.xlsx: one sheet per number, with pictures placed in cells
  async function readDetails(file) {
    await Docs.need('zip');
    const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
    const parse = async (path) => { const f = zip.file(path); return f ? new DOMParser().parseFromString(await f.async('string'), 'application/xml') : null; };
    const tags = (node, name) => (node ? [...node.getElementsByTagNameNS('*', name)] : []);
    const rAttr = (el) => el.getAttribute('r:id') || el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const resolve = (base, target) => {
      if (target.startsWith('/')) return target.slice(1);
      const parts = base.split('/').slice(0, -1);
      target.split('/').forEach((p) => { if (p === '..') parts.pop(); else if (p !== '.') parts.push(p); });
      return parts.join('/');
    };
    const relsOf = async (path) => {
      const dir = path.split('/').slice(0, -1).join('/');
      const doc = await parse(dir + '/_rels/' + path.split('/').pop() + '.rels');
      const out = {};
      tags(doc, 'Relationship').forEach((r) => { out[r.getAttribute('Id')] = resolve(path, r.getAttribute('Target')); });
      return out;
    };
    const ssDoc = await parse('xl/sharedStrings.xml');
    const shared = tags(ssDoc, 'si').map((si) => tags(si, 't').map((t) => t.textContent).join(''));

    // Pictures placed in cells ("Place in Cell"): cell vm -> metadata -> rich value -> picture file.
    const vmToPath = {};
    const meta = await parse('xl/metadata.xml');
    if (meta) {
      const types = tags(meta, 'metadataType').map((t) => t.getAttribute('name'));
      const richType = types.indexOf('XLRICHVALUE') + 1;
      const future = tags(meta, 'futureMetadata').find((f) => f.getAttribute('name') === 'XLRICHVALUE');
      const rvbs = future ? tags(future, 'bk').map((bk) => Number((tags(bk, 'rvb')[0] || { getAttribute: () => -1 }).getAttribute('i'))) : [];
      const vmBlocks = tags(tags(meta, 'valueMetadata')[0], 'bk');
      const rv = tags(await parse('xl/richData/rdrichvalue.xml'), 'rv');
      const structs = tags(await parse('xl/richData/rdrichvaluestructure.xml'), 's').map((s) => tags(s, 'k').map((k) => k.getAttribute('n')));
      const relIds = tags(await parse('xl/richData/richValueRel.xml'), 'rel').map(rAttr);
      const relTargets = await relsOf('xl/richData/richValueRel.xml');
      vmBlocks.forEach((bk, i) => {
        const rc = tags(bk, 'rc')[0];
        if (!rc || Number(rc.getAttribute('t')) !== richType) return;
        const rvIndex = rvbs[Number(rc.getAttribute('v'))];
        const v = rv[rvIndex];
        if (!v) return;
        const keys = structs[Number(v.getAttribute('s'))] || [];
        const ki = keys.indexOf('_rvRel:LocalImageIdentifier');
        const vals = tags(v, 'v').map((x) => x.textContent);
        const relIndex = Number(vals[ki < 0 ? 0 : ki]);
        const path = relTargets[relIds[relIndex]];
        if (path) vmToPath[i + 1] = path;
      });
    }

    const wbDoc = await parse('xl/workbook.xml');
    const wbRels = await relsOf('xl/workbook.xml');
    const images = {}; // key -> { key, kind, name, data }
    const contracts = [];
    const pictureKey = async (path, kind, name) => {
      if (!path) return '';
      const key = kind + ':' + path;
      if (!images[key]) {
        const f = zip.file(path);
        if (!f) return '';
        const ext = /\.png$/i.test(path) ? 'png' : 'jpeg';
        const raw = 'data:image/' + ext + ';base64,' + await f.async('base64');
        images[key] = { key, kind, name, data: await normalizeImage(raw, kind === 'stamp' ? 500 : 900) };
      }
      return key;
    };
    for (const sh of tags(wbDoc, 'sheet')) {
      const title = sh.getAttribute('name');
      const doc = await parse(wbRels[rAttr(sh)]);
      if (!doc) continue;
      const cells = {};
      tags(doc, 'c').forEach((c) => {
        const ref = c.getAttribute('r');
        const t = c.getAttribute('t');
        const v = (tags(c, 'v')[0] || {}).textContent;
        let text = '';
        if (t === 's') text = shared[Number(v)] || '';
        else if (t === 'inlineStr') text = tags(c, 't').map((x) => x.textContent).join('');
        else if (t !== 'e' && v !== undefined) text = v;
        cells[ref] = { text: String(text || ''), vm: Number(c.getAttribute('vm')) || 0 };
      });
      const at = (col, row) => cells[col + row] || { text: '', vm: 0 };
      const rows = Object.keys(cells).map((k) => Number(k.replace(/^[A-Z]+/, ''))).filter((n) => n > 0);
      const maxRow = rows.length ? Math.max(...rows) : 0;
      const label = (s) => Core.norm(s).replace(/:$/, '').replace(/\s*\/\s*/g, '/');
      const byLabel = (want) => { for (let r = 1; r <= maxRow; r++) if (label(at('A', r).text) === want) return r; return 0; };
      // Header row: CLIENT COMPANY LOGO · CLIENT COMPANY NAME · CONTRACTOR COMPANY LOGO · CLIENT COMPANY SHORT NAME, values below it.
      const head = {};
      for (let r = 1; r <= Math.min(maxRow, 12) && !head.row; r++) {
        ['A', 'B', 'C', 'D', 'E', 'F'].forEach((col) => { const h = Core.norm(at(col, r).text); if (h.startsWith('client company') || h.startsWith('contractor company')) { head[h] = col; head.row = r; } });
      }
      const below = (h) => (head[h] ? at(head[h], head.row + 1) : { text: '', vm: 0 });
      const noRow = byLabel('project/contract/service no.');
      const no = cleanLine(noRow ? at('B', noRow).text : '') || title;
      const stampRow = byLabel("contractor's stamp");
      const clientName = cleanLine(below('client company name').text);
      const rec = {
        no: no.toUpperCase(), sheet: title, clientName, clientShort: cleanLine(below('client company short name').text),
        contractNo: cleanLine(at('B', byLabel('client contract no.')).text), contractTitle: cleanBlock(at('B', byLabel('client contract title')).text).replace(/\n/g, ' '),
        clientLogo: await pictureKey(vmToPath[below('client company logo').vm], 'logo', (cleanLine(below('client company short name').text) || clientName) + ' logo'),
        contractorLogo: await pictureKey(vmToPath[below('contractor company logo').vm], 'logo', 'Contractor logo'),
        stamp: await pictureKey(vmToPath[stampRow ? at('B', stampRow).vm : 0], 'stamp', "Contractor's stamp"),
        submitTo: (S.clients.find((k) => Core.norm(k.name) === Core.norm(clientName)) || {}).name || '',
        rates: [],
      };
      let rr = 0;
      for (let r = 1; r <= maxRow; r++) if (Core.norm(at('A', r).text).startsWith('work description') && Core.norm(at('B', r).text).startsWith('unit')) { rr = r; break; }
      if (rr) {
        for (let r = rr + 1; r <= maxRow; r++) {
          const desc = cleanBlock(at('A', r).text);
          if (!desc) continue;
          rec.rates.push({ desc, uom: cleanLine(at('B', r).text).toUpperCase(), price: num(at('C', r).text) });
        }
      }
      contracts.push(rec);
    }
    return { contracts, images: Object.values(images) };
  }

  function openDetailsImport() {
    S.drawer = { kind: 'dimport', data: null };
    drawerEl.innerHTML = `
      <div class="scrim" data-act="close-drawer"></div>
      <div class="pane wide-pane" role="dialog" aria-modal="true" aria-labelledby="paneTitle">
        <div class="pane-h"><div><div class="k">JCT Details List</div><h2 id="paneTitle">Import JCT DETAILS LIST.xlsx</h2></div><button type="button" class="x" data-act="close-drawer" aria-label="Close">×</button></div>
        <div class="pane-b"><form class="form" id="dimportForm" novalidate>
          <div class="wide muted"><p>Each sheet is one Project / Contract / Service No. (the sheet title), laid out like <b>JCT DETAILS LIST.xlsx</b>:</p>
            <ul><li>Row “CLIENT COMPANY LOGO · CLIENT COMPANY NAME · CONTRACTOR COMPANY LOGO · CLIENT COMPANY SHORT NAME” with the values (pictures placed in cells) below it.</li>
              <li>Labels in column A: Project/ Contract/ Service No., Client Contract No., Client Contract Title, Contractor's Stamp (picture in column B).</li>
              <li>“Work Description / Contract Title · Unit of Measurement (UOM) · Unit Price” with the price list below.</li></ul>
            <p>An entry already in the list is matched by its number and updated; price-list lines are matched by description (lines added from JCTs are kept).</p></div>
          <label class="fld wide"><span>Excel file</span><input type="file" id="dimportFile" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
          <div class="wide" id="dimportInfo"></div>
          <div class="form-actions"><button type="submit" class="btn primary" id="saveBtn" disabled>Import</button><button type="button" class="btn" data-act="close-drawer">Cancel</button></div>
        </form></div></div>`;
    openDrawer();
  }
  async function previewDetails(file) {
    const info = $('#dimportInfo');
    info.innerHTML = '<span class="muted">Reading the sheets and pictures…</span>';
    try {
      const data = await readDetails(file);
      S.drawer.data = data;
      const img = (k) => { const x = data.images.find((i) => i.key === k); return x ? `<img class="lib-mini" src="${esc(x.data)}" alt="">` : '<span class="chip c-amber">none</span>'; };
      info.innerHTML = data.contracts.length ? `
        <div class="tablewrap"><table class="t"><thead><tr><th>No.</th><th>Client</th><th>Contract no.</th><th>Client logo</th><th>Contractor logo</th><th>Stamp</th><th class="r">Price list</th><th></th></tr></thead><tbody>
          ${data.contracts.map((c) => `<tr><td class="mono nw"><b>${esc(c.no)}</b></td><td><b>${esc(c.clientShort)}</b><br><span class="small muted">${esc(c.clientName)}</span></td><td class="small">${esc(c.contractNo)}</td>
            <td>${img(c.clientLogo)}</td><td>${img(c.contractorLogo)}</td><td>${img(c.stamp)}</td><td class="r">${c.rates.length}</td>
            <td>${S.contracts.some((x) => x.no === c.no) ? '<span class="chip">update</span>' : '<span class="chip ok">new</span>'}</td></tr>`).join('')}</tbody></table></div>
        ${data.contracts.some((c) => c.rates.some((r) => r.price === 1)) ? '<p class="banner warn"><span>Some unit prices in the file are <b>1</b> — check whether those are real prices or placeholders before using them.</span></p>' : ''}`
        : '<div class="banner warn"><span>No sheet in the JCT DETAILS LIST layout was found.</span></div>';
      $('#saveBtn').disabled = !data.contracts.length;
    } catch (e) {
      info.innerHTML = `<div class="banner warn"><span>${esc(e.message || 'Could not read this file. Save it as .xlsx and try again.')}</span></div>`;
    }
  }
  async function runDetailsImport() {
    const data = S.drawer.data;
    if (!data) return;
    await busy($('#saveBtn'), 'Importing…', async () => {
      try {
        const res = await API.call('details.import', data);
        absorb(res);
        closeDrawer();
        const n = res.counts;
        toast(`Imported: ${n.added} new, ${n.updated} updated, ${n.ratesAdded} price-list lines added${n.ratesUpdated ? ', ' + n.ratesUpdated + ' updated' : ''}, ${n.images} new picture${n.images === 1 ? '' : 's'}`);
        render();
      } catch (e) { handleError(e); }
    });
  }
  async function exportDetails(btn) {
    await busy(btn, 'Preparing…', async () => {
      await Docs.need('excel');
      const list = S.contracts.slice().sort((a, b) => a.no.localeCompare(b.no));
      await ensureImgs(list.flatMap((c) => [c.clientLogo, c.contractorLogo, c.stamp]));
      const wb = new window.ExcelJS.Workbook();
      for (const c of list) {
        const ws = wb.addWorksheet(c.no.slice(0, 31));
        ws.columns = [{ width: 60 }, { width: 46 }, { width: 30 }, { width: 30 }];
        ws.addRow([]);
        ws.addRow(['CLIENT COMPANY LOGO', 'CLIENT COMPANY NAME', 'CONTRACTOR COMPANY LOGO', 'CLIENT COMPANY SHORT NAME']).font = { bold: true };
        ws.addRow(['', c.clientName, '', c.clientShort]).height = 60;
        ws.addRow([]);
        [['Project/ Contract/ Service No.:', c.no], ['JCT No.:', c.no + '-JCT-YY-XXX'], ['Client PO/RO/SO No.:', '"TO BE FILL IN EACH TIME"'], ['Client Contract No.:', c.contractNo], ['Client Contract Title:', c.contractTitle], ["Contractor's Stamp:", '']].forEach((r) => ws.addRow(r));
        ws.getRow(10).height = 80;
        ws.addRow([]);
        ws.addRow(['List of Table for Work Description and price:']).font = { bold: true };
        ws.addRow(['Work Description / Contract Title', 'Unit of Measurement (UOM)', 'Unit Price']).font = { bold: true };
        ratesOf(c.id).forEach((r) => ws.addRow([r.desc, r.uom, blank(r.price) ? '' : Number(r.price)]));
        const put = async (id, col, row, maxW, maxH) => {
          const src = S.img[id];
          if (!src) return;
          const sz = await Docs.imgSize(src);
          if (!sz) return;
          const k = Math.min(maxW / sz.w, maxH / sz.h);
          ws.addImage(wb.addImage({ base64: src, extension: /jpe?g/i.test(src.slice(0, 20)) ? 'jpeg' : 'png' }), { tl: { col, row }, ext: { width: sz.w * k, height: sz.h * k } });
        };
        await put(c.clientLogo, 0.1, 2.1, 160, 74);
        await put(c.contractorLogo, 2.1, 2.1, 160, 74);
        await put(c.stamp, 1.1, 9.1, 100, 100);
      }
      const buf = await wb.xlsx.writeBuffer();
      Docs.saveBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'JCT DETAILS LIST ' + today() + '.xlsx');
    });
  }

  // ------------------------------------------------------------ super admin: users & access

  function viewTeam() {
    if (!S.me.isSuper) return '<div class="empty-state"><b>Super admin only</b></div>';
    const depts = Core.DEPTS;
    const people = S.users.slice().sort((a, b) => (Core.isSuperId(b.id) - Core.isSuperId(a.id)) || (a.name || a.id).localeCompare(b.name || b.id));
    const lvl = (dept, uid) => { const a = S.access.find((x) => x.dept === dept && x.userId === uid); return a ? a.level : 'none'; };
    return `
      <div class="head"><div><h1>Users &amp; access</h1><div class="sub">Only accounts listed here can sign in. Set each person’s access per department — the same levels as Project Hub. The JCT Details List is for super admins only.</div></div>
        <button class="btn primary" data-act="user-new">+ Add user</button></div>
      <div class="legend-box">${['viewer', 'contributor', 'editor', 'manager'].map((l) => `<span><b>${LEVEL_LABEL[l]}</b> ${LEVEL_HELP[l]}</span>`).join('')}
        <span><b>—</b> no access to the department, but they still see JCTs shared with them</span></div>
      <div class="tablewrap"><table class="t matrix"><thead><tr><th class="sticky">User</th><th>Status</th>${depts.map((d) => `<th>${esc(d.name)}</th>`).join('')}</tr></thead><tbody>
        ${people.map((u) => `<tr>
          <td class="nw sticky"><button class="linkrow" data-act="user-edit" data-id="${esc(u.id)}">${avatar(u.id)} <span><b>${esc(u.name || u.id)}</b><small>${esc(u.id)}</small></span></button></td>
          <td class="nw">${Core.isSuperId(u.id) ? '<span class="chip info">Super admin</span>' : u.active ? '<span class="chip ok">Active</span>' : '<span class="chip">Switched off</span>'}</td>
          ${depts.map((d) => Core.isSuperId(u.id) ? '<td class="nw muted">Full access</td>'
            : `<td><select class="lvl lvl-${lvl(d.id, u.id)}" data-access="${esc(d.id)}|${esc(u.id)}" aria-label="${esc((u.name || u.id) + ' — ' + d.name)}">${Core.LEVELS.map((l) => `<option value="${l}"${lvl(d.id, u.id) === l ? ' selected' : ''}>${l === 'none' ? '—' : LEVEL_LABEL[l]}</option>`).join('')}</select></td>`).join('')}
        </tr>`).join('')}</tbody></table></div>`;
  }

  function openUser(id, armed) {
    const u = id ? user(id) : { id: '', name: '', active: true };
    const isSuperRow = Core.isSuperId(u.id);
    S.drawer = { kind: 'user', id: id || null, armed: !!armed };
    const lvl = (dept) => { const a = S.access.find((x) => x.dept === dept && x.userId === u.id); return a ? a.level : 'none'; };
    drawerEl.innerHTML = `
      <div class="scrim" data-act="close-drawer"></div>
      <div class="pane" role="dialog" aria-modal="true" aria-labelledby="paneTitle">
        <div class="pane-h"><div><div class="k">User</div><h2 id="paneTitle">${id ? esc(u.name || u.id) : 'Add user'}</h2></div><button type="button" class="x" data-act="close-drawer" aria-label="Close">×</button></div>
        <div class="pane-b">
          <form class="form" id="userForm" novalidate>
            <label class="fld wide"><span>Google email *</span><input type="email" name="email" value="${esc(u.id)}" autocomplete="off"${id ? ' disabled' : ' required'}></label>
            <label class="fld wide"><span>Name</span><input type="text" name="uname" value="${esc(u.name)}" placeholder="Filled in from Google at first sign-in if left empty"></label>
            <div class="fld wide"><span>Colour</span><input type="hidden" name="color" value="${esc(u.color || '')}">
              <div class="ucolors"><button type="button" class="ucsw auto${!u.color ? ' on' : ''}" data-act="user-color" data-c="">Auto</button>
                ${USER_COLORS.map((c) => `<button type="button" class="ucsw${u.color === c ? ' on' : ''}" data-act="user-color" data-c="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('')}</div></div>
            <label class="fld chk wide"><input type="checkbox" name="active"${u.active !== false ? ' checked' : ''}${isSuperRow ? ' disabled' : ''}><span>Can sign in</span></label>
            ${!isSuperRow ? `<div class="fld wide"><span>Department access</span><div class="acc-list">${Core.DEPTS.map((d) => `<label class="acc"><span>${esc(d.name)}</span><select name="acc_${d.id}">${Core.LEVELS.map((l) => `<option value="${l}"${lvl(d.id) === l ? ' selected' : ''}>${l === 'none' ? 'No access' : LEVEL_LABEL[l]}</option>`).join('')}</select></label>`).join('')}</div></div>`
              : '<div class="banner wide"><span>Super admins always have full access and cannot be switched off.</span></div>'}
            <div class="form-actions">
              <button type="submit" class="btn primary" id="saveBtn">${id ? 'Save changes' : 'Add user'}</button><button type="button" class="btn" data-act="close-drawer">Cancel</button><span class="sp"></span>
              ${id && !isSuperRow ? `<button type="button" class="btn danger${armed ? ' armed' : ''}" data-act="user-delete">${armed ? 'Click again to delete' : 'Delete user'}</button>` : ''}
            </div>
          </form></div></div>`;
    openDrawer(id ? 'input[name=uname]' : 'input[name=email]');
  }
  async function saveUser(form) {
    const id = S.drawer.id;
    const email = id || form.elements.email.value.trim().toLowerCase();
    const name = form.elements.uname.value.trim();
    const color = form.elements.color.value;
    const active = form.elements.active.checked;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast('Enter a valid Google email.', true); return; }
    await busy($('#saveBtn'), 'Saving…', async () => {
      try {
        const res = id ? await API.call('user.update', { id, patch: { name, color, active: Core.isSuperId(email) ? true : active } })
          : await API.call('user.create', { id: email, name, color, active });
        const i = S.users.findIndex((u) => u.id === res.user.id);
        if (i >= 0) S.users[i] = res.user; else S.users.push(res.user);
        for (const d of Core.DEPTS) {
          const sel = form.elements['acc_' + d.id];
          if (!sel) continue;
          const cur = (S.access.find((a) => a.dept === d.id && a.userId === email) || {}).level || 'none';
          if (sel.value !== cur) await setAccess(d.id, email, sel.value, true);
        }
        closeDrawer(); toast(id ? 'User saved' : 'User added'); render();
      } catch (e) { handleError(e); }
    });
  }
  async function setAccess(dept, userId, level, quiet) {
    const res = await API.call('access.set', { dept, userId, level });
    S.access = S.access.filter((a) => !(a.dept === dept && a.userId === userId));
    if (res.access) S.access.push(res.access);
    if (!quiet) toast(userName(userId) + ': ' + LEVEL_LABEL[level] + ' on ' + deptName(dept));
  }

  // ------------------------------------------------------------ drawer

  function openDrawer(focusSel) {
    drawerEl.hidden = false;
    document.body.style.overflow = 'hidden';
    const first = focusSel ? drawerEl.querySelector(focusSel) : null;
    if (first) first.focus();
  }
  function closeDrawer() {
    S.drawer = null;
    drawerEl.hidden = true;
    drawerEl.innerHTML = '';
    document.body.style.overflow = '';
  }

  // ------------------------------------------------------------ events

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const d = el.dataset;
    if (el.tagName === 'TR' && e.target.closest('a,button,input')) return;
    switch (d.act) {
      case 'open': location.hash = '#j/' + d.id; break;
      case 'open-contract': location.hash = '#details/' + d.id; break;
      case 'close-drawer': closeDrawer(); break;
      case 'refresh': loadData().then(() => toast('Up to date')); break;
      case 'signout': signOut(); break;
      case 'demo-login': try { API.login(d.id); loadData(); } catch (err) { showLogin(err.message); } break;
      case 'reset-demo': API.reset(); showLogin(); toast('Example data restored'); break;
      case 'search-open': openSearch(); break;
      case 'f-clear': Object.assign(S.f, { q: '', dept: 'all', contract: 'all', year: 'all', client: 'all', creator: 'all' }); saveF(); render(); break;
      case 'kpi-month': case 'kpi-year': case 'kpi-mine': case 'kpi-all':
        Object.assign(S.f, { q: '', dept: 'all', contract: 'all', client: 'all', year: d.act === 'kpi-year' || d.act === 'kpi-month' ? today().slice(0, 4) : 'all', creator: d.act === 'kpi-mine' ? S.me.id : 'all', sort: 'new' });
        saveF(); location.hash = '#jcts'; render(); break;
      case 'register-export': exportRegister(el); break;
      case 'preview': S.preview = d.k; $$('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.k === d.k)); loadPaper(route().id, route().sub === 'v' ? route().sub2 : null); break;
      case 'dl': download(d.priced === '1', d.fmt, d.v, el); break;
      case 'copy-link': copyLink(); break;
      case 'j-delete': deleteJct(); break;
      case 'share': openShare(); break;
      case 'duplicate': {
        const j = jct(route().id);
        const src = sourceOf(j, d.v) || j;
        S.copyFrom = { jctNo: src.jctNo, data: src.data };
        S.form = null;
        location.hash = '#new';
        break;
      }
      case 'li-add': case 'li-up': case 'li-down': case 'li-dup': case 'li-del': case 'dates-all': case 'ct-add': case 'ct-del': case 'sig-clear': editorAction(d.act, d); break;
      case 'li-pick': openRates(Number(d.i)); break;
      case 'rates-open': openRates(); break;
      case 'rates-add': addRates(); break;
      case 'rate-one': pickRate(d.id); break;
      case 'sig-upload': sigUpload(); break;
      case 'sig-draw': openDraw(); break;
      case 'draw-clear': { const cv = $('#sigPad'); const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); break; }
      case 'draw-use': useDrawing(el); break;
      case 'save-rev': saveRevision(d.rev === '1', el); break;
      case 'cancel-edit': if (S.form && S.form.dirty && !confirm('Leave without saving your changes?')) e.preventDefault(); else if (S.form) S.form.dirty = false; break;
      case 'client-new': openClient(null); break;
      case 'client-edit': openClient(d.id); break;
      case 'client-delete':
        if (!S.drawer.armed) { openClient(S.drawer.id, true); break; }
        API.call('client.remove', { id: S.drawer.id }).then(() => { const gone = S.drawer.id; S.clients = S.clients.filter((c) => c.id !== gone); closeDrawer(); toast('Company deleted'); render(); }).catch(handleError);
        break;
      case 'list-new': openListItem(d.kind, null); break;
      case 'list-edit': openListItem(null, d.id); break;
      case 'list-delete':
        if (!S.drawer.armed) { openListItem(null, S.drawer.id, true); break; }
        API.call('list.remove', { id: S.drawer.id }).then(() => { const gone = S.drawer.id; S.lists = S.lists.filter((o) => o.id !== gone); closeDrawer(); toast('Entry deleted'); render(); }).catch(handleError);
        break;
      case 'list-sig-upload': {
        const nm = ($('#listForm input[name=lvalue]') || {}).value || 'representative';
        pickAndUpload('signature', 'Signature — ' + nm, 700).then((im) => {
          if (!im || !S.drawer) return;
          S.drawer.imageId = im.id;
          const box = $('#listSig');
          if (box) box.querySelector('.sig-th').outerHTML = pic(im.id, 'sig-th');
          toast('Signature added — press Save to keep it');
        }).catch(handleError);
        break;
      }
      case 'import-open': openImport(); break;
      case 'lists-export': exportLists(el); break;
      case 'details-import': openDetailsImport(); break;
      case 'details-export': exportDetails(el); break;
      case 'lib-upload': pickAndUpload(d.kind, '', d.kind === 'stamp' ? 500 : 900).then((im) => { if (im) { toast(Core.IMAGE_KINDS[d.kind] + ' added'); render(); } }).catch(handleError); break;
      case 'lib-rename': {
        const nm = window.prompt('New name for this picture:', imgName(d.id));
        if (!nm) break;
        API.call('image.rename', { id: d.id, name: nm }).then((res) => { const i = S.images.findIndex((x) => x.id === d.id); if (i >= 0) S.images[i] = res.image; render(); }).catch(handleError);
        break;
      }
      case 'lib-delete':
        if (!confirm('Delete “' + imgName(d.id) + '”? This cannot be undone.')) break;
        API.call('image.remove', { id: d.id }).then(() => { S.images = S.images.filter((x) => x.id !== d.id); toast('Picture deleted'); render(); }).catch(handleError);
        break;
      case 'ctr-upload': {
        pickAndUpload(d.kind, '', d.kind === 'stamp' ? 500 : 900).then((im) => {
          if (!im) return;
          const form = $('#contractForm');
          const sel = form.elements[d.field];
          sel.insertAdjacentHTML('beforeend', `<option value="${esc(im.id)}">${esc(im.name)}</option>`);
          sel.value = im.id;
          const prev = form.querySelector(`[data-prev="${d.field}"]`);
          if (prev) prev.innerHTML = pic(im.id, 'lib-mini');
          toast('Picture added — press Save changes to use it');
        }).catch(handleError);
        break;
      }
      case 'ctr-delete': {
        const id = route().id;
        if (S.armCtr !== id) { S.armCtr = id; render(); setTimeout(() => { if (S.armCtr === id) { S.armCtr = null; render(); } }, 5000); break; }
        S.armCtr = null;
        API.call('contract.remove', { id }).then((res) => { absorb(res); toast('Deleted'); location.hash = '#details'; }).catch(handleError);
        break;
      }
      case 'rate-new': openRate(null); break;
      case 'rate-edit': openRate(d.id); break;
      case 'rate-all': {
        const on = el.checked;
        $$('[data-ratesel]').forEach((b) => { S.rateSel[b.dataset.ratesel] = on; });
        render();
        break;
      }
      case 'rates-delete': {
        const ids = Object.keys(S.rateSel).filter((k) => S.rateSel[k] && S.rates.some((r) => r.id === k && r.contractId === route().id));
        if (!ids.length || !confirm('Delete ' + ids.length + ' price-list line' + (ids.length === 1 ? '' : 's') + '? Saved JCTs are not changed.')) break;
        API.call('rate.remove', { ids }).then(() => { S.rates = S.rates.filter((r) => !ids.includes(r.id)); S.rateSel = {}; toast('Deleted'); render(); }).catch(handleError);
        break;
      }
      case 'user-new': openUser(null); break;
      case 'user-edit': openUser(d.id); break;
      case 'user-color': {
        const form = $('#userForm');
        form.elements.color.value = d.c || '';
        $$('.ucsw', form).forEach((b) => b.classList.toggle('on', (b.dataset.c || '') === (d.c || '')));
        break;
      }
      case 'user-delete':
        if (!S.drawer.armed) { openUser(S.drawer.id, true); break; }
        API.call('user.remove', { id: S.drawer.id }).then(() => {
          const gone = S.drawer.id;
          S.users = S.users.filter((u) => u.id !== gone);
          S.access = S.access.filter((a) => a.userId !== gone);
          closeDrawer(); toast('User deleted'); render();
        }).catch(handleError);
        break;
    }
  });

  function openSearch() {
    if (route().view !== 'jcts') location.hash = '#jcts';
    setTimeout(() => { const i = $('#qSearch'); if (i) { i.focus(); i.select(); } }, 30);
  }

  let searchTimer;
  function searchBox(id, apply) {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { apply(); render(); const i = $('#' + id); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 180);
  }
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.closest('#jctForm')) { onEditorInput(t); return; }
    if (t.id === 'qSearch') { const v = t.value; searchBox('qSearch', () => { S.f.q = v; }); return; }
    if (t.id === 'listSearch') { const v = t.value; searchBox('listSearch', () => { S.listQ = v; }); return; }
    if (t.id === 'rateFilter') { const v = t.value; searchBox('rateFilter', () => { S.rateQ = v; }); return; }
    if (t.id === 'rateSearch') { renderRateList(t.value); }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.closest('#jctForm')) { onEditorInput(t); return; }
    if (t.dataset.f && t.dataset.f !== 'q') { S.f[t.dataset.f] = t.value; saveF(); render(); return; }
    if (t.id === 'importFile' && t.files[0]) { previewImport(t.files[0]); return; }
    if (t.id === 'dimportFile' && t.files[0]) { previewDetails(t.files[0]); return; }
    if (t.dataset.rate && S.drawer && S.drawer.kind === 'rates') { S.drawer.sel[t.dataset.rate] = t.checked; renderRateList(($('#rateSearch') || {}).value || ''); return; }
    if (t.dataset.ratesel) { S.rateSel[t.dataset.ratesel] = t.checked; render(); return; }
    if (t.closest('#contractForm') && /^(clientLogo|contractorLogo|stamp)$/.test(t.name)) {
      const prev = $(`#contractForm [data-prev="${t.name}"]`);
      if (prev) { prev.innerHTML = t.value ? pic(t.value, 'lib-mini') : ''; hydrate(prev); }
      return;
    }
    if (t.dataset.access) {
      const [dept, userId] = t.dataset.access.split('|');
      t.className = 'lvl lvl-' + t.value;
      setAccess(dept, userId, t.value).catch((err) => { handleError(err); render(); });
    }
  });
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if (S.loaded && ((String(e.key).toLowerCase() === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing))) { e.preventDefault(); openSearch(); return; }
    if (e.key === 'Escape' && S.drawer) { closeDrawer(); return; }
    if (e.key === 'Enter' && e.target.matches('tr[data-act]')) e.target.click();
    // Enter in a one-line field of a form must not submit it.
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.closest('#jctForm, #contractForm')) e.preventDefault();
  });
  document.addEventListener('submit', (e) => {
    const id = e.target.getAttribute('id');
    if (!['jctForm', 'userForm', 'clientForm', 'listForm', 'shareForm', 'importForm', 'contractForm', 'rateForm', 'dimportForm'].includes(id)) return;
    e.preventDefault();
    if (id === 'jctForm') submitJct();
    if (id === 'userForm') saveUser(e.target);
    if (id === 'clientForm') saveClient(e.target);
    if (id === 'listForm') saveListItem(e.target);
    if (id === 'shareForm') saveShare(e.target);
    if (id === 'importForm') runImport();
    if (id === 'contractForm') saveContract(e.target);
    if (id === 'rateForm') saveRate(e.target);
    if (id === 'dimportForm') runDetailsImport();
  });

  // Unsaved JCT: ask before leaving the editor.
  let lastHash = location.hash;
  window.addEventListener('hashchange', () => {
    const leavingEditor = S.form && S.form.dirty && !/^#(new|edit\/)/.test(location.hash);
    if (leavingEditor && !confirm('Leave without saving your changes?')) { history.replaceState(null, '', lastHash); return; }
    if (leavingEditor) S.form = null;
    lastHash = location.hash;
    S.rateSel = {};
    closeDrawer();
    render();
  });
  window.addEventListener('beforeunload', (e) => { if (S.form && S.form.dirty) { e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncTick(); });
  setInterval(syncTick, 5000);

  boot();
})();
