#!/usr/bin/env node
/**
 * Output as fast as a terminal will take it, for the stress runs (e2e/stress).
 * Usage: node flood.mjs <mode> <count>
 *   lines   <count> short numbered lines
 *   color   <count> 200-column lines in 24-bit ANSI colors
 *   unicode <count> lines of Hebrew (right to left), CJK (wide), combining marks and box drawing
 *   nolf    <count> kilobytes of text with no line break at all
 *   invalid <count> lines with bytes that are not UTF-8 (lone continuation bytes, cut sequences)
 *   mixed   all of the above in turn, <count> rounds
 *   slow    <count> log lines, one every 200 to 1200 ms, with a burst of 2,000 lines every 40th
 * Prints "flood-done <mode>" at the end (once all output has been handed to the terminal).
 */
const [mode = 'lines', countArg = '100000'] = process.argv.slice(2);
const count = Number(countArg);
const out = process.stdout;

function write(s) {
  return out.write(s) ? Promise.resolve() : new Promise((r) => out.once('drain', r));
}

const HEB = 'שלום עולם, זו שורה בעברית עם מספרים 12345 וסימנים. ';
const CJK = '終端機壓力測試，寬字元：漢字かなカナ한국어 ';
const COMB = 'é ä õ ñ ';
const BOX = '┌─┬─┐│ ├─┼─┤└─┴─┘ ';

async function chunked(n, line) {
  let buf = '';
  for (let i = 0; i < n; i++) {
    buf += line(i);
    if (buf.length > 64 * 1024) {
      await write(buf);
      buf = '';
    }
  }
  if (buf) await write(buf);
}

const modes = {
  lines: (n) => chunked(n, (i) => `flood line ${i}\r\n`),
  color: (n) =>
    chunked(n, (i) => {
      let s = '';
      for (let c = 0; c < 20; c++) s += `\x1b[38;2;${(i * 7 + c * 13) % 256};${(c * 31) % 256};${(i + c * 5) % 256}m${String(i).padStart(9, '0')} `;
      return s + '\x1b[0m\r\n';
    }),
  unicode: (n) => chunked(n, (i) => `${i} ${HEB}${CJK}${COMB}${BOX}\r\n`),
  nolf: async (kb) => {
    const block = 'x'.repeat(1023) + '.';
    for (let i = 0; i < kb; i++) await write(block);
    await write('\r\n');
  },
  invalid: async (n) => {
    const bad = [Buffer.from([0x80, 0x81]), Buffer.from([0xff, 0xfe]), Buffer.from([0xe2, 0x82]), Buffer.from([0xc3])];
    for (let i = 0; i < n; i++) {
      const b = Buffer.concat([Buffer.from(`bad ${i} `), bad[i % bad.length], Buffer.from(' after\r\n')]);
      if (!out.write(b)) await new Promise((r) => out.once('drain', r));
    }
  },
  mixed: async (n) => {
    for (let r = 0; r < n; r++) {
      await modes.lines(20000);
      await modes.color(5000);
      await modes.unicode(5000);
      await modes.nolf(256);
      await modes.invalid(2000);
    }
  },
  slow: async (n) => {
    for (let i = 0; i < n; i++) {
      if (i % 40 === 39) await modes.lines(2000);
      else await write(`${new Date().toISOString()} INFO worker ${i % 7} processed job ${i}\r\n`);
      await new Promise((r) => setTimeout(r, 200 + ((i * 7919) % 1000)));
    }
  },
};

if (!modes[mode]) {
  console.error(`unknown mode ${mode}`);
  process.exit(2);
}
await modes[mode](count);
await write(`\r\nflood-done ${mode}\r\n`);
