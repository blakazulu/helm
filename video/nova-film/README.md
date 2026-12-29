# The 60-second Nova film

One story, one voice, two framings. Everything on screen is Nova's own page with sample data.

| File | What |
| --- | --- |
| `video/social/landscape/nova-60s-landscape.mp4` | 1920 x 1080, captions in the picture |
| `video/social/vertical/nova-60s-vertical.mp4` | 1080 x 1920, captions in the picture |
| `site/media/nova-tour.mp4`, `.vtt`, `.webp` | the landscape cut for the website, 1600 x 900: captions in their own file, and a poster |
| `site/media/nova-tour-mobile.mp4`, `.webp` | the tall cut for phones on the website, 810 x 990, with the same caption file |

Chapters: 0 s One board, 13.5 s Agent teams, 29 s Mockups and phone, 42 s Point and refine. They are in `video/nova-social.json`, and the website has the same ones.

## Make it again

ffmpeg and ffprobe must be on PATH, and Playwright with its browser installed: `npm install`, then `npx playwright install chromium`, both in `e2e`.

```
node video/nova-film/agents.mjs
node video/nova-film/film.mjs --look 3,24.5,57
node video/nova-film/film.mjs
node video/nova-film/mobile.mjs
```

`agents.mjs` films the one clip the website does not have: Claude Code, Codex and OpenCode beside each other. `--look` only makes pictures of those seconds. `film.mjs` makes the first three rows of the table, `mobile.mjs` the last.

The other clips come from `video/nova-capture/film/<name>-master.mp4`, or from `site/media/nova/<name>.mp4` when there is no such file. The first are sharper: `node video/nova-capture/capture.mjs --clips --master ai teams mockups point`. A copy in `video/out/nova-film/in/` goes before both, so empty that folder of old ones.

`NOVA_PAGE_ROOT` picks the checkout whose page `agents.mjs` films, `NOVA_FILM_MEDIA` and `NOVA_FILM_FONTS` other folders for the clips and the fonts.

## Change it

- Words and times: `video/nova-social.json`, then `node video/nova-voice.mjs`. Captions come from there.
- What shows when, and where the camera looks: `edit.js`. The voice and the clips are matched there by hand, so new times need a look at it. The times inside the clips are in `video/nova-capture/README.md`.
- Type, sky and layout: `film.html`. The layout for phones: `mobile.mjs`.

## Keep it true

- Projects, agents, usage numbers, test counts and times are made up. "Sample data" stays in the picture, and while a QR code shows it adds that the code is an example.
- Cuts leave out waiting and steps in between: the team's work, the server that starts before the code shows, and the clicks that open the preview.
- The film ends its story when Claude has the note about the button. No finished edit is shown, because none was filmed.
- While the voice says that the push is your call, nothing is clicked.
- The result card is framed without its right column (Checked, Time, Not done): "5 builders" there counts the whole run, and "Up to 2 builders" before it is how many work at a time.
