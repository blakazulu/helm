# Vendored Tauri 2.12.7 with one security fix

`vendor/tauri` is the `tauri` crate 2.12.7 from crates.io, used through `[patch.crates-io]` in
`src-tauri/Cargo.toml`. The only change is in `src/webview/mod.rs` (search for `HELM PATCH`):
`Webview::on_message` lets the channel data command `plugin:__TAURI_CHANNEL__|fetch` skip the ACL
only for the app's own origin (`channel_fetch_allowed`), instead of for every origin.

Drop the vendored copy (and the `[patch.crates-io]` entry) once a Tauri release carries an
equivalent fix; then re-run `e2e/tests/devservers.spec.ts` (the channel thief) and
`e2e/tests/previews.spec.ts`.

The change, in `src/webview/mod.rs` (`on_message`) and `src/lib.rs`:

- `on_message` builds `app_origins` (the `tauri` protocol URL and the app URL) and the ACL
  exemption reads `!helm_channel_fetch_allowed(&request.cmd, &request.url, &app_origins)` instead of
  `request.cmd != crate::ipc::channel::FETCH_CHANNEL_DATA_COMMAND`.
- `pub fn helm_channel_fetch_allowed(cmd, origin, app_origins)` (end of `src/webview/mod.rs`): the
  command is the channel fetch and the origin (scheme, host, port) is one of the app's.
- `pub const HELM_PATCHED: bool = true;` in `src/lib.rs`. Helm's `src/patch_check.rs` asserts it at
  compile time and unit-tests `helm_channel_fetch_allowed`, so the build or `cargo test` fails if
  the patched crate is not the one in use.

## Moving to a newer Tauri before upstream fixes it

1. Check the new release first: if `on_message` no longer exempts the channel fetch for every
   origin (or limits it to the app's own origin), drop the vendored copy instead.
2. Copy the new crate from the registry (`~/.cargo/registry/src/*/tauri-<version>`) over
   `src-tauri/vendor/tauri`, keeping this file.
3. Re-apply the three changes above (search for `HELM PATCH` in the old copy, or `git diff` the
   previous vendor commit against the registry copy it came from).
4. Bump `tauri` in `src-tauri/Cargo.toml` to the same version (the `[patch.crates-io]` entry only
   applies when the versions match; `cargo tree -i tauri` must show `vendor/tauri`).
5. `cargo test` (patch_check), `cargo clippy`, and `npm run e2e` in `e2e/`.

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
