#!/usr/bin/env node
/**
 * A fake adb for the end-to-end tests (Helm runs it through HELM_E2E_ADB in sandbox mode, never the real adb).
 * One USB phone is always attached; `pair` and `connect` add a Wi-Fi one. State lives in FAKE_ADB_DIR
 * (the sandbox), and every call is appended to calls.log there without the pairing code.
 */
import fs from 'node:fs';
import path from 'node:path';

const dir = process.env.FAKE_ADB_DIR || path.join(process.cwd(), '.adb');
fs.mkdirSync(dir, { recursive: true });
const stateFile = path.join(dir, 'state.json');
const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : { wifi: [] };
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state));
let args = process.argv.slice(2);
let serial = null;
if (args[0] === '-s') {
  serial = args[1];
  args = args.slice(2);
}
const logged = args[0] === 'pair' ? ['pair', args[1], '<code>'] : args;
fs.appendFileSync(path.join(dir, 'calls.log'), JSON.stringify({ serial, args: logged }) + '\n');
const out = (s) => process.stdout.write(s.replace(/\n/g, '\r\n'));

switch (args[0]) {
  case 'version':
    out('Android Debug Bridge version 1.0.41\nVersion 35.0.2-12147458\nInstalled as fake\n');
    break;
  case 'devices':
    out('List of devices attached\n');
    out('3A281FDJH00B3K         device usb:1-4 product:husky model:Pixel_8_Pro device:husky transport_id:1\n');
    for (const h of state.wifi) out(`${h.padEnd(22)} device product:dm1q model:Galaxy_S23 device:dm1q transport_id:2\n`);
    out('\n');
    break;
  case 'pair':
    if (/^\d{6}$/.test(args[2] || '')) out(`Successfully paired to ${args[1]} [guid=adb-fake]\n`);
    else {
      out('Failed: Wrong password or connection was dropped.\n');
      process.exitCode = 1;
    }
    break;
  case 'connect':
    if (!state.wifi.includes(args[1])) state.wifi.push(args[1]);
    save();
    out(`connected to ${args[1]}\n`);
    break;
  case 'disconnect':
    state.wifi = state.wifi.filter((h) => h !== args[1]);
    save();
    out(`disconnected ${args[1]}\n`);
    break;
  case 'install':
    out('Performing Streamed Install\nSuccess\n');
    break;
  case 'pull': {
    // Helm names the file it pulls into (never a folder)
    const dest = args[2];
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, 'pulled from the fake phone\n');
    out(`${args[1]}: 1 file pulled, 0 skipped. 0.1 MB/s (26 bytes in 0.001s)\n`);
    break;
  }
  case 'shell':
    if (args[1] === 'dumpsys') out('Current Battery Service state:\n  AC powered: false\n  level: 82\n  scale: 100\n');
    else if (args[1] === 'ls')
      out('/sdcard/DCIM/Camera:\ntotal 8\n-rw-rw---- 1 u0_a312 media_rw 3456789 2026-11-27 10:15 PXL_20261127_101532.jpg\n\n/sdcard/Download:\n-rw-rw---- 1 u0_a312 media_rw 12288 2026-11-27 12:20 crash-report-1127.txt\n');
    break;
  case 'logcat': {
    let n = 0;
    const tick = () => out(`11-27 11:45:${String(n++ % 60).padStart(2, '0')}.000 24811 24846 I FakeApp: logcat line ${n}\n`);
    tick();
    setInterval(tick, 300);
    break;
  }
  default:
    out(`fake adb: unknown command ${args.join(' ')}\n`);
    process.exitCode = 1;
}
