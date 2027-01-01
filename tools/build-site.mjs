// Builds the website's demo: site/demo/index.html is the page (stitched from page/, see tools/stitch.mjs) in a full
// document (like build-web.ps1), with site-before.js in front of it and site-scene.js after it, plus a copy of lib/.
// Netlify runs this on every deploy (netlify.toml), so the demo on the site is always the current page. site/demo/ is git-ignored.
// Run: node tools/build-site.mjs
import { realpathSync } from 'node:fs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDrift } from './drift-file.mjs';
import { stitch } from './stitch.mjs';

const TOOLS = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(TOOLS, '..');

/** What site-before.js and site-scene.js use in the page (page/), as it is written there. */
export const NEEDS = [
  'function startDemo(){',
  'function closeTile(t,nova){',
  'function createTerm({',
  'function openAgent(cwd,{',
  'function setCollapsed(c){',
  'function ckCycle(instant){',
  'const tiles=[]',
  'const dfull=',
  'DEMO_ROOT',
  'canvas-terminal-onboarded',
  "'ck-tray",
  "className='banner'",
];

/** Throws when the page lost something the scripts use, so a rename stops the deploy instead of breaking the demo. */
export function checkSource(html) {
  const missing = NEEDS.filter((n) => !html.includes(n));
  if (missing.length) throw new Error('the page no longer has: ' + missing.join(', '));
}

/** The app keeps its old data folder, so that nobody loses their notes. The demo only shows a made-up path, with today's name. */
export const demoName = (html) => html.replaceAll('Documents\\\\Helm\\\\Memory', 'Documents\\\\Nova\\\\Memory');

export function wrap(html, before, scene) {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<meta name="robots" content="noindex"></head><body>'
    + `<script>${before}</script>${html}<script>${scene}</script></body></html>`;
}

/** build() empties its folder first. Only site/demo, or `demo` in a test's own temp folder (nova-site-...), may be. */
export function checkOut(out) {
  const target = resolve(out);
  const parts = relative(tmpdir(), target).split(sep);
  const test = parts.length === 2 && parts[0].startsWith('nova-site-') && parts[1] === 'demo';
  if (target !== join(ROOT, 'site', 'demo') && !test) {
    throw new Error('refusing to write to ' + target + ': it is not site/demo');
  }
  return target;
}

/** Was this file started directly? Real paths, so a linked folder does not make it skip the build without a word. */
export function startedAs(script) {
  if (!script) return false;
  try { return realpathSync(script) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
}

/** Builds the demo from `root` into `out` (see checkOut). */
export async function build({ root, out }) {
  const target = checkOut(out);
  const html = stitch(root);
  checkSource(html);
  const before = await readFile(join(TOOLS, 'site-before.js'), 'utf8');
  const scene = await readFile(join(TOOLS, 'site-scene.js'), 'utf8');
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  /* its README is about this repo, not for visitors. The licenses go along */
  await cp(join(root, 'lib'), join(target, 'lib'), { recursive: true, filter: (f) => !/[\\/]README\.md$/i.test(f) });
  await writeFile(join(target, 'index.html'), wrap(demoName(html), before, scene));
}

if (startedAs(process.argv[1])) {
  const out = join(ROOT, 'site', 'demo');
  try {
    checkDrift(ROOT);
    await build({ root: ROOT, out });
    console.log('Built ' + out);
  } catch (e) {
    console.error('Could not build the demo: ' + e.message);
    process.exit(1);
  }
}
