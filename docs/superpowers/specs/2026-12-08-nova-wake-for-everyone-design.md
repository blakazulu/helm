# Hey Nova for everyone (Nova roadmap, Now 4)

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The download is in [nova_wake.rs](../../../src-tauri/src/nova_wake.rs), with [nova-wake.spec.ts](../../../e2e/tests/nova-wake.spec.ts). `%LOCALAPPDATA%\Helm\wake` is not a missed rename: the data folder keeps the old name. The license terms were read on 2026-12-08, so check them again before changing what is shipped. The model release `wake-model-v1` and the rule for a new one are under "Hey Nova" in [DECISIONS.md](../../DECISIONS.md).

## Why

"Hey Nova" is on by default but works only on the user's PC: the three model files live in `%LOCALAPPDATA%\Helm\wake\` there and nowhere else, so on any other PC the Settings row says "Wake word model not installed" and asks the user to find files they cannot get.

## What the licences allow (checked 2026-12-08)

- openWakeWord's code is Apache 2.0. Its own trained phrase models are CC BY-NC-SA 4.0 (non-commercial) because of their training data. `hey_nova.onnx` is trained the same way, so it carries the same terms.
- The two shared models (`melspectrogram.onnx`, `embedding_model.onnx`) have no clear licence: the README says the embedding is a rebuild of Google's Apache 2.0 model, and three open issues (#338, #348, #357) ask whether a paid app may ship them, with no answer.
- Mark LVIII and ULTRON ship no models: the first time the wake word is turned on, they download openWakeWord's files from openWakeWord's own release.
- Helm is free and MIT. Non-commercial terms allow sharing a model in a free app with credit. The user agreed (2026-12-08) to publish `hey_nova.onnx` under CC BY-NC-SA 4.0.

## Approaches

1. **Download on first use (picked).** Helm ships no model. When the user turns Hey Nova on and a file is missing, Helm downloads it: the two shared models from openWakeWord's v0.5.1 release, `hey_nova.onnx` from a release of Helm's own repo. Helm never redistributes the shared models, so their open question does not touch it. Startup stays offline.
2. Bundle all three in the installer. Simplest for the user, but Helm would then redistribute the shared models whose licence is unclear, and the installer and repo would carry a non-commercial file next to MIT code.
3. Train a model on commercially clean data. Needed only if Helm is ever sold; weeks of work for no gain today.

## The design

**Files and where they come from** (pinned in Rust: URL, size, SHA-256; a file that does not match is deleted and the download fails):

| File | From | Size | SHA-256 |
|---|---|---|---|
| `melspectrogram.onnx` | `github.com/dscripka/openWakeWord/releases/download/v0.5.1/` | 1,087,958 | `ba2b0e0f8b7b875369a2c89cb13360ff53bac436f2895cced9f479fa65eb176f` |
| `embedding_model.onnx` | the same release | 1,326,578 | `70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f` |
| `hey_nova.onnx` | `github.com/blakazulu/helm/releases/download/wake-model-v1/` (a release made once, for this file only) | 859,403 | `26b5f3233775aafbae741de94ca13c29cf638888f6c85b5d4df6cbeaa327f870` |

The user's own copies match these hashes, so their PC never downloads.

**Rust** (`nova_wake.rs`, reusing `update.rs`'s host policy: https to github.com and githubusercontent.com only, and its hash check):

- A command `nova_wake_fetch` downloads the missing files one by one to `<name>.part` in the wake folder, checks size and hash, then renames. It tells the page its progress on the wake channel (`{t:'fetch', file, done, total}`, then `ok` or `failed` with a reason word: `offline`, `blocked`, `mismatch`, `disk`).
- Only one fetch at a time; a second call joins the first. Cancelled by turning the switch off.
- Sandbox mode never touches the network: a fake fetch copies from a test folder (`HELM_E2E_WAKE_SRC`) so e2e can walk every state.
- The log gets file names, sizes, timings and the reason word only.

**The Settings row** (the only visible change; picked: round 49 A, `mockups/round49/a-note.html`, a note under the description and a thin bar along the row's bottom):

- No model: the switch can be turned on (today it cannot). On, Helm downloads, the note shows progress ("Downloading the wake word, 1.2 of 3.3 MB"), and the listener starts when the files are in.
- A failure keeps the switch as it is, with the reason in one line and a Try again button; Open folder stays for people who put the files there themselves.
- Nova's `nova_settings` turning the wake word on goes through the same download.

**On by default (the user, 2026-12-08).** The wake word stays on by default for everyone. So on a new PC, Helm downloads the files in the background soon after its first start (after the window shows, never in the way of startup, which stays offline-safe). The note under the switch says what is happening. Offline or a failed download leaves the switch on with the reason and Try again, and Helm tries again on its next start; it never retries in a loop.

**Credit and licence:**

- The Helm release `wake-model-v1` holds `hey_nova.onnx` and a `LICENSE-hey-nova.txt` (CC BY-NC-SA 4.0, credit to openWakeWord's training method).
- The repo's README gets a short "Wake word" section: the model is non-commercial and separate from the MIT code; the shared models come from openWakeWord.
- Settings > About (or the wake row's info) names openWakeWord.

**Publishing the model** is a separate step that needs its own yes, like every release step: create the `wake-model-v1` release with the file and the licence.

## Checks

- Rust tests: a pinned hash or size that does not match is rejected and the `.part` file removed; a URL outside the policy is refused; a fetch that is already running is joined; files already there and matching are not downloaded again.
- E2e (`nova-wake.spec.ts`, app): turn on with no model walks downloading to listening (fake fetch); a failed fetch shows the reason and Try again; turning off mid-download cancels it; the demo row is unchanged.
- No e2e or Rust test reaches the real network.

## Left to the builder

- The exact wording of the notes (shown in the mockup round first).
- Whether the progress note updates per chunk or every 100 ms (the page never repaints per chunk: once a frame at most).
