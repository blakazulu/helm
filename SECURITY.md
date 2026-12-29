# Security

Nova runs shells, often as administrator, and reads and writes your files, so security reports are taken seriously.

## Supported versions

Only the [latest release](https://github.com/blakazulu/nova/releases/latest) gets fixes. A bad release is fixed in a new version, never replaced.

## Reporting a problem

Please report security problems privately through [GitHub's private vulnerability reporting](https://github.com/blakazulu/nova/security/advisories/new), not in a public issue. Include what you found, how to reproduce it, and which version you used (Settings > About and logs). Leave out passwords, keys and private file contents.

You will get an answer as soon as possible, and credit in the changelog once a fix ships, if you want it.

## What Nova protects

- **Previews are sealed off.** HTML previews run in a sandboxed frame of their own, with a Content Security Policy that blocks the network. In a file window, scripts are off until you turn them on. A mockup shown in the preview window or in a team's question runs its scripts at once, in the same kind of frame and also without the network. A dev-server preview is your own running site: it has its scripts and its network, in a sandboxed frame on its own origin. Neither can reach Nova's backend.
- **The built-in browser is separate.** Websites there cannot reach Nova, your files or your terminals.
- **The Tauri channel patch.** Nova ships Tauri with one fix (`src-tauri/vendor/NOVA-PATCH.md`) so that a framed page cannot read terminal output through Tauri's channel data command.
- **No shell for git and tools.** Ship's Git steps, the remote status and adb run programs directly with argument lists, never through a shell, and Ship never force-pushes. The one exception is a command that you set yourself to run before a push.
- **Logs stay clean.** The logs of a released Nova never contain terminal output, file contents, clipboard contents, typed text, prompts or URLs. A development build also keeps a record of what you and Nova AI say, in its own data folder, to find faults.
- **Answers are checked.** An agent's question is read again before Nova types an answer, and nothing is typed if the question changed.
- **Keys stay in Windows.** Your Google and Tavily keys are kept in Windows Credential Manager.
- **Updates are checked.** An update comes from GitHub over HTTPS, and must have the size and the SHA-256 that GitHub lists. Nothing is downloaded until you click.

## What Nova does not protect you from

Know these before you use it. They are choices, not faults, and most have a switch.

- **Agents work without asking at first.** The Claude Code, Codex and OpenCode windows that you open in Nova start with permission questions off, and Codex then without its sandbox. The switch is under each agent in Settings > Agents. A team with several builders has its own switch in its start window, also on at first. The agents of a team with one builder, and an agent that helps another one, follow the settings of their own program.
- **Nova starts as administrator at first.** What runs in its windows, agents included, has the same rights. Turn it off in Settings > General.
- **A team's folders are not a sandbox.** Several builders work in Git worktrees and are told which files are theirs, but a command that an agent runs can reach outside its folder. The guard that keeps builders and reviewers from committing or pushing lets a command through when it fails, and in Codex it works only once you trusted its hook.
- **Agents can act as you on websites.** The built-in browser keeps you signed in. A Yes to a site covers its signed-in pages, and a team with several builders that works without asking opens any site without a question. Such a team never asks about pages on your own PC (localhost).
- **A mockup on your phone is open to your network.** Until you stop its server, anyone on your network can open the whole mockups folder, or everything in the folder of a Python web server that you already run there and that Nova uses instead.
- **The installer is not signed.** The [README](README.md#install) says how to check its hash and its build record. They show where the file was built, not that the code is safe.

What goes to which service is in the [README](README.md#what-leaves-your-pc).
