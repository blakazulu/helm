# Vendored Tauri 2.12.7 with one security fix

`vendor/tauri` is the `tauri` crate 2.12.7 from crates.io, used through `[patch.crates-io]` in
`src-tauri/Cargo.toml`. The only change is in `src/webview/mod.rs` (search for `HELM PATCH`):
`Webview::on_message` lets the channel data command `plugin:__TAURI_CHANNEL__|fetch` skip the ACL
only for the app's own origin (`channel_fetch_allowed`), instead of for every origin.

Drop the vendored copy (and the `[patch.crates-io]` entry) once a Tauri release carries an
equivalent fix; then re-run `e2e/tests/devservers.spec.ts` (the channel thief) and
`e2e/tests/previews.spec.ts`.

## Report for upstream (tauri-apps/tauri, security advisory)

Title: Channel data can be taken by any frame or remote origin (`plugin:__TAURI_CHANNEL__|fetch` skips the ACL)

Tauri 2.12.7, Windows (WebView2). `Channel::send` delivers a JSON payload of 8192 bytes or more
(raw: 1024) by putting it in `ChannelDataIpcQueue` under a sequential per-webview id and telling the
page to fetch it with `plugin:__TAURI_CHANNEL__|fetch`. In `Webview::on_message` that command is
exempt from the ACL check for every origin (`request.cmd != FETCH_CHANNEL_DATA_COMMAND`, the
"remove in v3" special case), including remote origins with no capability. On Windows the
initialization scripts run in every frame (wry documents that `for_main_frame_only` is ignored
there), so a subframe has `window.__TAURI_INTERNALS__.invoke` with a valid invoke key. A page in an
iframe of the app (or any remote page the webview shows) can therefore call
`invoke('plugin:__TAURI_CHANNEL__|fetch', null, { headers: { 'Tauri-Channel-Id': String(id) } })`
for ids 0, 1, 2, ... and receive queued channel messages meant for the app's main frame; the data is
removed from the queue, so the app also loses it.

Reproduction: an app streams large channel messages (a terminal's output in batches over 8 KB); a
page at `http://localhost:5173` in an iframe of the app sweeps channel ids in a loop. It received a
23 KB batch of terminal output within seconds, and the app's terminal missed it.

Suggested fix: allow the exemption only for the app's own origin (the `tauri` protocol or the app
URL), or require the channel's owner: store the webview frame or origin that created the channel
with its queued data and reject fetches from anywhere else.
