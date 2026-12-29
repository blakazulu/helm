# Helm website: design

> **Note, 2026-12-29:** this is a dated record, kept as it was written. This describes the first website. Its look and page order were replaced on 2026-12-28 and the colors again on 2026-12-29: for the look read "The website as a film" and "Site background: carbon weave" in [DECISIONS.md](../../DECISIONS.md). The address is now https://nova.esekpo.co.il/, not `helm.esekpo.co.il`. The page is [site/index.html](../../../site/index.html); for the build and publishing see [site.md](../../../.claude/rules/site.md) and [build-site.mjs](../../../tools/build-site.mjs). The idea of a working demo built from the app's own page still holds. The first build's steps are in [the site plan](../plans/2026-12-01-site.md).

Status: approved by the user on 2026-12-01, with the feature sections below replacing the first draft's. Nothing is built yet.

## Why

The user's words: the site is for "dev's - to know what we built and showcase it - so they will want to use it".

A developer who lands on the page should understand Helm in one screen, try it without installing anything, and then want it on their own PC.

## Decided by the user

- **Who and why:** developers; show what was built so they want to use it.
- **Approach A, "Try it right here":** the working demo sits right under the headline, with short feature sections below it.
- **Look:** `mockups/round20/1-helm-glass.html`, picked with Helm's own **Send to Claude** button. It sets the look only. Its "Read the diff before you ship it" section is not used.
- **Feature sections** show what is special about Helm. The user turned down the diff section: "sounds like every ide on the planet - we need our own uniquness there". The four agreed sections are Agents, Mockups, Dev servers and Drift. Diffs and search get no section of their own.
- **An installer is published on GitHub Releases before the site goes live.** This is a separate job, and the user is asked again before anything is published.

Everything else here is a proposal. The main calls are listed at the end.

## Goals

- Helm's purpose, and a way into the demo, are on the first screen at 1440 x 900.
- The demo on the site is the real `helm.html` in demo mode, and never an old copy.
- The page is fast: the demo loads only when someone asks for it.
- It works well on a phone, where the board itself does not fit.

## Non-goals

- No docs site, blog, accounts, forms, analytics or tracking.
- No Hebrew version.
- No change to `helm.html` or to the app.
- Publishing an installer is a separate step that needs the user's yes.

## Anti-goals

- A page that looks good but lets nobody try Helm.
- Invented facts: no made-up numbers, quotes, users, logos or comparisons.
- A demo that traps the visitor: it must not take the page's scroll or focus before they start it, and there is always a visible way out.
- Effects that compete with the demo. Helm is the brightest thing on the page.

## How things work today

- `site/` has `index.html` ("HELM IS COMING"), `robots.txt`, `sitemap.xml` and `llms.txt`.
- Netlify (site `helm-esekpo`, domain `helm.esekpo.co.il`) publishes `site/` from `master`, with no build command and no base folder. **Every push to `master` publishes what is in `site/`.** The repo has no `netlify.toml`.
- `helm.html` starts in demo mode in any normal browser: sample files, pretend shells and a pretend Claude, all in the page. It needs `lib/` beside it. Gzipped, `helm.html` is about 362 KB, `xterm.js` 121 KB and the WebGL addon 67 KB.
- `tools/build-web.ps1` wraps `helm.html` in a full document and copies `lib/`. It needs PowerShell, so the site needs the same step in Node.
- A first visit (no `canvas-terminal-onboarded` and no `canvas-terminal-layout` in localStorage) opens the welcome tour after 1.2 s. Browsers driven by automation skip it, so automated checks do not see it by themselves.
- The demo shows a banner, opens its own windows when it starts, and changes its layout below 720 px wide.
- The demo can contact two outside services, only when used: Google Fonts (a font picked in Settings) and jsdelivr (PDF, Word and Excel previews).
- GitHub has no releases. The README explains how to build Helm from source.
- `video/lib.mjs` can serve the demo page and record it with Playwright.

## Approaches

| Approach | Trade-off |
| --- | --- |
| **A. Try it right here (picked)** | Most convincing for developers; the most work, and it needs a build step. |
| B. Guided tour of clips | Clearest story and best on phones; visitors mostly watch, and clips go out of date. |
| C. One-page overview | Quickest to build; looks like other tool sites and does not show how Helm feels. |

A was picked. It borrows B's clips for some feature sections, which also serve phones.

Two ways to get the demo onto the site:

| Way | Trade-off |
| --- | --- |
| **Build it on each deploy (proposed)** | Always current, with no second copy in git. A failed build stops the deploy, and Netlify keeps the previous version live. |
| Commit a copy in `site/demo/` | No build step, but a second 1.1 MB copy in git that goes out of date when someone forgets it. |

## The page

One static page, `site/index.html`, with its CSS and a small script inline, as the placeholder does. No framework, and no font or script from another server, except the accessibility widget the placeholder already loads.

| # | Section | What it says | Picture |
| --- | --- | --- | --- |
| 1 | Header | Helm icon and name; Demo, Features, Get Helm. Glass, stays at the top | none |
| 2 | Hero | "Run all your coding agents on one board", the mockup's text, **Get Helm** and **View on GitHub**, "Free and open source. Windows 10 and 11." | none |
| 3 | Demo | **Try the demo** over a still of its opening scene | still, then the live demo |
| 4 | Agents | "Know which agent needs you." Answer with one click; Helm checks the question again before it types | clip |
| 5 | Mockups | "Claude makes the mockups. You pick one." Helm lists them all next to a full-size view, and Send to Claude tells the Claude that made them which one you picked. Ends with "That's how we picked this page." | still: the tops of this site's three round 20 mockups, with the picked one marked, and the line Helm sent: "Go with 1-helm-glass.html (mockups/round20/1-helm-glass.html)." |
| 6 | Dev servers | "Every running server, and your phone one scan away." Which projects have a server running and on which port; preview at phone, tablet or desktop size; a QR code opens it on a real phone | clip |
| 7 | Drift | "Your agents work. You sail." A small boat game behind your windows, which become islands. It pauses when Claude needs you | clip |
| 8 | How it's built | Tauri 2 and Rust, xterm.js on the GPU, ripgrep's search engine. One line on Push all: one button pushes every project that is ready, each by its own steps, and never force-pushes. Helm's logs never hold terminal output, file contents, the clipboard or typing. Link to `ARCHITECTURE.md` | none |
| 9 | Get Helm | The current way to get it, what the installer changes (below), and the GitHub link | none |
| 10 | Footer | MIT License, GitHub, changelog, and "Helm is not affiliated with Anthropic." | none |

- **Facts** come from `README.md` and are checked against the code when the text is written. No em or en dashes and no emojis.
- **Get Helm** always leads to section 9. The plan is to have a release before the site goes live. Until one exists, for example while previewing locally, that section says plainly that Helm is built from source for now and links to the README's "Get Helm" steps. When one exists, only section 9 changes: its button then links to the release.
- **Section 9 is open about what installing Helm does:** by default it starts as administrator (it can be turned off in Settings), and the installer adds hooks to Claude Code's settings after a backup (they can be removed).

## The look

From the mockup: near-black ground, soft color glow behind the hero, a floating glass header, centered text, system fonts, rounded corners, blue main buttons.

- **Only the header uses background blur.** Cards are solid. The glow is a still gradient.
- **Motion:** the demo picture rises into place once on load, and buttons respond on press. Sections do not fade in on scroll, and nothing follows the scroll. `apple-design` is the style skill; no second style skill is mixed in.
- **Clips** play without sound, in a loop, only while on screen. Each has a visible pause button. With reduced motion they start paused on their first frame.
- Reduced motion, reduced transparency and higher contrast settings are respected. Text meets WCAG AA. Everything works from the keyboard with a visible focus ring.

## The demo

**On screens at least 1024 px wide with a mouse or trackpad:**

1. Until it is started, only the still picture loads. The **Try the demo** button covers the picture.
2. A click replaces the still with an iframe of `/demo/` in the same frame, so the page does not move. The still stays until the demo reports that it is ready.
3. Above the frame: **Full screen** (opens `/demo/` in a new tab) and **Close demo** (removes the iframe, brings the still back, and returns the focus to **Try the demo**). Both stay outside the iframe, so they always work.
4. If the demo is not ready after 15 seconds, the still stays, and a short message offers **Try again** and the full-screen link.
5. Scrolling over the demo may scroll what is inside it. The page keeps side margins beside the frame, so there is always somewhere to scroll the page.
6. Browsers keep some of Helm's shortcuts for themselves (Ctrl+Shift+T, for example). One line under the demo says some shortcuts only work in the app. The demo's opening task never depends on one.

**On smaller or touch screens:** the hero shows the agents clip instead of the still, and section 4 does not repeat it. Below it, a link says "Open the demo (best on a computer)" and opens `/demo/` in a new tab. No iframe loads.

**The frame** is as wide as the page content (up to 1240 px) and keeps the shape 1440:860. It must be at least 600 px tall, so narrow screens get a taller frame.

**The opening scene** puts Claude's question first. The visitor's first action is answering it, so the whole question, buttons included, must be visible without scrolling.

- **Frame 1100 px wide or more:** the nebula-app and orbit-api terminals are stacked on the left. The Claude window, asking to edit `auth.ts`, takes the full height on the right.
- **Narrower frame:** the sidebar is folded, with the nebula-app terminal on the left and Claude on the right.
- **Why not the mockup's four-window grid:** there, each window gets less than half the height, and the bottom of the question is cut off even in the larger round 20 screenshot.
- **The stills** are fresh captures of both scenes at their frame shapes, so the switch to the live demo is barely visible.

## Building the demo

`tools/build-site.mjs` (Node, no packages) does the following:

1. Wraps `helm.html` like `build-web.ps1` and writes `site/demo/index.html`. That folder is git-ignored and rebuilt from scratch on each run.
2. Copies `lib/` to `site/demo/lib/`.
3. Adds a small script **before** Helm's own. It gives the demo its own in-memory localStorage, so each visit starts clean and Helm's settings are not saved on the visitor's computer, and it marks the welcome tour as seen.
4. Adds the scene script (`tools/site-scene.js`) **after** Helm's own.
   - Embedded, it hides the demo banner. The full-screen page gets the same scene and keeps the banner, with its link to GitHub. If the full-screen page is under 720 px wide, Helm's own opening layout stays.
   - `startDemo()` opens its windows two animation frames after it runs. The scene script waits for them, then closes them and opens the scene's windows with explicit positions, because `createTerm` called without `x` and `y` puts a window at NaN. It uses only functions Helm already has (`closeTile`, `createTerm`, `openAgent`, `setCollapsed`).
   - A cover in Helm's background color hides the page until the scene is ready, so nobody sees the windows being swapped. If the scene is not ready after 10 seconds, the cover goes away and Helm's normal demo shows.
   - **Ready** means the windows have stopped moving and Claude's answer buttons are on screen. The script then removes the cover and tells the parent page with `postMessage`. It sends only to its own origin, and the parent checks both the origin and that the message came from its iframe. It also reports ready when it falls back after 10 seconds, so the demo still appears.
5. Fails with a clear message if a function or storage key it relies on is missing from `helm.html`, so a renamed function stops the deploy instead of publishing a broken demo. This only catches missing names. A browser check covers behavior.
6. Adds `<meta name="robots" content="noindex">` to the demo, so search engines list the main page instead.

Helm uses `localStorage` in two places (`store` and `hkStore`), so the storage stand-in replaces `window.localStorage` itself. It accepts reads and writes, and starts with `canvas-terminal-onboarded` set. Check it in Chromium, Firefox and WebKit. If a browser refuses the replacement, Helm uses the real storage there, and the script then only sets the welcome tour flag.

`netlify.toml` (new, in the repo root) sets `command = "node tools/build-site.mjs"`, `publish = "site"` and Node 24, the version used on this PC. It has no `ignore` rule, so a change to `helm.html` or `lib/` also updates the demo. Netlify publishes the folder as it is after the build, so `site/demo/` can be git-ignored. It also sets `X-Frame-Options: SAMEORIGIN` for `/demo/*`, so other sites cannot embed the demo. No content security policy is added in this version.

## Pictures and clips

- A capture script in `video/` reuses `video/lib.mjs` and the demo's sample data. Its output goes to `site/media/` and is committed.
- Each clip is 6 to 10 seconds, shows one action, and is cropped close enough to read at 390 px wide. It is an MP4 of up to 1.5 MB with a still as its poster. The recorder may use local ffmpeg.
- Stills are WebP with a set width and height. The hero still has a size for large screens, and phones never download it.
- **Terminal text must be checked in every capture.** At 2x scale in a test browser, text drawn with the GPU came out oversized and cut off, so the round 20 screenshot was taken with GPU drawing off. Captures turn it off for the terminals only, by leaving out xterm's WebGL addon, so Drift and the rest of the page draw as usual. The live demo keeps GPU drawing on and must be checked in a normal browser.
- Clips and stills are captured again when Helm's look changes. They are not updated automatically, and the live demo is.

## Other site files

- Title, description, canonical link, favicon (the Helm icon), and Open Graph tags with a 1200 x 630 share picture.
- **The accessibility widget stays,** with its current key and script address.
- `robots.txt` and `sitemap.xml` stay as they are. `llms.txt` becomes a short, accurate description of Helm with links.

## Performance limits

- Before the demo starts, the first load at 1440 px is under 600 KB, not counting the accessibility widget. Clips load only when they come near the screen.
- On a phone, the first load before the hero clip is also under 600 KB. The hero clip's poster counts; the clip itself (up to 1.5 MB) loads after the page. With data saver on, the poster stays and the clip loads only when someone presses play.
- No layout shift when pictures load or the demo starts.
- Nothing from `/demo/` loads before the visitor asks for it.

## Checks

- **Build:** `node tools/build-site.mjs` runs on Windows. Netlify's Linux build can only be checked on a Netlify deploy. A test copy with a needed function renamed must make the build fail.
- **Browser (`agent-browser`, a local server on `site/`):** 1440, 1280, 1024, 768 and 390 px. Both scenes show the whole question. No sideways scroll, missing files or page errors. Nothing from `/demo/` is requested before the click. Start, full screen, close, start again and the slow-load message all work. Claude's question can be answered. The same checks run with reduced motion, and the keyboard path works.
- **First visit:** the welcome tour must stay closed when the browser does not report automation (`navigator.webdriver` off), since automated browsers skip the tour anyway.
- **By hand:** the live demo in the user's own browser, for terminal text and feel.
- **App e2e tests:** not needed, because `helm.html` and the app do not change. `e2e/areas.json` has no entries for the new files today, so as it stands they would trigger the full suite. Add "none" entries for `site/**`, `tools/build-site.mjs`, `tools/site-scene.js`, `netlify.toml` and the new capture script. `npm run check:tags` and a dry run of `e2e:affected` check the map without running tests.

## Going live

- **Pushing to `master` publishes the site.** The work stays uncommitted until the user has seen it locally and says to push. Any push for other work in the meantime leaves the site files out.
- The first push is the first Netlify run of the build. If it fails, the placeholder stays live. After a successful deploy, check the live page, the demo and the accessibility widget.
- Undo: restore the previous deploy in Netlify.
- `CHANGELOG.md` gets an entry under `[Unreleased]`. `README.md` gets a link to the site once it is live. `CLAUDE.md` gets the site's folders, build step, look, and the fact that a push publishes it. `docs/DECISIONS.md` records the picks.

## Left to the builder

Final wording within the facts above, exact spacing and gradients, how the storage stand-in is written, clip framing and encoding, and the names of small helper files.

## Changed after the final review

- **"Side by side" was wrong:** Helm lists the mockups next to one full-size view, so the page now says that.
- **Hooks:** the page also says that some of them tell Claude in Helm windows where to save mockups.
- **Keyboard:** terminals keep Tab for themselves. F8 goes to Claude's question, and Shift+F8 leaves the embedded demo (a `helm-demo-leave` message, checked like the ready message). The keys are named under the demo, and F8 also in the full-screen banner.
- **If Helm cannot start:** the cover still goes away, and a short message links to GitHub. The result is `failed`.
- **Full screen in a background tab:** the scene and its 10 s limit start once the tab is shown.
- **Phones:** Helm's own windows open, and nothing is added to them.

## Calls the user has seen

1. The demo is built on each Netlify deploy instead of kept as a copy in git. The live demo can therefore be newer than the last release.
2. `helm.html` does not change. The scene and the clean start are added when the demo is built.
3. The demo's storage stand-in keeps its settings off the visitor's computer, so each visit starts fresh (see 9 for the exception).
4. Below 1024 px, or on touch screens, visitors get a clip and a link instead of the embedded demo.
5. The page has four feature sections: Agents, Mockups, Dev servers and Drift (picked by the user). The Control center, file manager, diffs and search get no section. All four are in the demo, so visitors can still find them.
6. Section 9 says openly that Helm starts as administrator and that the installer adds Claude Code hooks.
7. The footer says Helm is not affiliated with Anthropic.
8. The opening scene has a full-height Claude window and two terminals (one on narrower frames), instead of the mockup's four-window grid.
9. If a browser refuses the storage stand-in, call 3 does not hold there: the demo saves its settings in that browser.

## The installer (a separate job)

The user said yes to publishing an installer on GitHub Releases before the site goes live. That job gets its own approval before anything is published. It also checks whether the installer is code-signed, because Windows may warn people about an unsigned one. Building the site does not wait for it, but going live does, unless the user says otherwise.
