#!/usr/bin/env node
/**
 * Opt-in git pre-push hook that runs the full e2e suite (npm run e2e:full) before every push.
 * Never installed automatically.
 *
 *   npm run hooks:install              install (refuses to replace a pre-push hook it did not write)
 *   npm run hooks:install -- --remove  remove it again
 *
 * Skip it once with `git push --no-verify`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { join, resolve } from 'node:path';

const MARK = '# helm: e2e pre-push hook (e2e/hooks/install.mjs)';
const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const hooks = resolve(root, execFileSync('git', ['rev-parse', '--git-path', 'hooks'], { cwd: root, encoding: 'utf8' }).trim());
const file = join(hooks, 'pre-push');
const ours = existsSync(file) && readFileSync(file, 'utf8').includes(MARK);

if (process.argv.includes('--remove')) {
  if (ours) { rmSync(file); console.log(`Removed ${file}`); }
  else console.log(existsSync(file) ? `${file} was not written by this script; left alone.` : 'No pre-push hook installed.');
  process.exit(0);
}
if (existsSync(file) && !ours) {
  console.error(`${file} already exists and was not written by this script; not replacing it.`);
  process.exit(1);
}
writeFileSync(file, `#!/bin/sh
${MARK}
# Runs the full end-to-end suite before a push. Skip once: git push --no-verify
cd "$(git rev-parse --show-toplevel)/e2e" || exit 1
echo "pre-push: npm run e2e:full (skip with git push --no-verify)"
npm run e2e:full
`);
try { chmodSync(file, 0o755); } catch {}
console.log(`Installed ${file}: every git push runs npm run e2e:full first. Remove: npm run hooks:install -- --remove`);
