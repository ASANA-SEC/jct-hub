// Data layer. Both backends answer the same actions through call(action, payload):
//   Remote — Google Apps Script web app (Google Sheets), used when API_URL is set
//   Demo   — this browser's localStorage with example data; runs the same rules (core.js)
(function () {
  'use strict';
  const CFG = window.APP_CONFIG || {};
  const DEMO_KEY = 'jcthub_demo_v1';
  const DEMO_USER = 'jcthub_demo_user';
  const DEMO_REV = 'jcthub_demo_rev';
  const clone = (o) => JSON.parse(JSON.stringify(o));
  function demoRev() { try { return localStorage.getItem(DEMO_REV) || '0'; } catch (e) { return '0'; } }
  function ssGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { /* blocked */ } }

  // ------------------------------------------------------------ Remote

  const Remote = {
    mode: 'remote',
    token: null,
    async call(action, payload) {
      let res;
      try {
        res = await fetch(CFG.API_URL, {
          method: 'POST',
          // text/plain keeps this a "simple" request, so Apps Script needs no CORS preflight
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action, token: this.token, payload: payload || {} }),
        });
      } catch (e) {
        throw Object.assign(new Error('Cannot reach the server. Check your internet connection.'), { code: 'NETWORK' });
      }
      let out;
      try { out = await res.json(); } catch (e) {
        throw Object.assign(new Error('The server sent an unexpected reply. Check API_URL in config.js.'), { code: 'BAD_REPLY' });
      }
      if (!out.ok) throw Object.assign(new Error(out.error || 'Request failed'), { code: out.code });
      return out.data;
    },
    /** Trade the 1-hour Google sign-in for the app's own 24-hour session. */
    async startSession(googleToken) {
      this.token = googleToken;
      return this.call('auth.session');
    },
  };

  // ------------------------------------------------------------ Demo

  function day(offset) {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  const stamp = (offsetDays) => new Date(Date.now() + offsetDays * 864e5).toISOString();

  // Example pictures drawn on the spot, so no real logo, stamp or signature is kept in this public code.
  function picture(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    draw(g);
    return c.toDataURL('image/png');
  }
  const exampleLogo = (text, color) => picture(320, 120, (g) => {
    g.fillStyle = color; g.beginPath(); g.arc(60, 60, 42, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.font = 'bold 34px Arial'; g.textAlign = 'center'; g.fillText(text[0], 60, 72);
    g.fillStyle = color; g.textAlign = 'left'; g.font = 'bold 30px Arial'; g.fillText(text, 115, 58);
    g.font = '15px Arial'; g.fillStyle = '#555'; g.fillText('EXAMPLE LOGO', 117, 82);
  });
  const exampleStamp = () => picture(240, 240, (g) => {
    g.strokeStyle = '#2346a8'; g.fillStyle = '#2346a8'; g.lineWidth = 5;
    g.beginPath(); g.arc(120, 120, 105, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 3; g.beginPath(); g.arc(120, 120, 62, 0, Math.PI * 2); g.stroke();
    g.font = 'bold 22px Arial'; g.textAlign = 'center'; g.fillText('EXAMPLE', 120, 115); g.fillText('STAMP', 120, 142);
  });
  const exampleSignature = (seed) => picture(300, 110, (g) => {
    g.strokeStyle = '#1b2a6b'; g.lineWidth = 3; g.lineCap = 'round'; g.beginPath();
    g.moveTo(20, 70);
    for (let i = 0; i < 9; i++) g.quadraticCurveTo(40 + i * 28, (i + seed) % 2 ? 10 : 100, 60 + i * 28, 60 + ((i * 7 + seed) % 20));
    g.stroke();
  });

  const DEMO_ACCOUNTS = {
    'sam.secov@gmail.com': 'Super admin — everything, including the JCT Details List, users and access',
    'walter@example.com': 'Contract: Manager · Project: Editor',
    'adrian@example.com': 'Contract: Contributor · Service: Contributor',
    'eston@example.com': 'Project: Contributor',
    'viewer@example.com': 'Contract: Viewer only',
  };

  function seed() {
    const SAM = 'sam.secov@gmail.com', W = 'walter@example.com', A = 'adrian@example.com', E = 'eston@example.com';
    const at = stamp(-60);
    const users = [
      [SAM, 'Sam'], ['szesian.mitosc@gmail.com', 'Sze Sian'], ['eileen.secov@gmail.com', 'Eileen'], [W, 'Walter'],
      [A, 'Adrian (example)'], [E, 'Eston (example)'], ['viewer@example.com', 'Viewer (example)'],
    ].map(([id, name]) => ({ id, name, active: true, createdBy: SAM, createdAt: at, updatedAt: at }));
    const access = [
      [W, 'contract', 'manager'], [W, 'project', 'editor'], [A, 'contract', 'contributor'], [A, 'service', 'contributor'],
      [E, 'project', 'contributor'], ['viewer@example.com', 'contract', 'viewer'],
    ].map(([userId, dept, level], i) => ({ id: 'a' + i, dept, userId, level, createdBy: SAM, createdAt: at, updatedAt: at }));

    const img = (id, kind, name, data) => ({ id, kind, name, data, createdBy: SAM, createdAt: at });
    const images = [
      img('i1', 'logo', 'Example Petrochemical logo', exampleLogo('EPSB', '#0a8a7a')),
      img('i2', 'logo', 'Example Refining logo', exampleLogo('ERSB', '#1f4f9c')),
      img('i3', 'logo', 'Contractor logo (example)', exampleLogo('CONTRACTOR', '#c0392b')),
      img('i4', 'stamp', 'Company stamp (example)', exampleStamp()),
      img('i5', 'signature', 'Signature — Adrian (example)', exampleSignature(1)),
      img('i6', 'signature', 'Signature — Eston (example)', exampleSignature(2)),
    ];

    let n = 0;
    const lists = [];
    const L = (kind, value, extra, extra2, imageId) => lists.push({ id: 'l' + (n++), kind, value, extra: extra || '', extra2: extra2 || '', imageId: imageId || '', createdBy: SAM, createdAt: at, updatedAt: at });
    Object.keys(Core.DEFAULT_LISTS).forEach((kind) => Core.DEFAULT_LISTS[kind].forEach((value) => L(kind, value)));
    L('representative', 'Adrian (example)', 'Contract & Service Manager', '', 'i5');
    L('representative', 'Eston (example)', 'Project Engineer', '', 'i6');
    ['Contract & Service Manager', 'Service Lead / Contract PIC', 'Contract & Service Engineer', 'Project Engineer'].forEach((t) => L('repTitle', t));
    L('contactPerson', 'Adrian (example)', 'adrian@example.com', '010-000 0001');
    L('contactPerson', 'Eston (example)', 'eston@example.com', '010-000 0002');
    L('contactPerson', 'Sam Tan (example)', 'sam.tan@example.com', '010-000 0003');

    const clients = [
      ['EXAMPLE PETROCHEMICAL SDN BHD', 'LOT 1, JALAN CONTOH,\nKAWASAN PERINDUSTRIAN CONTOH,\n89850 SIPITANG, SABAH\nMALAYSIA', '+60 87-000 000', ''],
      ['EXAMPLE REFINING SDN BHD', 'BANGUNAN PENTADBIRAN\nPERSIARAN CONTOH, 76300\nSUNGAI UDANG, MELAKA', '', ''],
    ].map(([name, address, tel, fax], i) => ({ id: 'c' + i, name, address, tel, fax, createdBy: SAM, createdAt: at, updatedAt: at }));

    const contracts = [
      { id: 'k1', no: 'SCV-C901', dept: 'contract', clientName: 'EXAMPLE PETROCHEMICAL SDN BHD', clientShort: 'EPSB', contractNo: 'EX/2026/MAINT/0001',
        contractTitle: 'TERM CONTRACT OF MAINTENANCE AND SERVICING OF FIRE & GAS DETECTION SYSTEM (EXAMPLE)', submitTo: 'EXAMPLE PETROCHEMICAL SDN BHD',
        clientLogo: 'i1', contractorLogo: 'i3', stamp: 'i4', active: true },
      { id: 'k2', no: 'SCV-P902', dept: 'project', clientName: 'EXAMPLE REFINING SDN BHD', clientShort: 'ERSB', contractNo: 'RFP-000000000001',
        contractTitle: 'PROVISION FOR SUPPLY, DELIVERY, INSTALLATION, TESTING AND COMMISSIONING OF REMOTE ELEVATED MONITOR (EXAMPLE)', submitTo: 'EXAMPLE REFINING SDN BHD',
        clientLogo: 'i2', contractorLogo: 'i3', stamp: 'i4', active: true },
    ].map((c) => Object.assign(c, { createdBy: SAM, createdAt: at, updatedBy: SAM, updatedAt: at }));
    let rn = 0;
    const rates = [];
    const R = (contractId, desc, uom, price) => rates.push({ id: 'r' + (rn++), contractId, desc, uom, price, source: 'list', createdBy: SAM, createdAt: at, updatedAt: at });
    [['PPM: Flammable Gas Detector', 'LOOP', 250], ['PPM: Toxic Gas Detector', 'LOOP', 250], ['PPM: Manual Call Point', 'LOOP', 60], ['PPM: Siren/Sounder/Horn/Beacon', 'LOOP', 60],
      ['PPM: Heat Detector', 'LOOP', 80], ['PPM: Smoke Detector', 'LOOP', 150], ['PPM: Fire Alarm Panel & related', 'LOOP', 1000], ['REM: Toxic Gas Detector', 'LOOP', 450],
      ['REM: Manual Call Point', 'LOOP', 100], ['REM: Mob-demob for engineer/specialist', 'PERSON', 600]].forEach((r) => R('k1', ...r));
    [['MILESTONE 1: After design submission and approval by COMPANY (40%)', 'LOT', 350000], ['MILESTONE 2: Delivery of equipment to site (30%)', 'LOT', 262500],
      ['MILESTONE 3: Installation, testing and commissioning (30%)', 'LOT', 262500]].forEach((r) => R('k2', ...r));

    const yy = day(0).slice(2, 4);
    const m0 = day(-20).slice(0, 8);
    const base = {
      poNo: '3400000001', company: clients[0].name, address: clients[0].address, attention: 'Procurement', tel: clients[0].tel, fax: '',
      currency: 'MYR', tax: 'SST', stamp: 'i4', repName: 'Adrian (example)', repTitle: 'Contract & Service Manager', repSig: 'i5',
      contacts: [{ name: 'Adrian (example)', email: 'adrian@example.com', phone: '010-000 0001' }, { name: 'Sam Tan (example)', email: 'sam.tan@example.com', phone: '010-000 0003' }],
      support: { breakdown: false, timesheet: true, deliveryOrder: false, monthlyReport: true, variationOrder: false }, remark: '', defStart: m0 + '01', defEnd: m0 + '28',
    };
    const d1 = Object.assign(clone(base), {
      contractId: 'k1', date: day(-3),
      items: [['PPM: Flammable Gas Detector', 250, 4], ['PPM: Toxic Gas Detector', 250, 11], ['PPM: Manual Call Point', 60, 20], ['REM: Toxic Gas Detector', 450, 2]]
        .map(([desc, price, qty]) => ({ desc, price, qty, uom: 'LOOP', start: m0 + '01', end: m0 + '28', remarks: 'JOB COMPLETED' })),
      ctr: { no: 'SCV-C901', clientName: contracts[0].clientName, clientShort: 'EPSB', contractNo: contracts[0].contractNo, contractTitle: contracts[0].contractTitle, clientLogo: 'i1', contractorLogo: 'i3' },
    });
    const d2 = Object.assign(clone(base), {
      contractId: 'k2', date: day(-1), poNo: '3400000002', company: clients[1].name, address: clients[1].address, tel: '', attention: 'Tender Secretary',
      repName: 'Eston (example)', repTitle: 'Project Engineer', repSig: 'i6', contacts: [{ name: 'Eston (example)', email: 'eston@example.com', phone: '010-000 0002' }],
      support: { breakdown: false, timesheet: false, deliveryOrder: false, monthlyReport: false, variationOrder: false },
      items: [{ desc: 'MILESTONE 1: After design submission and approval by COMPANY (40%)', price: 350000, qty: 1, uom: 'LOT', start: '', end: day(-2), remarks: 'JOB COMPLETED' }],
      ctr: { no: 'SCV-P902', clientName: contracts[1].clientName, clientShort: 'ERSB', contractNo: contracts[1].contractNo, contractTitle: contracts[1].contractTitle, clientLogo: 'i2', contractorLogo: 'i3' },
    });
    const J = (id, k, c, d, by, age) => {
      const baseNo = c.no + '-JCT-' + yy + '-' + String(k).padStart(3, '0');
      return { id, dept: c.dept, contractId: c.id, contractRef: c.no, baseNo, rev: 0, jctNo: baseNo, data: d, total: Core.grandTotal(d), editors: [by], shared: [],
        createdBy: by, createdAt: stamp(-age), updatedBy: by, updatedAt: stamp(-age) };
    };
    const jcts = [J('j1', 1, contracts[0], d1, A, 3), J('j2', 1, contracts[1], d2, E, 1)];
    const counters = [{ id: 'SCV-C901|' + yy, last: 1 }, { id: 'SCV-P902|' + yy, last: 1 }];
    const history = jcts.map((x, i) => ({ id: 'h' + i, jctId: x.id, kind: 'log', rev: 0, jctNo: x.jctNo, text: 'created this JCT', data: {}, total: '', by: x.createdBy, at: x.createdAt }));
    return { users, access, images, lists, clients, contracts, rates, jcts, history, counters };
  }

  const TABLES = ['users', 'access', 'images', 'lists', 'clients', 'contracts', 'rates', 'jcts', 'history', 'counters'];
  function demoStore() {
    let db = null;
    function load() {
      if (db) return db;
      try { db = JSON.parse(localStorage.getItem(DEMO_KEY) || 'null'); } catch (e) { db = null; }
      if (!db || !Array.isArray(db.jcts)) db = seed();
      TABLES.forEach((t) => { if (!Array.isArray(db[t])) db[t] = []; });
      persist();
      return db;
    }
    function persist() {
      try { localStorage.setItem(DEMO_KEY, JSON.stringify(db)); } catch (e) { throw Core.fail('DEMO', 'This browser has no room left for demo data. Reset the example data.'); }
    }
    return {
      all: (t) => clone(load()[t]),
      insert: (t, rec) => { load()[t].push(clone(rec)); persist(); },
      save: (t, rec) => {
        const rows = load()[t];
        const i = rows.findIndex((r) => r.id === rec.id);
        if (i < 0) throw Core.fail('NOT_FOUND', 'This record no longer exists.');
        rows[i] = clone(rec);
        persist();
      },
      del: (t, id) => { db[t] = load()[t].filter((r) => r.id !== id); persist(); },
      delWhere: (t, fn) => { db[t] = load()[t].filter((r) => !fn(r)); persist(); },
      now: () => new Date().toISOString(),
      uid: () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      reset: () => { try { localStorage.removeItem(DEMO_KEY); } catch (e) { /* blocked */ } db = null; },
      reload: () => { db = null; },
    };
  }

  const store = demoStore();
  const READ_ONLY = ['bootstrap', 'jct.history', 'images.get'];

  const Demo = {
    mode: 'demo',
    me: null,
    restore() {
      const email = ssGet(DEMO_USER);
      if (!email) return false;
      try { this.me = Core.identify(store, email, ''); } catch (e) { this.me = null; ssSet(DEMO_USER, null); }
      return !!this.me;
    },
    login(email) {
      this.me = Core.identify(store, email, '');
      ssSet(DEMO_USER, email);
    },
    logout() { this.me = null; ssSet(DEMO_USER, null); },
    accounts() {
      return store.all('users').filter((u) => u.active !== false && (DEMO_ACCOUNTS[u.id] || !/secov|mitosc/.test(u.id)))
        .map((u) => ({ id: u.id, name: u.name, note: DEMO_ACCOUNTS[u.id] || 'Added in this demo' }));
    },
    async call(action, payload) {
      if (!this.me) throw Core.fail('AUTH_REQUIRED', 'Please sign in.');
      if (action === 'sync.rev') return { rev: demoRev() };
      const rev = demoRev();
      store.reload();
      this.me = Core.identify(store, this.me.id, '');
      const out = clone(Core.handle(store, this.me, action, payload || {}));
      if (action === 'bootstrap') out.rev = rev;
      else if (READ_ONLY.indexOf(action) < 0) { try { localStorage.setItem(DEMO_REV, Date.now().toString(36)); } catch (e) { /* blocked */ } }
      return out;
    },
    reset() { store.reset(); this.logout(); },
  };

  // On this computer, http://localhost:8772/?demo forces demo mode for testing.
  // &reset starts from fresh example data; &as=<email> signs in as that example account.
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const params = new URLSearchParams(location.search);
  const forceDemo = local && params.has('demo');
  if (forceDemo && params.has('reset')) store.reset();
  if (forceDemo && params.get('as')) { try { Demo.login(params.get('as')); } catch (e) { /* unknown example account */ } }
  window.API = CFG.API_URL && !forceDemo ? Remote : Demo;
})();
