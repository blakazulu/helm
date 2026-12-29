# The 60-second Nova film

One story, one voice, two framings. Everything on screen is Nova's own page with sample data.

| File | What |
| --- | --- |
| `video/social/landscape/nova-60s-landscape.mp4` | 1920 x 1080, captions in the picture |
| `video/social/vertical/nova-60s-vertical.mp4` | 1080 x 1920, captions in the picture |
| `site/media/nova-tour.mp4`, `.vtt`, `.webp` | the landscape cut for the website, 1600 x 900: captions in their own file, and a poster |
| `site/media/nova-tour-mobile.mp4`, `.webp` | the tall cut for phones on the website, 810 x 990, with the same caption file |

Chapters: 0 s One board, 13.5 s Agent teams, 29 s Mockups and phone, 42 s Point and refine. They are in `video/nova-social.json`, and the website has the same ones.

Where the film stands beside the other video files: [docs/VIDEO.md](../../docs/VIDEO.md) is the plan of the first film, and [video/nova-capture](../nova-capture/README.md) makes the clips.

## Before you make it again: the voice in the repo is an older one

Found on 2026-12-29. The website's two films have a newer sound, and `video/nova-social.json` and `nova-tour.vtt` have its times. The voice file `video/social/voice/nova-voice.flac`, its `nova-voice.vtt` and the two films in `video/social` still have the voice before it. `node video/nova-voice.mjs --check` says so: "the voice does not match voiceAt or its lines".

So `film.mjs` and `mobile.mjs` would now put the **old voice under the new captions**, and write over the website's films. For new pictures only, keep the sound the website has: `film.mjs --keep-sound` and `mobile.mjs --keep-sound` take it from the website's two films as it is, and leave the social videos alone. For a new sound there are two ways out:

- **Bring the newer voice** into `video/social/voice/nova-voice.flac`. `--check` still fails then, because it also compares the script's times with each other (`voiceAt`, the start of each scene), and the newer times do not fit those rules. So listen: does the voice fit the captions?
- **Render the voice again** with `node video/nova-voice.mjs`. Only this makes `--check` clean. It also writes new times into the script, so the films, the captions and `edit.js` need another look after it.

## Make it again

ffmpeg and ffprobe must be on PATH, and Playwright with its browser installed: `npm install`, then `npx playwright install chromium`, both in `e2e`.

```
node video/nova-film/agents.mjs
node video/nova-film/film.mjs --look 3,24.5,57
node video/nova-film/film.mjs
node video/nova-film/mobile.mjs
```

`agents.mjs` films the one clip the website does not have: Claude Code, Codex and OpenCode beside each other. `--look` only makes pictures of those seconds. `film.mjs` makes the first three rows of the table, `mobile.mjs` the last. `--only vertical` makes one format, `--only landscape` also the website's copy, and `--encode` only the videos again, from the frames of the last run.

The other clips come from `video/nova-capture/film/<name>-master.mp4`, or from `site/media/nova/<name>.mp4` when there is no such file. The first are sharper: `node video/nova-capture/capture.mjs --clips --master ai teams mockups point`. A copy in `video/out/nova-film/in/` goes before both, so empty that folder of old ones.

`NOVA_PAGE_ROOT` picks the checkout whose page `agents.mjs` films, `NOVA_FILM_MEDIA` and `NOVA_FILM_FONTS` other folders for the clips and the fonts.

## Change it

- Words and times: `video/nova-social.json`, then `node video/nova-voice.mjs` (it needs VoiceStudio running). It writes the measured times into the script. The captions come from the script: `nova-voice.mjs` writes `video/social/voice/nova-voice.vtt`, and `film.mjs` the website's `nova-tour.vtt`.
- What shows when, and where the camera looks: `edit.js`. The voice and the clips are matched there by hand, so new times need a look at it. The times inside the clips are in `video/nova-capture/README.md`.
- Type, ground and layout: `film.html`. The ground is the website's graphite with the carbon weave (2026-12-29); the social videos have the violet sky from before until they are made again. The layout for phones: `mobile.mjs`.

## Then change the website

`node --test tools/build-site.test.mjs` compares the site with `video/nova-social.json` and the film. It wants:

- The four chapters with the same names and times: `data-at` on the homepage, and the headings of "The film in words" on the features page.
- `nova-tour.vtt` with the same words and times as the script, line by line.
- "The film in words" with every spoken word and every headline.
- In the homepage's structured data, the length of the film (`duration`) and a `description` that starts with the video's `aria-label`.

It cannot hear: that the sound fits the captions is for `nova-voice.mjs --check` and your own ears. By hand: `uploadDate` in the structured data, and "On screen" in "The film in words". More in `.claude/rules/site.md`.

## Keep it true

- Projects, agents, usage numbers, test counts and times are made up. "Sample data" stays in the picture, and while a QR code shows it adds that the code is an example.
- Cuts leave out waiting and steps in between: the team's work, the server that starts before the code shows, and the clicks that open the preview.
- The film ends its story when Claude has the note about the button. No finished edit is shown, because none was filmed.
- While the voice says that the push is your call, nothing is clicked.
- The result card is framed without its right column (Checked, Time, Not done): "5 builders" there counts the whole run, and "Up to 2 builders" before it is how many work at a time.
