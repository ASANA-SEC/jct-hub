// Job Completion Ticket documents, PRICED (with prices and values) or UNPRICED (dates and remarks only),
// as PDF (jsPDF + AutoTable), Excel (ExcelJS, with formulas and pictures) and the on-screen preview (HTML).
// Section A follows the client's JCT form; Section B (Acceptance of Work) is the same on every JCT.
(function () {
  'use strict';

  const LIBS = {
    pdf: ['https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js'],
    excel: ['https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js'],
    zip: ['https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js'],
  };
  const loaded = {};
  function loadScript(src) {
    if (!loaded[src]) {
      loaded[src] = new Promise((resolve, reject) => {
        const el = document.createElement('script');
        el.src = src;
        el.onload = resolve;
        el.onerror = () => { delete loaded[src]; reject(new Error('Could not load the document tool. Check your internet connection and try again.')); };
        document.head.appendChild(el);
      });
    }
    return loaded[src];
  }
  async function need(kind) { for (const src of LIBS[kind]) await loadScript(src); }

  // ------------------------------------------------------------ fixed wording

  const HEAD_DESC = 'Work Description / Contract Title\n(Indicate milestone, variation order, initial acceptance or final acceptance whichever applicable)';
  const CERT = 'This is to certify that the work performed through the above has been completed as specified in accordance with the Terms, Conditions and Work Specification set forth in the said Contract. I hereby acknowledge that the above value of payment is as per contract lump sum / unit rate.';
  const SUPPORT_HEAD = 'Supporting this JCT, attached are (mark applicable boxes):';
  const SUPPORT_TAIL = 'Contractor to rename supporting document accordingly.';
  const B_CERT = 'This is to certify that the work described as above has been inspected under my supervision and all supporting documents are acceptable and is hereby recommended for acceptance.';
  const CRITERIA = [['90 – 100 %', 'Excellent'], ['76 – 90 %', 'Good'], ['61 – 75 %', 'Meeting Minimum Requirement'], ['41 – 60 %', 'Below Expectation'], ['0 – 40 %', 'Non – Compliance to SOW']];
  const B_NOTE = 'To submit complete JCT within 14 days upon work completed.';
  const B_REV = 'Rev 4: 17th May 2017';

  // ------------------------------------------------------------ the document model

  const nf2 = new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const nfq = new Intl.NumberFormat('en-MY', { maximumFractionDigits: 4 });
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const blank = (v) => v === '' || v === null || v === undefined;
  /** "2026-09-01" -> "1-Sep-26", as on the client's form. */
  function shortDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    return m ? +m[3] + '-' + MON[+m[2] - 1] + '-' + m[1].slice(2) : '';
  }

  /**
   * src: the JCT, or one of its kept revisions ({ jctNo, rev, data }).
   * priced: true for the PRICED version. imgs: picture id -> data: URL.
   */
  function model(src, priced, imgs) {
    const d = src.data || {};
    const ctr = d.ctr || {};
    const cur = Core.CURRENCIES[Core.currencyOf(d)];
    const pre = cur.code === 'MYR' ? 'RM' : 'USD ';
    const money = (n) => (blank(n) ? '' : (Number(n) < 0 ? '-' : '') + pre + nf2.format(Math.abs(Number(n) || 0)));
    const rows = (d.items || []).map((x) => ({
      desc: x.desc, price: x.price, qty: x.qty, uom: x.uom, start: shortDate(x.start), end: shortDate(x.end), remarks: x.remarks || '',
      total: Core.lineTotal(x), priceText: money(x.price), qtyText: blank(x.qty) ? '' : nfq.format(x.qty), totalText: money(Core.lineTotal(x)),
    }));
    const uoms = [...new Set(rows.map((r) => (r.uom || '').toUpperCase()))];
    const qtySum = uoms.length === 1 ? rows.reduce((t, r) => t + (Number(r.qty) || 0), 0) : null;
    const pic = (id) => (id && imgs && imgs[id]) || null;
    const short = ctr.clientShort || '';
    const contacts = d.contacts || [];
    return {
      priced, label: priced ? 'PRICED' : 'UNPRICED', jctNo: src.jctNo, rev: Number(src.rev) || 0, d, ctr, short, cur, money,
      rows, total: Core.grandTotal(d), totalText: money(Core.grandTotal(d)), qtySum: qtySum === null ? '' : nfq.format(qtySum),
      valueHead: 'Value of Payment (specify Contract currency)\nExcluding ' + (d.tax || 'SST'),
      refRows: [['Contractor Ref No.:', src.jctNo], [short + ' RO/PO/SO', d.poNo], ['Contract No.:', ctr.contractNo], ['Contract Title:', ctr.contractTitle]],
      submit: { company: d.company, address: d.address, attention: d.attention, tel: d.tel, fax: d.fax },
      rep: { name: d.repName, title: d.repTitle },
      contactNames: contacts.map((c) => c.name), contactEmails: contacts.map((c) => c.email), contactPhones: contacts.map((c) => c.phone),
      support: Core.SUPPORT.map(([k, l]) => ({ on: !!(d.support && d.support[k]), label: l })),
      remark: String(d.remark || '').trim(),
      pics: { clientLogo: pic(ctr.clientLogo), contractorLogo: pic(ctr.contractorLogo), stamp: pic(d.stamp), sig: pic(d.repSig) },
      fileName: (src.jctNo || 'JCT') + ' - JCT REV.' + (Number(src.rev) || 0) + ' - (' + (priced ? 'PRICED' : 'UNPRICED') + ')',
    };
  }
  /** The picture ids a JCT (or a kept revision) needs for printing. */
  function picIds(data) {
    const d = data || {};
    const c = d.ctr || {};
    return [c.clientLogo, c.contractorLogo, d.stamp, d.repSig].filter(Boolean);
  }

  // jsPDF's built-in fonts cover Western European text only; swap the usual look-alikes.
  function san(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/[“”„″]/g, '"').replace(/[‘’′`]/g, "'").replace(/[–—−]/g, '-')
      .replace(/…/g, '...').replace(/•/g, '-').replace(/\t/g, ' ').replace(/[^\n\x20-\x7E\u00A0-\u00FF]/g, '?');
  }

  function saveBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  const sizeCache = {};
  function imgSize(src) {
    if (!src) return Promise.resolve(null);
    if (!sizeCache[src]) {
      sizeCache[src] = new Promise((resolve) => {
        const im = new Image();
        im.onload = () => resolve({ w: im.naturalWidth || 1, h: im.naturalHeight || 1 });
        im.onerror = () => resolve(null);
        im.src = src;
      });
    }
    return sizeCache[src];
  }
  /** Largest size of a w×h picture inside maxW×maxH. */
  function fit(sz, maxW, maxH) {
    if (!sz) return null;
    const k = Math.min(maxW / sz.w, maxH / sz.h);
    return { w: sz.w * k, h: sz.h * k };
  }
  const fmtOf = (src) => (/^data:image\/jpe?g/i.test(src) ? 'JPEG' : 'PNG');

  // ------------------------------------------------------------ PDF

  async function pdf(m, opts) {
    await need('pdf');
    const P = m.pics;
    const sz = {};
    for (const k of Object.keys(P)) sz[k] = await imgSize(P[k]);
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const L = 14, R = 196, W = R - L, PW = 210, PH = 297;
    const LH = (pt) => pt * 1.2 / 2.835;
    doc.setTextColor(0);
    doc.setDrawColor(0);

    // ---- letterhead: client logo left, contractor logo right
    let y = 10;
    let lh = 0;
    if (P.clientLogo) { const f = fit(sz.clientLogo, 48, 16); doc.addImage(P.clientLogo, fmtOf(P.clientLogo), L, y, f.w, f.h); lh = f.h; }
    if (P.contractorLogo) { const f = fit(sz.contractorLogo, 40, 13); doc.addImage(P.contractorLogo, fmtOf(P.contractorLogo), R - f.w, y, f.w, f.h); lh = Math.max(lh, f.h); }
    y += Math.max(lh, 8) + 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(san(m.ctr.clientName), L, y);
    doc.text('Job Completion Ticket (JCT)', R, y, { align: 'right' });
    y += 5;

    // ---- submit to
    doc.setFontSize(7.6);
    const s = m.submit;
    const vx = L + 17;
    doc.setFont('helvetica', 'bold');
    doc.text('Submit to:', L, y);
    doc.text(san(s.company), vx, y);
    y += LH(7.6);
    doc.setFont('helvetica', 'normal');
    String(s.address || '').split('\n').forEach((a) => { const ls = doc.splitTextToSize(san(a), 110); doc.text(ls, vx, y); y += ls.length * LH(7.6); });
    doc.text('Attention: ' + san(s.attention) + (s.tel ? '     Tel: ' + san(s.tel) : '') + (s.fax ? '     Fax: ' + san(s.fax) : ''), vx, y);
    y += 4.5;

    // ---- reference box
    doc.autoTable({
      startY: y,
      margin: { left: L, right: PW - L - 128 },
      body: m.refRows.map(([k, v]) => [san(k), san(v)]),
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 7.6, textColor: 0, lineColor: 0, lineWidth: 0.2, cellPadding: { top: 0.7, bottom: 0.7, left: 1.2, right: 1.2 }, valign: 'top' },
      columnStyles: { 0: { cellWidth: 52 }, 1: { cellWidth: 76 } },
    });
    y = doc.lastAutoTable.finalY + 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('A. NOTICE OF COMPLETION (BY CONTRACTOR)', L, y);
    y += 1.6;

    // ---- line items
    const H = (t) => ({ content: t, styles: { halign: 'center', valign: 'middle' } });
    let head, body, cols;
    if (m.priced) {
      head = [[H(HEAD_DESC), H('Price Per Unit'), H('Quantity'), H('Unit'), H('Work Start\nDate'), H('Completion\nDate'), H(m.valueHead)]];
      body = m.rows.map((r) => [san(r.desc), r.priceText, r.qtyText, san(r.uom), r.start, r.end, r.totalText]);
      body.push([{ content: 'TOTAL', colSpan: 2, styles: { fontStyle: 'bold' } }, { content: m.qtySum, styles: { fontStyle: 'bold', halign: 'center' } }, { content: '', colSpan: 3 }, { content: m.totalText, styles: { fontStyle: 'bold', halign: 'right' } }]);
      cols = { 0: { cellWidth: 62 }, 1: { cellWidth: 22, halign: 'center' }, 2: { cellWidth: 16, halign: 'center' }, 3: { cellWidth: 15, halign: 'center' }, 4: { cellWidth: 18, halign: 'center' }, 5: { cellWidth: 19, halign: 'center' }, 6: { cellWidth: 30, halign: 'center' } };
    } else {
      head = [[H(HEAD_DESC), H('Work Start\nDate'), H('Completion\nDate'), H('Remarks')]];
      body = m.rows.map((r) => [san(r.desc), r.start, r.end, san(r.remarks)]);
      cols = { 0: { cellWidth: 110 }, 1: { cellWidth: 20, halign: 'center' }, 2: { cellWidth: 21, halign: 'center' }, 3: { cellWidth: 31, halign: 'center' } };
    }
    doc.autoTable({
      startY: y,
      margin: { left: L, right: PW - R, top: 14, bottom: 16 },
      head, body,
      theme: 'grid',
      rowPageBreak: 'avoid',
      styles: { font: 'helvetica', fontSize: 7.4, textColor: 0, lineColor: 0, lineWidth: 0.2, cellPadding: 1.4, valign: 'middle', overflow: 'linebreak' },
      headStyles: { fillColor: false, textColor: 0, fontStyle: 'normal', fontSize: 7.2 },
      columnStyles: cols,
    });

    // ---- certification, stamp, representative, contact persons, supporting documents, remark
    const third = W / 3;
    const people = (label, list, sep) => list.length ? label + ' ' + list.map(san).join(sep + '\n') : label;
    const contactText = [people('Name:', m.contactNames, ' /'), people('Email:', m.contactEmails, ''), people('Phone:', m.contactPhones, ' /')].join('\n');
    const repText = 'Name: ' + san(m.rep.name) + '\nTitle: ' + san(m.rep.title);
    const support = SUPPORT_HEAD + '\n' + m.support.map((x) => (x.on ? '[ / ] ' : '[    ] ') + x.label).join('\n') + '\n' + SUPPORT_TAIL;
    const blk = [
      [{ content: CERT, colSpan: 3, styles: { halign: 'center', cellPadding: { top: 3, bottom: 3, left: 6, right: 6 } } }],
      ["Contractor's Stamp:", "Contractor's Representative", "Contractor's Contract Person"],
      [{ content: '', styles: { minCellHeight: 34 } }, { content: repText, styles: { cellPadding: { top: 25, bottom: 1.2, left: 1.5, right: 1.5 } } }, { content: contactText }],
      [{ content: support, colSpan: 3 }],
    ];
    if (m.remark) blk.push([{ content: 'Remark:\n' + san(m.remark), colSpan: 3 }]);
    doc.autoTable({
      startY: doc.lastAutoTable.finalY,
      margin: { left: L, right: PW - R, top: 14, bottom: 16 },
      body: blk,
      theme: 'plain',
      rowPageBreak: 'avoid',
      styles: { font: 'helvetica', fontSize: 7.4, textColor: 0, cellPadding: { top: 1, bottom: 1, left: 1.5, right: 1.5 }, valign: 'top', overflow: 'linebreak' },
      columnStyles: { 0: { cellWidth: third }, 1: { cellWidth: third }, 2: { cellWidth: third } },
      didDrawCell: (c) => {
        const x = c.cell.x, yy = c.cell.y, w = c.cell.width, h = c.cell.height;
        doc.setLineWidth(0.2);
        const ri = c.row.index;
        // Borders: an outer box, the line under the headings row and the columns of the signing rows.
        doc.line(x, yy, x, yy + h);
        doc.line(x + w, yy, x + w, yy + h);
        if (ri === 0 || ri === 1 || ri === 3) doc.line(x, yy, x + w, yy);
        if (ri === blk.length - 1) doc.line(x, yy + h, x + w, yy + h);
        if (ri === 4) doc.line(x, yy, x + w, yy);
        if (ri === 2 && c.column.index === 0 && P.stamp) {
          const f = fit(sz.stamp, w - 10, h - 4);
          doc.addImage(P.stamp, fmtOf(P.stamp), x + (w - f.w) / 2, yy + (h - f.h) / 2, f.w, f.h);
        }
        if (ri === 2 && c.column.index === 1) {
          if (P.sig) {
            const f = fit(sz.sig, w - 14, 19);
            doc.addImage(P.sig, fmtOf(P.sig), x + (w - f.w) / 2, yy + 2 + (19 - f.h) / 2, f.w, f.h);
          }
          doc.setLineDashPattern([1, 0.8], 0);
          doc.line(x + 3, yy + 22.5, x + w - 3, yy + 22.5);
          doc.setLineDashPattern([], 0);
        }
      },
    });

    // ---- Section B: always the same, on its own page
    doc.addPage();
    let b = 16;
    const bx = L, bw = W;
    const top = b;
    doc.setFillColor(210, 210, 210);
    doc.rect(bx, b, bw, 7, 'F');
    doc.setLineWidth(0.3);
    doc.line(bx, b + 7, bx + bw, b + 7);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('B. ACCEPTANCE OF WORK (BY ' + san(m.short) + ')', bx + 2, b + 5);
    b += 13;
    doc.setFontSize(9.5);
    const bl = doc.splitTextToSize(B_CERT, bw - 4);
    doc.text(bl, bx + 2, b);
    b += bl.length * LH(9.5) + 4;
    doc.setFontSize(9);
    doc.text('CONTRACTOR EVALUATION', bx + 2, b);
    doc.setLineWidth(0.2);
    doc.line(bx + 2, b + 0.8, bx + 2 + doc.getTextWidth('CONTRACTOR EVALUATION'), b + 0.8);
    // criteria box
    const cx = bx + 112, cw = 66;
    doc.setLineWidth(0.3);
    doc.rect(cx, b - 3.5, cw, 27);
    doc.text('Evaluation guideline criteria:', cx + 2, b);
    doc.setLineWidth(0.2);
    doc.line(cx + 2, b + 0.8, cx + 2 + doc.getTextWidth('Evaluation guideline criteria:'), b + 0.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.6);
    CRITERIA.forEach(([r, t], i) => { const yy = b + 4.4 + i * 3.9; doc.text(san(r), cx + 2, yy); doc.text(': ' + t, cx + 19, yy); });
    doc.setFontSize(9);
    doc.setLineWidth(0.3);
    [['Service Quality/HSE (%)', b + 9], ['Service Timeliness (%)', b + 18]].forEach(([t, yy]) => { doc.text(t, bx + 2, yy); doc.rect(bx + 46, yy - 5.5, 11, 8.5); });
    b += 32;
    doc.text('Remark (if any): ', bx + 2, b);
    doc.setLineWidth(0.2);
    doc.line(bx + 2 + doc.getTextWidth('Remark (if any): '), b + 0.5, bx + 128, b + 0.5);
    b += 10;
    doc.line(bx + 2, b, bx + bw - 2, b);
    b += 10;
    doc.setFont('helvetica', 'bold');
    doc.text('Executive/Engineer', bx + 5, b);
    doc.text('In-Charge', bx + 5, b + 4.4);
    doc.setFont('helvetica', 'normal');
    doc.line(bx + 40, b + 4.4, bx + 95, b + 4.4);
    doc.setFont('helvetica', 'bold');
    doc.text('Signature:', bx + 103, b + 3);
    doc.line(bx + 121, b + 4.4, bx + 152, b + 4.4);
    doc.text('Date:', bx + 157, b + 2);
    doc.line(bx + 166, b + 4.4, bx + bw - 3, b + 4.4);
    b += 10;
    doc.setLineWidth(0.3);
    doc.rect(bx, top, bw, b - top);
    b += 8;
    doc.setFontSize(8);
    doc.text('Note:', bx, b);
    doc.text(B_REV, R, b, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.text(B_NOTE, bx + 2, b + 4);

    // ---- page numbers
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.text('Page ' + i + ' of ' + n, PW / 2, PH - 8, { align: 'center' });
    }
    if (opts && opts.blob) return doc.output('blob');
    doc.save(m.fileName + '.pdf');
    return null;
  }

  // ------------------------------------------------------------ Excel

  function lineCount(text, perLine) {
    return String(text || '').split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0);
  }

  async function xlsx(m, opts) {
    await need('excel');
    const P = m.pics;
    const sz = {};
    for (const k of Object.keys(P)) sz[k] = await imgSize(P[k]);
    const d = m.d;
    const wb = new window.ExcelJS.Workbook();
    wb.creator = 'JCT Hub';
    wb.created = new Date();
    const ws = wb.addWorksheet('JCT', {
      views: [{ showGridLines: false }],
      pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.25, footer: 0.3 } },
    });
    // Seven columns either way; the UNPRICED version spreads the description over the first four.
    ws.columns = m.priced
      ? [{ width: 44 }, { width: 15 }, { width: 10 }, { width: 9 }, { width: 11 }, { width: 11 }, { width: 20 }]
      : [{ width: 26 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 12 }, { width: 12 }, { width: 18 }];
    const NC = 7, LAST = 'G';
    const pxW = (cols) => cols.reduce((t, c) => t + (ws.getColumn(c).width || 9) * 7.2, 0);
    const font = (o) => Object.assign({ name: 'Calibri', size: 10 }, o || {});
    const thin = { style: 'thin', color: { argb: 'FF000000' } };
    const cell = (ref) => ws.getCell(ref);
    const put = (ref, value, f, align) => { const c = cell(ref); c.value = value; c.font = font(f); c.alignment = Object.assign({ vertical: 'top', wrapText: true }, align || {}); return c; };
    const boxRow = (r, c1, c2, opt) => {
      for (let c = c1; c <= c2; c++) {
        const b = {};
        if (!opt || opt.top !== false) b.top = thin;
        if (!opt || opt.bottom !== false) b.bottom = thin;
        if (c === c1 || (opt && opt.all)) b.left = thin;
        if (c === c2 || (opt && opt.all)) b.right = thin;
        ws.getRow(r).getCell(c).border = Object.assign({}, ws.getRow(r).getCell(c).border, b);
      }
    };
    const addPic = (src, size, col, row, maxW, maxH, offX, offY) => {
      if (!src || !size) return;
      const f = fit(size, maxW, maxH);
      const id = wb.addImage({ base64: src, extension: fmtOf(src) === 'JPEG' ? 'jpeg' : 'png' });
      ws.addImage(id, { tl: { col: col + (offX || 0), row: row + (offY || 0) }, ext: { width: f.w, height: f.h }, editAs: 'oneCell' });
    };
    let r = 1;

    // ---- letterhead
    ws.getRow(1).height = 22; ws.getRow(2).height = 22; ws.getRow(3).height = 6;
    addPic(P.clientLogo, sz.clientLogo, 0, 0, 170, 52, 0.05, 0.1);
    addPic(P.contractorLogo, sz.contractorLogo, 6, 0, 140, 44, 0.05, 0.15);
    r = 4;
    ws.mergeCells(`A${r}:D${r}`);
    put(`A${r}`, m.ctr.clientName, { bold: true }, { wrapText: false });
    ws.mergeCells(`E${r}:G${r}`);
    put(`E${r}`, 'Job Completion Ticket (JCT)', { bold: true }, { horizontal: 'right', wrapText: false });
    r += 2;

    // ---- submit to
    put(`A${r}`, 'Submit to:  ' + (m.submit.company || ''), { bold: true, size: 9 }, { wrapText: false });
    r++;
    String(m.submit.address || '').split('\n').forEach((a) => { put(`A${r}`, '                  ' + a, { size: 9 }, { wrapText: false }); r++; });
    put(`A${r}`, '                  Attention: ' + (m.submit.attention || '') + (m.submit.tel ? '     Tel: ' + m.submit.tel : '') + (m.submit.fax ? '     Fax: ' + m.submit.fax : ''), { size: 9 }, { wrapText: false });
    r += 2;

    // ---- reference box
    m.refRows.forEach(([k, v]) => {
      put(`A${r}`, k, { size: 9.5 });
      ws.mergeCells(`B${r}:E${r}`);
      put(`B${r}`, v || '', { size: 9.5 });
      boxRow(r, 1, 1, { all: true });
      boxRow(r, 2, 5);
      ws.getRow(r).height = Math.max(14, lineCount(v, 58) * 12.5 + 2);
      r++;
    });
    r++;
    put(`A${r}`, 'A. NOTICE OF COMPLETION (BY CONTRACTOR)', { bold: true }, { wrapText: false });
    r++;

    // ---- line items
    const hr = r;
    const money = m.cur.code === 'MYR' ? '"RM"#,##0.00' : '"USD "#,##0.00';
    const center = { horizontal: 'center', vertical: 'middle', wrapText: true };
    const heads = m.priced
      ? [[1, 1, HEAD_DESC], [2, 2, 'Price Per Unit'], [3, 3, 'Quantity'], [4, 4, 'Unit'], [5, 5, 'Work Start\nDate'], [6, 6, 'Completion\nDate'], [7, 7, m.valueHead]]
      : [[1, 4, HEAD_DESC], [5, 5, 'Work Start\nDate'], [6, 6, 'Completion\nDate'], [7, 7, 'Remarks']];
    heads.forEach(([c1, c2, t]) => {
      if (c2 > c1) ws.mergeCells(hr, c1, hr, c2);
      const c = ws.getRow(hr).getCell(c1);
      c.value = t; c.font = font({ size: 9 }); c.alignment = center;
      boxRow(hr, c1, c2);
    });
    ws.getRow(hr).height = 48;
    r++;
    const first = r;
    m.rows.forEach((x) => {
      const row = ws.getRow(r);
      if (m.priced) {
        row.getCell(1).value = x.desc;
        if (!blank(x.price)) row.getCell(2).value = Number(x.price);
        if (!blank(x.qty)) row.getCell(3).value = Number(x.qty);
        row.getCell(4).value = x.uom || '';
        row.getCell(5).value = x.start;
        row.getCell(6).value = x.end;
        row.getCell(7).value = { formula: `IF(OR(B${r}="",C${r}=""),"",B${r}*C${r})`, result: x.total };
        row.getCell(2).numFmt = row.getCell(7).numFmt = money;
        for (let c = 1; c <= NC; c++) { row.getCell(c).font = font({ size: 9.5 }); row.getCell(c).alignment = c === 1 ? { vertical: 'middle', wrapText: true } : center; boxRow(r, c, c); }
        row.height = Math.max(26, lineCount(x.desc, 46) * 12.5 + 8);
      } else {
        ws.mergeCells(r, 1, r, 4);
        row.getCell(1).value = x.desc;
        row.getCell(5).value = x.start;
        row.getCell(6).value = x.end;
        row.getCell(7).value = x.remarks;
        [1, 5, 6, 7].forEach((c) => { row.getCell(c).font = font({ size: 9.5 }); row.getCell(c).alignment = c === 1 ? { vertical: 'middle', wrapText: true } : center; });
        boxRow(r, 1, 4); boxRow(r, 5, 5); boxRow(r, 6, 6); boxRow(r, 7, 7);
        row.height = Math.max(20, lineCount(x.desc, 72) * 12.5 + 6);
      }
      r++;
    });
    const last = r - 1;
    if (m.priced) {
      ws.mergeCells(`A${r}:B${r}`);
      put(`A${r}`, 'TOTAL', { bold: true }, { vertical: 'middle' });
      if (m.qtySum !== '') { const qc = cell(`C${r}`); qc.value = { formula: `SUM(C${first}:C${last})`, result: Number(String(m.qtySum).replace(/,/g, '')) }; qc.font = font({ bold: true }); qc.alignment = center; }
      ws.mergeCells(`D${r}:F${r}`);
      const tc = cell(`G${r}`);
      tc.value = { formula: `SUM(G${first}:G${last})`, result: m.total };
      tc.numFmt = money;
      tc.font = font({ bold: true });
      tc.alignment = { horizontal: 'right', vertical: 'middle' };
      boxRow(r, 1, 2); boxRow(r, 3, 3); boxRow(r, 4, 6); boxRow(r, 7, 7);
      ws.getRow(r).height = 18;
      r++;
    }

    // ---- certification
    ws.mergeCells(`A${r}:${LAST}${r}`);
    put(`A${r}`, CERT, { size: 9.5 }, { horizontal: 'center', vertical: 'middle' });
    boxRow(r, 1, NC);
    ws.getRow(r).height = 40;
    r++;

    // ---- stamp / representative / contract person (columns A | B–D | E–G)
    const sp = m.priced ? [[1, 1], [2, 4], [5, 7]] : [[1, 2], [3, 5], [6, 7]];
    const L1 = (a) => String.fromCharCode(64 + a);
    const heads2 = ["Contractor's Stamp:", "Contractor's Representative", "Contractor's Contract Person"];
    sp.forEach(([c1, c2], i) => { if (c2 > c1) ws.mergeCells(r, c1, r, c2); put(`${L1(c1)}${r}`, heads2[i], { size: 9.5 }, { wrapText: false }); boxRow(r, c1, c2); });
    ws.getRow(r).height = 15;
    r++;
    const sr = r;
    for (let k = 0; k < 7; k++) ws.getRow(r + k).height = 15;
    sp.forEach(([c1, c2]) => { ws.mergeCells(sr, c1, sr + 6, c2); });
    // stamp
    const span = ([c1, c2]) => { const out = []; for (let c = c1; c <= c2; c++) out.push(c); return out; };
    addPic(P.stamp, sz.stamp, sp[0][0] - 1, sr - 1, Math.min(150, pxW(span(sp[0])) - 24), 98, 0.2, 0.25);
    // representative: signature, dashed line, name and title
    addPic(P.sig, sz.sig, sp[1][0] - 1, sr - 1, 170, 56, 0.25, 0.1);
    const rc = cell(`${L1(sp[1][0])}${sr}`);
    rc.value = '\n\n\n\n- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -\nName: ' + (m.rep.name || '') + '\nTitle: ' + (m.rep.title || '');
    rc.font = font({ size: 9.5 });
    rc.alignment = { vertical: 'top', wrapText: true };
    // contact persons
    const cc = cell(`${L1(sp[2][0])}${sr}`);
    const people = (label, list, sep) => label + ' ' + list.join(sep + '\n          ');
    cc.value = [people('Name:', m.contactNames, ' /'), people('Email:', m.contactEmails, ''), people('Phone:', m.contactPhones, ' /')].join('\n');
    cc.font = font({ size: 9.5 });
    cc.alignment = { vertical: 'top', wrapText: true };
    sp.forEach(([c1, c2]) => { for (let k = 0; k < 7; k++) boxRow(sr + k, c1, c2, { top: k === 0, bottom: k === 6 }); });
    r += 7;

    // ---- supporting documents and remark
    const supLines = [SUPPORT_HEAD].concat(m.support.map((x) => (x.on ? '[ / ] ' : '[    ] ') + x.label), [SUPPORT_TAIL]);
    ws.mergeCells(`A${r}:${LAST}${r}`);
    put(`A${r}`, supLines.join('\n'), { size: 9.5 });
    boxRow(r, 1, NC);
    ws.getRow(r).height = supLines.length * 12.6 + 4;
    r++;
    if (m.remark) {
      ws.mergeCells(`A${r}:${LAST}${r}`);
      put(`A${r}`, 'Remark:\n' + m.remark, { size: 9.5 });
      boxRow(r, 1, NC);
      ws.getRow(r).height = lineCount('Remark:\n' + m.remark, 110) * 12.6 + 4;
      r++;
    }

    // ---- Section B on a new page
    ws.getRow(r).addPageBreak();
    r += 2;
    const bTop = r;
    ws.mergeCells(`A${r}:${LAST}${r}`);
    put(`A${r}`, 'B. ACCEPTANCE OF WORK (BY ' + m.short + ')', { bold: true, size: 11 }, { vertical: 'middle' });
    cell(`A${r}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD2D2D2' } };
    ws.getRow(r).height = 20;
    r++;
    ws.mergeCells(`A${r}:${LAST}${r}`);
    put(`A${r}`, B_CERT, { bold: true, size: 10.5 }, { vertical: 'middle' });
    ws.getRow(r).height = 36;
    r += 2;
    put(`A${r}`, 'CONTRACTOR EVALUATION', { bold: true, underline: true }, { wrapText: false });
    ws.mergeCells(`E${r}:G${r}`);
    put(`E${r}`, 'Evaluation guideline criteria:', { bold: true, underline: true }, { wrapText: false });
    const critTop = r;
    r++;
    CRITERIA.forEach(([a, t], i) => {
      ws.mergeCells(`E${r + i}:G${r + i}`);
      put(`E${r + i}`, a + ' : ' + t, { size: 9.5 }, { wrapText: false });
    });
    put(`A${r + 1}`, 'Service Quality/HSE (%)', {}, { vertical: 'middle', wrapText: false });
    put(`A${r + 3}`, 'Service Timeliness (%)', {}, { vertical: 'middle', wrapText: false });
    [r + 1, r + 3].forEach((rr) => { cell(`B${rr}`).border = { top: thin, left: thin, bottom: thin, right: thin }; ws.getRow(rr).height = 20; });
    for (let k = critTop; k < r + CRITERIA.length; k++) boxRow(k, 5, 7, { top: k === critTop, bottom: k === r + CRITERIA.length - 1 });
    r += CRITERIA.length + 1;
    put(`A${r}`, 'Remark (if any): _______________________________________________________________', {}, { wrapText: false });
    r += 2;
    put(`A${r}`, '______________________________________________________________________________________________', {}, { wrapText: false });
    r += 2;
    put(`A${r}`, 'Executive/Engineer\nIn-Charge     ______________________', { bold: true });
    ws.getRow(r).height = 28;
    ws.mergeCells(`B${r}:D${r}`);
    put(`B${r}`, '       Signature: ________________', { bold: true }, { vertical: 'bottom', wrapText: false });
    ws.mergeCells(`E${r}:G${r}`);
    put(`E${r}`, 'Date: ____________________', { bold: true }, { vertical: 'bottom', wrapText: false });
    r++;
    for (let k = bTop; k <= r; k++) {
      ws.getRow(k).getCell(1).border = Object.assign({}, ws.getRow(k).getCell(1).border, { left: thin });
      ws.getRow(k).getCell(NC).border = Object.assign({}, ws.getRow(k).getCell(NC).border, { right: thin });
    }
    boxRow(bTop, 1, NC, { bottom: false });
    boxRow(r, 1, NC, { top: false });
    r += 2;
    put(`A${r}`, 'Note:', { bold: true, size: 9 }, { wrapText: false });
    ws.mergeCells(`E${r}:G${r}`);
    put(`E${r}`, B_REV, { bold: true, size: 9 }, { horizontal: 'right', wrapText: false });
    r++;
    put(`A${r}`, '  ' + B_NOTE, { size: 9 }, { wrapText: false });

    ws.pageSetup.printArea = `A1:${LAST}${r}`;
    ws.headerFooter.oddFooter = '&C&9Page &P';
    void d;
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    if (opts && opts.blob) return blob;
    saveBlob(blob, m.fileName + '.xlsx');
    return null;
  }

  // ------------------------------------------------------------ on-screen preview

  function esc(v) {
    return String(v === null || v === undefined ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  const br = (v) => esc(v).replace(/\n/g, '<br>');
  const im = (src, cls) => (src ? `<img class="${cls}" src="${esc(src)}" alt="">` : `<span class="${cls} noimg"></span>`);

  function html(m) {
    const P = m.pics;
    const s = m.submit;
    const items = m.priced
      ? `<thead><tr><th class="wd">${br(HEAD_DESC)}</th><th>Price Per Unit</th><th>Quantity</th><th>Unit</th><th>Work Start Date</th><th>Completion Date</th><th>${br(m.valueHead)}</th></tr></thead>
        <tbody>${m.rows.map((r) => `<tr><td class="wd">${br(r.desc)}</td><td>${esc(r.priceText)}</td><td>${esc(r.qtyText)}</td><td>${esc(r.uom)}</td><td>${esc(r.start)}</td><td>${esc(r.end)}</td><td>${esc(r.totalText)}</td></tr>`).join('')}
          <tr class="tot"><td colspan="2"><b>TOTAL</b></td><td><b>${esc(m.qtySum)}</b></td><td colspan="3"></td><td class="r"><b>${esc(m.totalText)}</b></td></tr></tbody>`
      : `<thead><tr><th class="wd">${br(HEAD_DESC)}</th><th>Work Start Date</th><th>Completion Date</th><th>Remarks</th></tr></thead>
        <tbody>${m.rows.map((r) => `<tr><td class="wd">${br(r.desc)}</td><td>${esc(r.start)}</td><td>${esc(r.end)}</td><td>${esc(r.remarks)}</td></tr>`).join('')}</tbody>`;
    const people = (label, list, sep) => `<div class="pp"><span>${label}</span><span>${list.map(esc).join(sep + '<br>')}</span></div>`;
    return `<div class="jdoc">
      <div class="paper jct">
        <div class="j-logos">${im(P.clientLogo, 'lg-client')}${im(P.contractorLogo, 'lg-ctr')}</div>
        <div class="j-title"><b>${esc(m.ctr.clientName)}</b><b>Job Completion Ticket (JCT)</b></div>
        <div class="j-to"><b>Submit to:</b><div><b>${esc(s.company)}</b><br>${br(s.address)}<br>Attention: ${esc(s.attention)}${s.tel ? ' &nbsp; Tel: ' + esc(s.tel) : ''}${s.fax ? ' &nbsp; Fax: ' + esc(s.fax) : ''}</div></div>
        <table class="j-ref"><tbody>${m.refRows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${br(v)}</td></tr>`).join('')}</tbody></table>
        <div class="j-sec">A. NOTICE OF COMPLETION (BY CONTRACTOR)</div>
        <table class="j-items ${m.priced ? 'priced' : 'unpriced'}">${items}</table>
        <table class="j-sign"><tbody>
          <tr><td colspan="3" class="cert">${esc(CERT)}</td></tr>
          <tr class="hd"><td>Contractor's Stamp:</td><td>Contractor's Representative</td><td>Contractor's Contract Person</td></tr>
          <tr class="bd"><td class="stamp">${im(P.stamp, 'st')}</td>
            <td class="rep">${im(P.sig, 'sg')}<div class="dash"></div>Name: ${esc(m.rep.name)}<br>Title: ${esc(m.rep.title)}</td>
            <td class="cp">${people('Name:', m.contactNames, ' /')}${people('Email:', m.contactEmails, '')}${people('Phone:', m.contactPhones, ' /')}</td></tr>
          <tr><td colspan="3">${esc(SUPPORT_HEAD)}<br>${m.support.map((x) => `[${x.on ? ' / ' : '&nbsp;&nbsp;&nbsp;&nbsp;'}] ${esc(x.label)}`).join('<br>')}<br>${esc(SUPPORT_TAIL)}</td></tr>
          ${m.remark ? `<tr><td colspan="3"><b>Remark:</b><br>${br(m.remark)}</td></tr>` : ''}
        </tbody></table>
      </div>
      <div class="paper jct pb">
        <div class="b-box">
          <div class="b-h">B. ACCEPTANCE OF WORK (BY ${esc(m.short)})</div>
          <p class="b-cert">${esc(B_CERT)}</p>
          <div class="b-eval"><div><u><b>CONTRACTOR EVALUATION</b></u>
              <div class="b-sc"><span>Service Quality/HSE (%)</span><i></i></div><div class="b-sc"><span>Service Timeliness (%)</span><i></i></div></div>
            <div class="b-crit"><u><b>Evaluation guideline criteria:</b></u>${CRITERIA.map(([a, t]) => `<div><span>${esc(a)}</span>: ${esc(t)}</div>`).join('')}</div></div>
          <div class="b-line">Remark (if any): <span></span></div><div class="b-line full"><span></span></div>
          <div class="b-signs"><b>Executive/Engineer<br>In-Charge</b><span class="ln"></span><b>Signature:</b><span class="ln s"></span><b>Date:</b><span class="ln s"></span></div>
        </div>
        <div class="b-note"><div><b>Note:</b><br>&nbsp;${esc(B_NOTE)}</div><b>${esc(B_REV)}</b></div>
      </div></div>`;
  }

  window.Docs = { model, picIds, pdf, xlsx, html, need, saveBlob, shortDate, imgSize };
})();
