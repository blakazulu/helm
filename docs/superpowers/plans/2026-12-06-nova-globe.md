# Nova's shape-changing swarm (round 42 A) Implementation Plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The shapes planned here went in steps: the helix on 2026-12-08, the galaxy, knot and atom on 2026-12-09, and the rest with their timed changes on 2026-12-20, when Nova AI became a star with one shape for each state. That plan is [the star, round 82 B](2026-12-20-nova-star.md), and the code of both is [part 600](../../../page/script/600-nova-on-the-board-round-34-c.js). The dots, depth and glow planned here are what the star is drawn with. This plan has no spec; the look was the round 42 A mockup.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Nova's drawing (round 34's sphere of points and threads) with the picked look: a swarm of gold dots in lines that flows into a new random shape every 7 to 10 seconds (round 42 A, `mockups/round42/a-random.html` + `mockups/round42/morph.js`), with every shape from rounds 40 to 42, perfectly smooth and sharp at any size.

**Architecture:** Only Nova's geometry and per-frame drawing change (`novaGeo` and the drawing in `novaTick`, helm.html ~11900-12130). Placement, size (420 to 1280 px, wheel), drag, the round hit area, captions, the Mic on chip, states and their blend weights (`NOVA.w`), the voice level (`NOVA.level`), the frame budget (60 fps live, 30 at rest, none hidden or unfocused at rest) and every event stay.

**Tech Stack:** helm.html canvas 2D, no new library. Our own code, ported from our mockup (`mockups/round42/morph.js`); nothing is copied from Brahma Echo's repository, which has no license.

**Spec:** this plan and the picked mockup `mockups/round42/a-random.html` (user's pick 2026-12-06: "A, but all the shapes from all three", and "all effects must look smooth" after seeing jitter in the listening state, since fixed in the mockup). Round 41 A (dotted globe) and round 40 B (gold globe) are its sources. `docs/DECISIONS.md` "Nova (rounds 30 to 34)" holds the behavior that stays.

## Global Constraints

- **Shapes:** every shape in `morph.js` (globe, torus, double helix, galaxy, nested cubes, rippling sheet, trefoil knot, atom, and the dotted gold globe `brahma`), each built from lines of dots. Every 7 to 10 s the swarm flows into a random different shape: each dot eases (cubic in-out) from where it is to its place in the next shape, with a per-dot delay up to 0.35 s; the morph takes about 2.2 s. A morph that starts mid-morph starts from the dots' current places (no jump).
- **Look:** gold dots (`#ffc83c` family), brighter and slightly larger in front, dimmer behind (4 depth buckets); a glowing heart in the state color (resting and speaking gold, listening cyan `#00e5ff`, thinking amber `#ff9100`, working violet `#7c4dff`) that also tints the back dots; a soft bloom. Colors blend over about 0.3 s.
- **Smooth, always (the user's rule):** nothing moves per frame by more than it should: the voice level is eased (attack 140 ms, release 380 ms, as `morph.js`), the voice pulse is one smooth breathing wave across the whole shape (amplitude 4%), never per-dot high-frequency noise; spin, scale, tilt and colors ease; time steps use real elapsed time clamped to 50 ms; no random per-frame values in positions. Review at 60 fps: no visible jitter in any state, including listening and speaking with the voice at full level.
- **High resolution (the user's rule):** drawn at the device pixel ratio; dots are circles whose radius grows with the box (sharp, never blurry or blocky at 1280 px on a high-DPI screen); enough dots that lines read as lines at 1280 px (scale the per-shape sample count with the box, up to a cap that keeps the frame cheap); the bloom comes from a half-resolution copy blurred once per frame and drawn under the crisp dots.
- **Fits:** the whole shape and its glow stay inside Nova's box in every state, shape and size (the round 40 cut-off the user reported).
- **Performance (Helm's hard rule):** geometry for each shape built once (lazily on first use); positions in typed arrays; dots batched into one `Path2D` per depth bucket; no per-output or per-scroll DOM work; frame budget unchanged; nothing runs while hidden, minimized or resting unfocused. Log `nova swarm built` (ms, dots) instead of `sphere built`; update tests that read that line.
- **Reduced motion:** no morphs (stays on the globe), slow spin, no pulse; colors still change with the state.
- Settings > Nova's stage and the welcome tour's Nova (if they draw the sphere) use the same renderer.
- Both worlds: same look in the app and the demo.
- `docs/DECISIONS.md`: a new section "Nova's swarm (rounds 40 to 42, 2026-12-06)": round 34's look replaced by round 42 A at the user's request (Brahma-style gold globe, then dots, then changing shapes; smooth and sharp rules); update the old section's "Picked" line to point to it. CHANGELOG under [Unreleased] > Changed: "Nova has a new look: a swarm of gold points that flows from shape to shape, with a heart that changes color with what Nova is doing."
- E2e: update `e2e/tests/nova.spec.ts` (and any test reading the sphere log or pixels); written, not run. Parse check + `cd e2e; npm run check:tags`.
- Commits local on master, plain message, no AI attribution; never push or branch; never touch `models.html`. No em/en dashes or emojis in user-facing text.

## Review Focus

1. Listening and speaking with the voice level jumping 0 -> 1 -> 0: the shape breathes smoothly, no dot jumps (the jitter the user saw).
2. A morph interrupted by another (a state change, or the timer during a morph): no jump.
3. 1280 px on a 2x screen: dots crisp and round, lines continuous; 420 px: not a blur of dots.
4. Idle cost: resting unfocused draws nothing; resting focused at 30 fps with a frame under a few ms at 1280 px.
5. Every shape at its largest (speaking) inside the box; the round hit area still matches the shape (clicks outside reach the windows).

---

### Task 1: The swarm renderer

**Files:** Modify `helm.html` (Nova's geometry and drawing), `e2e/tests/nova.spec.ts`, `CHANGELOG.md`, `docs/DECISIONS.md`, `docs/ARCHITECTURE.md` (Nova drawing note).

- [ ] Write/adjust the failing e2e checks: the log line `nova swarm built`; in the demo, the canvas has bright gold pixels near the center and none in a 4 px ring at the box edge at 420 px and 1280 px while speaking; listening makes the center's dominant hue cyan, thinking amber; after a forced morph (a test hook such as `NOVA.morph(name)` in sandbox/demo) the shape changes and no exception is logged.
- [ ] Implement the shapes (one builder per shape returning line-of-dot points, resampled to the dot count and ordered for coherent morphs), the morph, the smooth voice pulse, the heart, the depth buckets and the half-resolution bloom, driven by `NOVA.w`, `NOVA.level` and time.
- [ ] Check the demo renders smoothly (preview the page; screenshot each state and a mid-morph frame at 420 and 1280 px; measure frame time with performance.now over 120 frames at 1280 px), the parse check and `check:tags`; commit `Nova's new look: a swarm of gold points that changes shape (round 42 A)`.
