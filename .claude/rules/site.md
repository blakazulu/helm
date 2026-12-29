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

- Two static pages, `site/index.html` and `site/features/index.html`, with `site/nova.css` and `site/nova.js`. The look is "Night film" (round 101) on dark graphite with a carbon weave (2026-12-29): `docs/DECISIONS.md`, "The website as a film" and "Site background: carbon weave", is binding. `docs/superpowers/specs/2026-12-01-site-design.md` is the design of the first site.
- The demo, `site/demo/` (git-ignored), is built from the page parts (`page/`, through `tools/stitch.mjs`) on each deploy by `node tools/build-site.mjs`, with `tools/site-before.js` (settings kept in memory, no welcome tour) and `tools/site-scene.js` (the opening scene and the ready message).
- Texts for search and answer engines (2026-12-29):
  - The site describes the newest **published** release. A change waits until a release with it is out on GitHub, also when `CHANGELOG.md` already has it under a version number. `UNRELEASED` in the test lists the words to keep off the pages: update it with each release and each new entry; it knows only those words.
  - A fact stands in `README.md`, `SECURITY.md`, on both pages and in `llms.txt`: change it in all of them. No test compares the facts. `llms.txt` only repeats what the pages say.
  - Each page has its JSON-LD as one `<script>` for each thing, never inside an `@graph` (some checkers do not look in there), linked by fixed `@id`s (`/#website`, `/#webpage`, `/#app`, `/#source`, `/#film-video`, `/#organization`, `/#faq`, `/features/#webpage`, `/features/#breadcrumb`). Never rename one. The site, app and organization nodes are the same on both pages, and a page's node repeats its title and description. A node that a page points to by `@id` alone must stand on that page too. Only facts that one of the two pages shows: no rating, and no version number (it would go stale). The `FAQPage` holds the homepage's questions word for word, without a link that follows the last sentence: change both together. Google stopped showing it in 2026; it is there for other tools.
  - A new film changes `uploadDate`, and `duration` when its length changes; its `description` starts with the `aria-label` of the video. A new page goes into `PAGES` in the test and into `sitemap.xml`.
  - The test also wants: a title of 30 to 65 characters and a description of 100 to 170, the same in both social cards; the questions "What is Nova?", "What does it cost?", "Does it run on macOS or Linux?", "Is it signed?" and "What leaves my PC?" with an answer; and links into the repo only to files and headings that exist.
  - Search engines may read everything (`robots.txt`). The demo stays out of the results by its own `noindex`, so never block `/demo/` in `robots.txt`: then nobody can read the `noindex`.
- `NEEDS` in `build-site.mjs` lists the page names the scripts use; a rename in the page fails the build, so update both. Check with `node --test tools/build-site.test.mjs`.
- Pictures and clips: `video/nova-capture/capture.mjs`, into `site/media/nova/` (`video/nova-capture/README.md`). The film, `site/media/nova-tour*`: `video/nova-film/README.md`. All of it is committed. `video/site-media.mjs` made the pictures from before 2026-12-28; no page uses them now.
