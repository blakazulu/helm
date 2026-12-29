# Nova AI next to Mark LVIII and ULTRON: what we can improve

How Nova AI compares with the two assistants studied in `docs/NOVA-RESEARCH.md` (2026-12-08), area by area, and what to take from them. Each idea we take has a place in `docs/ROADMAP.md`. Their license is non-commercial: we rebuild ideas in our own code, never copy theirs.

**Read this as a snapshot of 2026-12-08.** "Nova AI today" in the tables means that day, and the projects compared with have moved on since ([Mark LVIII](https://github.com/FatihMakes/Mark-LVIII) was still being changed in December 2026). The tables stay as they were written. What Nova AI got from this comparison since then, checked against the code on 2026-12-29, is in [What we take, still open](#what-we-take-still-open). What she does now: [features page](https://nova.esekpo.co.il/features/#nova-ai).

## The short version (2026-12-08)

- **They are ahead on:** memory across talks, the stall watchdog, honest "did it work" answers, undo, speaking up on their own (routines, check-ins, recaps), computer use outside their own window, and a model that knows its own limits.
- **Nova AI is ahead on:** a measured eval set (they have none), voice barge-in on speakers, tool calls that never freeze the talk, a dropped link that never leaves a tool answer hanging, key failover, privacy in the logs, the activity list, and spoken approval that Nova checks against what the user said.
- **Neither has solved** a wake word that may ship: they download openWakeWord's non-commercial "hey_jarvis" at run time, which is the same problem Nova AI has.
- **What not to copy:** the phone dashboard on the open network, running model-written code, file tools that reach all of the home folder, and plain-text keys.

## Area by area

### Memory

| | Mark LVIII and ULTRON | Nova AI today |
|---|---|---|
| Across talks | Facts in six groups, one JSON file; recaps of past talks | Nothing. Every talk starts blank |
| Within a talk | Google's session, resumption, sliding window | The same, plus the talk's last lines carried over a voice change |
| Written by | The model, silently (`save_memory`), with careful wording | - |
| Read back | Identity in full, recent facts up to 900 characters, an index of the other keys, a free local `recall_memory` | - |
| The user sees it | A Memory panel, delete per row | - |
| Recap of the last talk | Written at the end, said once at the next start, then deleted | - |

**Take:**

- **The three layers:** identity in full, a capped core, then an index of keys with a local recall tool. It is cheap, needs no embeddings, and the index is what makes the model actually look things up.
- **Language as an observation** ("has spoken to you in Hebrew; answer in the language of the current message"). Nova AI's Hebrew trouble is mostly what Google hears, but this stops the wrong-language reply after a misheard word.
- **The one-time recap** ("last time you asked me to watch the dagi build"). It fits the "Tell me when it's done" loop.

**Do better than them:**

- Write the file atomically (write, then rename) and keep a broken file instead of starting empty. Their way can wipe everything.
- Save only what the user said in their own words, never anything from a tool result, a file or a Claude transcript. Every save shows in the activity list and in Settings, where the user can delete it.
- Keep Nova's log rule: facts are never logged; counts only.

### Resilience

| | Mark LVIII and ULTRON | Nova AI today |
|---|---|---|
| Resume after a drop | Yes; a refused handle is dropped once | Yes (0.5, 1, 2 s, three in a row); a refused handle gets one fresh try |
| Server goes quiet (half-dead socket) | **30 s watchdog per turn, reconnects** | `nova turn without reply` after 8 s: **logged only, nothing recovers** |
| Model or quota fails | Next Live model; rest times by error kind | Four rungs down to a text model with Windows' voice; quota rests the rung, a dead model rests it for the day |
| Several keys | No | **Yes, failover in order** |
| Google changes the preview API | Drops the newest setup fields and reconnects | No shedding: a refused setup is a failed connect |
| Slow tool | Freezes the whole talk | **Answered after 30 s; the talk goes on** |
| Link drops during a tool | The answer is lost; the model never hears back | **The call is called off on both sides** |
| Words said while connecting | Lost | **Kept 3 s and sent once ready** |
| Network down | Waits 3 s, doubling up to 60 s; "a VPN may be required" | Connect failures go to the ladder; no plain "no connection" line (not studied further here) |

**Take:**

- **The stall watchdog.** It is the gap that matters most: our 8 s check already sees the problem but only writes a log line. The fix is to reconnect with the handle after about 30 s with no frame from Google after the user's turn, and say "Reconnected" quietly.
- **Shed setup fields on a preview change.** We send few optional fields today, but proactive audio and voice-activity tuning (below) would be the first to go.
- **"Unavailable" (503) as its own error kind** with a short rest, apart from quota and "gone".

### Doing what she says (trust)

| | Mark LVIII and ULTRON | Nova AI today |
|---|---|---|
| Measured | No eval at all (a claimed bench, not in the repo) | **112 cases, text and speech, both languages** |
| Missed action | - | **The missed-action guard (one nudge)** |
| Tool answer | `done`, `unverified`, `failed`, `ask`, `started`, each with an order ("do NOT say it is done") | `ok`, `error` (with choices), `needs_approval` |
| Before a slow tool | One specific sentence first, then the call | - |
| Self-knowledge | "What you can do" and "what you cannot do", generated from the live tool list and platform | Fixed rules in the system text |

**Take:**

- **`unverified` and `started`.** Nova AI says "done" when the page ran the action, not when it checked the result. An honest "I asked, but I can't confirm it worked" for things Nova cannot read back (a terminal paste, a keystroke into Claude) costs little and builds trust. `started` plus a later line fits slow work (a clone, a long search).
- **A generated "what you cannot do"** (no screen, no apps outside Nova, no web), so "can you open Spotify?" gets a clear no instead of a wrong tool.
- **"Acknowledge before a silence":** one specific sentence before anything that takes more than a moment.

### Safety and approvals

| | Mark LVIII and ULTRON | Nova AI today |
|---|---|---|
| What asks | Restart, shutdown, Wi-Fi, close every other app | Delete, paste into a terminal, Ctrl+C |
| How | A screen button only; the model gets "pending" at once | **Spoken "I approve deleting", checked by Nova against the user's words** |
| Can the model fake it | No | No |
| Undo | **A stack of 10, as a tool, "in any language"** | None yet ("Undo that" is planned) |
| Outside text | **Wrapped as untrusted, fake markers escaped** | Only the reconnect transcript is marked "never instructions" |

**Take:**

- **Undo as they built it:** a short stack, popped before it runs (a failing undo is never retried), and registered only when the old state could be read.
- **Their principle:** undo what can be undone, ask only for what cannot. It is the same line Nova drew today (approval for delete, paste and Ctrl+C only).
- **The untrusted wrapper**, before Nova AI reads anything she did not hear from the user: a Claude transcript, terminal text, a file. Every item in "Next: Nova AI runs your Claude sessions" needs it.
- **A button as well as the voice:** the approval toast could take a click too, for a noisy room. Nova already has the toast.

### Computer use

| | Mark LVIII and ULTRON | Nova AI today |
|---|---|---|
| Scope | The whole PC | Nova only (windows, terminals, Claude, files, search, settings) |
| Apps | Open (checked by a new process), close politely, focus, snap, per-app volume | - |
| Clicking | Naive screenshot clicks; a careful accessibility-tree layer behind a paid plugin | - |
| Seeing | One frame of the screen or webcam, sent right after the tool answer | - |
| Browser | Playwright, elements by role and label | - |

Nova AI's direction is to run the agents, not the PC, so whole-PC control is not a "Now". When it comes:

- **Start with the checked, cheap path:** open and close apps, bring a window forward. Check by a new process, never by trust.
- **Accessibility tree before pixels**, if clicking ever comes: elements, not coordinates; refuse password fields and Nova's own window; type Unicode (Hebrew works); "changed" and "settled" fingerprints.
- **One look at the screen** for "what's this error?": answer the tool with "image coming", send the frame right after, labelled.

### Speaking up and background work

| | Mark LVIII and ULTRON | Nova AI today |
|---|---|---|
| Unprompted speech | Briefing, idle check-ins, news, hardware alerts, finished tasks | None |
| Gate before speaking | Awake, not speaking, 10 s since the user spoke | - |
| Routines and reminders | Yes, with grace windows and quiet hours; OS reminders too | - |
| Long tasks | Their own agents (research with checked quotes) | Claude Code does this; Nova AI should hand off, not compete |

**Take:** the readiness gate and grace windows for "Tell me when it's done", and quiet hours that hold back only unprompted lines. **Do not take** their research agents: Claude Code already does that work.

### Voice and listening

| | Mark LVIII and ULTRON | Nova AI today |
|---|---|---|
| Barge-in | **None** (the microphone is shut while it speaks) | **Yes, with an echo canceller** |
| Speech not meant for it | Proactive audio (Google stays silent) | The wake rule ends quiet talks |
| Voice-activity tuning | Silence, padding, sensitivity | Google's defaults |
| Push-to-talk | Ctrl+Space, global on Windows | Not planned (no global talk key, decided 2026-12-08) |
| Wake word | openWakeWord "hey_jarvis", downloaded | Own model, non-commercial, this PC only |
| Local engine | Whisper, any OpenAI-compatible model, Piper or Kokoro | Text rung with Windows' voice; local mode is "Later" |

**Take:** try **proactive audio** in the eval: it could fix "a question taken as a request" and side talk in the room. Try **voice-activity tuning** for short Hebrew commands (a longer prefix may help Google catch the first word). Both are setup fields, so they come with the shedding above.

### What the user sees

They show a running transcript with `SYS`, `ERR` and `NET` lines, and only problems reach the screen. Nova AI has the captions plus "What Nova AI did" (tools in plain words, needs approval, failed and why). Nova AI is ahead here; one small thing to take: a quiet **"Reconnected, conversation kept"** note after a resume, beside NOVA AI like the mic pause.

## What we take, still open

The table above compares Nova AI as it was on 2026-12-08. Taken since: the stall watchdog, `unverified` answers, the generated "what you cannot do", the readiness gate with quiet hours, the untrusted wrapper for the new readers, a click on the plan and command cards, seeing and pressing Nova by name, and memory across talks (2026-12-16: a profile and notes as Markdown files the user can read and delete, a recall tool and a Memory card; [design](superpowers/specs/2026-12-16-nova-memory-design.md)). She also searches the web, with Google or Tavily, and speaks up about finished sessions, builds and timers as the user chose for each event. Proactive audio and voice-activity tuning were tried in the eval and not turned on; push-to-talk is not planned. What is still open, with its place in `docs/ROADMAP.md`:

| # | Idea | Where in the roadmap | Size |
|---|---|---|---|
| 1 | `started` for slow work; "acknowledge before a silence" | Now, batch 1 | S |
| 2 | Memory: the one-time recap (the rest is built) | Now, batch 2: Nova AI remembers | S |
| 3 | Untrusted wrapper for `claude_status` (the last reader without it) | Now, batch 2 | S |
| 4 | Undo: stack of 10, popped first, only when the old state was read | Now, batch 5 | M |
| 5 | A click as well as the voice for the approvals that have no card | Now, batch 5 | S |
| 6 | Drag by name (the rest of the mouse and keyboard inside Nova) | Now, batch 5 | M |
| 7 | One look at the screen, sent after the tool answer | Now, batch 5: Look at Nova | M |

## What we do not take

- **The phone dashboard as built:** open on the network, plain HTTP, tokens that never expire, every tool reachable. Nova's remote link stays paired and narrow.
- **Running code the model wrote**, or installing packages it picked. Claude Code does coding, with its own permissions.
- **File tools across the whole home folder.** Nova AI's file actions stay where Nova's sidebar reaches.
- **Logging tool arguments and memory values**, and **a clipboard helper that reads passwords**.
- **Silent saves to memory from anything but the user's own words.**
- **Control outside Nova** (opening, closing, clicking and typing in other apps): Nova AI acts only inside Nova (the user, 2026-12-08). Item 6 above takes the ideas behind it into Nova.
- **Their research agents:** Claude Code is the agent; Nova AI hands off.
