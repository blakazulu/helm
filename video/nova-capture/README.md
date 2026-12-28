# Nova pictures and clips for the website and the film

`capture.mjs` films Nova's own page (demo mode, made-up data) and writes to `site/media/nova/`. Its header lists every name and option.

```
NOVA_PAGE_ROOT=<checkout with the page to show> node video/nova-capture/capture.mjs [name ...]
```

Without `NOVA_PAGE_ROOT` it shows this copy's page. Each run prints the version of Nova that it films. The current files show 0.24.0.

- No name: everything. `--stills`: every picture and no clip. `--clips`: the five clips only, no picture is touched and no font is needed.
- For the film: `--clips --master` also writes a 1920 x 1120 copy of each clip to `video/out/site/<name>-master.mp4`.
- `--dry` only says what would be made.

## Fonts

Only `share` needs fonts. It looks in `site/fonts/` (or in the folder in `NOVA_FONTS`) for a `.woff2` file with each of these words in its name:

| File | Used for |
| --- | --- |
| `unbounded.woff2` (variable, weight 200 to 900) | headline |
| `mona-sans.woff2` (variable, weight 200 to 900, width 75% to 125%) | the name and the text |

Both are inside the approved mockup, `a5-dusk-to-dawn-unbounded.html`.

## Which clip goes where

The four chapters of `video/nova-social.json`:

| Chapter | From | Clip | Stills |
| --- | --- | --- | --- |
| Ask Nova AI | 0 s | `ai.mp4` (22 s, cut it to 13.5 s: the talk is 0 to 16 s, the team opens at about 17 s) | `board.webp`, `ai.webp`, `ai-team.webp` |
| A team builds it | 13.5 s | `teams.mp4` | `teams.webp`, `teams-done.webp` |
| Usage and Auto model | 29 s | none | `usage.webp`, `usage-claude.webp`, `usage-codex.webp`, `auto.webp` |
| Point at the page | 42 s | `point.mp4`, not `browser.mp4` | `point.webp`, `point-sent.webp` |

The closing card uses `board.webp` and `icon.png`.

On the website: `ai.mp4` for Nova AI, `teams.mp4` for teams, `browser.mp4` for Claude testing a page, `point.mp4` for Point, and `ask.mp4` for answering a question.

## Stills and their moment in the clip

| Clip | First frame (a poster without a jump) | Inside | End |
| --- | --- | --- | --- |
| `ai.mp4` | none | `ai.webp` 10.5 s | `ai-team.webp` |
| `teams.mp4` | `teams.webp` | | `teams-done.webp` |
| `point.mp4` | none | `point.webp` 5.9 s | `point-sent.webp` |
| `browser.mp4` | `browser-ask.webp` | `browser.webp` 6.9 s | `browser-done.webp` |
| `ask.mp4` | `ask.webp` | | |

## What is made up

Projects, agents, answers, usage numbers, file names, test counts and the team's time. Do not quote them as results. Nova AI's read-back is shorter than the real one, and `point.mp4` stops when Claude starts: no finished edit is shown.
