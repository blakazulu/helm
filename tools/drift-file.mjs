// Is lib/drift/drift.js made from the sources in drift/ as they are now? It is in Git because Nova, its preview and its
// website are built with Node alone, with no npm install, so nothing else would notice that it is old.
// node tools/drift-file.mjs  (says so and ends with 1 when it is older, or not there)
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** One hash for all that the built file is made from: drift/src/, the build script and the lock file (three and the font). */
export function driftHash(root) {
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [relative(root, join(dir, e.name)).split(sep).join('/')]);
  const hash = createHash('sha256');
  for (const f of [...walk(join(root, 'drift', 'src')), 'drift/build.mjs', 'drift/package-lock.json'].sort()) {
    /* latin1 keeps every byte. A checkout with CRLF is still the same source */
    hash.update(f + '\0').update(readFileSync(join(root, f), 'latin1').replaceAll('\r\n', '\n') + '\0', 'latin1');
  }
  return hash.digest('hex');
}

/** Throws when the built file is not there, or not the one these sources make. */
export function checkDrift(root) {
  const file = join(root, 'lib', 'drift', 'source.sha256');
  if (!existsSync(join(root, 'lib', 'drift', 'drift.js')) || !existsSync(file) || readFileSync(file, 'utf8').trim() !== driftHash(root)) {
    throw new Error('lib/drift/drift.js is older than its sources. Run node drift/build.mjs');
  }
}

/* real paths, so a linked folder cannot make it skip the check and still exit 0 */
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    checkDrift(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    process.exit(1);
  }
}
