// A stand-in for Nova's installer in the update tests (NOVA_UPDATE_RUN, sandbox mode only).
// Nova runs it as: node fake-installer.mjs <downloaded file> <the installer's arguments>.
// It writes what it was given to <sandbox>/installer-args.json (the folder in NOVA_E2E_ROOT), keeps running for
// FAKE_INSTALLER_HOLD_MS (to show it outlives Nova), and exits 0.
import fs from 'node:fs';
import path from 'node:path';

const [file, ...args] = process.argv.slice(2);
const root = process.env.NOVA_E2E_ROOT;
if (root) {
  fs.writeFileSync(
    path.join(root, 'installer-args.json'),
    JSON.stringify({ file, args, pid: process.pid, parent: process.ppid, at: Date.now() }),
  );
}
setTimeout(() => process.exit(0), Number(process.env.FAKE_INSTALLER_HOLD_MS ?? 0));
