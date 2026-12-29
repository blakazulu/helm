# Nova pictures and clips for the website and the film

`capture.mjs` films Nova's own page (demo mode, made-up data) and writes to `site/media/nova/`. Its header lists every name and option.

```
NOVA_PAGE_ROOT=<checkout with the page to show> node video/nova-capture/capture.mjs [name ...]
```

Without `NOVA_PAGE_ROOT` it shows this copy's page. Each run prints the version of Nova that it films. The current files show 0.26.1, filmed just before its number was raised.

- No name: everything. `--stills`: every picture and no clip. `--clips`: the six clips only, no picture is touched and no font is needed.
- `--clips --master` also writes a 1920 x 1120 copy of each clip to `video/nova-capture/film/<name>-master.mp4`.
- `--dry` only says what would be made. `--no-build` films the demo of the last run again (only when the page did not change).
- It needs ffmpeg on PATH and Playwright (`npm install`, then `npx playwright install chromium`, both in `e2e`). It builds `site/demo` first. Frames and other temporary files go to `video/out/site` (git-ignored).
- Pictures can be made side by side. Clips one at a time: a busy computer drops frames.
- Each clip prints its cues in seconds: every time in the tables below comes from there, except the two marked "by eye". A new take moves them by a few tenths, so update the tables after it.

## Sizes

| Files | Size |
| --- | --- |
| Every clip | 1440 x 840, 30 fps, H.264, no sound |
| `film/*-master.mp4` | 1920 x 1120, 30 fps, H.264, no sound: the same takes, so the same cues |
| Wide stills (`board`, `ai`, `ai-team`, `teams`, `teams-done`, `mockups`, `phone`, `point`, `point-sent`, `browser`, `browser-ask`, `browser-done`, `ask`) | 2400 x 1400 |
| `board-narrow.webp` | 1280 x 1600 |
| `usage.webp`, `usage-claude.webp` and `usage-codex.webp` | 1950 x 1138, 825 x 450 |
| `auto.webp`, `icon.png`, `share.png` | 996 x 1365, 512 x 512, 1200 x 630 |

Clips and wide stills have one shape, 12:7, so a still lies exactly on its clip.

## For the film

The film takes the sharper copies straight from `video/nova-capture/film/<name>-master.mp4`, and `site/media/nova/<name>.mp4` when there is no such file. Do not copy them to `video/out/nova-film/in/`: a clip there goes before both, so an old one would win. That folder is only for the clip the film makes itself (`agents-master.mp4`, from `video/nova-film/agents.mjs`). How to make the film: `video/nova-film/README.md`.

The four chapters tell one story, a login page for the project nebula-app:

| Chapter | From | Use |
| --- | --- | --- |
| One board | 0 s | `agents-master.mp4`, the film's own clip, then `ai.mp4` without its pauses |
| Agent teams | 13.5 s | `ai.mp4` from 19 s (the map), then `teams.mp4`, 0 to 9.7 s at most, and its goal from 15.9 s |
| Mockups and phone | 29 s | `mockups.mp4`, 13 s of it: all three designs, without the map, the server's start and the waits |
| Point and refine | 42 s | `point.mp4`, not `browser.mp4`. The end, from 53 s: `board.webp` and `icon.png` |

**The order matters.** `mockups.mp4` starts with 2 of 5 tasks merged, and builder 3 has just finished three designs. In `teams.mp4` that builder goes on without asking. So leave `teams.mp4` between 8.7 and 9.7 s, and come back to it only for the goal at 15.9 s. The card there counts every builder of the run (5), while Nova AI speaks of up to 2 at a time in `ai.mp4`: both are right, but keep them apart.

### Cues (seconds in the clip)

`ai.mp4`, 22.1 s

| At | What happens |
| --- | --- |
| 0.0 | You: "Start a team with two builders in nebula-app: build a login page." |
| 3.3 | Nova AI thinks |
| 4.3 | Nova AI: the goal and the project |
| 7.7 | Nova AI: who builds and who reviews. She asks for "I approve starting" (`ai.webp` is 10.5) |
| 11.5 | You: "I approve starting." |
| 13.5 | Nova AI: "Started a team in nebula-app." |
| 15.4 | She flies back into her place in the bar |
| 16.0 | The Codex window is put away. The board is empty for a moment |
| 16.6 | The team opens, its orchestrator reads the project |
| 17.9 | The plan as a map, 5 tasks |
| 19.5 | Two builders at work. It holds to the end (`ai-team.webp`) |

`teams.mp4`, 19.5 s

| At | What happens |
| --- | --- |
| 0.0 | The map: 1 merged, "Sign-in on the server" waits for you, "Login page" is being built (`teams.webp`) |
| 2.6 | The question opens: "How long should a sign-in last?" |
| 5.1 | "Until the browser closes" is pressed, back to the map. The card keeps the answer |
| 6.4 | Its checks run |
| 7.6 | It is in review |
| 8.8 | 2 of 5 merged, tasks 3 and 4 at work. **Go to `mockups.mp4` from here** |
| 9.9 | "Login page" is in review: too late for `mockups.mp4` |
| 12.4 | 4 of 5 merged, the last task runs |
| 15.9 | "The goal is met", with the files and the checks. It holds to the end (`teams-done.webp`) |

`mockups.mp4`, 19.8 s

| At | What happens |
| --- | --- |
| 0.0 | The map: 2 merged, "Login page" waits for you |
| 2.1 | Design A, large |
| 3.9 | Design B (`mockups.webp` is 4.8) |
| 5.5 | Design C |
| 7.2 | B again |
| 9.1 | "Use B" is pressed, back to the map. The card says "You said: B" |
| 10.4 | The preview window opens on design B |
| 12.3 | The Phone tab |
| 14.9 | The QR code and the address |
| 16.2 | The page at phone size. It holds to the end (`phone.webp`) |

`point.mp4`, 13.1 s

| At | What happens |
| --- | --- |
| 0.0 | Claude beside the built page: design B with a small button |
| 1.9 | Point is pressed. It turns blue at about 2.3 (by eye) |
| 3.4 | The Sign in button is pressed, the note opens |
| 3.9 to 5.3 | Typing "Make this button bigger" (`point.webp` is 5.9) |
| 7.4 | Send to Claude |
| 7.8 | Claude works on it, to the end (`point-sent.webp`; by eye) |

`browser.mp4`, 12.6 s: the question at 0, Yes at 2.3, the page is open at 3.0, signed in at 7.7. `ask.mp4`, 7.0 s: the question at 0, Yes at 2.4, the next question at 4.8.

### Where things are

In units of 1200 x 700 for the whole picture (left, top, right, bottom), the units of `video/nova-film/edit.js`:

| Clip | Thing | Place |
| --- | --- | --- |
| `teams.mp4` | the map | 199, 244, 1087, 414 |
| | the card that waits | 199, 316, 474, 414 |
| | "Builder 2 waits for you" | 116, 565, 1171, 616 |
| | the two choices, open question | 127, 480, 1160, 545 |
| | the goal's map, its card | 199, 112, 1087, 242 and 115, 262, 1171, 616 |
| `mockups.mp4` | the large design | 117, 193, 1002, 579 |
| | the three small ones | 1012, 193, 1170, 540 |
| | "Use B" | 1118, 586, 1170, 617 |
| | the phone | 397, 124, 630, 618 |
| | the QR code | 947, 176, 1153, 381 |
| `point.mp4` | the page | 805, 118, 1183, 683 |
| | the Point button | 1085, 86, 1154, 112 |
| | the note, the Sign in button | 863, 492, 1140, 644 and 863, 456, 924, 482 |
| | the words that reach Claude | 116, 270, 780, 345 |

`ai.mp4` and `ask.mp4` are filmed in a window of 1200 x 700. The other four are filmed in a larger one (1440 x 840), so their words are smaller: go closer.

## On the website

`ai.mp4` for Nova AI, `teams.mp4` for teams, `mockups.mp4` for mockups and the phone, `browser.mp4` for Claude testing a page, `point.mp4` for Point, and `ask.mp4` for answering a question.

| Clip | First frame (a poster without a jump) | Inside | End |
| --- | --- | --- | --- |
| `ai.mp4` | none | `ai.webp` 10.5 s | `ai-team.webp` |
| `teams.mp4` | `teams.webp` | | `teams-done.webp` |
| `mockups.mp4` | none | `mockups.webp` 4.8 s | `phone.webp` |
| `point.mp4` | none | `point.webp` 5.9 s | `point-sent.webp` |
| `browser.mp4` | `browser-ask.webp` | `browser.webp` 6.9 s | `browser-done.webp` |
| `ask.mp4` | `ask.webp` | | |

`share.png` is the picture of a shared link: "Every agent. One board." and the team's map.

After a new take, change what the site says about it. `node --test tools/build-site.test.mjs` checks these:

- Every picture on a page exists, and has an alt text, a width and a height. It does not know what a picture shows: read the alt texts and captions yourself.
- `share.png` has one version (`?v=`) everywhere: raise it on both pages, in the cards and in the structured data, or old previews of a link stay.

The other rules for the site are in `.claude/rules/site.md`.

## Fonts

Only `share` needs fonts. It looks in `site/fonts/` (or in the folder in `NOVA_FONTS`) for a `.woff2` file with each of these words in its name:

| File | Used for |
| --- | --- |
| `unbounded.woff2` (variable, weight 200 to 900) | headline |
| `mona-sans.woff2` (variable, weight 200 to 900, width 75% to 125%) | the name and the text |

## What is made up

Say "sample data" where these are shown.

- Projects, agents, answers, usage numbers, file names, test counts and the team's time. Do not quote them as results.
- The team works at a film's speed: a real one takes minutes and hours.
- The three sign-in designs (`designs/`) and the page in the browser. That page is the demo's own, drawn as design B with a button that is too small.
- The phone: no server runs and port 8124 is not opened. 192.168.1.24 is a made-up example address, and the QR code holds it. Nothing of ours is behind it, but it is an ordinary home address: on a viewer's own network another device can have it. Do not ask anyone to scan the code.
- Two clicks are left out: at 10.4 s in `mockups.mp4` the preview opens by itself, and at 16.0 s in `ai.mp4` the Codex window is put away by itself. In the app a button does each.
- Nova AI's read-back is shorter than the real one, and `point.mp4` stops when Claude starts: no finished edit is shown.
