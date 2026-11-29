# Security

Helm runs shells, often as administrator, and reads and writes your files, so security reports are taken seriously.

## Reporting a problem

Please report security problems privately through [GitHub's private vulnerability reporting](https://github.com/blakazulu/helm/security/advisories/new), not in a public issue. Include what you found, how to reproduce it, and which version you used (Settings > About).

You will get an answer as soon as possible, and credit in the changelog once a fix ships, if you want it.

## What Helm protects

- **Previews are sealed off.** HTML previews and dev-server previews run in sandboxed frames on their own origins, with a Content Security Policy that blocks the network, and they cannot reach Helm's backend.
- **The Tauri channel patch.** Helm ships Tauri with one fix (`src-tauri/vendor/HELM-PATCH.md`) so that a framed page cannot read terminal output through Tauri's channel data command.
- **No shell for git and tools.** Ship, the remote status and adb run programs directly with argument lists, never through a shell, and Ship never force-pushes.
- **Logs stay clean.** Logs never contain terminal output, file contents, clipboard contents, typed text, prompts or URLs.
- **Answers are checked.** An agent's question is read again before Helm types an answer, and nothing is typed if the question changed.
