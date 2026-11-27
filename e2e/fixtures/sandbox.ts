import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * A throwaway folder the app uses as its sidebar root in sandbox mode:
 *
 * - `alpha`: git project; `README.md` and `src/app.js` committed, then
 *   `README.md` modified and `notes.txt` left untracked.
 * - `beta`: clean git project (`index.html` and a `package.json` with a `hi`
 *   script committed).
 * - `notes`: plain folder (`todo.md`), not a git project.
 *
 * It lives in the temp folder, never under C:\Code or the user's profile data.
 */
export function makeSandbox(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'helm-e2e-'));
  const write = (rel: string, text: string) => {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, text);
  };

  write('alpha/README.md', '# Alpha\n\nA test project.\n');
  write('alpha/src/app.js', "console.log('alpha');\n");
  repo(path.join(root, 'alpha'));
  write('alpha/README.md', '# Alpha\n\nA test project, changed.\n');
  write('alpha/notes.txt', 'not tracked yet\n');

  write('beta/index.html', '<h1>Beta</h1>\n');
  const pkg = { name: 'beta', private: true, scripts: { hi: `node -e "console.log('hi-e2e')"` } };
  write('beta/package.json', JSON.stringify(pkg, null, 2) + '\n');
  repo(path.join(root, 'beta'));

  write('notes/todo.md', '- write tests\n');
  return root;
}

/**
 * git without the user's or the system's git config (no global hooks,
 * templates, signing or aliases), so the fixture is the same on every machine.
 */
const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
};

/** git init + one commit of everything in `dir`, with a local identity. */
function repo(dir: string) {
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: dir, stdio: 'pipe', windowsHide: true, env: GIT_ENV });
  git('init', '--quiet', '--initial-branch=main');
  git('config', 'user.name', 'Helm E2E');
  git('config', 'user.email', 'e2e@helm.invalid');
  git('config', 'core.autocrlf', 'false');
  git('config', 'commit.gpgsign', 'false');
  git('add', '-A');
  // A throwaway fixture repo: hooks have no business here.
  git('commit', '--quiet', '--no-verify', '-m', 'first commit');
}

/**
 * Deletes a sandbox. Stop its app first (`stop()` from launchApp waits until
 * every process that used the sandbox has exited). What can still hold a file
 * for a moment after that is Windows itself (Defender or the search indexer
 * looking at new files), so EBUSY, EPERM and ENOTEMPTY are retried for about 5 s.
 *
 * The promise form on purpose: Node 24's `fs.rmSync` ignores `maxRetries` and
 * fails on the first locked file (it then names the root folder, not the file).
 */
export async function removeSandbox(root: string) {
  await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
