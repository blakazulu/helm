// Run from the repo root: node --test tools/release-check.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs, { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkVersions, notes } from './release-check.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(ROOT, ...p), 'utf8');

/** Small files that all have version `v`. */
const files = (v) => ({
  tauri: JSON.stringify({ productName: 'Helm', version: v }),
  cargo: `[package]\nname = "helm"\nversion = "${v}"\n\n[dependencies]\nserde = { version = "1.0.0" }\n`,
  lock: `version = 4\n\n[[package]]\nname = "helm"\nversion = "${v}"\n`,
  changelog: `## [Unreleased]\n\n## [${v}] - 2026-12-01\n\n### Fixed\n\n- something\n`,
});

test('matching files give the version, with or without a tag', () => {
  assert.equal(checkVersions({ ...files('0.11.2'), tag: '' }), '0.11.2');
  assert.equal(checkVersions({ ...files('0.11.2'), tag: 'v0.11.2' }), '0.11.2');
});

for (const name of ['cargo', 'lock']) {
  test(`a different version in ${name} stops it`, () => {
    assert.throws(() => checkVersions({ ...files('0.11.2'), [name]: files('0.11.1')[name], tag: '' }), /0\.11\.1.*0\.11\.2/);
  });
  test(`no helm version in ${name} stops it`, () => {
    assert.throws(() => checkVersions({ ...files('0.11.2'), [name]: 'nothing here', tag: '' }), /has no version/);
  });
}

for (const tag of ['v0.11.3', '0.11.2', 'v0.11.2-beta', 'refs/tags/v0.11.2']) {
  test(`the tag ${tag} stops it`, () => {
    assert.throws(() => checkVersions({ ...files('0.11.2'), tag }), /tag/);
  });
}

test('a version that is not x.y.z stops it', () => {
  assert.throws(() => checkVersions({ ...files('0.11.2; echo hi'), tag: '' }), /version/);
});

test('the helm package is read, not another package in Cargo.lock', () => {
  const f = files('0.11.2');
  assert.equal(checkVersions({ ...f, lock: '[[package]]\nname = "helm-other"\nversion = "9.9.9"\n\n' + f.lock, tag: '' }), '0.11.2');
});

test('files with Windows line endings work', () => {
  const f = Object.fromEntries(Object.entries(files('0.11.2')).map(([k, v]) => [k, v.replace(/\n/g, '\r\n')]));
  assert.equal(checkVersions({ ...f, tag: 'v0.11.2' }), '0.11.2');
});

test('a missing changelog section stops it', () => {
  assert.throws(() => checkVersions({ ...files('0.11.2'), changelog: '## [0.11.20] - 2026-12-01\n\n- x\n', tag: '' }), /CHANGELOG/);
});

test('an empty changelog section stops it', () => {
  assert.throws(() => checkVersions({ ...files('0.11.2'), changelog: '## [0.11.2] - 2026-12-01\n\n## [0.11.1] - 2026-12-01\n\n- x\n', tag: '' }), /CHANGELOG/);
});

for (const eol of ['\n', '\r\n']) {
  test(`notes hold only that version (${JSON.stringify(eol)})`, () => {
    const text = notes(['## [Unreleased]', '', '- next', '', '## [0.11.20] - 2026-12-03', '', '- later', '', '## [0.11.2] - 2026-12-01', '',
      '### Fixed', '', '- this one', '', '## [0.11.1] - 2026-12-01', '', '- older', ''].join(eol), '0.11.2');
    assert.match(text, /- this one/);
    assert.doesNotMatch(text, /- next|- later|- older|\r/);
  });
}

test('notes say it is not signed, how to check it, and what it changes', () => {
  const text = notes(files('0.11.2').changelog, '0.11.2');
  for (const part of ['not signed', 'Get-FileHash .\\Helm_0.11.2_x64-setup.exe', 'SHA256SUMS.txt',
    'gh attestation verify .\\Helm_0.11.2_x64-setup.exe --repo blakazulu/helm', 'administrator', 'Claude Code', 'prove that the code is safe', 'gh auth login', 'Capital and small letters do not matter']) {
    assert.ok(text.includes(part), part);
  }
  assert.doesNotMatch(text, /[–—]/);
});

test('release notes keep the heading the app reads', () => {
  const text = notes(['## [Unreleased]', '', '## [0.11.2] - 2026-12-01', '', '### Fixed', '', '- one change', '- another change', ''].join('\n'), '0.11.2');
  const lines = text.split('\n');
  assert.equal(lines.filter((l) => l === '## Changes in this version').length, 1);
  const i = lines.indexOf('## Changes in this version');
  assert.ok(lines.slice(i).some((l) => l === '- one change'), 'the bullets follow the heading');
  // the comment above notes() names the reader, so nobody renames the heading by accident
  assert.match(fs.readFileSync(new URL('./release-check.mjs', import.meta.url), 'utf8'), /src-tauri\/src\/update\.rs/);
});

test('the real files match', () => {
  const version = checkVersions({
    tauri: read('src-tauri', 'tauri.conf.json'), cargo: read('src-tauri', 'Cargo.toml'),
    lock: read('src-tauri', 'Cargo.lock'), changelog: read('CHANGELOG.md'), tag: '',
  });
  assert.match(version, /^\d+\.\d+\.\d+$/);
});
