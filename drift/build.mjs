// Makes lib/drift/: drift.js (one classic script that defines NovaDrift, with three, the game, its CSS and the font inside),
// the hash of what it was made from (tools/drift-file.mjs compares it) and the licenses of what is inside.
// The four files are in Git, so only someone who changes the game needs this: cd drift; npm install; node build.mjs
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { driftHash } from '../tools/drift-file.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const OUT = join(ROOT, 'lib', 'drift');

/* the packages of drift/package.json; esbuild is loaded only now, so that a missing one is said in words */
const esbuild = await import('esbuild').catch((e) => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });
if (!esbuild || !['three', '@fontsource/barlow-condensed'].every((p) => existsSync(join(HERE, 'node_modules', p, 'package.json')))) {
  console.error('Run npm install in drift/ first');
  process.exit(1);
}

/* taken before the build: a source saved while it runs then counts as newer than the file */
const hash = driftHash(ROOT);
mkdirSync(OUT, { recursive: true });
await esbuild.build({
  absWorkingDir: HERE,
  entryPoints: ['src/index.js'],
  outfile: join(OUT, 'drift.js'),
  bundle: true,
  format: 'iife',
  globalName: 'NovaDrift',
  target: 'chrome120',
  minify: true,
  loader: { '.css': 'text', '.woff2': 'binary', '.webp': 'dataurl' },
});
copyFileSync(join(HERE, 'node_modules', 'three', 'LICENSE'), join(OUT, 'LICENSE-three'));
copyFileSync(join(HERE, 'node_modules', '@fontsource', 'barlow-condensed', 'LICENSE'), join(OUT, 'LICENSE-barlow-condensed'));
writeFileSync(join(OUT, 'source.sha256'), hash + '\n');
console.log(`Built lib/drift/drift.js (${Math.ceil(statSync(join(OUT, 'drift.js')).size / 1024)} KB)`);
