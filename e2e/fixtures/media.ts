import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { FIXTURE_FILES } from './files';

/**
 * Media samples for the image, video and audio previews. Images and audio are made here, byte by byte;
 * the two videos (2 s, 160x90, 25 fps: VP9 WebM and H.264 MP4) and a WebP with alpha are committed under
 * fixtures/files (made with ffmpeg, a few KB each).
 */

const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
};
function chunk(type: string, data: Buffer) {
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  return Buffer.concat([u32(data.length), td, u32(zlib.crc32(td))]);
}

/** An RGBA PNG: `px(x, y)` gives [r, g, b, a]. */
export function png(w: number, h: number, px: (x: number, y: number) => number[]): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) raw.set(px(x, y), y * (w * 4 + 1) + 1 + x * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** 1200x800: a blue disc on a fully transparent ground, a red square in the top-left corner. */
export const alphaPng = () =>
  png(1200, 800, (x, y) => (x < 100 && y < 100 ? [255, 0, 0, 255] : Math.hypot(x - 600, y - 400) < 300 ? [10, 132, 255, 255] : [0, 0, 0, 0]));

/** A GIF with `frames` frames (uncompressed LZW), 40x30, a band moving across. */
export function gif(frames = 3): Buffer {
  const W = 40, H = 30, out: number[] = [];
  const p16 = (v: number) => out.push(v & 255, (v >> 8) & 255);
  out.push(...Buffer.from('GIF89a'));
  p16(W);
  p16(H);
  out.push(0x80 | (1 << 4) | 1, 0, 0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0, 255);
  out.push(0x21, 0xff, 11, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0);
  for (let f = 0; f < frames; f++) {
    out.push(0x21, 0xf9, 4, 0x08, 10, 0, 0, 0, 0x2c);
    p16(0); p16(0); p16(W); p16(H);
    out.push(0, 2);
    const clear = 4, cs = 3, by: number[] = [];
    let acc = 0, n = 0, k = 0;
    const put = (c: number) => { acc |= c << n; n += cs; while (n >= 8) { by.push(acc & 255); acc >>>= 8; n -= 8; } };
    put(clear);
    for (let i = 0; i < W * H; i++) {
      const x = i % W;
      put(Math.floor(x / 10) === f ? 2 : 1);
      if (++k === clear - 2) { put(clear); k = 0; }
    }
    put(clear + 1);
    if (n > 0) by.push(acc & 255);
    for (let i = 0; i < by.length; i += 255) { const s = by.slice(i, i + 255); out.push(s.length, ...s); }
    out.push(0);
  }
  out.push(0x3b);
  return Buffer.from(out);
}

/** An ICO with a 32x32 PNG and a 16x16 32-bit bitmap. */
export function ico(): Buffer {
  const p = png(32, 32, (x, y) => [48, 209, 88, x + y < 8 ? 0 : 255]);
  const n = 16, xor = Buffer.alloc(n * n * 4), and = Buffer.alloc(n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) xor.set([58, 69, 255, 255], ((n - 1 - y) * n + x) * 4); // BGRA, bottom-up
  const bih = Buffer.alloc(40);
  bih.writeUInt32LE(40, 0); bih.writeInt32LE(n, 4); bih.writeInt32LE(n * 2, 8); bih.writeUInt16LE(1, 12); bih.writeUInt16LE(32, 14);
  const bmp = Buffer.concat([bih, xor, and]);
  const head = Buffer.alloc(6 + 32);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(2, 4);
  const entry = (o: number, w: number, size: number, off: number) => { head[o] = w; head[o + 1] = w; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(size, o + 8); head.writeUInt32LE(off, o + 12); };
  entry(6, 16, bmp.length, 38);
  entry(22, 32, p.length, 38 + bmp.length);
  return Buffer.concat([head, bmp, p]);
}

/** An SVG with a viewBox only (300x200), a script and an onload handler that must never run. */
export const svgProbe = () =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200" onload="try{top.__svgRan='onload'}catch(e){}">
  <script>try{top.__svgRan='script'}catch(e){}</script>
  <rect width="300" height="200" rx="24" fill="#5E5CE6"/>
  <image href="https://example.invalid/x.png" width="10" height="10"/>
  <text x="40" y="110" font-size="40" fill="#fff">probe</text>
</svg>
`;

/** A mono 16-bit WAV: a 440 Hz tone at half scale for `seconds`, then silence for as long. */
export function wav(seconds = 2, sr = 8000): Buffer {
  const n = sr * seconds * 2, b = Buffer.alloc(44 + n * 2);
  header(b, sr, n * 2);
  for (let i = 0; i < n; i++) b.writeInt16LE(i < n / 2 ? Math.round(Math.sin((2 * Math.PI * 440 * i) / sr) * 16383) : 0, 44 + i * 2);
  return b;
}
function header(b: Buffer, sr: number, data: number) {
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + data, 4); b.write('WAVE', 8, 'latin1'); b.write('fmt ', 12, 'latin1');
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36, 'latin1'); b.writeUInt32LE(data, 40);
}

/** A large silent WAV (16 kHz mono): the header, then zeros up to `bytes` (written by extending the file). */
export function bigWav(file: string, bytes: number) {
  const h = Buffer.alloc(44);
  header(h, 16000, bytes - 44);
  fs.writeFileSync(file, h);
  fs.truncateSync(file, bytes);
}

/** A WAV whose header claims about 2 GB of 48 kHz stereo (over 3 hours) around 8 s of real sound (long enough that a
 *  test which starts it can still find its Pause button on a busy machine; with 1 s it often ended first). */
export function lyingWav(): Buffer {
  const sr = 48000, secs = 8, real = sr * 4 * secs, b = Buffer.alloc(44 + real);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(0x7fffff00 + 36, 4); b.write('WAVE', 8, 'latin1'); b.write('fmt ', 12, 'latin1');
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36, 'latin1'); b.writeUInt32LE(0x7fffff00, 40);
  for (let i = 0; i < sr * secs; i++) { const v = Math.round(Math.sin((2 * Math.PI * 330 * i) / sr) * 8000); b.writeInt16LE(v, 44 + i * 4); b.writeInt16LE(v, 46 + i * 4); }
  return b;
}

/** A tiny PNG whose header declares 30000 x 30000 pixels (900 megapixels): refused before decoding. */
export function hugePng(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(30000, 0);
  ihdr.writeUInt32BE(30000, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.alloc(64))), chunk('IEND', Buffer.alloc(0))]);
}

export const MEDIA_NAMES = ['alpha.png', 'probe.svg', 'band.gif', 'two.ico', 'alpha.webp', 'tone.wav', 'tiny.webm', 'tiny.mp4', 'long.wav', 'huge.png'] as const;
export type MediaName = (typeof MEDIA_NAMES)[number];

/** Every media sample's bytes, by name. */
export function mediaFiles(): Record<MediaName, Buffer> {
  const bin = (n: string) => fs.readFileSync(path.join(FIXTURE_FILES, n));
  return {
    'alpha.png': alphaPng(),
    'probe.svg': Buffer.from(svgProbe()),
    'band.gif': gif(3),
    'two.ico': ico(),
    'alpha.webp': bin('alpha.webp'),
    'tone.wav': wav(2),
    'tiny.webm': bin('tiny.webm'),
    'tiny.mp4': bin('tiny.mp4'),
    'long.wav': lyingWav(),
    'huge.png': hugePng(),
  };
}
