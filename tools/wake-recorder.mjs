#!/usr/bin/env node
/**
 * Local helper server for the "Hey Nova" wake-word take recorder.
 * Serves tools/wake-recorder.html and writes recorded 16 kHz mono 16-bit PCM WAV
 * takes directly to C:\Users\<user>\Documents\HeyNovaTests\positives\ (or --dir).
 *
 * Commands mode: the page also records every turn of Nova AI's routing eval
 * (src-tauri/tests/fixtures/nova/eval-cases.json) as <case>.<turn>.wav into
 * C:\Users\<user>\Documents\HeyNovaTests\commands\ (or --commands-dir), the folder
 * NOVA_ROUTE_AUDIO=<dir> points the eval at.
 *
 * Usage:
 *   node tools/wake-recorder.mjs [--port 47821] [--dir <path>] [--commands-dir <path>]
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML_PATH = path.join(__dirname, 'wake-recorder.html');
const CASES_PATH = path.join(__dirname, '..', 'src-tauri', 'tests', 'fixtures', 'nova', 'eval-cases.json');

function parseArgs(argv) {
  const opts = {
    port: 47821,
    dir: path.join(os.homedir(), 'Documents', 'HeyNovaTests', 'positives'),
    commandsDir: path.join(os.homedir(), 'Documents', 'HeyNovaTests', 'commands'),
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port' && argv[i + 1]) {
      opts.port = Number(argv[++i]);
    } else if (a === '--dir' && argv[i + 1]) {
      opts.dir = path.resolve(argv[++i]);
    } else if (a === '--commands-dir' && argv[i + 1]) {
      opts.commandsDir = path.resolve(argv[++i]);
    }
  }
  return opts;
}

const OPTS = parseArgs(process.argv.slice(2));
const OUT_DIR = path.resolve(OPTS.dir);
const CMD_DIR = path.resolve(OPTS.commandsDir);
const MAX_WAV_BYTES = 10 * 1024 * 1024; // 10 MB (~5 min at 16 kHz mono 16-bit)
const SAFE_NAME = /^[a-z0-9_]+\.wav$/;
// Commands folder only: <case name>.<turn index>.wav, e.g. x-delete-he.0.wav
const CMD_SAFE_NAME = /^[a-z0-9-]+\.[0-9]\.wav$/;

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(CMD_DIR, { recursive: true });

// The eval's cases, read once at startup; the page gets only names and turns.
function loadCases() {
  try {
    const data = JSON.parse(fs.readFileSync(CASES_PATH, 'utf8'));
    return (data.cases || []).map((c) => ({ name: c.name, turns: c.turns }));
  } catch (err) {
    console.warn(`Could not read the eval cases (${CASES_PATH}): ${err.message}`);
    return null;
  }
}
const CASES = loadCases();

function safeFilePath(name, dir = OUT_DIR, pattern = SAFE_NAME) {
  if (!name || !pattern.test(name)) return null;
  const full = path.resolve(dir, name);
  const rel = path.relative(dir, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return full;
}

function parseWavHeader(buf) {
  if (buf.length < 44) return { ok: false, error: 'WAV too short' };
  if (buf.toString('ascii', 0, 4) !== 'RIFF') return { ok: false, error: 'Missing RIFF header' };
  if (buf.toString('ascii', 8, 12) !== 'WAVE') return { ok: false, error: 'Missing WAVE header' };

  let offset = 12;
  let fmt = null;
  let dataSize = null;

  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    if (bodyStart + size > buf.length) break;

    if (id === 'fmt ' && size >= 16) {
      fmt = {
        audioFormat: buf.readUInt16LE(bodyStart),
        channels: buf.readUInt16LE(bodyStart + 2),
        sampleRate: buf.readUInt32LE(bodyStart + 4),
        byteRate: buf.readUInt32LE(bodyStart + 8),
        blockAlign: buf.readUInt16LE(bodyStart + 12),
        bitsPerSample: buf.readUInt16LE(bodyStart + 14),
      };
    } else if (id === 'data') {
      dataSize = size;
    }

    offset = bodyStart + size + (size % 2);
  }

  if (!fmt) return { ok: false, error: 'Missing fmt chunk' };
  if (dataSize === null) return { ok: false, error: 'Missing data chunk' };
  if (fmt.audioFormat !== 1) return { ok: false, error: `Expected PCM (1), got ${fmt.audioFormat}` };
  if (fmt.channels !== 1) return { ok: false, error: `Expected mono (1), got ${fmt.channels}` };
  if (fmt.sampleRate !== 16000) return { ok: false, error: `Expected 16000 Hz, got ${fmt.sampleRate}` };
  if (fmt.bitsPerSample !== 16) return { ok: false, error: `Expected 16-bit, got ${fmt.bitsPerSample}` };

  const durationSec = fmt.byteRate > 0 ? dataSize / fmt.byteRate : 0;
  return { ok: true, fmt, dataSize, durationSec };
}

function readWavMeta(filePath) {
  try {
    const stat = fs.statSync(filePath);
    const fd = fs.openSync(filePath, 'r');
    const head = Buffer.alloc(Math.min(stat.size, 256));
    fs.readSync(fd, head, 0, head.length, 0);
    fs.closeSync(fd);

    // Quick parse of standard header; compute duration from data chunk size
    let durationSec = Math.max(0, (stat.size - 44) / 32000);
    if (head.length >= 44 && head.toString('ascii', 0, 4) === 'RIFF') {
      const byteRate = head.readUInt32LE(28);
      if (byteRate > 0) {
        // Find 'data' chunk in header
        let off = 12;
        while (off + 8 <= head.length) {
          const id = head.toString('ascii', off, off + 4);
          const sz = head.readUInt32LE(off + 4);
          if (id === 'data') {
            durationSec = sz / byteRate;
            break;
          }
          off += 8 + sz + (sz % 2);
        }
      }
    }
    return {
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      durationSec: Math.round(durationSec * 100) / 100,
    };
  } catch {
    return null;
  }
}

function listFiles(dir = OUT_DIR, pattern = SAFE_NAME) {
  fs.mkdirSync(dir, { recursive: true });
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const e of entries) {
    if (!e.isFile() || !pattern.test(e.name)) continue;
    const meta = readWavMeta(path.join(dir, e.name));
    if (meta) files.push({ name: e.name, ...meta });
  }
  files.sort((a, b) => a.name.localeCompare(b.name));
  return files;
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('File too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// Save a WAV body as `name` in `dir` (overwrites; written to a temp file, then renamed).
async function saveWav(req, res, url, dir, pattern) {
  const name = url.searchParams.get('name') || '';
  const target = safeFilePath(name, dir, pattern);
  if (!target) {
    sendJson(res, 400, { ok: false, error: 'Invalid filename' });
    return;
  }
  const buf = await readBody(req, MAX_WAV_BYTES);
  const check = parseWavHeader(buf);
  if (!check.ok) {
    sendJson(res, 400, { ok: false, error: check.error });
    return;
  }

  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, target);

  const durationSec = Math.round(check.durationSec * 100) / 100;
  console.log(`[saved] ${name} (${durationSec.toFixed(2)}s, ${buf.length} bytes)`);
  sendJson(res, 200, {
    ok: true,
    name,
    path: target,
    size: buf.length,
    durationSec,
  });
}

function serveWav(res, url, dir, pattern) {
  const name = url.searchParams.get('name') || '';
  const target = safeFilePath(name, dir, pattern);
  if (!target || !fs.existsSync(target)) {
    sendJson(res, 404, { ok: false, error: 'Not found' });
    return;
  }
  const data = fs.readFileSync(target);
  res.writeHead(200, {
    'Content-Type': 'audio/wav',
    'Content-Length': data.length,
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      const html = fs.readFileSync(HTML_PATH, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(html);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/status') {
      sendJson(res, 200, {
        ok: true,
        dir: OUT_DIR,
        files: listFiles(),
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/save') {
      await saveWav(req, res, url, OUT_DIR, SAFE_NAME);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/file') {
      serveWav(res, url, OUT_DIR, SAFE_NAME);
      return;
    }

    // ---- Commands mode (eval turns, <case>.<turn>.wav in CMD_DIR) ----
    if (req.method === 'GET' && pathname === '/api/cases') {
      if (!CASES) {
        sendJson(res, 500, { ok: false, error: 'Eval cases file could not be read' });
        return;
      }
      sendJson(res, 200, { ok: true, cases: CASES });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/commands/status') {
      sendJson(res, 200, {
        ok: true,
        dir: CMD_DIR,
        files: listFiles(CMD_DIR, CMD_SAFE_NAME),
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/commands/save') {
      await saveWav(req, res, url, CMD_DIR, CMD_SAFE_NAME);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/commands/file') {
      serveWav(res, url, CMD_DIR, CMD_SAFE_NAME);
      return;
    }

    if (req.method === 'DELETE' && pathname === '/api/file') {
      const name = url.searchParams.get('name') || '';
      const target = safeFilePath(name);
      if (!target) {
        sendJson(res, 400, { ok: false, error: 'Invalid filename' });
        return;
      }
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
        console.log(`[deleted] ${name}`);
      }
      sendJson(res, 200, { ok: true, name });
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Not found' });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err?.message || 'Server error' });
  }
});

function start(port) {
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && port !== 0) {
      start(0);
    } else {
      console.error(err);
      process.exit(1);
    }
  });
  server.listen(port, '127.0.0.1', () => {
    const addr = server.address();
    console.log(`Hey Nova Recorder running at http://127.0.0.1:${addr.port}`);
    console.log(`Saving 16 kHz mono 16-bit WAV takes to: ${OUT_DIR}`);
    console.log(`Saving command takes (<case>.<turn>.wav) to: ${CMD_DIR}`);
  });
}

start(OPTS.port);
