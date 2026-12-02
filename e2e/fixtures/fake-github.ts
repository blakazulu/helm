import { createHash } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

/** What the fake GitHub serves, and how it misbehaves. */
export type FakeGithubOptions = {
  /** The release's version (tag `v<version>`); default 0.99.0, newer than any Helm. */
  version?: string;
  /** Bullets under "## Changes in this version". */
  notes?: string[];
  /** The installer's bytes (a short fake by default). */
  asset?: Buffer;
  /** Failures: a status for the release request, an html body, broken json, no digest, a wrong digest or size,
   *  a download that stops half way, or an asset address on another host. */
  status?: number;
  html?: boolean;
  brokenJson?: boolean;
  noDigest?: boolean;
  wrongDigest?: boolean;
  wrongSize?: boolean;
  truncate?: boolean;
  otherHost?: boolean;
  /** Holds the asset back for this many ms (to cancel or watch the bar). */
  slowMs?: number;
};

export type FakeGithub = {
  /** The address Helm is told to ask (HELM_UPDATE_URL). */
  url: string;
  /** "GET /release" and "GET /asset", in the order they arrived. */
  requests: string[];
  /** The options, live: change them between requests to change what the next request gets. */
  cfg: FakeGithubOptions;
  asset: Buffer;
  stop(): Promise<void>;
};

/** A local stand-in for api.github.com's latest-release answer and the installer download. */
export async function startFakeGithub(opts: FakeGithubOptions = {}): Promise<FakeGithub> {
  const asset = opts.asset ?? Buffer.concat([Buffer.from('MZ fake installer '), Buffer.alloc(300_000, 7)]);
  const requests: string[] = [];
  const digest = createHash('sha256').update(asset).digest('hex');
  let base = '';
  const server = http.createServer((req, res) => {
    const route = req.url === '/asset' ? '/asset' : '/release';
    requests.push(`GET ${route}`);
    if (route === '/release') {
      if (opts.status) return void res.writeHead(opts.status, { 'content-type': 'application/json' }).end('{"message":"nope"}');
      if (opts.html) return void res.writeHead(200, { 'content-type': 'text/html' }).end('<html><body>Sign in</body></html>');
      if (opts.brokenJson) return void res.writeHead(200, { 'content-type': 'application/json' }).end('{"tag_name": "v1');
      const version = opts.version ?? '0.99.0';
      const name = `Helm_${version}_x64-setup.exe`;
      const a: Record<string, unknown> = {
        name,
        size: opts.wrongSize ? asset.length + 5 : asset.length,
        browser_download_url: opts.otherHost ? base.replace('127.0.0.1', 'localhost') + '/asset' : base + '/asset',
      };
      if (!opts.noDigest) a.digest = 'sha256:' + (opts.wrongDigest ? 'a'.repeat(64) : digest);
      const body = ['## Changes in this version', '', ...(opts.notes ?? ['The fake release changed one thing', 'And another thing']).map((n) => `- ${n}`), '', '## Install', '', '- not a change'].join('\n');
      return void res
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ tag_name: `v${version}`, draft: false, prerelease: false, body, assets: [a] }));
    }
    const send = () => {
      if (opts.truncate) {
        res.writeHead(200, { 'content-length': String(asset.length), 'content-type': 'application/octet-stream' });
        res.write(asset.subarray(0, Math.floor(asset.length / 2)));
        return void setTimeout(() => res.destroy(), 50);
      }
      res.writeHead(200, { 'content-length': String(asset.length), 'content-type': 'application/octet-stream' }).end(asset);
    };
    if (opts.slowMs) setTimeout(send, opts.slowMs);
    else send();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url: base + '/release',
    requests,
    cfg: opts,
    asset,
    stop: () => new Promise<void>((r) => (server.closeAllConnections(), server.close(() => r()))),
  };
}
