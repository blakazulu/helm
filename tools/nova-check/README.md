# nova-check

A developer tool, not part of the Nova app. It checks whether a Gemini Live model is good enough for Nova AI, Nova's voice assistant (the go/no-go check in `docs/superpowers/specs/2026-12-06-nova-voice-assistant-design.md`), and is kept to re-check new models later.

It is not the **Nova AI check** card inside Nova. That one (`src-tauri/src/nova_check.rs`) tells a user what is wrong with their key, microphone or connection. This one tells a developer whether a model can do the job.

It opens short Live API sessions and runs these checks:

| Check | What it does |
| --- | --- |
| `say-he` | Asks for "good morning" in Hebrew, saves the spoken reply, prints its transcription. |
| `say-en` | The same in English. |
| `hear` | Streams your WAV (resampled to 16 kHz mono 16-bit, 40 ms chunks), prints what the model heard and saves its reply. Needs `--wav`. |
| `tool` | Declares `list_projects()`, asks "Which projects do I have?", answers the tool call with `nova`, `dagi` and `Prism`, saves the spoken answer. |
| `all` | The four in a row (`hear` only with `--wav`). |
| `models` | Lists the models your key can use with the Live API (`bidiGenerateContent`): their ids and display names. Use it to find the exact id of a new model shown in AI Studio. |

The default model is `gemini-3.8-live`; `--model <id>` picks another. Nova itself starts with `gemini-4-live` and falls back to the next one in `LADDER` (`src-tauri/src/nova_ladder.rs`), so name the model you mean:

| Step in Nova | Model | Here |
| --- | --- | --- |
| 1 | `gemini-4-live` | `--model gemini-4-live` |
| 2 | `gemini-3.8-live` | the default |
| 3 | `gemini-2.5-flash-native-audio-preview-12-2025` | `--model gemini-2.5-flash-native-audio-preview-12-2025` |
| 4 | `gemini-3.5-flash-lite` | not possible: it answers in text, not over the Live API |

A pass here is not enough to put a new model into Nova: it checks speech, hearing and one tool call, not Nova's own tools and rules.

## The API key

The key comes only from the `GEMINI_API_KEY` environment variable of the shell you run the tool in. The tool never prints it or writes it to a file, and it hides any `key=...` in the server's error messages. Do not put the key in a file in the repo.

Each run sends the prompts, and your recording with `--wav`, to Google, and counts against your key's limits.

## Run it (PowerShell, from the repo root)

```powershell
$env:GEMINI_API_KEY='<your key>'; cargo run --release --manifest-path tools/nova-check/Cargo.toml -- all --wav <path to a short WAV of you speaking Hebrew>
```

The model that Nova tries first:

```powershell
$env:GEMINI_API_KEY='<your key>'; cargo run --release --manifest-path tools/nova-check/Cargo.toml -- all --model gemini-4-live --wav <path to a short WAV of you speaking Hebrew>
```

Fallback model, if the others fail on the free tier or in Hebrew:

```powershell
$env:GEMINI_API_KEY='<your key>'; cargo run --release --manifest-path tools/nova-check/Cargo.toml -- all --model gemini-2.5-flash-native-audio-preview-12-2025 --wav <path to a short WAV of you speaking Hebrew>
```

Which Live models the key can use:

```powershell
$env:GEMINI_API_KEY='<your key>'; cargo run --release --manifest-path tools/nova-check/Cargo.toml -- models
```

One check at a time: replace `all` with `say-he`, `say-en`, `hear` or `tool`.

## What you get

- `tools/nova-check/out/<check>-<model>.wav`: each spoken reply (24 kHz mono 16-bit). Listen to the Hebrew one.
- `tools/nova-check/out/report.txt`: each run is appended with, per check, pass or fail and why, the model, connect and setup time, time to first audio, the input and output transcripts, the tool call seen and any server error text (server errors carry quota and model problems).
- The same report on the screen. The exit code is 0 when every check that ran passed, and 2 when nothing could run (no key, a wrong option, a WAV that cannot be read).

The tool's own tests need no key and no network: `cargo test --manifest-path tools/nova-check/Cargo.toml`.

`out/` and `target/` are git-ignored. The report and the WAVs hold what was said, so look at them before you share them.
