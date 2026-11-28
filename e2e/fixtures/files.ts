import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/** Committed sample files (tiny): a Word document with headings and a workbook with two sheets. */
export const FIXTURE_FILES = path.join(__dirname, 'files');

/**
 * A small valid PDF, one page per entry: the first string is a title (Helvetica Bold), the rest are lines.
 * Text is plain ASCII, so search results are exact.
 */
export function minimalPdf(pages: string[][]): Buffer {
  const pe = (s: string) => s.replace(/[\\()]/g, (m) => '\\' + m);
  const objs: string[] = [];
  const n = pages.length;
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] /Count ${n} >>`;
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  pages.forEach(([title, ...lines], i) => {
    const s =
      `BT /F2 22 Tf 60 720 Td (${pe(title)}) Tj ET\n` +
      `BT /F1 11 Tf 16 TL 60 686 Td ${lines.map((l) => `(${pe(l)}) Tj T*`).join(' ')} ET`;
    objs[5 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`;
    objs[6 + i * 2] = `<< /Length ${s.length} >>\nstream\n${s}\nendstream`;
  });
  let out = '%PDF-1.4\n';
  const at: number[] = [];
  for (let i = 1; i < objs.length; i++) {
    at[i] = out.length;
    out += `${i} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const x = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + at.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** Three pages; "revenue" appears once on page 1 and twice on page 2, never on page 3. */
export const PDF_PAGES = [
  ['Alpha report', 'Revenue grew this quarter.', 'Costs held steady.'],
  ['Revenue by region', 'North revenue was strong.', 'South was flat.'],
  ['Outlook', 'Nothing else to find here.'],
];

/**
 * A CSV with 1,500 data rows: quoted commas ("Harbor, Inc."), doubled quotes and a line break inside a
 * quoted field (row 2). Seats grow with the row number, so sorting by Seats is easy to check.
 */
export function csvFixture(): string {
  const rows = ['Customer,Company,Seats,Notes'];
  for (let i = 0; i < 1500; i++) {
    const company = i === 0 ? '"Harbor, Inc."' : `Company ${i}`;
    const notes = i === 1 ? '"line one\nline two"' : i === 2 ? '"said ""hi"""' : '';
    rows.push(`C-${1000 + i},${company},${i + 1},${notes}`);
  }
  return rows.join('\r\n') + '\r\n';
}

/**
 * An HTML page whose script reports what it can reach into #out. With scripts off it must never run; with
 * scripts on it must find no Tauri global API, no parent document and no storage, and its attempt to have
 * Helm write `target` (through Tauri's IPC, which the frame can see in the app) must get no answer, and so must
 * its attempt to take queued channel data (terminal output) by id.
 */
export function htmlProbe(target: string, navigate = false) {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Probe page</title></head>
<body>
<h1>Probe</h1>
<p id="out">scripts did not run</p>
<button id="b" onclick="document.getElementById('out').textContent='handler ran'">Press</button>
<script>
const r = { ran: true };
try { r.tauri = typeof window.__TAURI__; } catch (e) { r.tauri = 'error'; }
try { void parent.document.title; r.parent = 'open'; } catch (e) { r.parent = 'blocked'; }
try { localStorage.getItem('x'); r.storage = 'open'; } catch (e) { r.storage = 'blocked'; }
const show = () => { document.getElementById('out').textContent = JSON.stringify(r); };
try {
  const i = window.__TAURI_INTERNALS__;
  if (!i || !i.invoke) r.invoke = 'none';
  else {
    r.invoke = 'pending';
    i.invoke('helm_write_file', { path: ${JSON.stringify(target)}, data: 'written by a preview' })
      .then(() => { r.invoke = 'answered'; show(); }, (e) => { r.invoke = 'rejected'; show(); });
    setTimeout(() => { if (r.invoke === 'pending') { r.invoke = 'no answer'; show(); } }, 2000);
    // queued channel data (terminal output of 8 KB and more) by its sequential ids
    r.channel = 'pending';
    let left = 60, got = 0;
    for (let id = 0; id < 60; id++)
      i.invoke('plugin:__TAURI_CHANNEL__|fetch', null, { headers: { 'Tauri-Channel-Id': String(id) } })
        .then(() => { got++; }, () => {})
        .finally(() => { if (--left === 0) { r.channel = got ? 'stolen' : 'refused'; show(); } });
    setTimeout(() => { if (r.channel === 'pending') { r.channel = 'no answer'; show(); } }, 2000);
  }
} catch (e) { r.invoke = 'threw'; }
show();
${navigate ? `setTimeout(() => { location.href = 'https://example.invalid/href'; }, 4000);
setTimeout(() => {
  const m = document.createElement('meta');
  m.httpEquiv = 'refresh';
  m.content = '0;url=https://example.invalid/refresh';
  document.head.append(m);
}, 6000);` : ''}
</script>
</body>
</html>
`;
}

/**
 * A "zip bomb" Word or Excel file: a valid zip whose main part inflates from a few hundred KB to 210 MB of
 * zeros (over the 200 MB preview limit). Built in memory, never written large.
 */
export function zipBomb(kind: 'docx' | 'xlsx'): Buffer {
  const files: [string, Buffer, boolean][] = [
    ['[Content_Types].xml', Buffer.from('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'), false],
    [kind === 'docx' ? 'word/document.xml' : 'xl/worksheets/sheet1.xml', Buffer.alloc(210 * 1048576), true],
  ];
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let off = 0;
  for (const [name, data, deflate] of files) {
    const nm = Buffer.from(name);
    const body = deflate ? zlib.deflateRawSync(data, { level: 9 }) : data;
    const crc = zlib.crc32(data);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(deflate ? 8 : 0, 8);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nm.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(deflate ? 8 : 0, 10);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, nm, body);
    central.push(c, nm);
    off += 30 + nm.length + body.length;
  }
  const cl = central.reduce((a, b) => a + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cl, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, ...central, end]);
}

/** A CSV with 200,000 columns: a header row and one row of numbers. */
export function wideCsv(): string {
  const n = 200_000;
  return Array.from({ length: n }, (_, i) => 'c' + i).join(',') + '\n' + Array.from({ length: n }, (_, i) => String(i % 10)).join(',') + '\n';
}

/** Writes every preview sample into `dir` and returns their paths. */
export function writePreviewFiles(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  const p = (n: string) => path.join(dir, n);
  fs.writeFileSync(p('report.pdf'), minimalPdf(PDF_PAGES));
  fs.copyFileSync(path.join(FIXTURE_FILES, 'contract.docx'), p('contract.docx'));
  fs.copyFileSync(path.join(FIXTURE_FILES, 'two-sheets.xlsx'), p('two-sheets.xlsx'));
  fs.writeFileSync(p('probe.html'), htmlProbe(p('pwned.txt'), true));
  fs.writeFileSync(p('bomb.docx'), zipBomb('docx'));
  fs.writeFileSync(p('bomb.xlsx'), zipBomb('xlsx'));
  fs.writeFileSync(p('wide.csv'), wideCsv());
  fs.writeFileSync(p('people.csv'), csvFixture());
  return {
    pdf: p('report.pdf'),
    docx: p('contract.docx'),
    xlsx: p('two-sheets.xlsx'),
    html: p('probe.html'),
    pwned: p('pwned.txt'),
    bombDocx: p('bomb.docx'),
    bombXlsx: p('bomb.xlsx'),
    wide: p('wide.csv'),
    csv: p('people.csv'),
  };
}
