<div align="center">

# Helm

**Every agent, terminal and file from every project, on one board.**

A desktop terminal for the way developers work now: you prompt, review, decide and ship,
while several Claude Code agents do the typing. Helm keeps all of them in sight.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Platform: Windows](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0078D6)
![Built with Tauri](https://img.shields.io/badge/built%20with-Tauri%202-24C8DB)

![Helm: terminals and a Claude agent waiting for an answer, on one board](docs/images/helm-board.png)

</div>

## Why Helm

Most editors are built around the file you are editing, with an AI chat added on the side. Helm turns that around. It is built around the agents and terminals that are running, with an editor added on the side.

| | Classic IDE | Helm |
| --- | --- | --- |
| What sits in the middle | The file you are editing | The agents and terminals that are running |
| How many projects | One per window | All of them, on one board |
| Which agents | The IDE's own chat panel | The Claude Code CLI you already use, as many as you like |
| Your job | Writing code | Prompting, reviewing, deciding, shipping |

## What you get

**One board for everything.** Terminals, Claude windows and files float as glass windows you can fling, fold, fill and arrange (grid, side by side, stacked, cascade, focus). Each project gets its own color, so you always know which window belongs where.

**Agents you can supervise at a glance.** Every Claude window shows what it is doing: Working, Needs you, Finished or Failed, with its current task, todo progress and context use. When one asks a question, its button turns amber and you answer with one click. Helm checks the question again before it types anything. You get a Windows notification when an agent waits while you are in another app.

**Ship without typos.** Ship follows each project's push routine (branches, merges, changelog, version bump) as a checklist. Helm never force-pushes.

**A real file manager in the sidebar.** Works like Explorer: multi-select, copy and paste to and from Explorer, drag to move, Recycle Bin, rename. Changed files light up, and resting on a project shows its git changes, branch and what is not pushed yet.

**Files without leaving the board.** Edit with syntax colors, see a side-by-side diff against the last commit, and preview Markdown, PDF, Word, Excel, CSV, HTML, images, video and audio.

**Find anything fast.** Press Shift twice to find a file by name across all your projects, or `Ctrl+Shift+F` to search inside files. Built on the same engine as ripgrep.

**Dev servers, handled.** A green dot shows which projects have a server running and on which port. Open a live preview at phone, tablet or desktop size, reload on save, or scan a QR code to open it on your phone.

**A browser beside your terminals.** Open a site or a dev server in a panel at the right, point at something and tell your agent what to change. Agents can use the browser too, after you allow the site.

**Your machine in view.** Live CPU, GPU, VRAM and temperature in the top bar, plus a Control center with top processes, Android devices (wireless pairing, build and install, logcat), your scheduled tasks, and watches that ping you when a command's output changes.

**CI and deploys on your project rows.** A glance at the sidebar tells you whether GitHub CI passed, the Netlify site is live, and there are open pull requests.

**Private by design.** Everything runs on your PC. Helm's logs hold failures and timings only, never terminal output, file contents, clipboard contents or anything you type.

## Get Helm

Helm runs on Windows 10 and 11.

### Install

[Download for Windows](https://github.com/blakazulu/helm/releases/latest): run `Helm_<version>_x64-setup.exe`. It installs for your user only and needs no admin rights. Then open **Helm** from the Start menu.

The installer is not signed, so Windows may warn you the first time. To check the file you downloaded, compare its hash with `SHA256SUMS.txt` on the release page, or verify its build record:

```powershell
Get-FileHash .\Helm_<version>_x64-setup.exe
gh attestation verify .\Helm_<version>_x64-setup.exe --repo blakazulu/helm
```

### Build it yourself

1. Install [Rust](https://rustup.rs) and [Git](https://git-scm.com).
2. In a terminal, run:
   ```powershell
   cargo install tauri-cli --locked
   git clone https://github.com/blakazulu/helm.git
   cd helm\src-tauri
   cargo tauri build
   ```
3. Run the installer it made: `src-tauri\target\release\bundle\nsis\Helm_<version>_x64-setup.exe`. It installs for your user only and needs no admin rights.
4. Open **Helm** from the Start menu.

Helm starts as administrator by default, so your shells can do admin work without a prompt per window. Windows asks once when Helm opens. Prefer not to? Turn it off in Settings > General.

The installer only installs. The setup on the first start asks which agents you use and can add small hooks to Claude Code's `settings.json` (after a backup). They tell Helm when an agent is working, waiting or done and what runs in its background, and tell each Claude in a Helm window to save HTML mockups in the project's `mockups` folder, where Helm shows them. They never record your prompts. Remove them any time in Settings > Agents; uninstalling Helm removes them too.

### Updates

Helm asks GitHub once when it starts whether a newer version exists. It is one anonymous request for the public release list (no account, no identifier, nothing about your PC or projects). Nothing is downloaded until you click: a popup at the bottom left offers Update now, On next close or Dismiss. Turn the check off in Settings > About and logs, or press Check now there to ask on demand.

Before it installs anything, Helm checks that the download comes from GitHub over HTTPS, has the size GitHub lists, and matches the SHA-256 checksum GitHub publishes for that file. This catches a damaged or swapped download. It does not prove the code is safe: for that, the build record on the release page can be checked with `gh attestation verify`. Update now closes Helm (its terminals and agents end) and opens it again; On next close installs after you quit and does not open Helm again.

### Just looking?

Helm's interface also runs in a browser as a demo with sample projects and pretend shells, so you can click around safely. See [CONTRIBUTING.md](CONTRIBUTING.md#try-the-demo) for the two commands that start it.

## Your first five minutes

1. **Pick your code folder.** The sidebar starts on `C:\Code` (or your home folder). Click the path at the top to choose another.
2. **Open a terminal.** Double-click the empty board, or press `Ctrl+Shift+T`. Drag a folder onto the board to open a terminal right there.
3. **Start an agent.** Press `Ctrl+Shift+A`, or drop a folder on **Drop a folder for Claude**. Recent Claude sessions can be resumed from the same spot.
4. **Answer when asked.** An amber button means an agent needs you. `Ctrl+J` jumps to the next one; click an answer to send it.
5. **Find a file.** Press Shift twice and start typing.
6. **Learn the rest.** `Ctrl+/` lists every shortcut, and you can change most of them there.

## Handy keys

| Keys | What it does |
| --- | --- |
| `Ctrl+Shift+T` / `Ctrl+Shift+A` | New terminal / new Claude window |
| `Ctrl+J` | Next agent that needs you |
| `Ctrl+.` | The cockpit: Needs you, Running, Ship, Servers |
| `Shift` `Shift` | Find a file by name |
| `Ctrl+Shift+F` | Search inside files |
| `Ctrl+B` | Fold the sidebar to a slim rail |
| `Ctrl+Shift+M` | Control center |
| `Ctrl+,` | Settings |
| `Ctrl+/` | Every shortcut |

## Under the hood

Helm is one self-contained web page (built from the parts in `page/`) with a small, fast Rust backend built on [Tauri 2](https://tauri.app). Terminals draw on the GPU with [xterm.js](https://xtermjs.org), file search uses ripgrep's engine, and the git status comes from a file watcher instead of polling. Every feature is covered by end-to-end tests that drive the real app.

- [ARCHITECTURE.md](ARCHITECTURE.md): how it fits together, in plain words.
- [Interactive architecture map](https://raw.githack.com/blakazulu/helm/master/docs/architecture.html): click through the layers and follow the data flows ([source](docs/architecture.html)).
- [CHANGELOG.md](CHANGELOG.md): what changed in each version.

## Wake word

"Hey Nova" listens with three small models that are not part of this repo or the installer: the first time the wake word is on, Helm downloads them (about 3.3 MB) and checks each against a pinned size and SHA-256.

- `hey_nova.onnx`, the phrase's own model, is licensed [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) (non-commercial, because of its training data), separate from Helm's MIT code. It is trained with [openWakeWord](https://github.com/dscripka/openWakeWord)'s method and comes from this repo's `wake-model-v1` release.
- `melspectrogram.onnx` and `embedding_model.onnx` are [openWakeWord](https://github.com/dscripka/openWakeWord)'s shared models (its code is Apache-2.0), downloaded from openWakeWord's own v0.5.1 release.

## Use it, change it, share it

Helm is free and open source under the [MIT License](LICENSE).

- **Use it** for anything, personal or commercial.
- **Change it:** fork the repo and make it yours.
- **Give credit:** keep the license notice in your copy, and please mention that your version is based on [Helm by blakazulu](https://github.com/blakazulu/helm), with a link back here.

Ideas, bug reports and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Found a security problem? See [SECURITY.md](SECURITY.md).
