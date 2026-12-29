<div align="center">

# Nova

**Every agent, terminal and file from every project, on one board.**

A free, open source desktop terminal for Windows. You prompt, review, decide and ship,
while Claude Code, Codex and OpenCode do the typing. Nova keeps all of them in sight.

[Website](https://nova.esekpo.co.il/) | [Features and limits](https://nova.esekpo.co.il/features/) | [Demo in the browser](https://nova.esekpo.co.il/demo/) | [Download](https://github.com/blakazulu/nova/releases/latest/download/Nova-setup.exe)

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Platform: Windows](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0078D6)
![Built with Tauri](https://img.shields.io/badge/built%20with-Tauri%202-24C8DB)

![Nova: terminals and a Claude agent waiting for an answer, on one board](docs/images/nova-board.png)

</div>

## Why Nova

Most editors are built around the file you are editing, with an AI chat added on the side. Nova turns that around. It is built around the agents and terminals that are running, with an editor added on the side.

| | Classic IDE | Nova |
| --- | --- | --- |
| What sits in the middle | The file you are editing | The agents and terminals that are running |
| How many projects | One per window | All of them, on one board |
| Which agents | The IDE's own chat panel | The Claude Code, Codex and OpenCode you already use, with your own accounts or AI provider |
| Your job | Writing code | Prompting, reviewing, deciding, shipping |

## What you get

**One board for everything.** Terminals, agent windows and files float as glass windows you can fling, fold, fill and arrange (grid, side by side, stacked, cascade, focus). Each project gets its own color, so you always know which window belongs where.

**Agents you can supervise at a glance.** With live status on, a Claude or Codex window shows whether it works, needs you or is done, and Windows can notify you while you are in another app. A Claude window also shows its current task, todo progress and context use, and you answer its questions with one click. Nova checks the question again before it types anything. [What each agent supports](#what-each-agent-supports) has the differences.

**Agent teams.** Give a team one goal. An orchestrator splits it into tasks, builders do them and reviewers check the work. [More about teams](#agent-teams).

**Nova AI, a voice assistant.** Optional. Ask who needs you, have windows opened and arranged, pass work to an agent or start a team, in English or Hebrew. She needs your own Google AI key; a free one works.

**Mockups you can pick from.** When an agent saves HTML designs in the project's `mockups` folder, Nova shows them full size. Pick one and send it back, or open it on your phone.

**Ship without typos.** Ship follows each project's push routine (commit, pull, push, and a second branch or a command of your own when you set one) as a checklist. Nova never force-pushes.

**A real file manager in the sidebar.** Works like Explorer: multi-select, copy and paste to and from Explorer, drag to move, Recycle Bin, rename. Changed files light up, and resting on a project shows its git changes, branch and what is not pushed yet.

**Files without leaving the board.** Edit with syntax colors, see a side-by-side diff against the last commit, and preview Markdown, PDF, Word, Excel, CSV, HTML, images, video and audio.

**Find anything fast.** Press Shift twice to find a file by name across all your projects, or `Ctrl+Shift+F` to search inside files. Shift twice works in a terminal or the editor only after you turn that on in Settings > Terminals. Built on the same engine as ripgrep.

**Dev servers, handled.** A green dot shows which projects have a server running and on which port. Open a live preview at phone, tablet or desktop size, reload on save, or scan a QR code to open it on your phone.

**A browser beside your terminals.** Open a site or a dev server in a panel at the right, point at something and tell your agent what to change. Agents can use the browser too. They ask you first for each site. In a team with several builders they do not ask for pages on your own PC (localhost), and for no site at all while the team [works without asking](#permission).

**Your machine in view.** Live CPU, GPU, VRAM and temperature in the top bar, plus a Control center with top processes, Android devices (wireless pairing, build and install, logcat), your scheduled tasks, and watches that ping you when a command's output changes.

**CI and deploys on your project rows.** A glance at the sidebar tells you whether GitHub CI passed, the Netlify site is live, and there are open pull requests.

**Your setup, backed up.** Nova keeps a copy of your Claude Code and Codex settings on this PC, and in a private GitHub repo only if you pick one.

**Private by design.** Nova has no account, no server of its own and no usage tracking. Its logs hold failures, counts and timings, never terminal output, file contents, clipboard contents or anything you type. Your agents and the services you turn on do get data: see [What leaves your PC](#what-leaves-your-pc).

## What each agent supports

Nova runs the agents you already use. It does not include them or an account for them. Turn on one, two or all three in Settings > Agents.

| In Nova | Claude Code | Codex | OpenCode |
| --- | --- | --- | --- |
| A window of its own, and the built-in browser | Yes | Yes | Yes |
| Working, done or needs you | Yes, with hooks | Yes, with hooks | No |
| Answer its questions from Nova's buttons | Yes | No, in its window | No, in its window |
| Any role in a team with one builder | Yes | Yes | Yes |
| A role in a team with several builders | Any | Any, but it builds only with its Windows sandbox on | Any |
| Usage meter (5-hour and 7-day limits) | Yes | Yes | No |
| Auto-model | Yes, as a mod | Yes, outside teams | No |
| Recent sessions in the list | Yes | Yes | No |
| Backup of its setup | Yes | Yes | No |

The [features page](https://nova.esekpo.co.il/features/#agents) has the full table.

## Agent teams

Right-click a project, or open the + menu, and choose **Start a team**.

- **One builder** is how every team starts: an orchestrator, a builder and a reviewer take turns. The builder works right in your project folder, so its changes are there before the review.
- **Several builders** work at the same time once you turn on "Allow multiple builders". Each one has its own Git worktree, and only merged work reaches your project. The default is up to 3 builders, 1 reviewer for each and 8 agents in all.
- **What it needs:** several builders need a Git project with at least one commit, and without submodules or an unfinished merge.
- **The result** of several builders lands in your project as changes that are not committed. A push shows you the files and the message, and waits for your click.
- **Reviews have limits.** With several builders, after 3 review rounds of a task the orchestrator decides, and it can accept work with open findings, for a reason that you see. Check the result yourself.
- **From version 0.26.0:** a Status button that says whether a team works, waits or is stuck, and a next goal that you write in the orchestrator's chat. Claude writes the Status summary, also from what Codex agents wrote, so their words then go to Anthropic. The [changelog](CHANGELOG.md) says which version has them, and the [releases](https://github.com/blakazulu/nova/releases) show which versions you can download.

## Permission

**Agents work without asking at first.** The Claude Code, Codex and OpenCode windows that you open in Nova run commands and change files without asking you, and Codex then runs without its own sandbox. Nova also starts as administrator by default, and what runs in its windows has the same rights.

- To be asked, turn off "Work without asking for permission" under each agent in Settings > Agents.
- To run without administrator rights, turn that off in Settings > General.
- A team with several builders has its own switch in the start window, "Work without asking me for permission". It is on at first, covers every agent of the team, and also lets them open any website in Nova's browser, where you may be signed in. In a team that Nova AI starts it is off.
- A team with one builder has no switch: each agent follows the settings of its own program, such as Claude Code's.

These always ask, or wait for your own click: deleting files from the sidebar, ending a program, freeing a port, pausing a scheduled task, changing GPU power and a team's push. That covers what you do in Nova, not what an agent does in its terminal.

## What leaves your PC

| Where it goes | What | When |
| --- | --- | --- |
| Your agent's provider | What you give the agent and what it reads | When you use the agent |
| Google Gemini | What you say to Nova AI and what she reads to answer, with her notes about you | In a talk, with your key |
| Tavily | The search words | When Nova AI searches with your Tavily key |
| GitHub | A request for the newest release | At each start, until you turn it off |
| GitHub and Netlify | Status of your projects, through their own command-line tools | When those tools are signed in |
| GitHub | The backup of your agent setup | Only after you pick a private repo |

Smaller downloads (the wake word, preview viewers, fonts) and the rest are listed under [Privacy and permission](https://nova.esekpo.co.il/features/#privacy).

## Get Nova

Nova runs on Windows 10 and 11.

### Install

[Download for Windows](https://github.com/blakazulu/nova/releases/latest/download/Nova-setup.exe) and run `Nova-setup.exe`, the installer of the newest version. It installs for your user only and needs no admin rights. Then open **Nova** from the Start menu.

**Nova needs no account.** With all agents turned off in the first setup, it is a terminal with your files, Git and previews. To use an agent, you set that agent up:

- **Claude Code and Codex:** sign in to each with your own account.
- **OpenCode:** choose an AI provider in it. That can also be a [model on your own PC](https://opencode.ai/docs/providers/), without an account.

The first setup can install an agent that is missing.

The [release page](https://github.com/blakazulu/nova/releases/latest) has the same installer under two more names: `Nova_<version>_x64-setup.exe`, and `Helm_<version>_x64-setup.exe` for people who still have Helm, Nova's old name.

The installer is not signed, so Windows may warn you the first time. To check the file you downloaded, compare its hash with `SHA256SUMS.txt` on the release page. With the [GitHub CLI](https://cli.github.com), signed in with `gh auth login`, you can also verify its build record:

```powershell
Get-FileHash .\Nova-setup.exe
gh attestation verify .\Nova-setup.exe --repo blakazulu/nova
```

These checks show that the file matches the release and that GitHub built it from this repo. They do not prove that the code is safe.

### Build it yourself

1. Install [Rust](https://rustup.rs), [Git](https://git-scm.com), [Node 24](https://nodejs.org) and [PowerShell 7](https://aka.ms/powershell). The build needs all four.
2. In a terminal, run:
   ```powershell
   cargo install tauri-cli --locked
   git clone https://github.com/blakazulu/nova.git
   cd nova\src-tauri
   cargo tauri build
   ```
3. Run the installer it made: `src-tauri\target\release\bundle\nsis\Nova_<version>_x64-setup.exe`. It installs for your user only and needs no admin rights.
4. Open **Nova** from the Start menu.

Nova starts as administrator by default, so your shells can do admin work without a prompt per window. Windows asks once when Nova opens. Prefer not to? Turn it off in Settings > General.

The installer only installs. The setup on the first start asks which agents you use and can add small hooks to the settings of Claude Code and Codex (after a backup). They tell Nova when an agent is working, waiting or done and what runs in its background, and tell each Claude in a Nova window to save HTML mockups in the project's `mockups` folder, where Nova shows them. They never record your prompts. Remove them any time in Settings > Agents; uninstalling Nova removes them too.

### Updates

Nova asks GitHub once when it starts whether a newer version exists. It is one anonymous request for the public release list (no account, no identifier, nothing about your PC or projects). Nothing is downloaded until you click: a popup at the bottom left offers Update now, On next close or Dismiss. Turn the check off in Settings > About and logs, or press Check now there to ask on demand.

Before it installs anything, Nova checks that the download comes from GitHub over HTTPS, has the size GitHub lists, and matches the SHA-256 checksum GitHub publishes for that file. This catches a damaged or swapped download. It does not prove the code is safe: for that, the build record on the release page can be checked with `gh attestation verify`. Update now closes Nova (its terminals and agents end) and opens it again; On next close installs after you quit and does not open Nova again.

### Just looking?

[Open the demo](https://nova.esekpo.co.il/demo/): Nova's interface in your browser, with sample projects and pretend shells, so you can click around safely. To run it from the source, see [CONTRIBUTING.md](CONTRIBUTING.md#try-the-demo).

## Your first five minutes

1. **Pick your code folder.** The sidebar starts on `C:\Code` (or your home folder). Click the path at the top to choose another.
2. **Open a terminal.** Press `Ctrl+Shift+T`, or drag a folder from the sidebar onto the board to open a terminal right there.
3. **Start an agent.** Double-click the empty board or press `Ctrl+Shift+A` for the agent that you chose to open first, or drop a folder on **Drop a folder for Claude**. Recent Claude and Codex sessions, and your teams, can be opened again from the same spot.
4. **Answer when asked.** An amber button means an agent needs you. `Ctrl+Shift+J` jumps to the next one. In a Claude window, click an answer to send it.
5. **Find a file.** Click an empty spot on the board, so that no terminal has the keys. Then press Shift twice and start typing.
6. **Learn the rest.** `Ctrl+/` lists every shortcut, and you can change most of them there.

## Handy keys

| Keys | What it does |
| --- | --- |
| `Ctrl+Shift+T` / `Ctrl+Shift+A` | New terminal / new agent window |
| `Ctrl+Shift+L` | Recent sessions and teams |
| `Ctrl+Shift+J` | Next agent that needs you |
| `Ctrl+Shift+Q` | Talk to Nova AI |
| `Ctrl+.` | The cockpit: Needs you, Running, Ship, Servers |
| `Shift` `Shift` | Find a file by name (outside a terminal or the editor) |
| `Ctrl+Shift+F` | Search inside files |
| `Ctrl+B` | Fold the sidebar to a slim rail |
| `Ctrl+Shift+M` | Control center |
| `Ctrl+,` | Settings |
| `Ctrl+/` | Every shortcut (not inside a terminal) |

## Good to know

- Nova is for Windows 10 and 11 (64-bit) only.
- PDF, Word and Excel previews need the internet the first time. Terminals work offline.
- Opening a mockup on your phone needs Python on the PC. Until you stop that server, anyone on your network can open the whole mockups folder. If a Python web server that is open to your network already runs in a Nova terminal above that folder, Nova uses it, and then everything in its folder can be opened.
- GPU figures and power limits need an NVIDIA card.

## Help

- **How something works, and its limits:** the [features page](https://nova.esekpo.co.il/features/).
- **A bug or an idea:** [open an issue](https://github.com/blakazulu/nova/issues) with your version (Settings > About and logs) and what you did. Read a log before you attach it: issues are public.
- **A security problem:** report it privately, see [SECURITY.md](SECURITY.md).

## Under the hood

Nova is one self-contained web page (built from the parts in `page/`) with a small, fast Rust backend built on [Tauri 2](https://tauri.app). Terminals draw on the GPU with [xterm.js](https://xtermjs.org), file search uses ripgrep's engine, and the git status follows a file watcher, with a slow check behind it. End-to-end tests drive the real app and the demo.

- [ARCHITECTURE.md](ARCHITECTURE.md): how it fits together, in plain words.
- [Interactive architecture map](https://raw.githack.com/blakazulu/nova/master/docs/architecture.html): click through the layers and follow the data flows ([source](docs/architecture.html)).
- [CHANGELOG.md](CHANGELOG.md): what changed in each version. It can be ahead of the installers on the [releases page](https://github.com/blakazulu/nova/releases).
- [docs/ROADMAP.md](docs/ROADMAP.md): what is still open.

## Wake word

"Hey Nova" listens with three small models that are not part of this repo or the installer: the first time the wake word is on, Nova downloads them (about 3.3 MB) and checks each against a pinned size and SHA-256.

- `hey_nova.onnx`, the phrase's own model, is licensed [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) (non-commercial, because of its training data), separate from Nova's MIT code. It is trained with [openWakeWord](https://github.com/dscripka/openWakeWord)'s method and comes from this repo's `wake-model-v1` release.
- `melspectrogram.onnx` and `embedding_model.onnx` are [openWakeWord](https://github.com/dscripka/openWakeWord)'s shared models (its code is Apache-2.0), downloaded from openWakeWord's own v0.5.1 release.

## Use it, change it, share it

Nova is free and open source under the [MIT License](LICENSE).

- **Use it** for anything, personal or commercial.
- **Change it:** fork the repo and make it yours.
- **Give credit:** keep the license notice in your copy, and please mention that your version is based on [Nova by blakazulu](https://github.com/blakazulu/nova), with a link back here.

Ideas, bug reports and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Found a security problem? See [SECURITY.md](SECURITY.md).

Nova is not affiliated with Anthropic, OpenAI or Google.
