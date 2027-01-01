# Libraries built into Nova

Nova works without the internet: its terminals need xterm from the first second, so these libraries ship with Nova. `tools/build-web.ps1` copies this folder into the app; the demo page loads it from here.

| File | npm package | License |
| --- | --- | --- |
| `xterm/xterm.js` | `@xterm/xterm` 6.0.0 (`lib/xterm.js`) | MIT, `xterm/LICENSE` |
| `xterm/addon-fit.js` | `@xterm/addon-fit` 0.11.0 (`lib/addon-fit.js`) | MIT, `xterm/LICENSE-addon-fit` |
| `xterm/addon-webgl.js` | `@xterm/addon-webgl` 0.19.0 (`lib/addon-webgl.js`) | MIT, `xterm/LICENSE-addon-webgl` |
| `markdown-it/markdown-it.umd.min.js` | `markdown-it` 15.2.1 (`dist/browser/markdown-it.umd.min.js`) | MIT, `markdown-it/LICENSE` |
| `xterm/addon-search.js` | `@xterm/addon-search` 0.16.0 (`lib/addon-search.js`) | MIT, `xterm/LICENSE-addon-search` |
| `lib/drift/drift.js` (inside it) | `three` 0.188.0 | MIT, `lib/drift/LICENSE-three` |
| `lib/drift/drift.js` (inside it) | `@fontsource/barlow-condensed` 6.0.2 (the Barlow Condensed font) | OFL-1.1, `lib/drift/LICENSE-barlow-condensed` |

Apart from `lib/drift/` (below), the files are the published ones, byte for byte (`.gitattributes` keeps git from changing their line endings). `e2e/tests/offline.spec.ts` checks their sha384.

To update one: `npm pack <package>@<version>`, copy the file and its LICENSE here, then change the version above and the hash in that test. xterm's CSS is inlined in the page (`page/style/190-media-previews-images-video-and-audio.css`, in the section starting at the comment "xterm.js 6.0 base styles"), so update it there too. Keep the versions matching. `addon-search.js` is loaded on first use (`tfLib()` in `page/script/275-terminal-find-and-send.js`), not at start; `markdown-it` loads on the first Markdown preview (`mdLib()` in `page/script/032-markdown-preview.js`).

## Drift

`lib/drift/drift.js` is not a published file. It is built from Nova's own game in the repo's `drift/` folder, with `three` and the font inside, and `lib/drift/source.sha256` says from which sources. Never edit these files.

To update `three`, `esbuild` or the font:

1. Change the exact version in `drift/package.json`.
2. In `drift/`, run `npm install`, then `node build.mjs`. It also copies the two licenses.
3. Commit the four files of `lib/drift/` together with `drift/`, and change the versions above.
