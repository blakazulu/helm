/**
 * Claude Code screens for the cockpit's screen reader (AGP in page/script).
 *
 * The `real*` samples were captured from Claude Code 2.1.332 running in a Helm
 * terminal in the e2e sandbox, using local slash commands only (no prompt was
 * ever sent): the idle input box with the user's status line, the /model select
 * menu, and the menu after the arrow keys moved its highlight. The others follow
 * the same layout for screens that need a real prompt to appear (a permission
 * dialog, the spinner with todos, a question at the end of a reply).
 */
export const realIdle = String.raw`
 ▐▛███▛█   Claude Code v2.1.332
▝▜██████▀  Fable 5.2 with high effort · Claude Max
 ▝▝   ▝▝   ~\AppData\Local\Temp\helm-e2e-LfoCVb\notes




                                                  ● high · /effort
────────────────────────────────────────────────────────────────────
❯ Try "how does <filepath> work?"
────────────────────────────────────────────────────────────────────
  ⚠ Transcript saving is off — inherited CLAUDE_CODE_CHILD_SESSIO…
  ⚠ auto-model: auto
    ⬡ Fable 5.2   ▕░░░░░░░░░░░░░░░░▏ 0%   0 / 1.0M tokens`;

export const realModelMenu = String.raw`▝▜██████▀  Fable 5.2 with high effort · Claude Max
 ▝▝   ▝▝   ~\AppData\Local\Temp\helm-e2e-sZ7fR2\notes

▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔
  Select model
  Your pick is the default for new sessions. For other models, use
  --model.
    ↑ 1 more
    2.  Opus 5.5               For complex work and everyday tasks
  ❯ 3.  Fable 5.2 ✔            For your toughest challenges
    ↓ 3 more

  ● High effort ←/→ to adjust

  s to use this session only · Enter to save · Esc to cancel`;

export const realModelMenuMoved = String.raw`▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔
  Select model
  Your pick is the default for new sessions. For other models, use
  --model.
    ↑ 2 more
    3.  Fable 5.2 ✔            For your toughest challenges
  ❯ 4.  Sonnet 5.5             Most efficient for simpler tasks
    ↓ 2 more

  ◐ Medium effort (default) ←/→ to adjust

  s to use this session only · Enter to save · Esc to cancel`;

export const realAfterEsc = String.raw`
 ▐▛███▛█   Claude Code v2.1.332
▝▜██████▀  Fable 5.2 with high effort · Claude Max
 ▝▝   ▝▝   ~\AppData\Local\Temp\helm-e2e-sZ7fR2\notes


❯ /model
  ⎿  Kept model as Fable 5.2

────────────────────────────────────────────────────────────────────
❯
────────────────────────────────────────────────────────────────────
  ⚠ Transcript saving is off — inherited CLAUDE_CODE_CHILD_SESSIO…
  ⚠ auto-model: auto
    ⬡ Fable 5.2   ▕░░░░░░░░░░░░░░░░▏ 0%   0 / 1.0M tokens`;

export const permission = String.raw`❯ add the staging seed script, commit and push it

● Bash(git commit -m "feat: staging seed script")
  ⎿  [main 4c1e9a2] 2 files changed

────────────────────────────────────────────────────────────────────
 Bash command

   git push origin main
   Push the commit to origin

 Do you want to proceed?
 ❯ 1. Yes
   2. Yes, and don't ask again for git push commands in C:\Code\Work\poc
   3. No, and tell Claude what to do differently (esc)

 Esc to cancel · Tab to amend`;

export const editPermission = String.raw`────────────────────────────────────────────────────────────────────
 Edit file
 src/routes/auth.ts
 ╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
  1  import { Router } from "express";
  2 +import { rateLimit } from "../limits";
 ╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
 Do you want to make this edit to auth.ts?
   1. Yes
 ❯ 2. Yes, allow all edits during this session (shift+tab)
   3. No, and tell Claude what to do differently (esc)`;

export const working = String.raw`❯ build the Needs you inbox from the round 7 pick, with e2e tests

● Read(helm.html)
  ⎿  Read 7,912 lines

● Update(helm.html)
  ⎿  +214 -18

● Explore(Find every caller of createCoupon)
  ⎿  Read(src/server/stripe/prices.ts)
     Search(pattern: "createCoupon")
     +5 more tool uses (ctrl+o to expand)

● Bash(npx playwright test e2e/tests/inbox.spec.ts)
  ⎿  Running…

✻ Adding the waiting state to the bar… (2m 14s · ↓ 3.2k tokens · esc to interrupt)
  ⎿  ☒ Read the round 7 mockup
     ☒ Parse the screen
     ☐ Add the waiting state to the bar
     ☐ Tests

────────────────────────────────────────────────────────────────────
❯
────────────────────────────────────────────────────────────────────
  ? for shortcuts                          Context left until auto-compact: 59%`;

export const question = String.raw`● Update(src/components/Hero.astro)
  ⎿  +14 -9

● Done. The hero now plays reel-2026.mp4. Want me to also compress the
  poster images (3.8 MB)?

────────────────────────────────────────────────────────────────────
❯
────────────────────────────────────────────────────────────────────
  ? for shortcuts`;

/* a short window: Claude Code redrew a frame taller than the window, so the old frame (with its spinner) stays in
   the scrollback above the finished one */
export const staleSpinner = String.raw`● Update(src/routes/auth.ts)
  ⎿  +2 -0

✶ Running the tests… (1s · esc to interrupt)
  ⎿  ☒ Read src/routes/auth.ts
     ☒ Update src/routes/auth.ts
     ☐ Run the tests

────────────────────────────────────────────
● Bash(npm test)
  ⎿  12 passed

● Done. src/routes/auth.ts changed. Should I also add the same limit to the
  signup route?

────────────────────────────────────────────────────────────────────
❯
────────────────────────────────────────────────────────────────────
  ? for shortcuts`;

export const choices = String.raw`● FREEMONTH and HUNTER20 still point at the legacy price. How should I
  handle them?

  1. Recreate both on the new prices
  2. Archive them and show a migration notice
  3. Leave them on the legacy price for now

────────────────────────────────────────────────────────────────────
❯
────────────────────────────────────────────────────────────────────`;

export const multi = String.raw`● Two things before I wire it in:

  1. Keep the old OCR path behind a LEGACY_OCR flag?
  2. Bump the version to 2.4.0 in this change?

────────────────────────────────────────────────────────────────────
❯
────────────────────────────────────────────────────────────────────`;

export const multiMidLine = String.raw`● Two things before I start:

  1. Review the plan. Does it capture what you want? One behaviour change to note: restricted PDFs will refuse printing.
  2. Commits. Your rules say only commit when asked. May I commit per task? If not, I'll keep everything uncommitted.

────────────────────────────────────────────────────────────────────
❯
────────────────────────────────────────────────────────────────────`;

export const finished = String.raw`● Bash(npm test -- stripe)
  ⎿  21 passed (4.6s)

● Both coupons now use the new prices; old links keep working.

────────────────────────────────────────────────────────────────────
❯
────────────────────────────────────────────────────────────────────`;

export const apiError = String.raw`● Bash(npm run build)
  ⎿  built in 6.1s

  ⎿  API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}

────────────────────────────────────────────────────────────────────
❯
────────────────────────────────────────────────────────────────────`;

export const oldBox = String.raw`● Read(src/background/hotkeys.ts)
  ⎿  Read 214 lines

✶ Pondering… (12s · esc to interrupt)

╭──────────────────────────────────────────────────────────────────╮
│ >                                                                │
╰──────────────────────────────────────────────────────────────────╯
  ? for shortcuts`;

export const summaryNoQuestion = String.raw`● Changes made:

  1. Added the rate limit
  2. Updated the tests

────────────────────────────────────────────────────────────────────
❯
────────────────────────────────────────────────────────────────────`;

export const shellAfterExit = String.raw`● Done.

────────────────────────────────────────────────────────────────────
❯
────────────────────────────────────────────────────────────────────
  ? for shortcuts

Total cost: $0.00
Total duration (API): 0s
Total duration (wall): 3m 12s
Total code changes: 0 lines added, 0 lines removed
Usage by model:
     claude-fable:  0 input, 0 output
PS C:\Code\Work\poc> `;

export const devServer = String.raw`PS C:\Code\Work\songhunt> npm run dev

> songhunt@2.18.3 dev
> vite

  VITE v7.2.0  ready in 412 ms

  ➜  Local:   http://localhost:5173/
  ➜  Network: use --host to expose`;

export const devServerStopped = devServer + '\n^C\nPS C:\\Code\\Work\\songhunt> ';

/* the main turn ended while its background agents still run: no spinner, no "esc to interrupt" */
export const backgroundWait = String.raw`● Once both pass, I'll start the 3.0.0 release.

✻ Waiting for 2 background agents to finish

────────────────────────────────────────────────────────────
>
────────────────────────────────────────────────────────────
  ⏵⏵ bypass permissions on (shift+tab to cycle) · ← 10 agents · ↓ to manage

  ● main
  ( ) general-purpose  Editing MakeHit in SearchService.cs
  ( ) general-purpose  Reading MainWindow.TempReload.cs`;

/* a turn past one minute: the spinner counts "2m 19s", with no "esc to interrupt" of its own, above an old tool error */
export const longTurn = String.raw`● Bash(sleep 60; curl -s https://example.com/version.json | head -3)
  ⎿  Error: Blocked: sleep 60 followed by: curl -s https://example.com/version.json head -3.

  Bash(for i in $(seq 1 30); do curl -s https://example.com/version.json; sleep 10; done)
  ⎿  Running… (1m 59s · timeout 5m 30s)
     (ctrl+b to run in background)

✻ Ideating… (2m 19s · ↓ 528 tokens)
  ⎿  Tip: Run /install-slack-app to use Claude in Slack

────────────────────────────────────────────────────────────
>
────────────────────────────────────────────────────────────
  ⏵⏵ bypass permissions on (shift+tab to cycle) · esc to interrupt · ← 10 agents`;

/* ---- a program's own first prompt, before it does anything (real screens; the paths are made up) ---- */
/* Claude Code 2.1.358: the options have no numbers, and "No, exit" is the marked one */
export const claudeTrust = String.raw`PS C:\Work\shop> claude

────────────────────────────────────────────────────────────────────
 Trust this folder?

 C:\Work\shop

 Files here can run code without asking. Learn more: https://code.claude.com/docs/en/permissions

 ❯ No, exit
   Yes, I trust this folder

 enter to confirm · esc to cancel`;

/* the same, once the user went down to Yes */
export const claudeTrustYes = claudeTrust.replace(' ❯ No, exit\n   Yes,', '   No, exit\n ❯ Yes,');

/* Codex 0.180.0 in a narrow window: it breaks its lines itself */
export const codexTrust = String.raw`  Folder access
  C:\Work\teams\tvcx0toh\b1

  Note: You’re in a subdirectory of a Git project. Trusting
  will apply to the repository root:
  c:\work\sh
  op

  Trust this folder? Codex can read, edit, and run files
  here, subject to your permission settings. Folder
  settings can run code automatically, even without a model
  request. Continue only if you trust these files. Your
  trust decision will be saved.

› 1. Trust and continue
  2. Back to Agent Command Center

  enter continue · esc back · ctrl+c quit`;

/* an agent that writes about it, and a permission that names it: neither is that prompt */
export const trustProse = String.raw`● Claude shows this before it starts:

  Trust this folder?

  ❯ No, exit
    Yes, I trust this folder

  enter to confirm · esc to cancel

  Should I add a test for it?

────────────────────────────────────────────────────────────────────
❯
────────────────────────────────────────────────────────────────────
  ? for shortcuts`;

export const trustPermission = String.raw`────────────────────────────────────────────────────────────────────
 Bash command

   grep -rn "Do you trust the files in this folder?" src
   Look for the words of the prompt

 Do you want to proceed?
 ❯ 1. Yes
   2. No, and tell Claude what to do differently (esc)

 Esc to cancel · Tab to amend · Enter to confirm`;

export const lines = (s: string) => s.replace(/^\n/, '').split('\n');
