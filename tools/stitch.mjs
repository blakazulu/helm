// Joins the part files under page/ into the page text, byte for byte.
// node tools/stitch.mjs [--out <file>] [--root <dir>]  (stdout without --out)
// The repo root is found from this script's place, so any working folder works; --out is relative to it. --root points at another tree (tests).
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export function partList(root) {
  const pageDir = join(root, 'page');
  const listed = readFileSync(join(pageDir, 'order.txt'), 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  const seen = new Set();
  for (const p of listed) {
    if (p.startsWith('/') || isAbsolute(p) || p.split(/[\\/]/).includes('..')) throw new Error(`page/${p} must stay inside page/`);
    if (seen.has(p)) throw new Error(`page/${p} is listed twice in order.txt`);
    seen.add(p);
  }
  for (const p of listed) {
    if (!existsSync(join(pageDir, p))) throw new Error(`page/${p} is listed in order.txt but missing`);
  }
  const set = new Set(listed);
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [relative(pageDir, join(dir, e.name)).split(sep).join('/')]);
  for (const f of walk(pageDir)) {
    if (f !== 'order.txt' && !set.has(f)) throw new Error(`page/${f} is not listed in order.txt`);
  }
  return listed;
}

export function stitch(root) {
  const bufs = partList(root).map((p) => {
    const b = readFileSync(join(root, 'page', p));
    if (b.length === 0 || b[b.length - 1] !== 0x0a) throw new Error(`page/${p} does not end with a newline`);
    return b;
  });
  return Buffer.concat(bufs).toString('utf8');
}

export function assertNoHelmHtml(root) {
  if (existsSync(join(root, 'helm.html'))) {
    throw new Error('helm.html must not exist: the page is built from page/ (see page/order.txt)');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const i = process.argv.indexOf('--out');
    const out = i > -1 ? process.argv[i + 1] : null;
    const r = process.argv.indexOf('--root');
    const root = r > -1 ? resolve(process.argv[r + 1]) : resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const text = stitch(root);
    if (out) writeFileSync(out, text);
    else process.stdout.write(text);
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    process.exit(1);
  }
}
