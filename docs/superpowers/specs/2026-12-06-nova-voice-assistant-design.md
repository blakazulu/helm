# Nova: a voice assistant inside Helm - design

> **Note, 2026-12-29:** this is a dated record, kept as it was written. Here "Nova" is the assistant, now called Nova AI, and "Helm" is the app, now called Nova. The engine is in [nova_session](../../../src-tauri/src/nova_session/mod.rs), the model order in [nova_ladder.rs](../../../src-tauri/src/nova_ladder.rs), and what she may do in [part 660](../../../page/script/660-nova-acts-tools.js). Many choices moved on later (her look is the star of round 82 B, the wake word model is downloaded on first use, web search can also use a Tavily key), so check [DECISIONS.md](../../DECISIONS.md) before relying on one. Plans: [phase 1](../plans/2026-12-06-nova-phase1.md), [phase 2](../plans/2026-12-06-nova-phase2.md), [acting](../plans/2026-12-06-nova-acts.md).

Date: 2026-12-06. Status: approved by the user (2026-12-06).

## Intent

The user wants an assistant that talks with them. The Jarvis widget in Prism was **static**: pre-rendered lines played at set moments. Nova must be **dynamic**: the user says "Hey Nova, good morning" and it answers; asks for information and gets it; and asks it to do work on the computer, which it does mostly by **handing the job to a Claude Code session in Helm**.

Examples the user gave of the work:

- reopen a Claude session for a project;
- open a Claude session for a project and give it instructions, which Claude then carries out;
- search for files in Helm;
- reorganize folders;
- get data from a GitHub repo.

## Goals

- Talks and listens in **English and Hebrew**. It answers in the language it was spoken to, and switches when asked ("switch to English", "תענה בעברית").
- Wakes on **"Hey Nova"** (said in English) or on a **click** on Nova. Nothing leaves the PC before that.
- **Costs nothing.** Gemini API free tier only; no billing is ever turned on.
- Lives **inside Helm** (the user's pick over a separate app), so it can use Helm's own ways of opening Claude windows, typing into them, searching files and moving folders.
- A new animation (picked through mockup rounds 30 to 34, see below), **floating** where the user drags it and **resized with the mouse wheel** while the pointer is over it.

## Non-goals

- Nova does not click around the screen (no Brahma-style "screenshot, guess x,y, click"). Work that needs more than one of Helm's actions goes to a Claude session.
- Nova never **answers Claude's own questions** (permission prompts, menus). The rule in CLAUDE.md stands: those are typed only from a click on a cockpit button. Nova may read a question out and tell the user to click.
- No paid tier, no local speech engine in this version (Zonos3-Mini, Whisper: see Approaches).
- Not in the demo as a real assistant: the demo gets a scripted Nova (below).

## Anti-goals (it works, but it failed)

- Nova repeats itself or sounds canned (the reason Jarvis in Prism failed).
- It wakes on its own while the user talks to someone else, or misses "Hey Nova" often.
- It makes Helm heavier at rest: the always-on listener and the resting animation must stay inside Helm's idle CPU budget (`e2e:perf`).
- It types into a Claude window that is asking a question, or into the wrong window.
- It sends audio to Google without the user having called it.

## Constraints from the project

- **App CSP** (`tauri.conf.json`): `connect-src` allows only Helm's own IPC and jsdelivr. The Gemini connection therefore lives in **Rust**, not in the page. This also keeps the API key out of the page. Do not loosen the CSP.
- **Logging rules** (CLAUDE.md): never log what was said, heard, transcribed or typed, prompts, answers, file paths searched, or the API key. Log states, timings, counts, failures and sizes only.
- **Both worlds**: the real assistant runs in the Helm app only (`IN_TAURI`); the demo shows the animation and a scripted conversation (as the mockup's demo does).
- **Animations** must be cheap at rest: no per-frame DOM work, nothing drawn while Nova is hidden, the window is minimized or Helm is not visible; reduced motion respected.
- **CPU budget** (global rule): the always-on wake listener must be light (a small ONNX model on 80 ms audio frames, not a speech recognizer).
- **Shortcuts**: any new shortcut goes into `KEYS` with its `/* keys: ... */` comment.
- **Ask first** (CLAUDE.md): deleting files, ending processes. Nova never deletes and never ends processes; moving files or folders needs the user's click (or Enter) on Helm's question (2026-12-07).
- A new Rust module goes into `e2e/areas.json`; a new feature gets `e2e/tests/nova.spec.ts`.

## Facts checked (2026-12-06)

- Gemini Live **native audio**: hears audio and answers in audio in one model, with function calling. Free tier exists for the Live models (Google uses free-tier content to improve its products). Exact free limits are not published; they show in AI Studio per project.
- **Hebrew** is listed only for the newer Live models ("additional languages supported by audio-generating 3.x models", `gemini-3.8-live`), not for `gemini-2.5-flash-native-audio`. So Nova uses a 3.x Live model.
- Live session limits: audio-only sessions 15 minutes, a connection about 10 minutes, a going-away notice about 60 s before; session resumption exists.
- The user's **Google AI Pro** subscription is the Gemini app, not the API; it does not change API limits.
- **Picovoice's free tier ended (June 2026).** The wake word is an **openWakeWord** model trained for "Hey Nova" (offline, free; training needs a GPU or Colab; its common training data is CC-BY-NC, so the trained model is non-commercial, fine for Helm's personal use but noted since the repo is public MIT).
- Sources: Firebase AI Logic Live API limits and specs; Vertex AI Live API language and voice configuration; AI Studio pricing and rate-limit pages; Home Assistant forum notice on Picovoice.

## Approaches

| | Approach | Trade-offs |
| --- | --- | --- |
| **A (picked)** | **Gemini Live does it all.** Local wake word; after it, Rust opens a Live session (`gemini-3.8-live`), streams the mic, plays Gemini's audio, and serves its function calls with Helm's actions. | Fastest replies, both languages in one model, free. Audio goes to Google after the wake word; free limits unknown and can change; sessions must reconnect. |
| B | Local voice: Whisper (speech to text) + Gemini text + Zonos3-Mini (text to speech). | Own voice, audio stays home. Seconds of delay, heavy GPU/CPU against the 50% budget, Zonos Hebrew unproven. |
| C | Hybrid: Gemini hears and thinks, Zonos speaks. | Custom voice but most of Gemini's speed lost; the most moving parts. |

The user picked **A** (2026-12-06). Zonos stays a possible later swap for the voice.

## What the user decided

- **Inside Helm** (not a separate app).
- **Approach A**, Gemini Live, free tier only.
- **Name and wake phrase: "Hey Nova"**, said in English.
- **Languages:** English and Hebrew; answer in the language spoken to, switch on request.
- **Wake:** the wake phrase or a mouse click on Nova.
- **Work goes to Claude:** for jobs, Nova opens or reopens the Claude session and passes the user's instructions; Claude does the work.
- **Look:** round 34, `mockups/round34/c-motes.html` ("Neural + Deep" with motes):
  - a sphere of about 1,300 glowing points joined by faint threads (three nearest neighbours each), with a smaller nebula inside turning the other way;
  - pulses of light travel the threads node to node with short tails; nodes flash when a pulse arrives;
  - each spoken syllable sends a wave of flashes across the surface; the side facing the user lights up as the user talks;
  - the back of the sphere is softly out of focus; a two-layer glowing core;
  - a sparse cloud of tiny twinkling motes drifting around it (the earlier dust rings were rejected);
  - five states with colors from Helm's palette: resting gray, listening blue (`--blue`, as the Talk zone), thinking purple, working-in-Claude Claude orange (`--claude`), speaking teal;
  - while Claude works the sphere flattens toward a ring and turns faster.
- **Floating:** drag to move anywhere; **mouse wheel over it resizes it, 420 px to 1280 px**; a click (without a drag) starts or stops listening.
- Captions under Nova show what was heard and said, right to left for Hebrew.

## How it works (the design)

### Parts

1. **`nova.rs` (Rust): audio and the session.**
   - Microphone capture (16 kHz mono) and playback (24 kHz mono) through `cpal`.
   - The wake listener: openWakeWord's feature models plus the "Hey Nova" model via ONNX Runtime (`ort`), on 80 ms frames, on one background thread at low priority. Audio stays in memory only; nothing is written to disk.
   - The Live session: a WebSocket to the Gemini Live API (`tokio-tungstenite`), opened on wake, with the system instruction, the tools (below), input and output transcription on, and session resumption. Barge-in: when the user speaks over Nova, playback stops at once and the buffered audio is dropped.
   - The session ends after a quiet spell (proposed: 20 s with no speech either way) or when the user says goodbye or clicks Nova. After it ends the wake listener takes over again.
   - To the page over a `Channel`: the state (resting, listening, thinking, working, speaking), the voice level (at most 30 times a second), caption text, and tool calls to run. Never audio.
2. **The API keys** (one or more, see "Nova for every Helm user") are kept in Windows Credential Manager (`keyring`), entered in Settings > Nova, each with a Test button. Never in `settings.json`, the page's storage or the log.
3. **The page (`helm.html`): the Nova layer.**
   - The animation on a canvas in its own layer above the board (`#nova`), position and size stored with `store.set` (`canvas-terminal-nova`).
   - Drawing pauses when Nova is hidden, Helm is minimized or not visible. At rest it may draw at a lower frame rate. The builder picks Canvas 2D or WebGL to meet the idle budget, keeping the picked look.
   - Settings > Nova: on/off, the API key, the voice (Gemini's prebuilt voices, with a sample), wake on/off, the wake sensitivity, and a "Show Nova" toggle. A shortcut to show and hide Nova (into `KEYS`).
   - A visible cue when the microphone is open to Google (the listening state itself, plus a small mic mark).
4. **Nova's actions (function calls), all run by the page through code Helm already has:**

| Tool | Does | Through |
| --- | --- | --- |
| `list_projects` | names of the user's projects | `REPOS` / the sidebar root |
| `recent_sessions` | recent Claude sessions per project | `claude_recent` |
| `open_claude(project, instructions?)` | opens a Claude window in the project; with instructions, types them once Claude is at its input box | `openAgent`, then the window's pty |
| `resume_claude(project, which?)` | reopens a past session (the newest by default) | `openAgent` with `--resume` |
| `send_to_claude(project or window, instructions)` | types instructions into an open Claude window, **only when it is idle at its input box** (cockpit state idle or done, no menu, no question); otherwise says why and does nothing | `t.ag`, the pty |
| `claude_status` | which Claude windows work, wait or finished, and what they asked | the cockpit model |
| `search_files(query)` | file names | the search index (`index_query`) |
| `search_in_files(text, scope?)` | lines in files | `grep_start` |
| `open_file(path)` | opens a file in Helm | `openFileTile` |
| `project_status(project)` | branch, uncommitted files, ahead or behind | `git_status` |
| `move_items(from, to)` | moves files or folders (never deletes) | `transfer_plan` / `transfer_run`, after the user's click on Helm's question |
| `github(repo, what)` | reads issues, pull requests, releases, files of a repo | `gh` through a fixed list of read-only subcommands (no shell) |
| `web` | general questions and current facts | Google Search grounding through a Gemini 2.5 model (free there, 1,500 a day; not free on 3 or newer), its answer handed back to the Live session |

   Bigger jobs ("reorganize this folder by year") go to Claude through `open_claude` with the instructions, not through a chain of `move_items`.

5. **The morning greeting.** "Good morning" gets a short spoken summary built from Helm's state: Claude sessions that finished or wait, projects with uncommitted changes, failed watches or jobs. The answer is generated live, so it is never the same twice.

### Behaviour rules

- Language: the system instruction tells Gemini to answer in the language of the user's last sentence unless told to stick to one; "switch to X" sticks until the next switch.
- Nova keeps spoken answers short and puts long content (lists, file names) into the caption or a small card next to it.
- Free limit reached: Nova says so once and shows it; nothing is ever charged.
- No network or a bad key: a short spoken or written message, and the wake listener keeps running.

### Demo mode

The demo shows Nova with the scripted conversation of the mockup (English and Hebrew), the drag, the wheel and the states, and no microphone.

### Testing

- `e2e/tests/nova.spec.ts`: drag, wheel limits (420 and 1280), click to listen, state changes from a fake session, tool calls into a sandbox (open a Claude window, refuse to type into a waiting one, move only after a click on Helm's question), position and size kept across a restart; the demo's scripted run.
- Rust unit tests: the session's message handling against recorded Gemini messages (no network in tests), the read-only `gh` filter, the reconnect logic.
- Wake word: a test set made from the user's recordings ("Hey Nova" about 20 times, a minute of mixed talk, a minute of room noise): it should wake on almost all and never on the rest.
- `e2e:perf`: idle CPU and memory with Nova resting stay within the current budget.

## Calls made after the builder check (the writer's, for the user to check)

- **Phase 1 starts with a go/no-go spike**: a minimal Rust session with the free key against `gemini-3.8-live`, checking that it connects on the free tier, hears and speaks Hebrew and English, calls a function, and what AI Studio then shows as the day's limits. Fallback if Hebrew fails there: `gemini-2.5-flash-native-audio` with English answers (Hebrew still understood where it can be), reported to the user before going on.
- **Spike result (2026-12-06, `tools/nova-check`, the user's free-tier test key): GO.** `gemini-4-live` (newer than the doc first named) passed speaking Hebrew and English, hearing Hebrew (input transcript right) and a function call, first audio 0.7 to 1.0 s after the input; `gemini-3.8-live` passed the same, 0.7 to 1.3 s. AI Studio's free-tier page shows every Live model with **unlimited requests per minute and per day**, capped only at 65K tokens per minute (2.5 native audio: 1M). Text models: 3.8 Flash 20 a day, 3.5 Flash Lite 500 a day; TTS models 10 a day. Google Search grounding is free only on Gemini 2 and 2.5 (1,500 a day), not on 3 or newer.
- **Typing into Claude** (`open_claude` with instructions, `send_to_claude`): types the text and presses Enter (the user wants Claude to do it, not to review a draft). Gate: the cockpit reads the screen again immediately before writing (the same re-read `ckTryAnswer` does), and writes only when the state is idle or done at Claude Code's input box, with no menu and no question; after `openAgent` it waits for that state (trust prompts, resume pickers and start-up count as not ready; give up after 60 s and say so). Long text goes as one bracketed paste, then Enter.
- **Microphone sharing**: Nova uses the default input and output devices, with a device picker in Settings > Nova. While Claude Code's dictation (the Talk zone) records, Nova's wake listener pauses, and a Nova session cannot start; the reverse too.
- **Names**: projects and windows are matched fuzzily against the sidebar's projects and open Claude windows (spoken Hebrew transliterations included); when two or more match well, Nova asks which, never guesses.
- **Not proactive**: Nova speaks only inside a session the user started. Nothing goes to Google without a wake.
- **The wake model**: see "Nova for every Helm user" (a general model downloaded on first use, optional tuning to the user's voice; never in the repo). Until it exists, Nova wakes by click only.
- **Phases** (each its own release and changelog entry): 1. the spike, then the Nova layer and animation (drag, wheel, states, demo), Settings > Nova with the key list, and the onboarding step and card; 2. the Live session with click to wake, captions, both languages, key failover and the model ladder; 3. the Claude tools (`open_claude`, `resume_claude`, `send_to_claude`, `claude_status`, `list_projects`, `recent_sessions`); 4. files and folders (`search_files`, `search_in_files`, `open_file`, `project_status`, `move_items`) and the "Projects Nova may read" setting; 5. "Hey Nova" (general model, Tune to my voice, background listening), the morning greeting, `github`, `web`.

## Nova for every Helm user (the user, 2026-12-06)

Helm is public and installed by other people, so Nova is built for any user, not only for this PC.

- **Onboarding.** The first-run tour (`ONB_KEY`, `mockups/onboarding/a-spotlight-tour.html`) gets a sixth step introducing Nova, with **Set up Nova** (opens Settings > Nova) and **Later**. Users who already finished the tour see a one-time Nova card after the update that brings Nova, only when no key is set (its own `store` key, so dismissing it is remembered). Both say plainly: Nova is free on Google's free tier, the user brings their own key from AI Studio (link and short steps), and on the free tier Google may use what is said and what Nova finds to improve its products. The look of the step and the card follows the existing tour (design shown before building, per the mockup rule).
- **Each user's own keys.** Settings > Nova holds a list of the user's keys (each in Windows Credential Manager, with a label and a Test button). **The keys are for failover, never for getting around limits**: Nova moves to the next key only when a key is invalid, revoked or refused for a reason other than a quota (outage, auth error). When a key reaches its free limit, Nova does **not** switch to another key to continue; that would circumvent Google's usage limits (Google APIs Terms of Service), and could get the accounts suspended.
- **Settings on one page (round 44 A, 2026-12-07).** Settings > Nova is one page: the state strip (ready, needs a key with the add row, talking), the try-out row with Hear it, Voice and Personality side by side, and the folded groups Listening, On the board, Google AI keys and Today's Gemini use; the separate Google AI keys section is gone. Picks wait for **Apply** (marks "In use" / "Not applied yet", a bar with Discard and Apply, a question when Settings or Helm closes with changes); the on/off switch and key actions act at once. Play and Hear it play the draft, show loading at once, and a sample once played is kept on the PC (40 files, 30 MB), so a replay sends no request; the draft's sample is fetched ahead (at most 6 a minute, counted in the meter). Details: `docs/DECISIONS.md`.
- **Model fallback within a key.** Free limits are per model. When the Live model hits its limit, Nova steps down, telling the user each time: `gemini-4-live` -> `gemini-3.8-live` -> `gemini-2.5-flash-native-audio` (Hebrew weaker or missing there, said once) -> a text model answering with Windows' own speech voice (`SpeechSynthesizer`, offline) -> out for today: "I've hit today's free limit, back after midnight Pacific time." The ladder is a list in one place so models can be added as Google changes them.
- **Optional paid key, later:** a key with billing, used only if the user turns it on, with a monthly cap the user sets. Off by default; not in the first phases.
- **The wake word for everyone (the download is not built yet, 2026-12-07: Helm reads the model files from `%LOCALAPPDATA%\Helm\wake\` and downloads nothing):** a general "Hey Nova" model trained on many synthetic voices (several accents, both genders) plus openWakeWord's negative data, shipped with Helm as a download on first use of the wake feature (not in the repo; licence noted in the release notes and Settings' About: non-commercial training data). Optional **"Tune to my voice"** in Settings > Nova: the user records "Hey Nova" a few times and some normal talk; a small local adjustment (a threshold and, if feasible, a light fine-tune) runs on their PC. The developer's own recordings are used only to test the general model.
- **What goes to Google is each user's choice:** a setting "Projects Nova may read" (all, or all but chosen folders), explained in setup. This PC's choice is all, Work included.
- **The "Hey Nova" in the background** setting and the spoken approval of an action (since 2026-12-07; before that a click on Helm's question confirmed a move) work as decided below for every user; the background listening is on by default once a key is set, and the onboarding says so. ~~(superseded 2026-12-07: "Wake on Hey Nova" is off by default while the wake word model is not shipped with Helm)~~ **(back to on by default, the user, 2026-12-07: it listens once the model files are in `%LOCALAPPDATA%\Helm\wake\` and a Google AI key is saved, until the user turns it off; see `docs/DECISIONS.md`)**.

## The user's answers to the builder check (2026-12-06)

- **What goes to Google: everything, Work included.** Nova may search, read and report on every project, `C:\Code\Work` and work repos on GitHub included, and those results go into the Gemini session (free tier: Google may use them). No per-project block.
- **"Hey Nova" works while Helm is minimized or in the background**, with a Settings switch to turn that off. The wake listener runs for as long as Helm is open (paused only during Claude Code's dictation). **On a wake Helm's window comes to the front and maximizes**, then Nova answers. (Windows may refuse to bring a background window to the front; the builder uses the usual way around it for a user-started action, and falls back to flashing the taskbar button while Nova still answers by voice.)
- **(Superseded 2026-12-07, twice: first moves and copies were confirmed by a click or Enter on Helm's question; then, the same day, by the user saying the approval phrase, see the Safety line below.)** ~~Confirming a move: either a click on the confirmation card or a spoken "yes" ("כן")~~. The card shows what moves where; a spoken answer counts only while that card is showing, and "no", "cancel" or "לא" cancels it.

## Left to the builder

- Canvas 2D or WebGL for the animation, and the resting frame rate, within the idle budget.
- Crate versions (latest stable): `cpal`, `ort`, `tokio-tungstenite`, `keyring`.
- How the "Hey Nova" model is trained (openWakeWord's training notebook, synthetic voices plus the user's recordings) and where the model file lives (bundled with the app).
- Exact Live API message shapes, from the current docs (context7 / Google's docs).

## Nova acts: the shortcuts, Claude and files (the user, 2026-12-06)

The user: "I want Nova to actually do the things that the keyboard shortcuts do. For instance, search for a folder, search, move files, all of that. Rearrange the grid, whatever the shortcuts do, should be able to do it." This folds phases 3 and 4 into one build, on top of the shortcut registry.

- **One action list.** (2026-12-07: `helm_action` also takes window, n, direction, option and text, and the keys that act on what has the keys run on what the call names; only key and mouse mechanics stay skipped.) Every shortcut whose action needs no input and makes sense by voice is a named action in `HK_RUN` (today 26 of 117 ids are; the rest live inside key handlers and move into `HK_RUN` entries the handlers call). Keys and Nova run the same code. Keyboard-only ids (arrows, Esc, scrolling, typing, drag, terminal keys, answering Claude) are listed in one skip list with the reason.
- **Tools.** `helm_action(id)`: one tool whose description lists the action ids with their labels (from `KEYS`), so a new shortcut is a new Nova action. Actions that need input get typed tools: the Claude tools of the table above (`list_projects`, `recent_sessions`, `open_claude`, `resume_claude`, `send_to_claude`, `claude_status`), `search_files`, `search_in_files`, `open_file`, `project_status`, `move_items`, `copy_items`, `rename_item`, `new_folder`, `delete_items`, `file_view`. Why not one tool per id: 117 declarations in every setup would eat the free tier's 65K tokens per minute.
- **Flow.** Rust gets the call, sends it to the page (`{t:'tool'}`), the page runs it and answers through a command; Rust sends the tool response. Nova shows the working state while a tool runs. No answer in 30 s is an error answer. The text-model last rung has no tools; there Nova says it can only talk right now.
- **Safety (binding).** ~~Delete through Helm's own confirm dialog; move and copy confirmed on screen like delete~~ (superseded 2026-12-07 by the user: "if an action requires user approval - ask for it specifically"). Since 2026-12-08 (the user) only delete (`delete_items`), paste into a terminal and Ctrl+C in a terminal (`term.paste`, `term.ctrlc`; the `approve` flag in `NOVA_ACTS` in `helm.html`) run only after the user says the approval phrase Nova asks for, "I approve" and the action's words ("I approve deleting old.log"); closing windows, terminals, previews and panels, move, copy, rename and saving a file run at once (an unsaved file still stops a close, a running window still gets Helm's question, a name already there is never replaced). The tool's first call answers `needs_approval` with the phrase; the same call again runs only when the user's own caption (never Nova's voice: the microphone is held while she speaks) said "approve" (or מאשר) with a word of the subject, no negation, within 2 minutes. Delete: Recycle Bin only, never the permanent delete. Opening, showing, searching, new folder and sending to Claude run at once. Nova never answers Claude's questions (only the user's click or key does); it types into Claude only when Claude is idle or done at its input box (the gate above). Actions Helm asks about first (End, Kill port, pausing a task, power presets) keep their question. Files: only under the sidebar's root folder (the "Projects Nova may read" setting is this root for now).
- **Logging:** the tool name (from Helm's fixed list), ok or failed, and ms; never arguments, queries, paths, names or results.
