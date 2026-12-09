import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { REPO } from './paths';

let cached: string | undefined;

/** The page's source text: the part files under page/ joined by tools/stitch.mjs (cached for the process). */
export function pageSource(): string {
  cached ??= execFileSync(process.execPath, [path.join(REPO, 'tools', 'stitch.mjs')], {
    cwd: REPO,
    encoding: 'utf8',
    maxBuffer: 256 << 20,
  });
  return cached;
}
