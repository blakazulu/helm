# Markdown viewer and sticky layouts

> **Note, 2026-12-29:** this is a dated record, kept as it was written. Two features, two places: the viewer is [part 032](../../../page/script/032-markdown-preview.js) with [markdown.spec.ts](../../../e2e/tests/markdown.spec.ts), and layouts that stay on are [part 322](../../../page/script/322-sticky-layouts.js) with [sticky-layout.spec.ts](../../../e2e/tests/sticky-layout.spec.ts). The version of markdown-it in use is in [lib/README.md](../../../lib/README.md). Steps: [the plan](../plans/2026-12-23-markdown-and-sticky-layouts.md).

Approved by the user on 2026-12-23. The first two of seven items the user picked after looking at another app; the other five (usage at the top, Codex and OpenCode, agents working together, light mode, inner browser) are separate projects.

## 1. Markdown viewer

**Why:** the user saw tables and lists shown wrong. `mdHtml` handles only `#` to `###`, bold, inline code, code fences and flat bullets; everything else shows as plain text.

**Goal:** the Preview tab shows normal GitHub-style Markdown correctly: tables with alignment, numbered, nested and task lists, wrapped list items, quotes, rules, all heading levels, italics, strikethrough, links and images.

**Approaches**

- **A proven library shipped inside Helm (picked).** Correct on edge cases, works offline. Costs one more vendored file.
- Extend `mdHtml`. No new file, but Markdown's nesting rules are where a small parser goes wrong.
- Load a library from jsdelivr on first use, as PDF and Word do. The preview would then fail offline.

**Rules**

- HTML inside a file stays plain text (never parsed), so a file cannot run or load anything.
- A web link opens in the system browser. A link to a file opens in Helm. An in-page `#link` scrolls. Any other scheme does nothing.
- Images from disk show. Images from the web are not loaded (Helm's CSP); their alt text shows as a link.
- The look follows the current preview: same fonts, sizes, colors and spacing.
- Works in the app and the demo.

**Also:** open samples in the Word, Excel, CSV, PDF and HTML viewers and report what is wrong. Fixing those is a separate decision.

## 2. Sticky layouts

**Why:** the user likes that windows in another app stay in their grid and refit when the sidebar folds, until one is moved. Helm's `arrange` is one-time.

**Goal:** Helm remembers the chosen layout and keeps the windows fitted to it.

**Approaches**

- **Remember the layout and run `arrange` again on a change (picked).** Reuses the existing math and springs.
- Scale each window's rect with the board. Keeps hand-made layouts too, but rounding and minimum sizes make windows drift apart.
- Real split panes. Precise, but replaces Helm's floating windows.

**Rules**

- Remembered: grid, side by side, stacked, focus. Cascade stays one-time.
- Refit when: the sidebar folds, opens, hides or is resized; Helm's window is resized; a window opens, closes, is minimized or comes back.
- Ended by the user moving or resizing a window. A click, a focus change or a fill does not end it.
- A window's order in the layout stays the same between refits.
- The layout is kept over a restart when the windows are brought back.
- Watch cards and windows parked in a corner stay out of it, as today.
- Refits use the existing springs. Nothing runs per scroll event or output chunk; terminals refit once, when the motion settles.
- This narrows the decision that a smaller board or the sidebar never changes a window's saved place (`docs/DECISIONS.md`): a refit moves the windows, but only the user's own choice of layout is saved as their place.

## Left to the builder

The library, where the remembered layout is stored, and test details. Each feature gets an e2e spec, a changelog entry and a decision entry.
