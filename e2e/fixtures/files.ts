import fs from 'node:fs';
import path from 'node:path';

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
 * Helm write `target` (through Tauri's IPC, which the frame can see in the app) must get no answer.
 */
export function htmlProbe(target: string) {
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
  }
} catch (e) { r.invoke = 'threw'; }
show();
</script>
</body>
</html>
`;
}

/** Writes every preview sample into `dir` and returns their paths. */
export function writePreviewFiles(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  const p = (n: string) => path.join(dir, n);
  fs.writeFileSync(p('report.pdf'), minimalPdf(PDF_PAGES));
  fs.copyFileSync(path.join(FIXTURE_FILES, 'contract.docx'), p('contract.docx'));
  fs.copyFileSync(path.join(FIXTURE_FILES, 'two-sheets.xlsx'), p('two-sheets.xlsx'));
  fs.writeFileSync(p('probe.html'), htmlProbe(p('pwned.txt')));
  fs.writeFileSync(p('people.csv'), csvFixture());
  return {
    pdf: p('report.pdf'),
    docx: p('contract.docx'),
    xlsx: p('two-sheets.xlsx'),
    html: p('probe.html'),
    pwned: p('pwned.txt'),
    csv: p('people.csv'),
  };
}
