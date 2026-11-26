import { test as base, type Page } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';
import type net from 'node:net';
import path from 'node:path';
import { PREVIEW_HTML, REPO } from './paths';
import { windowPosition } from './screen';

/** The demo page (`_preview.html`) open in Playwright's Chromium. */
export type Preview = {
  page: Page;
  /** Console errors and uncaught page errors since the page opened. */
  consoleErrors: string[];
};

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

/** A tiny static server for the repo folder on a free port of 127.0.0.1. */
async function serveRepo(): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (rel === '/favicon.ico') return void res.writeHead(204).end();
    const file = path.resolve(REPO, '.' + rel);
    if (!file.startsWith(REPO + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())
      return void res.writeHead(404).end('not found');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as net.AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

export const previewTest = base.extend<{ preview: Preview }, { previewServer: string }>({
  // A headed browser (`--headed`) opens on the test screen (see screen.ts); headless stays as is.
  launchOptions: [
    async ({ launchOptions }, use, info) => {
      // `headless` itself cannot be a dependency here (it depends on launchOptions).
      const pos = info.project.use.headless === false ? windowPosition() : undefined;
      await use(pos ? { ...launchOptions, args: [...(launchOptions.args ?? []), `--window-position=${pos}`] } : launchOptions);
    },
    { scope: 'worker' },
  ],
  previewServer: [
    async ({}, use) => {
      if (!fs.existsSync(PREVIEW_HTML)) throw new Error('No _preview.html. The build-demo setup project makes it.');
      const s = await serveRepo();
      await use(s.url);
      await s.close();
    },
    { scope: 'worker' },
  ],
  preview: async ({ page, previewServer }, use) => {
    const consoleErrors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => consoleErrors.push(String(e)));
    await page.goto(previewServer + '/_preview.html', { waitUntil: 'load' });
    await use({ page, consoleErrors });
  },
});
