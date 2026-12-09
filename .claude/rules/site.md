---
paths:
  - "site/**"
  - "netlify.toml"
  - "tools/build-site.mjs"
  - "tools/build-site.test.mjs"
  - "tools/site-before.js"
  - "tools/site-scene.js"
  - "video/site-media.mjs"
---

# Website rules

Every push to `master` publishes the site (see `CLAUDE.md`).

- One static page, `site/index.html`, in the Helm glass look (round 20, `apple-design`). Design: `docs/superpowers/specs/2026-12-01-site-design.md`.
- The demo, `site/demo/` (git-ignored), is built from the page parts (`page/`, through `tools/stitch.mjs`) on each deploy by `node tools/build-site.mjs`, with `tools/site-before.js` (settings kept in memory, no welcome tour) and `tools/site-scene.js` (the opening scene and the ready message).
- `NEEDS` in `build-site.mjs` lists the page names the scripts use; a rename in the page fails the build, so update both. Check with `node --test tools/build-site.test.mjs`.
- Clips and stills: `node video/site-media.mjs [name ...]` (build the demo first; output goes to `site/media/`, which is committed).
