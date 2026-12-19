/**
 * JCT Hub — shared rules.
 *
 * This one file runs in two places:
 *   - the browser (demo mode, and to decide which buttons to show)
 *   - Google Apps Script (paste it as Core.gs next to Code.gs), where it is the real gatekeeper
 *
 * It never touches Sheets or the page directly. It works through a small "store":
 *   all(table) · insert(table, rec) · save(table, rec) · del(table, id) · delWhere(table, fn) · now() · uid()
 *
 * Access works like Project Hub: every person has a level per department (none / viewer / contributor / editor / manager).
 * The JCT Details List (contracts, their price lists, logos and stamps) is for super admins only.
 */
var Core = (function () {
  'use strict';

  // Super admins have full access everywhere and cannot be switched off, deleted or given less access.
  var SUPER_ADMINS = ['sam.secov@gmail.com', 'szesian.mitosc@gmail.com', 'eileen.secov@gmail.com'];
  function isSuperId(id) { return SUPER_ADMINS.indexOf(String(id || '').toLowerCase()) >= 0; }
  var LEVELS = ['none', 'viewer', 'contributor', 'editor', 'manager'];
  var DEPTS = [
    { id: 'project', name: 'Project' },
    { id: 'contract', name: 'Contract' },
    { id: 'service', name: 'Service' },
  ];
  // Drop-down lists. Values typed by hand on a JCT are added to the list automatically.
  //   representative: value = name, extra = job title, imageId = signature
  //   contactPerson:  value = name, extra = email, extra2 = phone
  var LIST_KINDS = {
    attention: 'Attention',
    representative: "Contractor's Representative",
    repTitle: 'Job title',
    contactPerson: "Contractor's Contract Person",
    uom: 'Unit (UOM)',
  };
  var DEFAULT_LISTS = {
    attention: ['Tender Secretary', 'Bid Secretary', 'Group Procurement', 'Procurement'],
    uom: ['LOT', 'LOOP', 'EA', 'PCS', 'UNIT', 'SET', 'JOB', 'DAY', 'HOUR', 'KG', 'M', 'M2', 'CAN', 'JOINT', 'PERSON'],
  };
  var IMAGE_KINDS = { logo: 'Logo', stamp: "Contractor's stamp", signature: 'Signature' };
  var CURRENCIES = {
    MYR: { code: 'MYR', short: 'RM', label: 'Ringgit Malaysia (MYR)' },
    USD: { code: 'USD', short: 'USD', label: 'US Dollar (USD)' },
  };
  var TAXES = ['SST', 'GST'];
  var SUPPORT = [
    ['breakdown', 'Actual Breakdown Cost'],
    ['timesheet', 'Signed Timesheet'],
    ['deliveryOrder', 'Signed Delivery Order'],
    ['monthlyReport', 'Signed Monthly Service Report'],
    ['variationOrder', 'Approved Variation Order Form'],
  ];
  function currencyOf(d) { var c = d && d.currency; return CURRENCIES[c] ? c : 'MYR'; }
  // Fields a JCT cannot be saved without (line items and contact persons are checked separately).
  var REQUIRED = [
    ['contractId', 'Project / Contract / Service No.'], ['date', 'JCT date'], ['poNo', 'Client PO / RO / SO No.'],
    ['company', 'Submit to: company'], ['address', 'Submit to: address'], ['attention', 'Submit to: attention'],
    ['currency', 'Currency'], ['stamp', "Contractor's stamp"],
    ['repName', "Representative's name"], ['repTitle', "Representative's job title"], ['repSig', "Representative's signature"],
  ];
  var TEXT_FIELDS = ['contractId', 'poNo', 'company', 'address', 'attention', 'tel', 'fax', 'stamp', 'repName', 'repTitle', 'repSig', 'remark'];
  var MAX_TEXT = 5000;
  var MAX_ITEMS = 300;
  var MAX_IMAGE = 260000; // characters of a data: URL (about 190 KB of picture)
  var EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  function fail(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }
  function rank(l) { var i = LEVELS.indexOf(l || 'none'); return i < 0 ? 0 : i; }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function str(v, max) { return String(v === null || v === undefined ? '' : v).replace(/\r\n?/g, '\n').trim().slice(0, max || 500); }
  function norm(v) { return String(v || '').replace(/\s+/g, ' ').trim().toLowerCase(); }
  function deptOf(id) { return DEPTS.filter(function (d) { return d.id === id; })[0] || null; }
  function pad3(n) { var s = String(n); while (s.length < 3) s = '0' + s; return s; }
  function num(v) {
    if (v === '' || v === null || v === undefined) return '';
    var n = Number(String(v).replace(/[,\s]/g, '').replace(/^(RM|USD)/i, ''));
    return isFinite(n) ? Math.round(n * 10000) / 10000 : '';
  }
  function money2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function date(v) { return DATE_RE.test(String(v || '')) ? String(v) : ''; }

  /** Department from the number's prefix: SCV-P… Project, SCV-S… Service, anything else Contract. */
  function guessDept(no) {
    var m = /^[A-Z]+-([A-Z])/i.exec(String(no || ''));
    var k = m ? m[1].toUpperCase() : '';
    return k === 'P' ? 'project' : k === 'S' ? 'service' : 'contract';
  }

  // ------------------------------------------------------------ numbers and totals

  /** "SCV-C085-JCT-26-001" and, for revision 2, "SCV-C085-JCT-26-001-R2". */
  function jctNo(baseNo, rev) { return baseNo + (Number(rev) > 0 ? '-R' + Number(rev) : ''); }
  function yy(d) {
    var m = /^(\d{2})(\d{2})-\d{2}-\d{2}$/.exec(String(d || ''));
    if (!m) throw fail('BAD_REQUEST', 'The JCT date is not valid.');
    return m[2];
  }
  function lineTotal(x) { return (x.qty === '' || x.price === '' || x.qty === undefined || x.price === undefined) ? 0 : money2(Number(x.qty) * Number(x.price)); }
  function grandTotal(data) { return money2(arr(data && data.items).reduce(function (t, it) { return t + lineTotal(it); }, 0)); }

  // ------------------------------------------------------------ permission rules

  function level(ctx, dept) {
    if (ctx.me.isSuper) return 'manager';
    for (var i = 0; i < ctx.access.length; i++) {
      var a = ctx.access[i];
      if (a.dept === dept && a.userId === ctx.me.id) return a.level;
    }
    return 'none';
  }
  function maxLevel(ctx) {
    var best = 0;
    DEPTS.forEach(function (d) { best = Math.max(best, rank(level(ctx, d.id))); });
    return best;
  }
  function named(ctx, j) { return arr(j.editors).indexOf(ctx.me.id) >= 0 || arr(j.shared).indexOf(ctx.me.id) >= 0; }

  var can = {
    seeDept: function (ctx, dept) { return ctx.me.isSuper || rank(level(ctx, dept)) >= 1; },
    see: function (ctx, j) { return ctx.me.isSuper || rank(level(ctx, j.dept)) >= 1 || named(ctx, j); },
    create: function (ctx, dept) { return ctx.me.isSuper || (!!deptOf(dept) && rank(level(ctx, dept)) >= 2); },
    createAny: function (ctx) { return ctx.me.isSuper || maxLevel(ctx) >= 2; },
    edit: function (ctx, j) { return ctx.me.isSuper || rank(level(ctx, j.dept)) >= 3 || arr(j.editors).indexOf(ctx.me.id) >= 0; },
    remove: function (ctx, j) { return ctx.me.isSuper || rank(level(ctx, j.dept)) >= 3; },
    /** Change or delete drop-down entries and saved companies: super admins and department managers. */
    manageLists: function (ctx) { return ctx.me.isSuper || maxLevel(ctx) >= 4; },
    /** The JCT Details List (contracts, price lists, logos, stamps): super admins only. */
    details: function (ctx) { return !!ctx.me.isSuper; },
  };

  // ------------------------------------------------------------ cleaning input

  function cleanItem(x) {
    x = x || {};
    return {
      desc: str(x.desc, MAX_TEXT), price: num(x.price), qty: num(x.qty), uom: str(x.uom, 30).toUpperCase(),
      start: date(x.start), end: date(x.end), remarks: str(x.remarks, 300),
    };
  }
  function cleanContacts(list) {
    return arr(list).slice(0, 6).map(function (c) {
      c = c || {};
      return { name: str(c.name, 120), email: str(c.email, 200), phone: str(c.phone, 80) };
    }).filter(function (c) { return c.name || c.email || c.phone; });
  }
  function cleanData(d) {
    d = d || {};
    var out = {};
    TEXT_FIELDS.forEach(function (k) { out[k] = str(d[k], k === 'address' || k === 'remark' ? MAX_TEXT : 500); });
    out.date = date(d.date);
    out.currency = CURRENCIES[d.currency] ? d.currency : '';
    out.tax = TAXES.indexOf(d.tax) >= 0 ? d.tax : 'SST';
    out.items = arr(d.items).slice(0, MAX_ITEMS).map(cleanItem)
      .filter(function (x) { return x.desc || x.price !== '' || x.qty !== ''; });
    out.contacts = cleanContacts(d.contacts);
    out.support = {};
    SUPPORT.forEach(function (s) { out.support[s[0]] = !!(d.support && d.support[s[0]]); });
    out.defStart = date(d.defStart);
    out.defEnd = date(d.defEnd);

    var missing = REQUIRED.filter(function (r) { return !out[r[0]]; }).map(function (r) { return r[1]; });
    if (!out.items.length) missing.push('at least one line item');
    out.items.forEach(function (x, i) {
      var gaps = [];
      if (!x.desc) gaps.push('description');
      if (x.price === '') gaps.push('price');
      if (x.qty === '') gaps.push('quantity');
      if (!x.uom) gaps.push('unit');
      if (!x.end) gaps.push('completion date');
      if (gaps.length) missing.push('line ' + (i + 1) + ' ' + gaps.join(' / '));
    });
    if (!out.contacts.length) missing.push("at least one Contractor's Contract Person");
    out.contacts.forEach(function (c, i) {
      var gaps = [];
      if (!c.name) gaps.push('name');
      if (!c.email) gaps.push('email');
      if (!c.phone) gaps.push('phone');
      if (gaps.length) missing.push('contract person ' + (i + 1) + ' ' + gaps.join(' / '));
    });
    if (missing.length) throw fail('BAD_REQUEST', 'Please fill in: ' + missing.join(', ') + '.');
    return out;
  }
  function people(list, userIds) {
    var seen = {};
    return arr(list).map(function (x) { return String(x || '').toLowerCase(); })
      .filter(function (x) { if (!userIds[x] || seen[x]) return false; seen[x] = true; return true; })
      .slice(0, 50);
  }
  function cleanColor(v) {
    var c = String(v || '').trim().toLowerCase();
    return /^#[0-9a-f]{6}$/.test(c) ? c : '';
  }
  function cleanImageData(v) {
    var s = String(v || '');
    if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(s)) throw fail('BAD_REQUEST', 'The picture must be a PNG or JPEG image.');
    if (s.length > MAX_IMAGE) throw fail('BAD_REQUEST', 'The picture is too large. Use a smaller image.');
    return s;
  }
  function cleanContract(p) {
    var c = {
      no: str(p.no, 60).toUpperCase(), dept: deptOf(p.dept) ? p.dept : guessDept(p.no),
      clientName: str(p.clientName, 300), clientShort: str(p.clientShort, 40).toUpperCase(),
      contractNo: str(p.contractNo, 200), contractTitle: str(p.contractTitle, 2000), submitTo: str(p.submitTo, 300),
      clientLogo: str(p.clientLogo, 40), contractorLogo: str(p.contractorLogo, 40), stamp: str(p.stamp, 40),
      active: p.active !== false,
    };
    if (!/^[A-Z0-9][A-Z0-9/_.-]*$/.test(c.no)) throw fail('BAD_REQUEST', 'Enter the Project / Contract / Service No. (letters, digits and dashes, e.g. SCV-C085).');
    if (!c.clientName) throw fail('BAD_REQUEST', 'Enter the client company name.');
    if (!c.clientShort) throw fail('BAD_REQUEST', 'Enter the client short name (e.g. PCFSSB).');
    return c;
  }
  function cleanRate(p) {
    var r = { desc: str(p.desc, MAX_TEXT), uom: str(p.uom, 30).toUpperCase(), price: num(p.price) };
    if (!r.desc) throw fail('BAD_REQUEST', 'Enter the work description.');
    return r;
  }

  // ------------------------------------------------------------ drop-down lists, companies, price lists

  function learnEntry(store, me, lists, kind, value, fields, now, replace) {
    if (!value) return;
    var hit = lists.filter(function (o) { return o.kind === kind && norm(o.value) === norm(value); })[0];
    if (!hit) {
      var rec = { id: store.uid(), kind: kind, value: value, extra: '', extra2: '', imageId: '', createdBy: me.id, createdAt: now, updatedAt: now };
      Object.keys(fields || {}).forEach(function (k) { rec[k] = fields[k] || ''; });
      store.insert('lists', rec);
      lists.push(rec);
      return;
    }
    var changed = false;
    Object.keys(fields || {}).forEach(function (k) {
      var v = fields[k];
      if (!v || v === hit[k]) return;
      if (!hit[k] || (replace && replace[k])) { hit[k] = v; changed = true; }
    });
    if (changed) { hit.updatedAt = now; store.save('lists', hit); }
  }
  /** Add anything typed by hand on a JCT to its drop-down list; fill blanks on entries that are already there. */
  function learnLists(store, me, data, now, newSignature) {
    var lists = store.all('lists');
    learnEntry(store, me, lists, 'attention', data.attention, null, now);
    learnEntry(store, me, lists, 'representative', data.repName, { extra: data.repTitle, imageId: data.repSig }, now, newSignature ? { imageId: true } : null);
    learnEntry(store, me, lists, 'repTitle', data.repTitle, null, now);
    data.contacts.forEach(function (c) { learnEntry(store, me, lists, 'contactPerson', c.name, { extra: c.email, extra2: c.phone }, now); });
    data.items.forEach(function (x) { learnEntry(store, me, lists, 'uom', x.uom, null, now); });
  }
  /** A work description typed by hand is added to that contract's price list for next time. */
  function learnRates(store, me, contractId, data, now) {
    var rates = store.all('rates').filter(function (r) { return r.contractId === contractId; });
    var added = 0;
    data.items.forEach(function (x) {
      if (rates.some(function (r) { return norm(r.desc) === norm(x.desc); })) return;
      var rec = { id: store.uid(), contractId: contractId, desc: x.desc, uom: x.uom, price: x.price, source: 'jct', createdBy: me.id, createdAt: now, updatedAt: now };
      store.insert('rates', rec);
      rates.push(rec);
      added++;
    });
    return added;
  }
  /** Keep the company list up to date: a new company is added; blanks are filled; with "update" ticked, details are replaced. */
  function learnClient(store, me, data, update, now) {
    var c = store.all('clients').filter(function (x) { return norm(x.name) === norm(data.company); })[0];
    var vals = { address: data.address, tel: data.tel, fax: data.fax };
    if (!c) {
      c = { id: store.uid(), name: data.company, createdBy: me.id, createdAt: now, updatedAt: now };
      Object.keys(vals).forEach(function (k) { c[k] = vals[k] || ''; });
      store.insert('clients', c);
      return c;
    }
    var changed = false;
    Object.keys(vals).forEach(function (k) {
      if (!vals[k] || vals[k] === c[k]) return;
      if (!c[k] || update) { c[k] = vals[k]; changed = true; }
    });
    if (changed) { c.updatedAt = now; store.save('clients', c); }
    return changed ? c : null;
  }
  function cleanClient(p) {
    var c = { name: str(p.name, 300), address: str(p.address, 2000), tel: str(p.tel, 100), fax: str(p.fax, 100) };
    if (!c.name) throw fail('BAD_REQUEST', 'Enter the company name.');
    return c;
  }
  /** Fill each empty drop-down list with its starting values. Returns how many entries were added. */
  function seedLists(store, by) {
    var lists = store.all('lists');
    var now = store.now();
    var added = 0;
    Object.keys(DEFAULT_LISTS).forEach(function (kind) {
      if (lists.some(function (o) { return o.kind === kind; })) return;
      DEFAULT_LISTS[kind].forEach(function (v) {
        store.insert('lists', { id: store.uid(), kind: kind, value: v, extra: '', extra2: '', imageId: '', createdBy: by || 'system', createdAt: now, updatedAt: now });
        added++;
      });
    });
    return added;
  }

  // ------------------------------------------------------------ sign-in

  /** Turn a verified email into a JCT Hub user, or refuse. */
  function identify(store, email, googleName) {
    email = String(email || '').toLowerCase();
    var isSuper = isSuperId(email);
    var u = store.all('users').filter(function (x) { return x.id === email; })[0];
    if (!u && isSuper) {
      u = { id: email, name: googleName || '', active: true, createdBy: 'system', createdAt: store.now(), updatedAt: store.now() };
      store.insert('users', u);
    }
    if (!u || (u.active === false && !isSuper)) {
      throw fail('NOT_INVITED', email + ' does not have access to JCT Hub. Ask the super admin to add this Google account.');
    }
    if (!u.name && googleName) {
      u.name = googleName;
      u.updatedAt = store.now();
      store.save('users', u);
    }
    return { id: u.id, name: u.name || u.id, isSuper: isSuper };
  }

  // ------------------------------------------------------------ actions

  function imageMeta(i) { return { id: i.id, kind: i.kind, name: i.name, createdBy: i.createdBy, createdAt: i.createdAt }; }

  function handle(store, me, action, p) {
    p = p || {};
    var users = store.all('users');
    var access = store.all('access');
    var ctx = { me: me, access: access };
    var userIds = {};
    users.forEach(function (u) { if (u.active !== false || isSuperId(u.id)) userIds[u.id] = true; });
    var now = store.now();

    function needSuper() { if (!me.isSuper) throw fail('FORBIDDEN', 'Only a super admin can do this.'); }
    function getJct(id) {
      var j = store.all('jcts').filter(function (x) { return x.id === id; })[0];
      if (!j) throw fail('NOT_FOUND', 'This JCT no longer exists.');
      return j;
    }
    function getContract(id) {
      var c = store.all('contracts').filter(function (x) { return x.id === id; })[0];
      if (!c) throw fail('NOT_FOUND', 'This Project / Contract / Service No. is not in the JCT Details List.');
      return c;
    }
    function log(j, text, extra) {
      var h = { id: store.uid(), jctId: j.id, kind: 'log', rev: j.rev, jctNo: j.jctNo, text: text, data: {}, total: '', by: me.id, at: now };
      if (extra) Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
      store.insert('history', h);
      return h;
    }
    /** Contracts and price lists this person may use: those of departments where they can create JCTs. */
    function usable() {
      var cs = store.all('contracts').filter(function (c) { return me.isSuper || can.create(ctx, c.dept); });
      var ids = {};
      cs.forEach(function (c) { ids[c.id] = true; });
      return { contracts: cs, rates: store.all('rates').filter(function (r) { return ids[r.contractId]; }) };
    }
    function changed() {
      var u = usable();
      return { lists: store.all('lists'), clients: store.all('clients'), contracts: u.contracts, rates: u.rates, images: store.all('images').map(imageMeta) };
    }
    /** The contract's details as printed on the JCT, kept with every saved version. */
    function snapshot(c) {
      return { no: c.no, clientName: c.clientName, clientShort: c.clientShort, contractNo: c.contractNo, contractTitle: c.contractTitle, clientLogo: c.clientLogo, contractorLogo: c.contractorLogo };
    }
    function checkImage(id, kind, label) {
      var img = store.all('images').filter(function (x) { return x.id === id; })[0];
      if (!img || (kind && img.kind !== kind)) throw fail('BAD_REQUEST', 'Choose the ' + label + ' again — the picture is no longer available.');
    }
    function addImage(kind, name, data) {
      var clean = cleanImageData(data);
      var same = store.all('images').filter(function (x) { return x.kind === kind && x.data === clean; })[0];
      if (same) return same;
      var rec = { id: store.uid(), kind: kind, name: str(name, 120) || IMAGE_KINDS[kind], data: clean, createdBy: me.id, createdAt: now };
      store.insert('images', rec);
      return rec;
    }

    switch (action) {
      case 'bootstrap': {
        var u0 = usable();
        return {
          me: me,
          users: users.map(function (u) { return { id: u.id, name: u.name || '', active: u.active !== false, color: cleanColor(u.color) }; }),
          depts: DEPTS.map(function (d) { return { id: d.id, name: d.name, myLevel: level(ctx, d.id) }; }),
          jcts: store.all('jcts').filter(function (j) { return can.see(ctx, j); }),
          contracts: u0.contracts,
          rates: u0.rates,
          images: store.all('images').map(imageMeta),
          clients: store.all('clients'),
          lists: store.all('lists'),
          // Own rows, plus everyone's rows on departments this person manages.
          access: me.isSuper ? access : access.filter(function (a) { return a.userId === me.id || level(ctx, a.dept) === 'manager'; }),
        };
      }

      case 'images.get': {
        var want = {};
        arr(p.ids).slice(0, 60).forEach(function (id) { want[String(id)] = true; });
        return { images: store.all('images').filter(function (x) { return want[x.id]; }).map(function (x) { return { id: x.id, data: x.data }; }) };
      }

      case 'image.add': {
        var kind = String(p.kind || '');
        if (!IMAGE_KINDS[kind]) throw fail('BAD_REQUEST', 'Unknown picture type.');
        if (kind === 'signature') { if (!can.createAny(ctx)) throw fail('FORBIDDEN', 'You cannot add signatures.'); }
        else needSuper();
        var img = addImage(kind, p.name, p.data);
        return { image: imageMeta(img) };
      }

      case 'image.rename': {
        needSuper();
        var im = store.all('images').filter(function (x) { return x.id === p.id; })[0];
        if (!im) throw fail('NOT_FOUND', 'This picture was deleted.');
        im.name = str(p.name, 120) || im.name;
        store.save('images', im);
        return { image: imageMeta(im) };
      }

      case 'image.remove': {
        needSuper();
        var used = store.all('contracts').some(function (c) { return c.clientLogo === p.id || c.contractorLogo === p.id || c.stamp === p.id; })
          || store.all('lists').some(function (o) { return o.imageId === p.id; })
          || store.all('jcts').some(function (j) { var d = j.data || {}, s = d.ctr || {}; return d.stamp === p.id || d.repSig === p.id || s.clientLogo === p.id || s.contractorLogo === p.id; })
          || store.all('history').some(function (h) { var d = h.data || {}, s = d.ctr || {}; return d.stamp === p.id || d.repSig === p.id || s.clientLogo === p.id || s.contractorLogo === p.id; });
        if (used) throw fail('BAD_REQUEST', 'This picture is used by a contract, a representative or a saved JCT, so it cannot be deleted.');
        store.del('images', p.id);
        return { id: p.id };
      }

      // ---- JCT Details List (super admin)

      case 'contract.save': {
        needSuper();
        var cc = cleanContract(p);
        var all = store.all('contracts');
        if (all.some(function (x) { return x.no === cc.no && x.id !== p.id; })) throw fail('BAD_REQUEST', cc.no + ' is already in the JCT Details List.');
        ['clientLogo', 'contractorLogo', 'stamp'].forEach(function (k) { if (cc[k]) checkImage(cc[k], k === 'stamp' ? 'stamp' : 'logo', k === 'stamp' ? 'stamp' : 'logo'); });
        var c0;
        if (p.id) {
          c0 = all.filter(function (x) { return x.id === p.id; })[0];
          if (!c0) throw fail('NOT_FOUND', 'This contract was deleted by someone else.');
          if (c0.no !== cc.no && store.all('jcts').some(function (j) { return j.contractId === c0.id; })) throw fail('BAD_REQUEST', 'JCTs were already issued under ' + c0.no + ', so its number cannot change. Add a new entry instead.');
          Object.keys(cc).forEach(function (k) { c0[k] = cc[k]; });
          c0.updatedBy = me.id;
          c0.updatedAt = now;
          store.save('contracts', c0);
        } else {
          c0 = { id: store.uid(), createdBy: me.id, createdAt: now, updatedBy: me.id, updatedAt: now };
          Object.keys(cc).forEach(function (k) { c0[k] = cc[k]; });
          store.insert('contracts', c0);
        }
        var r0 = changed();
        r0.contract = c0;
        return r0;
      }

      case 'contract.remove': {
        needSuper();
        var c1 = getContract(p.id);
        if (store.all('jcts').some(function (j) { return j.contractId === c1.id; })) throw fail('BAD_REQUEST', 'JCTs were already issued under ' + c1.no + '. Untick “In use” instead of deleting it.');
        store.del('contracts', c1.id);
        store.delWhere('rates', function (r) { return r.contractId === c1.id; });
        return changed();
      }

      case 'rate.save': {
        needSuper();
        getContract(p.contractId);
        var rr = cleanRate(p);
        var rates = store.all('rates').filter(function (x) { return x.contractId === p.contractId; });
        if (rates.some(function (x) { return norm(x.desc) === norm(rr.desc) && x.id !== p.id; })) throw fail('BAD_REQUEST', 'This work description is already in the price list.');
        var rt;
        if (p.id) {
          rt = rates.filter(function (x) { return x.id === p.id; })[0];
          if (!rt) throw fail('NOT_FOUND', 'This price-list line was deleted.');
          Object.keys(rr).forEach(function (k) { rt[k] = rr[k]; });
          rt.updatedAt = now;
          store.save('rates', rt);
        } else {
          rt = { id: store.uid(), contractId: p.contractId, source: 'list', createdBy: me.id, createdAt: now, updatedAt: now };
          Object.keys(rr).forEach(function (k) { rt[k] = rr[k]; });
          store.insert('rates', rt);
        }
        return { rate: rt };
      }

      case 'rate.remove': {
        needSuper();
        store.delWhere('rates', function (x) { return arr(p.ids).indexOf(x.id) >= 0; });
        return { ids: arr(p.ids) };
      }

      case 'details.import': {
        // Bulk load of the JCT DETAILS LIST workbook: pictures, then one contract per sheet with its price list.
        needSuper();
        var keyToId = {};
        var addedImg = 0;
        arr(p.images).slice(0, 60).forEach(function (im) {
          if (!im || !IMAGE_KINDS[im.kind]) return;
          var before = store.all('images').length;
          var saved = addImage(im.kind, im.name, im.data);
          if (store.all('images').length > before) addedImg++;
          keyToId[im.key] = saved.id;
        });
        var addC = 0, updC = 0, addR = 0, updR = 0;
        var existing = store.all('contracts');
        arr(p.contracts).slice(0, 200).forEach(function (row) {
          row = row || {};
          var src = {};
          Object.keys(row).forEach(function (k) { src[k] = row[k]; });
          ['clientLogo', 'contractorLogo', 'stamp'].forEach(function (k) { src[k] = keyToId[row[k]] || ''; });
          var hit = existing.filter(function (x) { return x.no === str(row.no, 60).toUpperCase(); })[0];
          if (hit) {
            // Keep what the file leaves out (no picture, no dept) as it is now.
            ['clientLogo', 'contractorLogo', 'stamp', 'submitTo'].forEach(function (k) { if (!src[k]) src[k] = hit[k]; });
            if (!row.dept) src.dept = hit.dept;
            src.active = hit.active !== false;
          }
          var c;
          try { c = cleanContract(src); } catch (e) { return; }
          if (hit) {
            var ch = false;
            Object.keys(c).forEach(function (k) { if (c[k] !== hit[k]) { hit[k] = c[k]; ch = true; } });
            if (ch) { hit.updatedBy = me.id; hit.updatedAt = now; store.save('contracts', hit); updC++; }
          } else {
            hit = { id: store.uid(), createdBy: me.id, createdAt: now, updatedBy: me.id, updatedAt: now };
            Object.keys(c).forEach(function (k) { hit[k] = c[k]; });
            store.insert('contracts', hit);
            existing.push(hit);
            addC++;
          }
          var have = store.all('rates').filter(function (x) { return x.contractId === hit.id; });
          arr(row.rates).slice(0, 2000).forEach(function (x) {
            var r;
            try { r = cleanRate(x || {}); } catch (e) { return; }
            var h = have.filter(function (y) { return norm(y.desc) === norm(r.desc); })[0];
            if (h) {
              if (h.uom !== r.uom || h.price !== r.price) { h.uom = r.uom; h.price = r.price; h.updatedAt = now; store.save('rates', h); updR++; }
              return;
            }
            var rec = { id: store.uid(), contractId: hit.id, desc: r.desc, uom: r.uom, price: r.price, source: 'list', createdBy: me.id, createdAt: now, updatedAt: now };
            store.insert('rates', rec);
            have.push(rec);
            addR++;
          });
        });
        var r1 = changed();
        r1.counts = { images: addedImg, added: addC, updated: updC, ratesAdded: addR, ratesUpdated: updR };
        return r1;
      }

      // ---- Job Completion Tickets

      case 'jct.create': {
        var ct = getContract(String((p.data || {}).contractId || ''));
        if (ct.active === false) throw fail('BAD_REQUEST', ct.no + ' is no longer in use.');
        if (!can.create(ctx, ct.dept)) throw fail('FORBIDDEN', 'You cannot create JCTs for ' + ((deptOf(ct.dept) || {}).name || 'this department') + '.');
        var data = cleanData(p.data);
        checkImage(data.stamp, 'stamp', "contractor's stamp");
        checkImage(data.repSig, 'signature', 'signature');
        data.ctr = snapshot(ct);
        var key = ct.no + '|' + yy(data.date);
        var counter = store.all('counters').filter(function (c) { return c.id === key; })[0];
        var next = (counter ? Number(counter.last) || 0 : 0) + 1;
        // Never hand out a number that is already used (for example after the counter row was edited by hand).
        var taken = {};
        store.all('jcts').forEach(function (j) { taken[j.baseNo] = true; });
        var base = function (n) { return ct.no + '-JCT-' + yy(data.date) + '-' + pad3(n); };
        while (taken[base(next)]) next++;
        if (counter) { counter.last = next; store.save('counters', counter); } else store.insert('counters', { id: key, last: next });
        var editors = people(p.editors, userIds);
        if (editors.indexOf(me.id) < 0) editors.unshift(me.id);
        var j1 = {
          id: store.uid(), dept: ct.dept, contractId: ct.id, contractRef: ct.no, baseNo: base(next), rev: 0, jctNo: base(next), data: data, total: grandTotal(data),
          editors: editors, shared: people(p.shared, userIds).filter(function (x) { return editors.indexOf(x) < 0; }),
          createdBy: me.id, createdAt: now, updatedBy: me.id, updatedAt: now,
        };
        store.insert('jcts', j1);
        learnLists(store, me, data, now, !!p.newSignature);
        learnClient(store, me, data, !!p.updateClient, now);
        var learned = learnRates(store, me, ct.id, data, now);
        log(j1, (p.copiedFrom ? 'created this as a copy of ' + str(p.copiedFrom, 40) : 'created this JCT') + (learned ? ' (' + learned + ' new work description' + (learned === 1 ? '' : 's') + ' added to the ' + ct.no + ' price list)' : ''));
        var r2 = changed();
        r2.jct = j1;
        return r2;
      }

      case 'jct.update': {
        var j2 = getJct(p.id);
        if (!can.edit(ctx, j2)) throw fail('FORBIDDEN', 'You can view this JCT but not change it.');
        if (p.baseUpdatedAt && p.baseUpdatedAt !== j2.updatedAt) {
          throw fail('CONFLICT', 'Someone else saved this JCT after you opened it. Close it, open it again and redo your change.');
        }
        var ct2 = getContract(j2.contractId);
        var data2 = cleanData(Object.assign({}, p.data, { contractId: j2.contractId }));
        checkImage(data2.stamp, 'stamp', "contractor's stamp");
        checkImage(data2.repSig, 'signature', 'signature');
        data2.ctr = snapshot(ct2);
        if (p.newRevision) {
          // Keep the outgoing revision exactly as it was, so it can be opened and exported later.
          log(j2, 'revision ' + j2.jctNo + ' kept as history', { kind: 'version', data: j2.data, total: j2.total, by: j2.updatedBy, at: j2.updatedAt });
          j2.rev = (Number(j2.rev) || 0) + 1;
          j2.jctNo = jctNo(j2.baseNo, j2.rev);
        }
        j2.data = data2;
        j2.total = grandTotal(data2);
        j2.updatedBy = me.id;
        j2.updatedAt = now;
        store.save('jcts', j2);
        learnLists(store, me, data2, now, !!p.newSignature);
        learnClient(store, me, data2, !!p.updateClient, now);
        var learned2 = learnRates(store, me, ct2.id, data2, now);
        log(j2, (p.newRevision ? 'saved as new revision ' + j2.jctNo : 'saved changes') + (learned2 ? ' (' + learned2 + ' new work description' + (learned2 === 1 ? '' : 's') + ' added to the price list)' : ''));
        var r3 = changed();
        r3.jct = j2;
        return r3;
      }

      case 'jct.share': {
        var j3 = getJct(p.id);
        if (!can.edit(ctx, j3)) throw fail('FORBIDDEN', 'Only people who can edit this JCT can share it.');
        j3.shared = people(p.shared, userIds).filter(function (x) { return arr(j3.editors).indexOf(x) < 0; });
        if ('editors' in p) {
          j3.editors = people(p.editors, userIds);
          if (!j3.editors.length) j3.editors = [j3.createdBy];
          j3.shared = j3.shared.filter(function (x) { return j3.editors.indexOf(x) < 0; });
        }
        store.save('jcts', j3);
        log(j3, 'changed who it is shared with');
        return { jct: j3 };
      }

      case 'jct.remove': {
        var j4 = getJct(p.id);
        if (!can.remove(ctx, j4)) throw fail('FORBIDDEN', 'Only department editors and managers can delete JCTs.');
        store.del('jcts', j4.id);
        store.delWhere('history', function (h) { return h.jctId === j4.id; });
        return { id: j4.id };
      }

      case 'jct.history': {
        var j5 = getJct(p.id);
        if (!can.see(ctx, j5)) throw fail('FORBIDDEN', 'You do not have access to this JCT.');
        return { history: store.all('history').filter(function (h) { return h.jctId === j5.id; }) };
      }

      // ---- companies and drop-down lists

      case 'client.save': {
        var cl = cleanClient(p);
        var clients = store.all('clients');
        if (clients.some(function (x) { return norm(x.name) === norm(cl.name) && x.id !== p.id; })) throw fail('BAD_REQUEST', '“' + cl.name + '” is already in the company list.');
        if (p.id) {
          if (!can.manageLists(ctx)) throw fail('FORBIDDEN', 'Only super admins and department managers can change saved companies.');
          var k0 = clients.filter(function (x) { return x.id === p.id; })[0];
          if (!k0) throw fail('NOT_FOUND', 'This company was deleted by someone else.');
          Object.keys(cl).forEach(function (k) { k0[k] = cl[k]; });
          k0.updatedAt = now;
          store.save('clients', k0);
          return { client: k0 };
        }
        if (!can.createAny(ctx)) throw fail('FORBIDDEN', 'You cannot add companies.');
        var k1 = { id: store.uid(), createdBy: me.id, createdAt: now, updatedAt: now };
        Object.keys(cl).forEach(function (k) { k1[k] = cl[k]; });
        store.insert('clients', k1);
        return { client: k1 };
      }

      case 'client.remove': {
        if (!can.manageLists(ctx)) throw fail('FORBIDDEN', 'Only super admins and department managers can delete saved companies.');
        store.del('clients', p.id);
        return { id: p.id };
      }

      case 'list.save': {
        if (!LIST_KINDS[p.kind]) throw fail('BAD_REQUEST', 'Unknown list.');
        var lists = store.all('lists');
        var v = str(p.value, 300);
        if (!v) throw fail('BAD_REQUEST', 'Enter a value.');
        var f = { extra: str(p.extra, 200), extra2: str(p.extra2, 200), imageId: str(p.imageId, 40) };
        if (p.kind === 'uom') v = v.toUpperCase();
        if (f.imageId) checkImage(f.imageId, 'signature', 'signature');
        if (lists.some(function (o) { return o.kind === p.kind && norm(o.value) === norm(v) && o.id !== p.id; })) throw fail('BAD_REQUEST', '“' + v + '” is already in the list.');
        if (p.id) {
          if (!can.manageLists(ctx)) throw fail('FORBIDDEN', 'Only super admins and department managers can change list entries.');
          var o0 = lists.filter(function (o) { return o.id === p.id; })[0];
          if (!o0) throw fail('NOT_FOUND', 'This entry was deleted by someone else.');
          o0.value = v;
          Object.keys(f).forEach(function (k) { o0[k] = f[k]; });
          o0.updatedAt = now;
          store.save('lists', o0);
          return { item: o0 };
        }
        if (!can.createAny(ctx)) throw fail('FORBIDDEN', 'You cannot add list entries.');
        var o1 = { id: store.uid(), kind: p.kind, value: v, createdBy: me.id, createdAt: now, updatedAt: now };
        Object.keys(f).forEach(function (k) { o1[k] = f[k]; });
        store.insert('lists', o1);
        return { item: o1 };
      }

      case 'list.remove': {
        if (!can.manageLists(ctx)) throw fail('FORBIDDEN', 'Only super admins and department managers can delete list entries.');
        store.del('lists', p.id);
        return { id: p.id };
      }

      case 'lists.import': {
        // Bulk load from an Excel file: companies (merged by name) and drop-down entries (merged by value).
        needSuper();
        var lists2 = store.all('lists');
        var addK = 0, updK = 0, addL = 0, updL = 0;
        var byName = {};
        store.all('clients').forEach(function (c) { byName[norm(c.name)] = c; });
        arr(p.clients).slice(0, 5000).forEach(function (row) {
          var c;
          try { c = cleanClient(row || {}); } catch (e) { return; }
          var hit = byName[norm(c.name)];
          if (!hit) {
            hit = { id: store.uid(), createdBy: me.id, createdAt: now, updatedAt: now };
            Object.keys(c).forEach(function (k) { hit[k] = c[k]; });
            store.insert('clients', hit);
            byName[norm(c.name)] = hit;
            addK++;
            return;
          }
          var ch = false;
          ['address', 'tel', 'fax'].forEach(function (k) { if (c[k] && c[k] !== hit[k]) { hit[k] = c[k]; ch = true; } });
          if (ch) { hit.updatedAt = now; store.save('clients', hit); updK++; }
        });
        arr(p.lists).slice(0, 2000).forEach(function (row) {
          if (!row || !LIST_KINDS[row.kind]) return;
          var val = str(row.value, 300);
          if (!val) return;
          if (row.kind === 'uom') val = val.toUpperCase();
          var ex = str(row.extra, 200), ex2 = str(row.extra2, 200);
          var h = lists2.filter(function (o) { return o.kind === row.kind && norm(o.value) === norm(val); })[0];
          if (h) {
            var ch2 = false;
            if (ex && h.extra !== ex) { h.extra = ex; ch2 = true; }
            if (ex2 && h.extra2 !== ex2) { h.extra2 = ex2; ch2 = true; }
            if (ch2) { h.updatedAt = now; store.save('lists', h); updL++; }
            return;
          }
          var rec = { id: store.uid(), kind: row.kind, value: val, extra: ex, extra2: ex2, imageId: '', createdBy: me.id, createdAt: now, updatedAt: now };
          store.insert('lists', rec);
          lists2.push(rec);
          addL++;
        });
        var r4 = changed();
        r4.counts = { added: addK, updated: updK, listAdded: addL, listUpdated: updL };
        return r4;
      }

      // ---- users and access (super admin)

      case 'user.create': {
        needSuper();
        var id = String(p.id || '').trim().toLowerCase();
        if (!EMAIL_RE.test(id)) throw fail('BAD_REQUEST', 'Enter a valid Google email.');
        if (users.some(function (u) { return u.id === id; })) throw fail('BAD_REQUEST', id + ' already has an account.');
        var nu = { id: id, name: str(p.name, 80), active: p.active !== false, color: cleanColor(p.color), createdBy: me.id, createdAt: now, updatedAt: now };
        store.insert('users', nu);
        return { user: { id: nu.id, name: nu.name, active: nu.active, color: nu.color } };
      }

      case 'user.update': {
        needSuper();
        var u2 = users.filter(function (x) { return x.id === p.id; })[0];
        if (!u2) throw fail('NOT_FOUND', 'This account no longer exists.');
        var up = p.patch || {};
        if ('name' in up) u2.name = str(up.name, 80);
        if ('color' in up) u2.color = cleanColor(up.color);
        if ('active' in up) {
          if (isSuperId(u2.id) && !up.active) throw fail('BAD_REQUEST', 'A super admin account cannot be switched off.');
          u2.active = !!up.active;
        }
        u2.updatedAt = now;
        store.save('users', u2);
        return { user: { id: u2.id, name: u2.name, active: u2.active !== false, color: cleanColor(u2.color) } };
      }

      case 'user.remove': {
        needSuper();
        if (isSuperId(p.id)) throw fail('BAD_REQUEST', 'A super admin account cannot be deleted.');
        store.del('users', p.id);
        store.delWhere('access', function (a) { return a.userId === p.id; });
        return { id: p.id };
      }

      case 'access.set': {
        needSuper();
        if (!deptOf(p.dept)) throw fail('NOT_FOUND', 'Unknown department.');
        if (!users.some(function (x) { return x.id === p.userId; })) throw fail('NOT_FOUND', 'This account no longer exists.');
        if (isSuperId(p.userId)) throw fail('BAD_REQUEST', 'Super admins already have full access everywhere.');
        var lv = LEVELS.indexOf(p.level) >= 0 ? p.level : 'none';
        var row = access.filter(function (a) { return a.dept === p.dept && a.userId === p.userId; })[0];
        if (lv === 'none') {
          if (row) store.del('access', row.id);
          return { access: null, dept: p.dept, userId: p.userId };
        }
        if (row) {
          row.level = lv;
          row.updatedAt = now;
          store.save('access', row);
        } else {
          row = { id: store.uid(), dept: p.dept, userId: p.userId, level: lv, createdBy: me.id, createdAt: now, updatedAt: now };
          store.insert('access', row);
        }
        return { access: row, dept: p.dept, userId: p.userId };
      }

      default:
        throw fail('BAD_REQUEST', 'Unknown action: ' + action);
    }
  }

  return {
    SUPER_ADMINS: SUPER_ADMINS, isSuperId: isSuperId, LEVELS: LEVELS, DEPTS: DEPTS, LIST_KINDS: LIST_KINDS, DEFAULT_LISTS: DEFAULT_LISTS,
    IMAGE_KINDS: IMAGE_KINDS, CURRENCIES: CURRENCIES, TAXES: TAXES, SUPPORT: SUPPORT, REQUIRED: REQUIRED, MAX_IMAGE: MAX_IMAGE,
    currencyOf: currencyOf, guessDept: guessDept, rank: rank, level: level, maxLevel: maxLevel, can: can, fail: fail, identify: identify, handle: handle,
    seedLists: seedLists, jctNo: jctNo, yy: yy, lineTotal: lineTotal, grandTotal: grandTotal, norm: norm, deptOf: deptOf, num: num,
  };
})();
