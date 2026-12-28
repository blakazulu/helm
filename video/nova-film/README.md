# The 60-second Nova film

One story, one voice, two framings. Everything on screen is Nova's own page with sample data.

| File | What |
| --- | --- |
| `video/social/landscape/nova-60s-landscape.mp4` | 1920 x 1080, captions in the picture |
| `video/social/vertical/nova-60s-vertical.mp4` | 1080 x 1920, captions in the picture |
| `site/media/nova-tour.mp4`, `.vtt`, `.webp` | the landscape cut for the website, 1600 x 900: captions in their own file, and a poster |

Chapters: 0 s Ask Nova AI, 13.5 s A team builds it, 29 s Usage and Auto model, 42 s Point at the page.

## Make it again

ffmpeg and ffprobe must be on PATH, and Playwright with its browser installed: `npm install`, then `npx playwright install chromium`, both in `e2e`.

```
node video/nova-capture/capture.mjs --clips --master ai teams point
```

The copies it makes in `video/out/site/<name>-master.mp4` are sharper than the website's clips. Copy them to `video/out/nova-film/in/`. Without them the film uses `site/media/nova/<name>.mp4`.

```
node video/nova-film/limits.mjs
node video/nova-film/film.mjs --look 3,24.5,57
node video/nova-film/film.mjs
```

`limits.mjs` films the usage cards and the models Auto model may use. `--look` only makes pictures of those seconds. `NOVA_PAGE_ROOT` picks the checkout whose page is filmed, `NOVA_FILM_MEDIA` and `NOVA_FILM_FONTS` other folders for the clips and the fonts.

## Change it

- Words and times: `video/nova-social.json`, then `node video/nova-voice.mjs`. Captions come from there.
- What shows when, and where the camera looks: `edit.js`. The voice and the clips are matched there by hand, so new times need a look at it.
- Type, sky and layout: `film.html`.

## Keep it true

- Projects, agents, usage numbers, test counts and times are made up. "Sample data" stays in the picture.
- The film ends its story when Claude has the note about the button. No finished edit is shown, because none was filmed.
- The click on an answer belongs to "it asks you". While the voice says that nothing is pushed, nothing is clicked.
