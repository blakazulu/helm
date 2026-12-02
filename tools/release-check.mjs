// For .github/workflows/release.yml: checks that Helm's version is the same everywhere (and matches the tag, for a
// release), and writes the release notes from CHANGELOG.md. No packages: it runs before anything is installed.
// Run: node tools/release-check.mjs <notes file>   (RELEASE_TAG: the tag, or empty for a trial; prints the version)
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = 'blakazulu/helm';
const unix = (text) => text.replace(/\r\n/g, '\n');

/** The version in the block that names the helm package ([package] in Cargo.toml, [[package]] in Cargo.lock). */
function packageVersion(text, file) {
  const block = unix(text).split(/^(?=\[)/m).find((b) => /^\[\[?package\]\]?\n/.test(b) && /^name = "helm"$/m.test(b));
  const version = block && /^version = "([^"]*)"$/m.exec(block)?.[1];
  if (!version) throw new Error(`${file} has no version for helm`);
  return version;
}

/** The text under "## [version]", up to the next "## " heading. */
function section(changelog, version) {
  const part = unix(changelog).split(/^(?=## )/m).find((p) => p.startsWith(`## [${version}]`));
  const text = part?.slice(part.indexOf('\n') + 1).trim();
  if (!part?.includes('\n') || !text) throw new Error(`CHANGELOG.md has no changes listed for ${version}`);
  return text;
}

/** Throws unless every file has the same x.y.z version, the changelog covers it, and a tag (if any) is v + version. */
export function checkVersions({ tauri, cargo, lock, changelog, tag }) {
  const version = JSON.parse(tauri).version;
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`the version in tauri.conf.json is not x.y.z: ${JSON.stringify(version)}`);
  for (const [file, text] of [['Cargo.toml', cargo], ['Cargo.lock', lock]]) {
    const other = packageVersion(text, file);
    if (other !== version) throw new Error(`${file} has version ${other}, but tauri.conf.json has ${version}`);
  }
  if (tag && tag !== 'v' + version) throw new Error(`the tag ${JSON.stringify(tag)} is not v${version}`);
  section(changelog, version);
  return version;
}

/** The release notes: what to know before installing, then the changes in this version.
 *  Helm's update popup reads the "## Changes in this version" heading below to show what changed
 *  (src-tauri/src/update.rs, notes_from): do not rename it without changing that function. */
export function notes(changelog, version) {
  const file = `Helm_${version}_x64-setup.exe`;
  return `Helm for Windows 10 and 11. Download \`${file}\` below and run it.

## Before you install

- **The installer is not signed**, so Windows may warn about an unknown publisher.
- **Helm starts as administrator by default.** Turn it off in Settings > Administrator.
- **The installer adds hooks to Claude Code's settings**, after a backup. They tell Helm what each agent is doing, and tell Claude in Helm windows where to save mockups. Remove them in Settings > Agents. Uninstalling Helm removes them too.

## Check your download

In PowerShell, in the folder with the download, compare this hash with the one in \`SHA256SUMS.txt\` below. Capital and small letters do not matter:

\`\`\`powershell
Get-FileHash .\\${file}
\`\`\`

With the [GitHub CLI](https://cli.github.com), check that GitHub built the file from this repository. Sign in first with \`gh auth login\`:

\`\`\`powershell
gh attestation verify .\\${file} --repo ${REPO}
\`\`\`

These checks show that the file matches this release and where it was built. They do not replace a signature or prove that the code is safe.

## Changes in this version

${section(changelog, version)}

All versions: [CHANGELOG.md](https://github.com/${REPO}/blob/v${version}/CHANGELOG.md)
`;
}

function main([out]) {
  if (!out) throw new Error('usage: node tools/release-check.mjs <notes file>');
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const read = (...p) => readFileSync(join(root, ...p), 'utf8');
  const changelog = read('CHANGELOG.md');
  const version = checkVersions({
    tauri: read('src-tauri', 'tauri.conf.json'),
    cargo: read('src-tauri', 'Cargo.toml'),
    lock: read('src-tauri', 'Cargo.lock'),
    changelog,
    tag: process.env.RELEASE_TAG ?? '',
  });
  writeFileSync(out, notes(changelog, version));
  console.log(version);
}

/* real paths, so a linked folder cannot make it skip the checks and still exit 0 */
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error('Release check failed: ' + e.message);
    process.exit(1);
  }
}
