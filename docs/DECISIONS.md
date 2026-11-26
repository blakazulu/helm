# Decisions

What the user chose while building Helm, in order, and why. Keep to these unless the user changes them.

## Concept and style

- **Goal:** "a new terminal, colorful, drag and drop, shows my files in the sidebar, something unusual and advanced", installable as a Claude artifact app.
- **Three concepts were mocked** (`mockups/round1-concepts.html`): Prism (tabbed panes), Canvas (free board of floating windows), Orbit. All three in **apple-design** style at the user's request. **Picked: Canvas**, which became Helm.
- **Look:** dark only, glass materials (heavy for the sidebar, lighter for windows), Apple system colors, springs with damping and response, momentum and rubber-banding. Every existing animation stays exactly as it is.

## Files and Antigravity ideas

- Inspired by Antigravity. Three file views were mocked (`mockups/round2-file-views.html`): File tiles, Split dock, Peek then pin. **Picked: Peek, then pin.**
- All three Antigravity extras were kept: **Claude agent windows**, the **mission control bar**, and **changed-file badges with diffs**.
- Files open on **Edit** by default (not Preview or Diff).
- The diff is **side by side**.
- **Single click peeks, double-click pins** to the board.
- Closing an unsaved file asks **Save / Don't save / Cancel**.

## Shells

- Shell picker on `+` and on right-click (board and folders). **Default: PowerShell 7**, switchable with Set default.
- **Every shell runs as administrator** by default (switchable). Done with Sudo for Windows in Inline mode, which the user turned on (registry `Enabled` = 3), or by running the Claude app elevated.
- Right-click on a **file** shows no shell list: Peek, Pin, Open, and runnable items (package.json scripts, or a run command).

## Layout and look details

- The sidebar shows **C:\Code** (many projects), not a single project. Each git project tracks its own changes.
- **"Drop a folder for Claude"** sits at the bottom of the sidebar; the old help text there was removed.
- **16px** default text everywhere, with **Settings** (gear next to `+`) for interface font, code font and size.
- **File icons: Chips** (tinted tile with a short type code), picked from Chips / Sheets / Shapes. Drawn for Helm, not taken from an icon set.
- **The bar:** movable, resizable in width and height (contents refit), remembers its place. Right-click: Show / Fold / Close per window and layouts (Grid, Side by side, Stacked, Cascade, Focus). Ends with a **Files** dropdown; right-clicking a file there opens Show / Fold / Close on top of the list without closing it.
- **Dragging selected text** shows the blue drag ghost. Dropping it on another window (file or terminal) opens a popup **inside that window** with only **Cancel** and **Paste**.

## Performance

- Goal: "fast, not memory/cpu hogging". Rule: every existing animation keeps its exact look; only make it cheaper.
- Approved: a **Reduce effects** switch in Settings that turns off the glass blur (off by default).
- Terminal history defaults to 2,000 lines, adjustable in Settings.

## Next: Tauri

- The user plans to move Helm to **Tauri** (Rust backend, web front end) so it runs as a real Windows app without waiting for the artifact install feature. The artifact stays as the fast design playground.

## Name and icon

- Name options were offered; **picked: Helm**.
- Icon options: Wheel, Heading, Fleet, Monogram. **Picked: Fleet** (six terminal windows circling a hub with a `>` prompt, on a dark tile).

## Process rules from the user

- One artifact only for this app; republish, never create new ones.
- Show mockups or options before visual changes; small tweaks to a chosen direction can go straight in.
- No em or en dashes and no emojis in user-facing text.
