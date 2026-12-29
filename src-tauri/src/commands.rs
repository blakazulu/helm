//! The Tauri commands the front end calls. Each one is a thin wrapper that runs
//! its blocking work on a worker thread, off the main thread, and goes through
//! `logging::timed_with`: failures are logged with their reason, slow calls
//! as warnings, and quick successes at info (or debug for frequent calls).
//! Only metadata is logged: paths, sizes, counts, exit codes, timings.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use tauri::ipc::Channel;

use crate::admin::{self, AdminState};
use crate::agent_backup::{self, Backup};
use crate::agents;
use crate::aicli;
use crate::automodel;
use crate::claude;
use crate::clip::{self, ClipFiles};
use crate::codex;
use crate::e2e::{self, E2eInfo};
use crate::exec::{self, ExecResult};
use crate::fileops;
use crate::frame::{self, FrameState};
use crate::fsops::{self, DirEntry, Stat, TextFile};
use crate::git::{self, Status};
use crate::locks;
use crate::logging::{
    self, LogEntry, OkLevel, timed, timed_maybe_missing, timed_names, timed_slow, timed_with,
};
use crate::nova;
use crate::nova_check;
use crate::nova_memory;
use crate::nova_samples;
use crate::nova_session;
use crate::nova_wake;
use crate::os::{self, OsInfo};
use crate::settings;
use crate::statusline;
use crate::team_git;
use crate::work::{self, Click};
use crate::transfer::{self, Progress, TransferItem, TransferSummary};
use crate::watch::{SetResult, WatchEvent, Watcher};

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| {
        tracing::error!(
            area = "app",
            reason = e.to_string().as_str(),
            "worker failed"
        );
        format!("EIO: worker failed: {e}")
    })
}

/// `git status` slower than this is logged as a warning (it runs about once a
/// second per project while files change, and a busy disk makes 2 s normal).
const GIT_STATUS_SLOW_MS: u128 = 3_000;
/// One `remote_status` round (gh and netlify-cli for every active project, in
/// parallel) slower than this is logged as a warning.
const REMOTE_SLOW_MS: u128 = 30_000;

#[tauri::command]
pub async fn nova_readdir(path: String) -> Result<Vec<DirEntry>, String> {
    blocking(move || {
        timed_maybe_missing("fs", "readdir", OkLevel::Debug, |kv| {
            kv.str("path", &path);
            let entries = fsops::read_dir(&path)?;
            kv.num("entries", entries.len());
            Ok(entries)
        })
    })
    .await?
}

#[tauri::command]
pub async fn nova_stat(path: String) -> Result<Stat, String> {
    blocking(move || {
        timed_maybe_missing("fs", "stat", OkLevel::Debug, |kv| {
            kv.str("path", &path);
            fsops::stat(&path)
        })
    })
    .await?
}

/// "dir", "file" or `None` (not there, or not readable) for a path-like word
/// in terminal output, asked as the pointer rests on its line. The word comes
/// from the screen, so the log never gets it: only whether it was found.
#[tauri::command]
pub async fn nova_path_kind(path: String) -> Result<Option<String>, String> {
    blocking(move || {
        timed_with("fs", "path kind", OkLevel::Silent, |kv| {
            let kind = fsops::stat(&path).ok().map(|s| {
                if s.is_directory { "dir" } else { "file" }.to_string()
            });
            kv.num("found", kind.is_some());
            Ok(kind)
        })
    })
    .await?
}

/// For the ends of paths and the file names in terminal output: the files in `dir`'s project each may be, newest first
/// (pathtail.rs). The log gets only how many were found.
#[tauri::command]
pub async fn nova_path_tail(dir: String, tails: Vec<String>) -> Result<Vec<Vec<String>>, String> {
    blocking(move || {
        timed_with("fs", "path tail", OkLevel::Silent, |kv| {
            let got = crate::pathtail::find(std::path::Path::new(&dir), &tails);
            kv.num("found", got.iter().filter(|g| !g.is_empty()).count());
            Ok(got.into_iter().map(|g| g.iter().map(|p| p.to_string_lossy().into_owned()).collect()).collect())
        })
    })
    .await?
}

#[tauri::command]
pub async fn nova_exists(path: String) -> Result<bool, String> {
    blocking(move || {
        timed_with("fs", "exists", OkLevel::Debug, |kv| {
            kv.str("path", &path);
            let found = fsops::exists(&path);
            kv.num("found", found);
            Ok(found)
        })
    })
    .await?
}

/// Whether a path is there, gone, or cannot be asked about, and whether it
/// is on a fixed disk. The log gets the answer, never the path.
#[tauri::command]
pub async fn nova_path_state(path: String) -> Result<fsops::PathState, String> {
    blocking(move || {
        timed_with("fs", "path_state", OkLevel::Debug, |kv| {
            let st = fsops::path_state(&path);
            kv.str("state", &format!("{:?}", st.state).to_lowercase())
                .num("fixed", st.fixed);
            Ok(st)
        })
    })
    .await?
}

#[tauri::command]
pub async fn nova_read_file(path: String, encoding: String) -> Result<String, String> {
    blocking(move || {
        timed_with("fs", "read_file", OkLevel::Info, |kv| {
            kv.str("path", &path).str("encoding", &encoding);
            let data = fsops::read_file(&path, &encoding)?;
            kv.num("bytes", data.len());
            Ok(data)
        })
    })
    .await?
}

/// The first `max` bytes of a file as raw bytes (an `ArrayBuffer` on the page,
/// no base64), for the PDF, Word, Excel and large CSV previews. The log gets
/// the sizes and the time only, never the path or the contents.
#[tauri::command]
pub async fn nova_read_bytes(path: String, max: u64) -> Result<tauri::ipc::Response, String> {
    blocking(move || {
        timed_with("fs", "read_bytes", OkLevel::Info, |kv| {
            kv.num("max", max);
            let data = fsops::read_bytes(&path, max)?;
            kv.num("bytes", data.len());
            Ok(tauri::ipc::Response::new(data))
        })
    })
    .await?
}

/// Keeps an HTML page for the preview frame and returns its id (the frame loads
/// `novapreview://<id>/<name>`). `dir`: the file's folder, whose CSS, images,
/// fonts and media the page may load. Logged with the size only (never a path).
#[tauri::command]
pub fn preview_put(
    state: tauri::State<'_, crate::preview::Previews>,
    html: String,
    scripts: bool,
    dir: Option<String>,
    name: Option<String>,
) -> Result<String, String> {
    timed_with("preview", "put", OkLevel::Debug, |kv| {
        kv.num("bytes", html.len())
            .num("scripts", scripts)
            .num("files", dir.is_some());
        state.put_in(html, scripts, dir.as_deref(), name.as_deref())
    })
}

/// A token for streaming one video or audio file to the preview
/// (`http://novamedia.localhost/<id>`, served in ranges by `media::Media`).
/// Logged with the type and size only.
#[tauri::command]
pub async fn media_open(
    state: tauri::State<'_, Arc<crate::media::Media>>,
    path: String,
) -> Result<crate::media::Opened, String> {
    let m = state.inner().clone();
    blocking(move || {
        timed_with("media", "open", OkLevel::Info, |kv| {
            kv.str("type", crate::media::mime_of(&path).unwrap_or("other"));
            let o = m.open(&path)?;
            kv.num("bytes", o.size);
            Ok(o)
        })
    })
    .await?
}

/// Forgets a media token (its preview closed).
#[tauri::command]
pub fn media_close(state: tauri::State<'_, Arc<crate::media::Media>>, id: String) {
    state.close(&id);
}

/// Forgets a preview page (its view closed or changed).
#[tauri::command]
pub fn preview_drop(state: tauri::State<'_, crate::preview::Previews>, id: String) {
    state.drop_page(&id);
}

/// A text file for the file view, with `lossy` set when it is not valid UTF-8
/// (the page then shows it read-only, so a save cannot destroy its bytes).
#[tauri::command]
pub async fn nova_read_text(path: String) -> Result<TextFile, String> {
    blocking(move || {
        timed_with("fs", "read_text", OkLevel::Info, |kv| {
            kv.str("path", &path);
            let t = fsops::read_text(&path)?;
            kv.num("bytes", t.text.len()).num("lossy", t.lossy);
            Ok(t)
        })
    })
    .await?
}

#[tauri::command]
pub async fn nova_write_file(path: String, data: String) -> Result<(), String> {
    blocking(move || {
        timed_with("fs", "write_file", OkLevel::Info, |kv| {
            kv.str("path", &path).num("bytes", data.len());
            fsops::write_file(&path, &data)
        })
    })
    .await?
}

/// The program a command line starts (`git` for `git status`), never its
/// arguments, which can hold secrets.
fn program_of(command: &str) -> String {
    let c = command.trim_start();
    let first = match c.strip_prefix('"') {
        Some(rest) => rest.split('"').next().unwrap_or(""),
        None => c.split_whitespace().next().unwrap_or(""),
    };
    Path::new(first)
        .file_name()
        .map_or_else(|| first.to_string(), |n| n.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn nova_exec(
    command: String,
    cwd: Option<String>,
    timeout_ms: Option<u64>,
) -> Result<ExecResult, String> {
    let timeout = timeout_ms.unwrap_or(exec::DEFAULT_TIMEOUT_MS);
    blocking(move || {
        let mut out = None;
        // The result goes back to the page either way; the log calls a
        // command that could not run, or ran out of time, a failure. Output
        // is never logged, only its size.
        let _ = timed_with("exec", "run", OkLevel::Debug, |kv| {
            kv.str("program", &program_of(&command))
                .str("cwd", cwd.as_deref().unwrap_or(""));
            if logging::detailed() {
                kv.str("command", &command);
            }
            let r = exec::run_command(&command, cwd.as_deref(), timeout);
            match r.code {
                Some(code) => kv.num("code", code),
                None => kv.str("code", "none"),
            };
            kv.num("out_bytes", r.stdout.len())
                .num("err_bytes", r.stderr.len())
                .num("truncated", r.truncated);
            let verdict = match (&r.failure, &r.signal) {
                (Some(why), _) => Err(why.clone()),
                (None, Some(_)) => Err(format!("timed out after {timeout} ms")),
                (None, None) => Ok(()),
            };
            out = Some(r);
            verdict
        });
        out.expect("run_command always returns")
    })
    .await
}

// ---- git and the file watcher -----------------------------------------------

/// One project's branch and changed files with their modification times, in one call.
/// Frequent, so a quick success is logged at debug, with counts only.
#[tauri::command]
pub async fn git_status(top: String) -> Result<Status, String> {
    blocking(move || {
        // under a build or a busy agent a status takes 0.5 to 2 s; only a slower one is worth a warning
        timed_slow("git", "status", OkLevel::Debug, GIT_STATUS_SLOW_MS, |kv| {
            kv.str("top", &top);
            let s = git::status(&top)?;
            let stats = s.entries.iter().filter(|e| e.mtime_ms.is_some()).count();
            kv.num("entries", s.entries.len()).num("stats", stats);
            Ok(s)
        })
    })
    .await?
}

/// Which of `dirs` are git projects.
#[tauri::command]
pub async fn find_repos(dirs: Vec<String>) -> Result<Vec<String>, String> {
    blocking(move || {
        timed_with("git", "find_repos", OkLevel::Debug, |kv| {
            kv.num("dirs", dirs.len());
            let found = git::find_repos(&dirs);
            kv.num("found", found.len());
            Ok(found)
        })
    })
    .await?
}

/// A clean project's last commit (hash, subject, relative date), or null.
/// Asked only when its changes popover opens; the page caches it.
#[tauri::command]
pub async fn git_last_commit(top: String) -> Result<Option<git::LastCommit>, String> {
    blocking(move || {
        timed_with("git", "last commit", OkLevel::Debug, |kv| {
            kv.str("top", &top);
            let c = git::last_commit(&top)?;
            kv.num("found", c.is_some());
            Ok(c)
        })
    })
    .await?
}

/// Recent Claude Code and Codex sessions, teams and folders for the Claude popover. Prompts
/// go to the page only: the log gets counts and timings, never their text.
#[tauri::command]
pub async fn claude_recent(limit: Option<usize>) -> Result<claude::Recent, String> {
    blocking(move || {
        timed_with("claude", "recent sessions", OkLevel::Info, |kv| {
            let (r, cached) = claude::recent(limit.unwrap_or(30));
            kv.num("sessions", r.sessions.len())
                .num("teams", r.teams.len())
                .num("folders", r.folders.len())
                .num("files", r.files)
                .num("cached", cached)
                .num("cut", r.cut);
            Ok(r)
        })
    })
    .await?
}

/// What Claude did in a session's last turn (Nova AI's "What Claude did" card).
/// The text goes to the page only: the log gets counts, never the id, a path
/// or any words.
#[tauri::command]
pub async fn claude_last_turn(sid: String) -> Result<claude::LastTurn, String> {
    blocking(move || {
        timed_with("claude", "last turn", OkLevel::Info, |kv| {
            let home = claude::home().ok_or_else(|| "ENOFILE".to_string())?;
            let t = claude::last_turn_in(&home, &sid).map_err(str::to_string)?;
            kv.num("chars", t.said.chars().count())
                .num("tools", t.tools.iter().map(|(_, n)| *n as usize).sum::<usize>())
                .num("files", t.files.len())
                .num("tests", t.tests.is_some());
            Ok(t)
        })
    })
    .await?
}

/// Replaces the watched projects; changes stream to `on_change`. The result
/// lists the projects that could not be watched (`failed`), which the page
/// keeps checking on the fast timer.
#[tauri::command]
pub async fn watch_set(
    state: tauri::State<'_, Arc<Watcher>>,
    tops: Vec<String>,
    on_change: Channel<WatchEvent>,
) -> Result<SetResult, String> {
    let watcher = state.inner().clone();
    blocking(move || {
        timed_with("watch", "set", OkLevel::Info, |kv| {
            kv.num("tops", tops.len());
            let r = watcher.set(&tops, move |e| on_change.send(e).is_ok())?;
            kv.num("watching", r.watching)
                .num("added", r.added)
                .num("removed", r.removed)
                .num("failed", r.failed.len());
            Ok(r)
        })
    })
    .await?
}

#[tauri::command]
pub async fn nova_open_path(path: String) -> Result<(), String> {
    blocking(move || {
        timed_with("os", "open_path", OkLevel::Info, |kv| {
            kv.str("path", &path);
            os::open_path(&path)
        })
    })
    .await?
}

/// Windows' "Always show scrollbars" setting: the page then keeps thin native
/// bars instead of its fading overlays.
#[tauri::command]
pub fn os_scrollbars_always() -> bool {
    os::scrollbars_always()
}

#[tauri::command]
pub fn nova_os() -> OsInfo {
    timed("os", "info", || Ok(os::os_info())).expect("os_info cannot fail")
}

/// Sandbox mode for the end-to-end tests: the folder to use as the sidebar
/// root, or `None` in normal use.
#[tauri::command]
pub fn nova_e2e() -> Option<E2eInfo> {
    timed_with("app", "e2e info", OkLevel::Debug, |kv| {
        let info = e2e::info();
        kv.num("sandbox", info.is_some());
        Ok(info)
    })
    .unwrap_or(None)
}

// ---- Start as administrator ------------------------------------------------

/// Whether Nova runs elevated, the Start as administrator setting (read from
/// the settings file), and whether a wanted elevation was declined at launch.
#[tauri::command]
pub async fn admin_state() -> Result<AdminState, String> {
    blocking(move || {
        timed_with("admin", "state", OkLevel::Debug, |kv| {
            let s = admin::state();
            kv.num("elevated", s.elevated)
                .num("start_admin", s.start_admin)
                .num("launched_admin", s.launched_admin)
                .num("declined", s.declined)
                .num("deelevate_failed", s.deelevate_failed);
            Ok(s)
        })
    })
    .await?
}

/// The Start as administrator switch. Applies on the next launch.
#[tauri::command]
pub async fn set_start_admin(on: bool) -> Result<(), String> {
    blocking(move || {
        timed_with("admin", "set_start_admin", OkLevel::Info, |kv| {
            kv.num("on", on);
            settings::update(|s| {
                s.start_admin = on;
                Ok(())
            })
        })
    })
    .await?
}

/// Restart now: starts a new Nova, then exits this one (which ends its
/// shells). The page has already asked about unsaved files.
#[tauri::command]
pub async fn restart_app(app: tauri::AppHandle) -> Result<(), String> {
    blocking(move || {
        timed_with("admin", "restart", OkLevel::Info, |kv| {
            let how = admin::restart()?;
            kv.str("as", how);
            Ok(())
        })
    })
    .await??;
    app.exit(0);
    Ok(())
}

// ---- window frame (Tauri only) ------------------------------------------------

/// The backdrop (Mica or none) and corners Windows draws for Nova's window.
/// Lets Settings > Reduce effects be checked end to end.
#[tauri::command]
pub fn window_frame(window: tauri::WebviewWindow) -> Result<FrameState, String> {
    timed_with("window", "frame state", OkLevel::Debug, |kv| {
        let s = frame::state(&window)?;
        kv.str("backdrop", &s.backdrop)
            .str("corners", s.corners.as_deref().unwrap_or("?"));
        Ok(s)
    })
}

// ---- Explorer clipboard (Tauri only) -----------------------------------------

/// The files on the Windows clipboard (Explorer's copy or cut). Only the
/// count and the cut flag are logged, never the clipboard itself.
#[tauri::command]
pub async fn clip_read() -> Result<ClipFiles, String> {
    blocking(move || {
        timed_with("clip", "read", OkLevel::Info, |kv| {
            let c = clip::read()?;
            kv.num("files", c.paths.len()).num("cut", c.cut);
            Ok(c)
        })
    })
    .await?
}

/// CI, the live Netlify site, PRs and the changelog for each of `tops` (active projects), for the row marks and the
/// changes popover. `force` skips the site and PR caches. Logged: counts only (never URLs, titles or CI text).
#[tauri::command]
pub async fn remote_status(tops: Vec<String>, force: bool) -> Result<Vec<crate::remote::Remote>, String> {
    blocking(move || {
        // gh and netlify-cli answer in 5 to 15 s as a rule: only a round past REMOTE_SLOW_MS is worth a warning
        timed_slow("remote", "status", OkLevel::Info, REMOTE_SLOW_MS, |kv| {
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);
            let fixture = e2e::sandbox().map(|s| s.root().join("remote.json"));
            let js = crate::remote::netlify_js();
            let got = crate::remote::poller().status(
                &crate::remote::Real,
                &tops,
                force,
                now,
                fixture.as_deref(),
                js.as_deref(),
                &crate::remote::pr_repos(),
            );
            kv.num("projects", got.len())
                .num("ci", got.iter().filter(|r| r.ci.is_some()).count())
                .num("deploys", got.iter().filter(|r| r.deploy.is_some()).count())
                .num("prs", got.iter().map(|r| r.prs.len()).sum::<usize>());
            Ok(got)
        })
    })
    .await?
}

/// Opens a GitHub or Netlify page (the Remote section's Open logs and its rows) in the browser: https on github.com or
/// app.netlify.com only (`remote::web_url_ok`); dev servers keep `open_url`. Logged: the host only.
#[tauri::command]
pub async fn open_web(url: String) -> Result<(), String> {
    blocking(move || {
        timed_with("remote", "open in browser", OkLevel::Info, |kv| {
            if !crate::remote::web_url_ok(&url) {
                return Err("Nova only opens GitHub and Netlify pages from here".into());
            }
            let u = tauri::Url::parse(&url).map_err(|e| e.to_string())?;
            kv.str("host", u.host_str().unwrap_or(""));
            if e2e::active() {
                return Ok(());
            }
            crate::os::open_url(u.as_str(), crate::admin::is_elevated())
        })
    })
    .await?
}

/// The text on the Windows clipboard, for a terminal's right-click paste. Only its length is logged.
#[tauri::command]
pub async fn clip_text() -> Result<Option<String>, String> {
    blocking(move || {
        timed_with("clip", "text", OkLevel::Info, |kv| {
            let t = clip::read_text()?;
            kv.num("chars", t.as_ref().map_or(0, |t| t.chars().count()));
            Ok(t)
        })
    })
    .await?
}

/// The host `open_link` logs: none for a quiet open (a source of Nova AI's answer, whose host says what the user asked).
fn link_log_host(u: &tauri::Url, quiet: bool) -> Option<&str> {
    if quiet {
        None
    } else {
        Some(u.host_str().unwrap_or(""))
    }
}

/// Opens a web link in the browser (a click on one a terminal printed, or `quiet`: a source on one of Nova AI's cards):
/// http or https only, no user name or password in it. Logged: the host only, and nothing of the link when quiet.
#[tauri::command]
pub async fn open_link(url: String, quiet: Option<bool>) -> Result<(), String> {
    let quiet = quiet.unwrap_or(false);
    blocking(move || {
        timed_with("terminal", "open link", OkLevel::Info, |kv| {
            let u = tauri::Url::parse(&url).map_err(|e| e.to_string())?;
            if !matches!(u.scheme(), "http" | "https") || !u.username().is_empty() || u.password().is_some() {
                return Err("Nova only opens http and https links".into());
            }
            if let Some(h) = link_log_host(&u, quiet) {
                kv.str("host", h);
            }
            if e2e::active() {
                return Ok(());
            }
            crate::os::open_url(u.as_str(), crate::admin::is_elevated())
        })
    })
    .await?
}

/// Saves the picture on the Windows clipboard (a screenshot) as a PNG in Nova's temp folder and returns its path, or
/// None when there is no picture (or the clipboard also holds text). Only whether there was one is logged.
#[tauri::command]
pub async fn clip_image_save() -> Result<Option<String>, String> {
    blocking(move || {
        timed_with("clip", "image", OkLevel::Info, |kv| {
            let dir = if e2e::active() {
                e2e::app_data_dir().join("paste")
            } else {
                std::env::temp_dir().join("nova-paste")
            };
            let file = clip::save_image(&dir)?;
            kv.num("image", usize::from(file.is_some()));
            Ok(file.map(|f| f.to_string_lossy().into_owned()))
        })
    })
    .await?
}

/// Puts sidebar files on the Windows clipboard for Explorer (copy or cut).
#[tauri::command]
pub async fn clip_write(paths: Vec<String>, cut: bool) -> Result<(), String> {
    blocking(move || {
        timed_with("clip", "write", OkLevel::Info, |kv| {
            kv.num("files", paths.len()).num("cut", cut);
            clip::write(&paths, cut)
        })
    })
    .await?
}

/// The names that already exist in `dest`; refuses a folder pasted into itself.
#[tauri::command]
pub async fn transfer_plan(dest: String, paths: Vec<String>) -> Result<Vec<String>, String> {
    blocking(move || {
        timed_names("transfer", "plan", OkLevel::Info, |kv| {
            kv.num("items", paths.len());
            let clashes = transfer::plan(&dest, &paths)?;
            kv.num("clashes", clashes.len());
            Ok(clashes)
        })
    })
    .await?
}

/// Pastes into `dest` on a worker thread. Progress goes to `on_progress` at
/// most ten times a second (every failure and the last step always).
#[tauri::command]
pub async fn transfer_run(
    dest: String,
    items: Vec<TransferItem>,
    cut: bool,
    on_progress: Channel<Progress>,
) -> Result<TransferSummary, String> {
    blocking(move || {
        timed_names("transfer", "run", OkLevel::Info, |kv| {
            kv.num("items", items.len()).num("cut", cut);
            let mut last = Instant::now() - Duration::from_secs(1);
            let mut on = |p: &Progress| {
                if p.error.is_some()
                    || p.done >= p.total
                    || last.elapsed() >= Duration::from_millis(100)
                {
                    last = Instant::now();
                    let _ = on_progress.send(p.clone());
                }
            };
            let s = transfer::run(&dest, &items, cut, &mut on);
            kv.num("copied", s.copied)
                .num("moved", s.moved)
                .num("skipped", s.skipped)
                .num("failed", s.failed.len());
            for _ in &s.failed {
                tracing::warn!(area = "transfer", "item not pasted");
            }
            Ok(s)
        })
    })
    .await?
}

// ---- sidebar file actions (Tauri only) --------------------------------------

/// Delete: the item goes to the Recycle Bin.
#[tauri::command]
pub async fn fs_recycle(window: tauri::WebviewWindow, path: String) -> Result<(), String> {
    // Nova's window owns any prompt Windows shows (0: none known).
    let owner = window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
    blocking(move || {
        timed_names("files", "recycle", OkLevel::Info, |_kv| {
            fileops::recycle(&path, owner)
        })
    })
    .await?
}

/// Shift+Delete (after the page asked): deleted for good, links as links.
#[tauri::command]
pub async fn fs_delete(path: String) -> Result<(), String> {
    blocking(move || {
        timed_names("files", "delete permanently", OkLevel::Info, |_kv| {
            fileops::delete_permanent(&path)
        })
    })
    .await?
}

/// Renames in place; returns the new path. A taken name is refused.
#[tauri::command]
pub async fn fs_rename(path: String, name: String) -> Result<String, String> {
    blocking(move || {
        timed_names("files", "rename", OkLevel::Info, |_kv| fileops::rename(&path, &name))
    })
    .await?
}

/// Creates "New folder" (or the next free "New folder (n)") in `dir`; with
/// `name` (Nova AI's New folder), that folder, refused when the name is taken.
/// Nova AI's is logged by its kind only (never the folder, the name or the path).
#[tauri::command]
pub async fn fs_new_folder(dir: String, name: Option<String>) -> Result<String, String> {
    blocking(move || match &name {
        Some(n) => nova_made("folder", 0, || fileops::new_folder_named(&dir, n)),
        None => timed_names("files", "new folder", OkLevel::Info, |_kv| fileops::new_folder(&dir)),
    })
    .await?
}

/// Nova AI's New file and New folder, logged without the folder, the name, the
/// path, the text or the refusal (whose words name the item): the kind, the
/// text's size, ok and ms only.
fn nova_made(
    kind: &str,
    bytes: usize,
    make: impl FnOnce() -> Result<String, String>,
) -> Result<String, String> {
    let t0 = Instant::now();
    let r = make();
    let ms = t0.elapsed().as_millis() as u64;
    if r.is_ok() {
        tracing::info!(area = "files", kind, bytes, ms, "nova made an item");
    } else {
        tracing::warn!(area = "files", kind, bytes, ms, "nova could not make an item");
    }
    r
}

/// Creates an empty "New file" (or the next free "New file (n)") in `dir`; with
/// `name` (Nova AI's New file), that file with `text` in it, refused when the name
/// is taken (never written over). Nova AI's is logged by its kind and the text's
/// size only (never the folder, the name, the path or the text).
#[tauri::command]
pub async fn fs_new_file(
    dir: String,
    name: Option<String>,
    text: Option<String>,
) -> Result<String, String> {
    blocking(move || match &name {
        Some(n) => {
            let text = text.as_deref().unwrap_or_default();
            nova_made("file", text.len(), || fileops::new_file_named(&dir, n, text))
        }
        None => timed_names("files", "new file", OkLevel::Info, |_kv| fileops::new_file(&dir)),
    })
    .await?
}

/// The programs holding `paths` (or the files under a folder) open, asked
/// after a delete, rename, move or paste failed. Logs the count and the
/// program names only.
#[tauri::command]
pub async fn fs_lockers(paths: Vec<String>) -> Result<Vec<locks::Locker>, String> {
    blocking(move || {
        timed_with("files", "lockers", OkLevel::Info, |kv| {
            kv.num("paths", paths.len());
            let l = locks::lockers(&paths)?;
            let names: Vec<&str> = l.iter().map(|x| x.name.as_str()).collect();
            kv.num("programs", l.len()).str("names", &names.join(","));
            Ok(l)
        })
    })
    .await?
}

// ---- agent cockpit (Tauri only) --------------------------------------------

/// Ship's git calls: git with `args` in `top`, directly (no shell), never a
/// force-push. Logged with the subcommand and the exit code only (never a
/// commit message or other arguments).
#[tauri::command]
pub async fn git_run(
    top: String,
    args: Vec<String>,
    timeout_ms: Option<u64>,
) -> Result<git::RunResult, String> {
    blocking(move || {
        timed_with("ship", "git", OkLevel::Info, |kv| {
            let sub = args
                .iter()
                .find(|a| !a.starts_with('-') && !a.contains('='))
                .map_or("", String::as_str);
            kv.str("top", &top).str("command", &format!("git {sub}"));
            let r = git::run(&top, &args, timeout_ms.unwrap_or(120_000))?;
            match r.code {
                Some(c) => kv.num("code", c),
                None => kv.str("code", "none"),
            };
            Ok(r)
        })
    })
    .await?
}

// ---- clone from GitHub -----------------------------------------------------------
//
// Logged: ids, percentages, exit codes and times. Never the repo, a URL or a path.

/// Reads what was typed or pasted: `owner/repo`, a GitHub URL or a clone command line.
#[tauri::command]
pub fn clone_parse(text: String) -> Option<crate::clone::Spec> {
    crate::clone::parse_spec(&text)
}

/// Starts a clone into `dest\name` (`name` empty: the repo's name) and returns the new
/// folder's path at once; progress and the end stream over `on_event`. Refuses a folder
/// that already exists.
#[tauri::command]
pub async fn clone_start(
    state: tauri::State<'_, Arc<crate::clone::Clones>>,
    id: String,
    text: String,
    dest: String,
    name: Option<String>,
    on_event: Channel<crate::clone::CloneEvent>,
) -> Result<String, String> {
    let clones = state.inner().clone();
    blocking(move || {
        clones.start(id, &text, &dest, name.as_deref(), move |e| {
            let _ = on_event.send(e);
        })
    })
    .await?
}

/// The wizard's destination checks (`None`: the text is not a repo). Logs what it found, never a path.
#[tauri::command]
pub async fn clone_check(text: String, dest: String, name: String) -> Result<Option<crate::clone::Check>, String> {
    blocking(move || {
        timed_with("clone", "check", OkLevel::Debug, |kv| {
            let Some(spec) = crate::clone::parse_spec(&text) else { return Ok(None) };
            let c = crate::clone::check(&dest, name.trim(), &spec);
            kv.num("exists", c.exists).num("inside", c.inside.is_some()).num("dest_ok", c.dest_ok);
            Ok(Some(c))
        })
    })
    .await?
}

/// The user's newest repos from `gh repo list`, for the wizard's suggestions. Logs the state and count.
#[tauri::command]
pub async fn clone_repos() -> Result<crate::clone::GhAnswer<Vec<crate::clone::RepoItem>>, String> {
    blocking(move || {
        timed_with("clone", "repo list", OkLevel::Info, |kv| {
            let a = match crate::clone::Fake::get() {
                Some(f) => f.repos(),
                None => crate::clone::repos(&crate::remote::Real),
            };
            kv.str("state", a.state).num("count", a.data.as_ref().map_or(0, Vec::len));
            Ok(a)
        })
    })
    .await?
}

/// What GitHub says about the repo in `text` (`gh repo view`), for the card under the field. Logs the state only.
#[tauri::command]
pub async fn clone_lookup(text: String) -> Result<crate::clone::GhAnswer<crate::clone::RepoInfo>, String> {
    blocking(move || {
        timed_with("clone", "repo lookup", OkLevel::Debug, |kv| {
            let Some(spec) = crate::clone::parse_spec(&text) else {
                return Ok(crate::clone::GhAnswer { state: "failed", data: None });
            };
            if spec.host.is_some() {
                return Ok(crate::clone::GhAnswer { state: "failed", data: None });
            }
            let a = match crate::clone::Fake::get() {
                Some(f) => f.lookup(&spec),
                None => crate::clone::lookup(&crate::remote::Real, &spec),
            };
            kv.str("state", a.state);
            Ok(a)
        })
    })
    .await?
}

/// Windows' folder picker for the wizard's "Change folder..." (`None`: closed without a pick).
/// Sandbox mode never shows it: `NOVA_E2E_PICK_FOLDER` is the pick (unset: none). Logs whether one was picked.
#[tauri::command]
pub async fn clone_pick_folder(window: tauri::WebviewWindow, start: Option<String>, projects: Option<bool>) -> Result<Option<String>, String> {
    let owner = window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
    blocking(move || {
        timed_with("clone", "pick folder", OkLevel::Info, |kv| {
            let r = if crate::e2e::active() {
                Ok(std::env::var("NOVA_E2E_PICK_FOLDER").ok().filter(|s| !s.is_empty()))
            } else {
                crate::clone::pick_folder(start.as_deref(), owner, if projects == Some(true) { "Your projects folder" } else { "Clone into this folder" })
            };
            if let Ok(p) = &r {
                kv.num("picked", p.is_some());
            }
            r
        })
    })
    .await?
}

#[tauri::command]
pub fn clone_cancel(state: tauri::State<'_, Arc<crate::clone::Clones>>, id: String) {
    state.cancel(&id);
}

/// Where hook state files go, for the shells' `NOVA_AGENT_DIR`.
#[derive(serde::Serialize)]
pub struct AgentsInfo {
    pub dir: String,
    /// The settings file Claude windows start with (the status row), or `None`
    /// when it could not be written: Claude Code then keeps its own status line.
    pub settings: Option<String>,
}

#[tauri::command]
pub async fn agents_info() -> Result<AgentsInfo, String> {
    blocking(move || {
        let dir = agents::dir();
        let settings = hook_exe()
            .and_then(|exe| statusline::write_window_settings(&dir, &exe))
            .map_err(|e| {
                tracing::warn!(
                    area = "agents",
                    reason = e.as_str(),
                    "could not write the Claude window settings"
                );
            })
            .ok();
        AgentsInfo {
            dir: dir.to_string_lossy().into_owned(),
            settings: settings.map(|p| p.to_string_lossy().into_owned()),
        }
    })
    .await
}

/// The numbers of every Claude window's status row.
#[tauri::command]
pub async fn agents_status() -> Result<Vec<statusline::Status>, String> {
    blocking(move || {
        timed_with("agents", "status", OkLevel::Debug, |kv| {
            let s = statusline::read_all(&agents::dir());
            kv.num("windows", s.len());
            Ok(s)
        })
    })
    .await?
}

/// The AI agents on this PC (Claude Code, Codex, OpenCode); `check` also asks whether they are signed in.
#[tauri::command]
pub async fn ai_agents(check: bool) -> Result<aicli::Info, String> {
    blocking(move || {
        timed_with("agents", "agents found", OkLevel::Debug, |kv| {
            let i = aicli::look(check);
            kv.num("found", i.agents.iter().filter(|a| a.path.is_some()).count());
            kv.num("signed", i.agents.iter().filter(|a| a.signed == Some(true)).count());
            Ok(i)
        })
    })
    .await?
}

/// The id of the one Codex session started in `cwd` since `since` (ms) that no other window has, or nothing.
#[tauri::command]
pub async fn codex_session(cwd: String, since: i64, taken: Vec<String>) -> Result<Option<String>, String> {
    blocking(move || {
        timed_with("agents", "codex session", OkLevel::Debug, |kv| {
            let s = codex::session(&cwd, since, &taken);
            kv.num("found", usize::from(s.is_some()));
            Ok(s)
        })
    })
    .await?
}

/// Codex's newest 5-hour and 7-day limits, from its session files. Numbers only.
#[tauri::command]
pub async fn codex_limits() -> Result<Option<codex::Limits>, String> {
    blocking(move || {
        timed_with("agents", "codex limits", OkLevel::Debug, |kv| {
            let l = codex::limits();
            kv.num("found", usize::from(l.is_some()));
            Ok(l)
        })
    })
    .await?
}

/// Every hook state file (kept for 2 days).
#[tauri::command]
pub async fn agents_states() -> Result<Vec<agents::HookState>, String> {
    blocking(move || {
        timed_with("agents", "states", OkLevel::Debug, |kv| {
            let s = agents::read_states(&agents::dir());
            kv.num("states", s.len());
            Ok(s)
        })
    })
    .await?
}

/// What runs under every Claude window (the drawers). Counts only in the log.
#[tauri::command]
pub async fn agents_work() -> Result<Vec<serde_json::Value>, String> {
    blocking(move || {
        timed_with("agents", "work", OkLevel::Debug, |kv| {
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |d| d.as_millis() as u64);
            let w = work::read_all(&agents::dir(), now);
            kv.num("files", w.len());
            Ok(w)
        })
    })
    .await?
}

/// Clicks in a Claude window's row or drawer, for the mod in that session.
#[tauri::command]
pub async fn agents_click(id: String, session: String, list: Vec<Click>) -> Result<(), String> {
    blocking(move || {
        timed_with("agents", "click", OkLevel::Info, |kv| {
            kv.num("clicks", list.len());
            work::write_clicks(&agents::dir(), &id, &session, &list)
        })
    })
    .await?
}

/// The models auto-model may use in every session, with the highest effort of
/// each; `None` without that mod.
#[tauri::command]
pub async fn auto_models() -> Result<Option<automodel::Choice>, String> {
    blocking(|| automodel::dir().map(|d| automodel::read(&d))).await
}

/// Saves that choice, for every session.
#[tauri::command]
pub async fn set_auto_models(
    models: Vec<String>,
    efforts: BTreeMap<String, String>,
) -> Result<automodel::Choice, String> {
    blocking(move || {
        timed_with("agents", "auto models", OkLevel::Info, |kv| {
            let dir = automodel::dir().ok_or("the auto-model mod is not here")?;
            let saved = automodel::write(&dir, &models, &efforts)?;
            kv.num("models", saved.models.len());
            Ok(saved)
        })
    })
    .await?
}

/// A window closed: its state file goes.
#[tauri::command]
pub fn agents_forget(id: String) {
    agents::forget(&agents::dir(), &id);
    statusline::forget(&agents::dir(), &id);
    work::forget(&agents::dir(), &id);
    crate::team::forget(&agents::dir(), Some(&id));
}

/// Agents working together (team.rs): the tool's file and program, asked once at a start. What an earlier run left goes.
#[tauri::command]
pub async fn team_config() -> Result<crate::team::Tool, String> {
    blocking(|| {
        let dir = agents::dir();
        crate::team::forget(&dir, None);
        crate::team::config(&dir, &hook_exe()?)
    })
    .await?
}

/// The requests agents left, each given once. Never logged: they hold the tasks.
#[tauri::command]
pub async fn team_take(ids: Vec<String>) -> Result<Vec<crate::team::Ask>, String> {
    blocking(move || crate::team::take(&agents::dir(), &ids)).await
}

#[tauri::command]
pub async fn team_reply(id: String, n: u64, text: String, error: bool, image: Option<String>) -> Result<(), String> {
    blocking(move || crate::team::reply(&agents::dir(), &id, n, text, error, image)).await?
}

// ---- a team's worktrees (team_git.rs) ------------------------------------------------
//
// Logged: counts and times. Never a path, a file name or a commit. Large projects take seconds.

/// A team's git call slower than this is logged as a warning.
const TEAM_GIT_SLOW_MS: u128 = 15_000;

/// Whether a team with several builders can work in this project; the error says why not. That is an answer, so it is
/// not logged as a failure.
#[tauri::command]
pub async fn team_can(top: String) -> Result<team_git::Fit, String> {
    blocking(move || {
        timed_slow("team", "can", OkLevel::Info, TEAM_GIT_SLOW_MS, |kv| {
            let r = team_git::can(&top);
            kv.num("yes", u8::from(r.is_ok()));
            if let Ok(f) = &r {
                kv.num("inner", f.inner);
            }
            Ok(r)
        })
    })
    .await??
}

/// What an agent's own settings say about how it starts.
#[derive(serde::Serialize)]
pub struct TeamOwn {
    /// Claude Code's permission mode, or "".
    claude: &'static str,
    /// Codex's sandbox for Windows: on, off or unknown.
    codex: &'static str,
}

/// Reads one setting of Claude Code and one of Codex, for the start window of a team. Writes nothing.
#[tauri::command]
pub async fn team_own(top: String) -> Result<TeamOwn, String> {
    blocking(move || {
        timed_with("team", "own settings", OkLevel::Info, |kv| {
            // sandbox mode never looks at this PC's own Codex
            let system = std::env::var_os("ProgramData").filter(|_| !e2e::active()).map(|d| Path::new(&d).join("OpenAI").join("Codex"));
            let own = TeamOwn {
                claude: agents::claude_settings().map_or("", |p| agents::own_mode(&p, Path::new(&top), |f| team_git::in_copies(&top, f))),
                codex: crate::codex::home().map_or("unknown", |h| crate::codexmodels::sandbox(&h, system.as_deref(), Path::new(&top))),
            };
            kv.str("codex_sandbox", own.codex).num("claude_asks", u8::from(own.claude != "bypassPermissions"));
            Ok(own)
        })
    })
    .await?
}

/// The free memory, and what each of these programs takes with all it started, in bytes.
#[derive(serde::Serialize)]
pub struct TeamMem {
    free: u64,
    used: Vec<u64>,
}

#[tauri::command]
pub async fn team_mem(pids: Vec<u32>) -> Result<TeamMem, String> {
    blocking(move || {
        timed_with("team", "memory", OkLevel::Debug, |kv| {
            let m = TeamMem { free: crate::team_mem::free(), used: pids.iter().take(24).map(|p| crate::team_mem::of(*p)).collect() };
            kv.num("programs", m.used.len()).num("free_mb", m.free >> 20);
            Ok(m)
        })
    })
    .await?
}

/// What each agent of a team is doing, from the end of its session file (team_status.rs), for the Status panel. The log
/// gets how many there are and how many could be read. Both homes are the sandbox's own in sandbox mode.
#[tauri::command]
pub async fn team_status(who: Vec<crate::team_status::Who>) -> Result<Vec<crate::team_status::Fact>, String> {
    blocking(move || {
        timed_with("team", "status", OkLevel::Info, |kv| {
            let by = Instant::now() + crate::team_status::TIME_BOX;
            let f = crate::team_status::facts(claude::home().as_deref(), codex::home().as_deref(), &who, by);
            kv.num("agents", f.len()).num("read", f.iter().filter(|f| f.read).count());
            Ok(f)
        })
    })
    .await?
}

/// A summary slower than this is logged as a warning (Claude Code needs seconds to start and to write).
const TEAM_SUMMARY_SLOW_MS: u128 = 20_000;

/// Claude's summary of what a team's agents wrote in the last hour (team_status.rs), for the Status panel: `names[i]` is the
/// name of `who[i]`. The error is one word: `none` (no Claude Code), `signin`, `limit`, `time`, `bad` or `empty` (no agent
/// wrote anything, and Claude Code was not run). The log gets that word and how much was sent, never a word of the text. In
/// sandbox mode only the sandbox's own `ai\claude.cmd` is run (`aicli::look`).
#[tauri::command]
pub async fn team_summary(who: Vec<crate::team_status::Who>, names: Vec<String>, plan: String) -> Result<crate::team_status::Sum, String> {
    blocking(move || {
        timed_slow("team", "summary", OkLevel::Info, TEAM_SUMMARY_SLOW_MS, |kv| {
            let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0.0, |d| d.as_millis() as f64);
            let by = Instant::now() + crate::team_status::SUM_BOX;
            let text = crate::team_status::collect(claude::home().as_deref(), codex::home().as_deref(), &who, &names, &plan, now, by);
            kv.num("agents", who.len()).num("chars", text.as_ref().map_or(0, |t| t.chars().count()));
            let text = text.ok_or("empty")?;
            let exe = aicli::look(false).agents.into_iter().find(|a| a.id == "claude").and_then(|a| a.path).ok_or("none")?;
            Ok(crate::team_status::ask(&exe, &text)?)
        })
    })
    .await?
}

/// The project as it is, as a commit nothing points to.
#[tauri::command]
pub async fn team_snapshot(top: String) -> Result<String, String> {
    blocking(move || timed_slow("team", "snapshot", OkLevel::Info, TEAM_GIT_SLOW_MS, |_| team_git::snapshot(&top))).await?
}

/// Makes a worktree and gives its folder.
#[tauri::command]
pub async fn team_add(top: String, team: String, name: String, commit: String) -> Result<String, String> {
    blocking(move || {
        timed_slow("team", "worktree add", OkLevel::Info, TEAM_GIT_SLOW_MS, |_| {
            team_git::add(&top, &team, &name, &commit).map(|p| p.to_string_lossy().into_owned())
        })
    })
    .await?
}

/// Copies the `.env` files Git ignores into a worktree; how many.
#[tauri::command]
pub async fn team_ready(top: String, dir: String) -> Result<usize, String> {
    blocking(move || {
        timed_slow("team", "worktree ready", OkLevel::Info, TEAM_GIT_SLOW_MS, |kv| {
            let n = team_git::ready(&top, &dir)?;
            kv.num("copied", n);
            Ok(n)
        })
    })
    .await?
}

/// The files that differ from the commit `base`.
#[tauri::command]
pub async fn team_changed(dir: String, base: String) -> Result<Vec<String>, String> {
    blocking(move || {
        timed_slow("team", "changed", OkLevel::Info, TEAM_GIT_SLOW_MS, |kv| {
            let l = team_git::changed(&dir, &base)?;
            kv.num("files", l.len());
            Ok(l)
        })
    })
    .await?
}

/// Every mockup in a builder's worktree. Asked at every call of a builder.
#[tauri::command]
pub async fn team_mockups(dir: String) -> Result<Vec<String>, String> {
    blocking(move || {
        timed_slow("team", "mockups", OkLevel::Debug, TEAM_GIT_SLOW_MS, |kv| {
            let l = team_git::mockups(&dir);
            kv.num("files", l.len());
            Ok(l)
        })
    })
    .await?
}

/// Copies those in `pages` into the project's own mockups folder, never over a file.
#[tauri::command]
pub async fn team_mockups_copy(dir: String, pages: Vec<String>, top: String, folder: String) -> Result<Vec<team_git::Copied>, String> {
    blocking(move || {
        timed_slow("team", "mockups copy", OkLevel::Info, TEAM_GIT_SLOW_MS, |kv| {
            let l = team_git::mockups_copy(&dir, &pages, &top, &folder)?;
            kv.num("files", l.len()).num("failed", l.iter().filter(|c| c.at.is_empty()).count());
            Ok(l)
        })
    })
    .await?
}

/// Removes a worktree; `false` when it holds work that is not merged (`force`: the user said yes).
#[tauri::command]
pub async fn team_remove(top: String, team: String, name: String, force: bool) -> Result<team_git::Removed, String> {
    blocking(move || {
        timed_slow("team", "worktree remove", OkLevel::Info, TEAM_GIT_SLOW_MS, |kv| {
            let r = team_git::remove(&top, &team, &name, force)?;
            kv.num("removed", u8::from(r.gone)).num("kept", r.kept.len()).num("force", u8::from(force));
            Ok(r)
        })
    })
    .await?
}

/// The worktrees that are there, of all teams.
#[tauri::command]
pub async fn team_left() -> Result<Vec<team_git::Left>, String> {
    blocking(move || {
        timed_slow("team", "worktrees", OkLevel::Info, TEAM_GIT_SLOW_MS, |kv| {
            let l = team_git::left();
            kv.num("found", l.len());
            Ok(l)
        })
    })
    .await?
}

/// The team is at work in this Nova: no other one can touch it. False: it is at work in another Nova.
#[tauri::command]
pub async fn team_hold(team: String) -> Result<bool, String> {
    blocking(move || team_git::claim(&team)).await?
}

/// The team is over in this Nova.
#[tauri::command]
pub async fn team_release(team: String) -> Result<(), String> {
    blocking(move || team_git::unclaim(&team)).await
}

/// Where the team's merge worktree is, after a restart.
#[tauri::command]
pub async fn team_at(top: String, team: String, commit: String) -> Result<team_git::At, String> {
    blocking(move || {
        timed_slow("team", "merge folder", OkLevel::Info, TEAM_GIT_SLOW_MS, |kv| {
            let r = team_git::merged_at(&top, &team, &commit)?;
            kv.num("clean", u8::from(r.clean)).num("has", u8::from(r.has)).num("put", u8::from(r.put)).num("begun", u8::from(r.begun));
            Ok(r)
        })
    })
    .await?
}

/// Merges a builder's work into the team's merge worktree.
#[tauri::command]
pub async fn team_merge(top: String, team: String, name: String) -> Result<team_git::Merge, String> {
    blocking(move || {
        timed_slow("team", "merge", OkLevel::Info, TEAM_GIT_SLOW_MS, |kv| {
            let r = team_git::merge(&top, &team, &name)?;
            merge_counts(kv, &r);
            Ok(r)
        })
    })
    .await?
}

/// Merges what the user changed in the project into the team's merge worktree.
#[tauri::command]
pub async fn team_absorb(top: String, team: String) -> Result<team_git::Merge, String> {
    blocking(move || {
        timed_slow("team", "absorb", OkLevel::Info, TEAM_GIT_SLOW_MS, |kv| {
            let r = team_git::absorb(&top, &team)?;
            merge_counts(kv, &r);
            Ok(r)
        })
    })
    .await?
}

fn merge_counts(kv: &mut logging::Fields, r: &team_git::Merge) {
    match r {
        team_git::Merge::Done { files, .. } => kv.num("files", files.len()),
        team_git::Merge::Clash { files } => kv.num("clash", files.len()),
    };
}

/// Commits what the git reviewer left in the merge worktree.
#[tauri::command]
pub async fn team_settle(top: String, team: String) -> Result<team_git::Settled, String> {
    blocking(move || {
        timed_slow("team", "settle", OkLevel::Info, TEAM_GIT_SLOW_MS, |kv| {
            let r = team_git::settle(&top, &team)?;
            kv.num("left", r.left_markers.len()).num("missing", r.missing.len());
            Ok(r)
        })
    })
    .await?
}

/// Brings the merge worktree back to its head before the last merge, and gives it.
#[tauri::command]
pub async fn team_undo(top: String, team: String) -> Result<String, String> {
    blocking(move || timed_slow("team", "undo", OkLevel::Info, TEAM_GIT_SLOW_MS, |_| team_git::undo(&top, &team))).await?
}

/// Gives a builder's worktree the merged files for its next task; `None` when its own work is not merged.
#[tauri::command]
pub async fn team_next(top: String, team: String, name: String) -> Result<Option<String>, String> {
    blocking(move || {
        timed_slow("team", "next", OkLevel::Info, TEAM_GIT_SLOW_MS, |kv| {
            let r = team_git::next(&top, &team, &name)?;
            kv.num("ready", u8::from(r.is_some()));
            Ok(r)
        })
    })
    .await?
}

/// Puts the team's work into the project, as changes that are not committed.
#[tauri::command]
pub async fn team_result(top: String, team: String) -> Result<team_git::Outcome, String> {
    blocking(move || {
        timed_slow("team", "result", OkLevel::Info, TEAM_GIT_SLOW_MS, |kv| {
            let r = team_git::result(&top, &team)?;
            match &r {
                team_git::Outcome::Put { files, failed, modes, kept, .. } => {
                    kv.num("files", files.len()).num("failed", failed.len()).num("modes", modes.len()).num("kept", kept.len())
                }
                team_git::Outcome::Clash { files, kept, .. } => kv.num("clash", files.len()).num("kept", kept.len()),
            };
            Ok(r)
        })
    })
    .await?
}

/// The hook state watcher: a change in the agents folder streams to
/// `on_change`. Separate from the project watcher, which ignores Nova's own
/// data folder.
pub struct AgentsWatcher(pub Watcher);

#[tauri::command]
pub async fn agents_watch(
    state: tauri::State<'_, Arc<AgentsWatcher>>,
    on_change: Channel<WatchEvent>,
) -> Result<SetResult, String> {
    let w = state.inner().clone();
    blocking(move || {
        timed_with("agents", "watch", OkLevel::Info, |kv| {
            let dir = agents::dir();
            std::fs::create_dir_all(&dir)
                .map_err(|e| format!("could not create {}: {e}", dir.display()))?;
            let top = dir.to_string_lossy().into_owned();
            let r = w.0.set(&[top], move |e| on_change.send(e).is_ok())?;
            kv.num("watching", r.watching);
            Ok(r)
        })
    })
    .await?
}

fn hook_exe() -> Result<std::path::PathBuf, String> {
    std::env::current_exe().map_err(|e| format!("could not find Nova's own program: {e}"))
}

fn claude_settings() -> Result<std::path::PathBuf, String> {
    agents::claude_settings().ok_or_else(|| "could not find Claude Code's folder".to_string())
}

/// The user installed or uninstalled the hooks: Nova never does it by itself again.
fn note_hooks_choice() {
    if let Err(e) = settings::mark_hooks_chosen() {
        tracing::warn!(
            area = "agents",
            reason = e.as_str(),
            "could not note the hooks choice"
        );
    }
}

/// What Install hooks would add, and whether they are in already.
#[tauri::command]
pub async fn hooks_plan() -> Result<agents::HooksPlan, String> {
    blocking(move || {
        timed_with("agents", "hooks plan", OkLevel::Debug, |kv| {
            let p = agents::plan(&claude_settings()?, &hook_exe()?)?;
            kv.num("installed", p.installed).num("partial", p.partial);
            Ok(p)
        })
    })
    .await?
}

/// After Nova's own install of Claude Code from Settings: the hooks go in (`auto_install`: never after an Uninstall).
#[tauri::command]
pub async fn hooks_auto() -> Result<(), String> {
    blocking(|| agents::auto_install_here(true)).await
}

/// Settings > Agents > Install (only from the user's click): backs up
/// Claude Code's settings.json and merges Nova's hooks into it.
#[tauri::command]
pub async fn hooks_install() -> Result<agents::HooksDone, String> {
    blocking(move || {
        timed_with("agents", "hooks install", OkLevel::Info, |kv| {
            let path = claude_settings()?;
            kv.str("path", &path.to_string_lossy());
            let d = agents::install(&path, &hook_exe()?, &agents::backups_dir())?;
            kv.num("backup", d.backup.is_some());
            note_hooks_choice();
            Ok(d)
        })
    })
    .await?
}

/// The first-run setup opened: from now on only it and Settings put hooks in.
#[tauri::command]
pub async fn setup_seen() -> Result<(), String> {
    blocking(|| {
        settings::update(|app| {
            app.setup_seen = true;
            Ok(())
        })
    })
    .await?
}

fn codex_hooks_file() -> Result<std::path::PathBuf, String> {
    crate::codexhooks::file().ok_or_else(|| "Codex's folder was not found".into())
}

/// Live status of Codex windows (codexhooks.rs): whether Nova's hooks are in Codex's hooks.json.
#[tauri::command]
pub async fn codex_hooks_look() -> Result<bool, String> {
    blocking(|| crate::codexhooks::on(&codex_hooks_file()?, &hook_exe()?)).await?
}

/// Only from the user's click: puts them in or takes them out (after a backup).
#[tauri::command]
pub async fn codex_hooks_set(on: bool) -> Result<bool, String> {
    blocking(move || {
        timed_with("agents", "codex hooks", OkLevel::Info, |kv| {
            kv.num("on", on);
            let (path, exe, backups) = (codex_hooks_file()?, hook_exe()?, agents::backups_dir());
            if on {
                crate::codexhooks::install(&path, &exe, &backups)?;
            } else {
                crate::codexhooks::remove(&path, &backups)?;
            }
            crate::codexhooks::on(&path, &exe)
        })
    })
    .await?
}

/// The models Codex lists, and the model and effort it starts with (codexmodels.rs).
#[tauri::command]
pub async fn codex_models() -> Result<crate::codexmodels::Look, String> {
    blocking(|| crate::codexmodels::look(&crate::codex::home().ok_or("Codex's folder was not found")?)).await?
}

/// Only from the user's change: saves both in Codex's own settings.
#[tauri::command]
pub async fn set_codex_model(model: String, effort: String) -> Result<crate::codexmodels::Look, String> {
    blocking(move || {
        timed_with("agents", "codex model", OkLevel::Info, |_| {
            let home = crate::codex::home().ok_or("Codex's folder was not found")?;
            crate::codexmodels::set(&home, &agents::backups_dir(), &model, &effort)
        })
    })
    .await?
}

/// Auto-model for Codex (codexauto.rs): what Settings > Agents says.
#[tauri::command]
pub fn codex_auto_set(cfg: crate::codexauto::Cfg) {
    crate::codexauto::set(cfg);
}

/// The port a Codex window connects to; an error means its window opens as usual.
#[tauri::command]
pub async fn codex_auto_port() -> Result<u16, String> {
    let exe = blocking(|| aicli::look(false).agents.into_iter().find(|a| a.id == "codex").and_then(|a| a.path)).await?;
    crate::codexauto::port(exe.ok_or("Codex is not on this PC")?).await
}

/// One Codex window, by its own key; it is forgotten when the window closes.
#[tauri::command]
pub fn codex_auto_window(key: String, window: crate::codexauto::Window) -> Result<(), String> {
    crate::codexauto::window(key, window)
}

#[tauri::command]
pub fn codex_auto_gone(key: String) {
    crate::codexauto::gone(&key);
}

/// Nova's two Claude Code mods (mods.rs): in use, the user's own, or off.
#[tauri::command]
pub async fn mods_look() -> Result<Vec<crate::mods::Mod>, String> {
    mods_run("mods look", OkLevel::Debug, |home, _| crate::mods::look(home)).await
}

/// Only from the user's click: copies them in and adds them to Claude Code's settings (after a backup).
#[tauri::command]
pub async fn mods_install() -> Result<Vec<crate::mods::Mod>, String> {
    mods_run("mods install", OkLevel::Info, crate::mods::install).await
}

/// Only from the user's click: takes exactly Nova's copies out again.
#[tauri::command]
pub async fn mods_remove() -> Result<Vec<crate::mods::Mod>, String> {
    mods_run("mods remove", OkLevel::Info, crate::mods::remove).await
}

async fn mods_run(
    what: &'static str,
    level: OkLevel,
    run: fn(&std::path::Path, &std::path::Path) -> Result<Vec<crate::mods::Mod>, String>,
) -> Result<Vec<crate::mods::Mod>, String> {
    blocking(move || {
        timed_with("agents", what, level, |kv| {
            let path = claude_settings()?;
            let l = run(path.parent().ok_or("Claude Code's folder was not found")?, &agents::backups_dir())?;
            kv.num("on", l.iter().filter(|m| m.state == crate::mods::State::On).count());
            Ok(l)
        })
    })
    .await?
}

/// Settings > Agents > Uninstall: removes exactly Nova's hooks (after a backup).
#[tauri::command]
pub async fn hooks_uninstall() -> Result<agents::HooksDone, String> {
    blocking(move || {
        timed_with("agents", "hooks uninstall", OkLevel::Info, |kv| {
            let path = claude_settings()?;
            kv.str("path", &path.to_string_lossy());
            let d = agents::uninstall(&path, &agents::backups_dir())?;
            kv.num("backup", d.backup.is_some());
            note_hooks_choice();
            Ok(d)
        })
    })
    .await?
}

/// A desktop notification (an agent finished, failed or waits). The text is
/// shown, never logged. Sandbox mode logs it and shows nothing. A click on it
/// brings Nova to the front and tells the page (`on_click`), which shows the
/// window it was about.
#[tauri::command]
pub fn agent_notify(
    app: tauri::AppHandle,
    kind: String,
    title: String,
    body: String,
    on_click: Channel<bool>,
) -> Result<bool, String> {
    timed_with("agents", "notify", OkLevel::Info, |kv| {
        kv.str("kind", &kind);
        if e2e::active() {
            kv.str("shown", "no (sandbox)");
            return Ok(false);
        }
        #[cfg(windows)]
        {
            use tauri::Manager;
            use tauri_winrt_notification::Toast;
            // the installed app's AppUserModelID (its Start menu shortcut); a build run from target has none
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let dir = exe.parent();
            let named = |p: Option<&std::path::Path>, n: &[&str]| {
                p.and_then(|p| p.file_name()).is_some_and(|f| n.iter().any(|n| f.eq_ignore_ascii_case(n)))
            };
            let dev = named(dir, &["debug", "release"]) && named(dir.and_then(|d| d.parent()), &["target"]);
            let id = if dev { Toast::POWERSHELL_APP_ID.to_string() } else { app.config().identifier.clone() };
            let mut toast = Toast::new(&id).title(&title);
            if !body.is_empty() {
                toast = toast.text1(&body);
            }
            let app2 = app.clone();
            toast = toast.on_activated(move |_| {
                if let Some(w) = app2.get_webview_window("main") {
                    let _ = w.unminimize();
                    let _ = w.show();
                    let _ = w.set_focus();
                }
                let _ = on_click.send(true);
                tracing::info!(area = "agents", "notification clicked");
                Ok(())
            });
            toast.show().map_err(|e| e.to_string())?;
        }
        #[cfg(not(windows))]
        {
            let _ = on_click;
            use tauri_plugin_notification::NotificationExt;
            let mut n = app.notification().builder().title(title);
            if !body.is_empty() {
                n = n.body(body);
            }
            n.show().map_err(|e| e.to_string())?;
        }
        Ok(true)
    })
}

// ---- log --------------------------------------------------------------------

/// Lines from the page (errors, long tasks, startup timings). Only failures
/// and slow calls of this command itself are logged.
#[tauri::command]
pub fn log_write(entries: Vec<LogEntry>) {
    let _ = timed_with("log", "write", OkLevel::Silent, |kv| {
        kv.num("entries", entries.len());
        logging::write_js(&entries);
        Ok(())
    });
}

/// Settings > Detailed logs.
#[tauri::command]
pub fn log_set_detailed(on: bool) {
    let _ = timed_with("log", "set_detailed", OkLevel::Silent, |_| {
        logging::set_detailed(on);
        Ok(())
    });
}

/// Settings > Open logs folder.
#[tauri::command]
pub async fn log_open_folder() -> Result<(), String> {
    blocking(move || {
        timed_with("log", "open_folder", OkLevel::Info, |kv| {
            let dir = logging::dir().ok_or("the log is not running")?;
            let dir = dir.to_string_lossy().into_owned();
            kv.str("path", &dir);
            std::fs::create_dir_all(&dir).map_err(|e| format!("could not create {dir}: {e}"))?;
            os::open_path(&dir)
        })
    })
    .await?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn program_of_keeps_only_the_program() {
        assert_eq!(program_of("git show \"HEAD:a b.txt\""), "git");
        assert_eq!(program_of("  npm run build -- --token=x"), "npm");
        assert_eq!(
            program_of("\"C:\\Program Files\\Git\\bin\\git.exe\" status"),
            "git.exe"
        );
        assert_eq!(program_of(""), "");
    }

    #[test]
    fn open_link_quiet_logs_no_host() {
        let u = tauri::Url::parse("https://a.example/x").unwrap();
        assert_eq!(link_log_host(&u, false), Some("a.example"));
        assert_eq!(link_log_host(&u, true), None);
    }
}

// ---- closing ----------------------------------------------------------------

/// The page's close handler has started (see `closing.rs`), with the paths of
/// its unsaved files. Nothing is logged here; a forced close logs the paths.
#[tauri::command]
pub fn close_ack(unsaved: Vec<String>, guard: tauri::State<'_, crate::closing::CloseGuard>) {
    guard.ack(unsaved);
}

// ---- search (Spotlight) ----------------------------------------------------------
// The query, the globs and the paths are never logged: they can hold anything
// the user typed. Only counts and times.

/// Builds the file name index of the sidebar root off the main thread (once per
/// root) and keeps it current; `on_event` hears "ready" and "changed".
#[tauri::command]
pub async fn index_start(
    state: tauri::State<'_, Arc<crate::search::Names>>,
    root: String,
    on_event: Channel<crate::search::IndexEvent>,
) -> Result<crate::search::IndexInfo, String> {
    let names = state.inner().clone();
    blocking(move || {
        timed_with("search", "index start", OkLevel::Debug, |kv| {
            let info = names.start(Path::new(&root), move |e| on_event.send(e).is_ok());
            kv.num("files", info.files)
                .num("building", info.building)
                .num("watching", info.watching);
            Ok(info)
        })
    })
    .await?
}

/// The best file names for `q` (fuzzy). Silent unless slow (it runs per keystroke).
#[tauri::command]
pub async fn index_query(
    state: tauri::State<'_, Arc<crate::search::Names>>,
    q: String,
    limit: usize,
    recent: Vec<String>,
) -> Result<crate::search::NameHits, String> {
    let names = state.inner().clone();
    blocking(move || {
        timed_with("search", "names", OkLevel::Silent, |kv| {
            let r = names.query(&q, limit, &recent);
            kv.num("total", r.total).num("indexed", r.indexed);
            Ok(r)
        })
    })
    .await?
}

#[tauri::command]
pub async fn index_info(
    state: tauri::State<'_, Arc<crate::search::Names>>,
) -> Result<crate::search::IndexInfo, String> {
    let names = state.inner().clone();
    blocking(move || names.info()).await
}

/// Starts a search in files (cancelling the running one); results stream to
/// `on_event`. Returns the search's id at once.
#[tauri::command]
pub fn grep_start(
    state: tauri::State<'_, Arc<crate::grep::Greps>>,
    opts: crate::grep::GrepOpts,
    on_event: Channel<crate::grep::GrepEvent>,
) -> u64 {
    state.start(opts, move |e| on_event.send(e).is_ok())
}

#[tauri::command]
pub fn grep_cancel(state: tauri::State<'_, Arc<crate::grep::Greps>>, id: u64) {
    state.cancel(id);
}

// ---- replace in files (round 60 C) ------------------------------------------------
//
// Logged: counts and times only. Never a path, the find text or the replacement.

type ReplaceState<'a> = tauri::State<'a, Arc<crate::replace::Replaces>>;

/// The review of a replace: the search's files read again, their matches and what
/// each becomes, the files that cannot change; kept in memory for `replace_apply`.
#[tauri::command]
pub async fn replace_plan(
    state: ReplaceState<'_>,
    opts: crate::grep::GrepOpts,
    replace: String,
    files: Vec<String>,
) -> Result<crate::replace::Plan, String> {
    let st = state.inner().clone();
    blocking(move || {
        timed_with("replace", "plan", OkLevel::Info, |kv| {
            let p = st.plan(&opts, &replace, &files)?;
            kv.num("files", p.files.len())
                .num("locked", p.files.iter().filter(|f| !f.lock.is_empty()).count())
                .num("matches", p.matches);
            Ok(p)
        })
    })
    .await?
}

/// Writes the ticked lines of the review `id` (files changed on disk since are left alone).
#[tauri::command]
pub async fn replace_apply(
    state: ReplaceState<'_>,
    id: u64,
    picks: Vec<crate::replace::Pick>,
) -> Result<crate::replace::Applied, String> {
    let st = state.inner().clone();
    blocking(move || {
        timed_with("replace", "apply", OkLevel::Info, |kv| {
            let a = st.apply(id, &picks)?;
            kv.num("files", a.written)
                .num("matches", a.matches)
                .num("left", a.files.iter().filter(|f| f.st != "done" && f.st != "none").count());
            Ok(a)
        })
    })
    .await?
}

/// Puts back what the last replace wrote (files changed since are left alone;
/// `skip`, files with unsaved edits in Nova, are kept for a later Undo).
#[tauri::command]
pub async fn replace_undo(
    state: ReplaceState<'_>,
    skip: Vec<String>,
) -> Result<crate::replace::Applied, String> {
    let st = state.inner().clone();
    blocking(move || {
        timed_with("replace", "undo", OkLevel::Info, |kv| {
            let a = st.undo(&skip);
            let kept = a.files.iter().filter(|f| f.st == "unsaved" || f.st == "failed").count();
            kv.num("files", a.written)
                .num("left", a.files.iter().filter(|f| f.st != "done").count())
                .num("kept", kept);
            Ok(a)
        })
    })
    .await?
}

// ---- the machine, Android and jobs (round 10) -----------------------------------
//
// Logged: actions, counts, watts, process names and times. Never pairing codes,
// device addresses, process command lines, task commands or log lines.

type MachineState<'a> = tauri::State<'a, Arc<crate::machine::Machine>>;
type AdbState<'a> = tauri::State<'a, Arc<crate::android::Adb>>;
type TasksState<'a> = tauri::State<'a, Arc<crate::jobs::Tasks>>;

/// The CPU, memory and GPU names and sizes, power limits, and why there is no GPU.
#[tauri::command]
pub async fn machine_info(state: MachineState<'_>) -> Result<crate::machine::Info, String> {
    let m = state.inner().clone();
    blocking(move || {
        timed_with("machine", "info", OkLevel::Info, |kv| {
            let i = m.info();
            kv.str("gpu", i.gpu.as_ref().map_or("none", |g| g.source));
            Ok(i)
        })
    })
    .await?
}

/// One light sample (CPU, memory, GPU): once a second while the strip shows.
#[tauri::command]
pub async fn machine_sample(state: MachineState<'_>) -> Result<crate::machine::Sample, String> {
    let m = state.inner().clone();
    blocking(move || timed_with("machine", "sample", OkLevel::Silent, |_| Ok(m.sample()))).await?
}

/// The top processes by RAM and by VRAM: only while the dashboard is open.
#[tauri::command]
pub async fn machine_procs(
    state: MachineState<'_>,
    top: Option<usize>,
) -> Result<crate::machine::Procs, String> {
    let m = state.inner().clone();
    blocking(move || {
        timed_with("machine", "procs", OkLevel::Debug, |kv| {
            let p = m.procs(top.unwrap_or(12).clamp(1, 50));
            kv.num("total", p.total).num("listed", p.list.len());
            Ok(p)
        })
    })
    .await?
}

/// Ends a process (and the ones it started) after the page asked the user.
/// `started` is the start time the process list gave: a process id Windows has
/// handed to a newer process is never ended.
#[tauri::command]
pub async fn machine_kill(
    state: MachineState<'_>,
    pid: u32,
    name: String,
    started: String,
) -> Result<crate::machine::Killed, String> {
    let m = state.inner().clone();
    blocking(move || {
        timed_with("machine", "kill", OkLevel::Info, |kv| {
            kv.str("name", &name);
            // decimal text: FILETIME ticks do not fit a JavaScript number
            let started: u64 = started
                .parse()
                .map_err(|_| "That process list is out of date: open it again".to_string())?;
            let r = m.kill(pid, &name, Some(started))?;
            kv.num("ended", r.ended);
            Ok(r)
        })
    })
    .await?
}

/// Sets the GPU power limit (watts) after the page asked the user.
#[tauri::command]
pub async fn machine_power(state: MachineState<'_>, watts: u32) -> Result<f64, String> {
    let m = state.inner().clone();
    blocking(move || {
        timed_with("machine", "power limit", OkLevel::Info, |kv| {
            kv.num("watts", watts);
            m.set_power(watts)
        })
    })
    .await?
}

/// An adb action for the page: the page gets adb's own words (they may name a
/// device address or a path), the log only "<action> failed".
fn adb_logged<T>(
    action: &str,
    ok: OkLevel,
    f: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    let mut full = None;
    let r = timed_with("android", action, ok, |_| {
        f().map_err(|e| {
            full = Some(e);
            format!("{action} failed")
        })
    });
    r.map_err(|fixed| full.unwrap_or(fixed))
}

/// adb, its version and the connected devices.
#[tauri::command]
pub async fn adb_state(state: AdbState<'_>) -> Result<crate::android::AdbState, String> {
    let a = state.inner().clone();
    blocking(move || {
        timed_with("android", "devices", OkLevel::Debug, |kv| {
            let s = a.state();
            kv.num("adb", s.path.is_some())
                .num("devices", s.devices.len());
            Ok(s)
        })
    })
    .await?
}

#[tauri::command]
pub async fn adb_battery(state: AdbState<'_>, serial: String) -> Result<Option<u32>, String> {
    let a = state.inner().clone();
    blocking(move || adb_logged("battery", OkLevel::Debug, || a.battery(&serial))).await?
}

/// Pairs with a phone (Wireless debugging). The code is never stored or logged.
#[tauri::command]
pub async fn adb_pair(state: AdbState<'_>, host: String, code: String) -> Result<(), String> {
    let a = state.inner().clone();
    blocking(move || adb_logged("pair", OkLevel::Info, || a.pair(&host, &code))).await?
}

#[tauri::command]
pub async fn adb_connect(state: AdbState<'_>, host: String) -> Result<(), String> {
    let a = state.inner().clone();
    blocking(move || adb_logged("connect", OkLevel::Info, || a.connect(&host))).await?
}

#[tauri::command]
pub async fn adb_disconnect(state: AdbState<'_>, host: String) -> Result<(), String> {
    let a = state.inner().clone();
    blocking(move || adb_logged("disconnect", OkLevel::Info, || a.disconnect(&host))).await?
}

/// Installs an APK on a device; true when the app was started after it.
#[tauri::command]
pub async fn adb_install(
    state: AdbState<'_>,
    serial: String,
    apk: String,
    app_id: Option<String>,
) -> Result<bool, String> {
    let a = state.inner().clone();
    blocking(move || {
        adb_logged("install", OkLevel::Info, || {
            a.install(&serial, &apk, app_id.as_deref())
        })
    })
    .await?
}

#[tauri::command]
pub async fn adb_files(
    state: AdbState<'_>,
    serial: String,
) -> Result<Vec<crate::android::RemoteFile>, String> {
    let a = state.inner().clone();
    blocking(move || adb_logged("files", OkLevel::Info, || a.files(&serial))).await?
}

/// Pulls a file or folder from the phone into `dest`, a project's
/// `device-pulls` folder (created when missing).
#[tauri::command]
pub async fn adb_pull(
    state: AdbState<'_>,
    serial: String,
    remote: String,
    dest: String,
) -> Result<String, String> {
    let a = state.inner().clone();
    blocking(move || adb_logged("pull", OkLevel::Info, || a.pull(&serial, &remote, &dest))).await?
}

/// The Android projects among the sidebar's projects, with their newest APK.
#[tauri::command]
pub async fn android_projects(tops: Vec<String>) -> Result<Vec<crate::android::Project>, String> {
    blocking(move || {
        timed_with("android", "projects", OkLevel::Debug, |kv| {
            let p = crate::android::projects(&tops);
            kv.num("tops", tops.len()).num("android", p.len());
            Ok(p)
        })
    })
    .await?
}

/// Everything scheduled: Windows tasks the user made, bots, Claude cron tasks.
#[tauri::command]
pub async fn jobs_list(
    state: TasksState<'_>,
    tops: Vec<String>,
) -> Result<crate::jobs::Jobs, String> {
    let t = state.inner().clone();
    blocking(move || {
        timed_with("jobs", "list", OkLevel::Debug, |kv| {
            let home = match e2e::sandbox() {
                Some(s) => s.root().to_path_buf(),
                None => std::env::home_dir().unwrap_or_default(),
            };
            let j = t.list(&tops, &home);
            kv.num("jobs", j.list.len());
            Ok(j)
        })
    })
    .await?
}

#[tauri::command]
pub async fn jobs_run(state: TasksState<'_>, id: String) -> Result<(), String> {
    let t = state.inner().clone();
    blocking(move || {
        timed_with("jobs", "run now", OkLevel::Info, |kv| {
            kv.str("task", id.rsplit('\\').next().unwrap_or(""));
            t.run(&id)
        })
    })
    .await?
}

/// Pauses (false) or resumes (true) a Windows task, after the page asked.
#[tauri::command]
pub async fn jobs_enable(state: TasksState<'_>, id: String, on: bool) -> Result<(), String> {
    let t = state.inner().clone();
    blocking(move || {
        timed_with(
            "jobs",
            if on { "resume" } else { "pause" },
            OkLevel::Info,
            |kv| {
                kv.str("task", id.rsplit('\\').next().unwrap_or(""));
                t.set_enabled(&id, on)
            },
        )
    })
    .await?
}

/// The end of the log of a task's last run (its lines are shown, never logged).
#[tauri::command]
pub async fn jobs_log(state: TasksState<'_>, id: String) -> Result<Vec<String>, String> {
    let t = state.inner().clone();
    blocking(move || {
        timed_with("jobs", "log", OkLevel::Debug, |kv| {
            let l = t.log(&id)?;
            kv.num("lines", l.len());
            Ok(l)
        })
    })
    .await?
}

// ---- dev servers (round 11) ------------------------------------------------

/// The listening ports worth showing (dev servers, ports under a Nova terminal,
/// processes in a project), asked only while the Servers tab, a server card or a
/// preview window is open. Logs counts only: never command lines or folders.
#[tauri::command]
pub async fn ports_list(
    ptys: tauri::State<'_, crate::pty::Ptys>,
    root: Option<String>,
    tops: Vec<String>,
) -> Result<Vec<crate::servers::Listener>, String> {
    let shells = ptys.shells();
    blocking(move || {
        timed_with("servers", "ports", OkLevel::Debug, |kv| {
            let list = crate::servers::list(root.as_deref(), &tops, &shells);
            kv.num("ports", list.len()).num(
                "in_terminals",
                list.iter().filter(|l| l.term.is_some()).count(),
            );
            Ok(list)
        })
    })
    .await?
}

/// Ends what holds a port, after the page asked the user (or a stopped server's
/// grace period ran out). `started` is the start time the port list gave.
#[tauri::command]
pub async fn port_kill(
    pid: u32,
    name: String,
    started: String,
) -> Result<crate::machine::Killed, String> {
    blocking(move || {
        timed_with("servers", "kill port", OkLevel::Info, |kv| {
            kv.str("name", &name);
            let started: u64 = started
                .parse()
                .map_err(|_| "That port list is out of date: open it again".to_string())?;
            let r = crate::servers::kill(pid, &name, (started != 0).then_some(started))?;
            kv.num("ended", r.ended);
            Ok(r)
        })
    })
    .await?
}

/// The PC's IPv4 address on its network (for the phone's QR code), or none.
#[tauri::command]
pub async fn lan_ip() -> Result<Option<String>, String> {
    blocking(move || {
        timed_with("servers", "lan address", OkLevel::Debug, |kv| {
            let ip = crate::servers::lan_ip();
            kv.num("found", ip.is_some());
            Ok(ip)
        })
    })
    .await?
}

/// Opens a dev server's address in the system browser (local and LAN addresses
/// only). The log gets the host and port, never the path or query.
#[tauri::command]
pub async fn open_url(url: String) -> Result<(), String> {
    blocking(move || {
        timed_with("servers", "open in browser", OkLevel::Info, |kv| {
            kv.str("at", &crate::servers::host_port(&url));
            crate::servers::open_url(&url)
        })
    })
    .await?
}

// ---- updates (update.rs; design: docs/superpowers/specs/2026-12-02-update-check-design.md) ----

/// The answer to an update check, as the page reads it.
#[derive(serde::Serialize)]
#[serde(tag = "state", rename_all = "lowercase")]
pub enum UpdateCheck {
    /// A newer Nova can be installed.
    Newer { offer: crate::update::Offer },
    /// This is the latest.
    Same,
    /// Nothing was asked (the switch is off, or a debug build).
    Off,
    /// GitHub could not be reached, or did not answer with a release.
    Error,
}

fn update_override() -> Option<String> {
    crate::update::sandbox_only(e2e::active(), std::env::var("NOVA_UPDATE_URL").ok())
}

/// Asks GitHub whether a newer Nova exists. `manual`: the person pressed Check now, so it asks whatever the switch
/// says. Logged: the outcome only (never the version, the notes or an address).
#[tauri::command]
pub async fn update_check(
    manual: bool,
    state: tauri::State<'_, crate::update::UpdateState>,
) -> Result<UpdateCheck, String> {
    let over = update_override();
    let enabled = settings::load().update_check;
    if !crate::update::should_check(enabled, manual, cfg!(debug_assertions), over.is_some()) {
        return Ok(UpdateCheck::Off);
    }
    let (url, policy) = crate::update::endpoint(over);
    let found = blocking(move || {
        timed_with("update", "check", OkLevel::Info, |kv| {
            let r = crate::update::check(&url, env!("CARGO_PKG_VERSION"), &policy);
            kv.num("manual", manual).str(
                "result",
                match &r {
                    Ok(Some(_)) => "newer",
                    Ok(None) => "same",
                    Err(crate::update::CheckError::Network) => "network",
                    Err(crate::update::CheckError::Bad) => "bad",
                },
            );
            Ok(r)
        })
    })
    .await??;
    Ok(match found {
        Ok(Some(offer)) => {
            state.set_offer(offer.clone());
            UpdateCheck::Newer { offer }
        }
        Ok(None) => UpdateCheck::Same,
        Err(_) => UpdateCheck::Error,
    })
}

/// Downloads the installer for the offer the last check found (never an offer from the page) and checks its size
/// and SHA-256. `on_progress` gets the bytes so far, at most ten times a second. The error is the word the page
/// shows: refused, network, size, checksum, cancelled or disk.
#[tauri::command]
pub async fn update_download(
    on_progress: Channel<u64>,
    state: tauri::State<'_, crate::update::UpdateState>,
) -> Result<(), String> {
    let offer = state.offer().ok_or_else(|| "refused".to_string())?;
    if !state.begin_download() {
        return Err("busy".to_string());
    }
    let cancel = state.cancel_flag();
    let mut policy = crate::update::endpoint(update_override()).1;
    policy.allow_api = false; // a download never goes to the API host
    let dir = e2e::app_data_dir().join("updates");
    let done = blocking(move || {
        timed_with("update", "download", OkLevel::Info, |kv| {
            kv.num("size", offer.size);
            let mut last = Instant::now() - Duration::from_secs(1);
            let size = offer.size;
            let mut on = |n: u64| {
                if n >= size || last.elapsed() >= Duration::from_millis(100) {
                    last = Instant::now();
                    let _ = on_progress.send(n);
                }
            };
            let r = crate::update::download(&offer, &dir, &policy, &cancel, &mut on);
            if let Err(e) = &r {
                kv.str("error", e.code());
            }
            Ok(r)
        })
    })
    .await;
    state.end_download();
    let done = done??;
    match done {
        Ok(file) => {
            state.set_file(file);
            Ok(())
        }
        Err(e) => Err(e.code().to_string()),
    }
}

/// Stops a download that is running.
#[tauri::command]
pub fn update_cancel(state: tauri::State<'_, crate::update::UpdateState>) {
    state.cancel();
}

/// Uses the downloaded installer. `now`: starts it (silent, then Nova opens again) and ends Nova; the page has
/// already asked about unsaved files. Not `now`: installs it when Nova closes, without opening Nova again.
#[tauri::command]
pub async fn update_install(
    now: bool,
    app: tauri::AppHandle,
    state: tauri::State<'_, crate::update::UpdateState>,
) -> Result<(), String> {
    // the file is read again against the offer's size and checksum right before it can run
    let file = state.verified_file().ok_or_else(|| "checksum".to_string())?;
    if !now {
        state.schedule(true);
        tracing::info!(area = "update", "installer scheduled for the next close");
        return Ok(());
    }
    state.schedule(false);
    blocking(move || {
        timed_with("update", "start installer", OkLevel::Info, |_| {
            crate::update::start_installer(&file, crate::update::InstallMode::Now)
        })
    })
    .await??;
    app.exit(0);
    Ok(())
}

/// Takes back "update on next close".
#[tauri::command]
pub fn update_unschedule(state: tauri::State<'_, crate::update::UpdateState>) {
    state.schedule(false);
}

/// Nova's past versions, from the changelog built into the program (Settings > What's new).
#[tauri::command]
pub fn changelog() -> Vec<crate::update::Release> {
    crate::update::changelog()
}

/// The "Check for updates when Nova starts" switch: sets it when `on` is given, and answers with its value.
#[tauri::command]
pub async fn update_settings(on: Option<bool>) -> Result<bool, String> {
    blocking(move || {
        timed_with("update", "settings", OkLevel::Info, |kv| {
            let now = match on {
                Some(on) => settings::update(|s| {
                    s.update_check = on;
                    Ok(on)
                })?,
                None => settings::load().update_check,
            };
            kv.num("on", now);
            Ok(now)
        })
    })
    .await?
}

// ---- Nova AI's Google AI keys (nova.rs) ---------------------------------------------------

/// Nova AI's keys in failover order (id, label, last four characters, missing, unreadable). Never a secret.
#[tauri::command]
pub async fn nova_keys() -> Result<Vec<nova::KeyInfo>, String> {
    blocking(move || {
        timed_with("nova", "keys", OkLevel::Debug, |kv| {
            let list = nova::keys();
            kv.num("count", list.len());
            Ok(list)
        })
    })
    .await?
}

/// Stores a key (its secret in Credential Manager) and adds it to the end of the list. The wake
/// word listens only with a key saved, so it is applied again (the first key starts it).
#[tauri::command]
pub async fn nova_key_add(
    state: tauri::State<'_, Arc<nova_session::Nova>>,
    wake: tauri::State<'_, Arc<nova_wake::Wake>>,
    label: String,
    key: String,
) -> Result<nova::KeyInfo, String> {
    let (session, wake) = (state.inner().clone(), wake.inner().clone());
    blocking(move || {
        let r = timed_with("nova", "key added", OkLevel::Info, |kv| {
            let (info, count) = nova::key_add(&label, &key)?;
            kv.num("count", count);
            Ok(info)
        });
        wake.apply(wake_busy(&session), false);
        r
    })
    .await?
}

/// Removes a key: its secret and its place in the list. The last key gone ends the wake word's
/// listener.
#[tauri::command]
pub async fn nova_key_remove(
    state: tauri::State<'_, Arc<nova_session::Nova>>,
    wake: tauri::State<'_, Arc<nova_wake::Wake>>,
    id: String,
) -> Result<(), String> {
    let (session, wake) = (state.inner().clone(), wake.inner().clone());
    blocking(move || {
        let r = timed_with("nova", "key removed", OkLevel::Info, |kv| {
            kv.num("count", nova::key_remove(&id)?);
            Ok(())
        });
        wake.apply(wake_busy(&session), false);
        r
    })
    .await?
}

/// Moves a key one place up in the failover order (Settings > Nova AI keys and usage's up arrow). Acts at once
/// (not part of Settings' Apply).
#[tauri::command]
pub async fn nova_key_up(id: String) -> Result<(), String> {
    blocking(move || {
        timed_with("nova", "key moved up", OkLevel::Info, |kv| {
            kv.num("count", nova::key_up(&id)?);
            Ok(())
        })
    })
    .await?
}

/// Tests a stored key against Google (never in sandbox mode); the answer is a reason. A key
/// that tests Ok is no longer refused by the session's ladder.
#[tauri::command]
pub async fn nova_key_test(
    state: tauri::State<'_, Arc<nova_session::Nova>>,
    id: String,
) -> Result<nova::TestResult, String> {
    let session = state.inner().clone();
    blocking(move || {
        timed_slow("nova", "key tested", OkLevel::Info, 12_000, |kv| {
            let r = nova::key_test(&id)?;
            if r.reason == nova::TestReason::Ok {
                session.key_ok(&id);
            }
            kv.str("reason", nova::reason_str(&r));
            if let Some(s) = r.status {
                kv.num("status", s);
            }
            Ok(r)
        })
    })
    .await?
}

/// Checks whether a stored key can search the web (round 71 A; the user, 2026-12-13): one small
/// `generateContent` with Google Search on the text rung's model (never in sandbox mode, where the
/// secret's prefix answers). The answer, `yes`, `no` or `unknown`, is kept per key id in Nova's
/// settings file (yes or no only). A `yes` counts as one request in the usage meter. Logged as
/// `key search checked` with the word only.
#[tauri::command]
pub async fn nova_key_search(
    state: tauri::State<'_, Arc<nova_session::Nova>>,
    id: String,
) -> Result<nova::SearchCheck, String> {
    let session = state.inner().clone();
    blocking(move || {
        timed_slow("nova", "key search checked", OkLevel::Info, 16_000, |kv| {
            let r = nova::key_search(&id)?;
            if r == nova::SearchCheck::Yes && !crate::e2e::active() {
                session.text_counted(&id, None, None, unix_now());
            }
            kv.str("search", r.as_str());
            Ok(r)
        })
    })
    .await?
}

/// Adds the Google AI key on the clipboard, read here (`ENOCLIP` when there is none; sandbox
/// mode reads `<sandbox root>\clip.txt`), as `nova_key_add` does. Nothing of the clipboard
/// reaches the page or the log.
#[tauri::command]
pub async fn nova_key_paste(
    state: tauri::State<'_, Arc<nova_session::Nova>>,
    wake: tauri::State<'_, Arc<nova_wake::Wake>>,
    label: String,
) -> Result<nova::KeyInfo, String> {
    let (session, wake) = (state.inner().clone(), wake.inner().clone());
    blocking(move || {
        let r = timed_with("nova", "key pasted", OkLevel::Info, |kv| {
            let (info, count) = nova::key_paste(&label)?;
            kv.num("count", count);
            Ok(info)
        });
        wake.apply(wake_busy(&session), false);
        r
    })
    .await?
}

// ---- Nova AI's Tavily search key (nova.rs, nova_web.rs) -----------------------------------
// Logged as `nova search key` with `op` and `outcome` words only: never the key, its last four
// characters or the clipboard.

/// The Tavily key's state (`{has, last4, missing, unreadable, state}`; `state` is what the last
/// search said of the key: `ok`, `refused`, `limit`, `unknown`). Never the secret.
#[tauri::command]
pub async fn nova_search_key(state: tauri::State<'_, Arc<nova_session::Nova>>) -> Result<crate::nova_web::KeyView, String> {
    let session = state.inner().clone();
    blocking(move || {
        timed_with("nova", "nova search key", OkLevel::Debug, |kv| {
            let info = nova::search_key();
            session.set_web_key(info.has);
            kv.str("op", "read").str("outcome", search_key_outcome(&info));
            Ok(key_view(&session, info))
        })
    })
    .await?
}

/// The Tavily key as Settings reads it, with what Nova saw of Google Search in this run (W22),
/// else the first usable key's search check (`nova::google_lane`: `on`, `refused`, `no`, `unknown`).
fn key_view(session: &nova_session::Nova, info: nova::SearchKeyInfo) -> crate::nova_web::KeyView {
    let keys = nova::keys();
    let usable: Vec<(String, String)> =
        keys.iter().filter(|k| !k.missing && !k.unreadable).map(|k| (k.id.clone(), k.label.clone())).collect();
    let (seen, label) = session.google_state(&usable);
    let (google, google_key) = nova::google_lane(seen, label, &keys);
    crate::nova_web::KeyView { info, state: session.web_state(), google, google_key }
}

/// The fixed word for a key's state in the log.
fn search_key_outcome(info: &nova::SearchKeyInfo) -> &'static str {
    if info.has {
        "ok"
    } else if info.missing {
        "missing"
    } else if info.unreadable {
        "unreadable"
    } else {
        "none"
    }
}

/// Runs one change of the Tavily key, logs it and tells the session whether a key is saved
/// (a changed key's state is unknown again).
fn search_key_op(
    session: &nova_session::Nova,
    op: &'static str,
    f: impl FnOnce() -> Result<nova::SearchKeyInfo, String>,
) -> Result<crate::nova_web::KeyView, String> {
    let r = timed_with("nova", "nova search key", OkLevel::Info, |kv| {
        kv.str("op", op);
        let info = f()?;
        kv.str("outcome", search_key_outcome(&info));
        session.web_note(None);
        Ok(key_view(session, info))
    });
    session.set_web_key(nova::search_key().has);
    r
}

/// Saves a typed Tavily key (`EINVAL` when it does not start `tvly-`), replacing the old one.
#[tauri::command]
pub async fn nova_search_key_save(
    state: tauri::State<'_, Arc<nova_session::Nova>>,
    key: String,
) -> Result<crate::nova_web::KeyView, String> {
    let session = state.inner().clone();
    blocking(move || search_key_op(&session, "saved", || nova::search_key_save(&key))).await?
}

/// Saves the Tavily key on the clipboard, read in Rust (`ENOCLIP` when there is none; sandbox
/// mode reads `<sandbox root>\clip.txt`). Nothing of the clipboard reaches the page or the log.
#[tauri::command]
pub async fn nova_search_key_paste(state: tauri::State<'_, Arc<nova_session::Nova>>) -> Result<crate::nova_web::KeyView, String> {
    let session = state.inner().clone();
    blocking(move || search_key_op(&session, "pasted", nova::search_key_paste_now)).await?
}

/// Removes the Tavily key (its secret and its entry).
#[tauri::command]
pub async fn nova_search_key_remove(state: tauri::State<'_, Arc<nova_session::Nova>>) -> Result<crate::nova_web::KeyView, String> {
    let session = state.inner().clone();
    blocking(move || search_key_op(&session, "removed", nova::search_key_drop)).await?
}

/// Checks the saved Tavily key with Tavily's usage call (`{reason, status, used, limit}`; sandbox
/// mode never calls out). At most one call per 10 s per run (`EBUSY`, taken just before the call).
#[tauri::command]
pub async fn nova_search_key_test() -> Result<crate::nova_web::WebTest, String> {
    blocking(move || {
        timed_slow("nova", "nova search key", OkLevel::Info, 12_000, |kv| {
            kv.str("op", "tested");
            let r = nova::search_key_test()?;
            kv.str("outcome", r.reason);
            if let Some(s) = r.status {
                kv.num("status", s);
            }
            Ok(r)
        })
    })
    .await?
}

/// Unix seconds now (the meter's clock).
fn unix_now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

/// Nova AI's web search through Tavily (`nova_web`): `{hits: [{title, uri, snippet, date}],
/// credits}` or a fixed code (`EGROUNDED`, `ENOKEY`, `EQUERY`, `ECAP:minute|day`, `EUNREAD`,
/// `EREFUSED`, `ELIMIT`, `ERATE`, `ENET`, `EFAILED`). Sandbox mode never calls out
/// (`SandboxSearch`). Logged as `nova web search` with the outcome word, the HTTP status, the
/// result count and the credits: never the query, a result, a URL or the key.
#[tauri::command]
pub async fn nova_web_search(
    state: tauri::State<'_, Arc<nova_session::Nova>>,
    query: String,
    topic: Option<String>,
    time: Option<String>,
) -> Result<crate::nova_web::Found, String> {
    use crate::nova_web;
    let session = state.inner().clone();
    let worker = session.clone();
    let (result, sent) = blocking(move || {
        let mut sent = None;
        let r = timed_slow("nova", "nova web search", OkLevel::Info, 16_000, |kv| {
            let ask = nova_web::Ask { query: &query, topic: topic.as_deref(), time: time.as_deref() };
            let d = nova_web::web_search_with(
                worker.grounded_now(),
                worker.web_key(),
                nova::search_secret,
                &nova_web::CAPS,
                || worker.web_today(unix_now()),
                || worker.web_sent(unix_now()),
                Instant::now(),
                nova_web::api().as_ref(),
                &ask,
            );
            kv.str("outcome", d.outcome);
            if let Some(s) = d.status {
                kv.num("status", s);
            }
            if let Ok(f) = &d.result {
                kv.num("results", f.hits.len()).num("credits", f.credits);
            }
            if d.sent {
                worker.web_note(Some(d.outcome));
                sent = Some(d.outcome);
            }
            d.result
        });
        (r, sent)
    })
    .await?;
    // the outcome counted in the meter (the search itself was counted as it went out); written
    // from the async side
    if let Some(outcome) = sent {
        session.web_count(outcome, unix_now());
    }
    result
}

// ---- Nova AI's voices and personality (nova.rs) -------------------------------------------

/// Nova AI's voices: Google's 30 named Live voices (first key that has its secret; read once a
/// run), else the built-in copy (no key, no network, sandbox mode). Logs the source and count.
#[tauri::command]
pub async fn nova_voices() -> Result<Vec<nova::Voice>, String> {
    blocking(move || {
        timed_slow("nova", "voices", OkLevel::Debug, 30_000, |kv| {
            let (list, source, why) = nova::voices();
            kv.str("source", source).num("count", list.len());
            if let Some(why) = why {
                kv.str("reason", &why);
            }
            Ok(list)
        })
    })
    .await?
}

/// Nova AI's voice and personality from Nova's settings file.
#[tauri::command]
pub async fn nova_prefs_get() -> Result<nova::NovaPrefs, String> {
    blocking(nova::prefs_get).await
}

/// Saves Nova AI's voice and personality. The log names which settings changed, never their values
/// (no voice, persona or device names, never the user's own text).
#[tauri::command]
pub async fn nova_prefs_set(
    state: tauri::State<'_, Arc<nova_session::Nova>>,
    wake: tauri::State<'_, Arc<nova_wake::Wake>>,
    prefs: nova::NovaPrefs,
) -> Result<nova::NovaPrefs, String> {
    let (session, wake) = (state.inner().clone(), wake.inner().clone());
    blocking(move || {
        timed_with("nova", "prefs saved", OkLevel::Info, |kv| {
            let (p, changed) = nova::prefs_set(prefs)?;
            kv.str("changed", &changed.join(","));
            // the wake word listener hears with the same microphone: a new one is opened now
            if changed.contains(&"mic") {
                wake.apply(wake_busy(&session), true);
            }
            Ok(p)
        })
    })
    .await?
}

// ---- Nova AI's memory (nova_memory.rs) ---------------------------------------------------
//
// The vault's notes and profile for the Memory card, the "About you" form and Nova AI's memory
// tools. Logged as area "memory" with the op, the outcome, counts or sizes and the time: never
// a note's text, title, tags, a query, a folder or a file name (the vault's errors name none).

/// The vault in use; an error while memory is off.
fn vault() -> Result<nova_memory::Vault, String> {
    nova_memory::Vault::current().ok_or_else(|| "memory: off".to_string())
}

/// The profile's text (`About you.md`; empty when there is none).
#[tauri::command]
pub async fn memory_profile() -> Result<String, String> {
    blocking(move || {
        timed_with("memory", "profile", OkLevel::Info, |kv| {
            let t = vault()?.profile()?;
            kv.num("chars", t.chars().count());
            Ok(t)
        })
    })
    .await?
}

/// The card's whole-profile Save (at most `PROFILE_MAX` characters).
#[tauri::command]
pub async fn memory_profile_set(text: String) -> Result<(), String> {
    blocking(move || {
        timed_with("memory", "profile set", OkLevel::Info, |kv| {
            kv.num("chars", text.chars().count());
            vault()?.profile_set(&text)
        })
    })
    .await?
}

/// Replaces one profile section (`SECTIONS`; empty text removes it).
#[tauri::command]
pub async fn memory_profile_section(section: String, text: String) -> Result<(), String> {
    blocking(move || {
        timed_with("memory", "profile section", OkLevel::Info, |kv| {
            kv.num("chars", text.chars().count());
            vault()?.profile_section(&section, &text)
        })
    })
    .await?
}

/// The notes that match the query's words, best first (at most `RECALL_MAX`).
#[tauri::command]
pub async fn memory_recall(query: String) -> Result<Vec<nova_memory::Note>, String> {
    blocking(move || {
        timed_with("memory", "recall", OkLevel::Info, |kv| {
            let notes = vault()?.recall(&query)?;
            kv.num("count", notes.len());
            Ok(notes)
        })
    })
    .await?
}

/// Keeps a new note (`source`: `asked` or `proposed`).
#[tauri::command]
pub async fn memory_remember(title: String, text: String, tags: Vec<String>, source: String) -> Result<nova_memory::Note, String> {
    blocking(move || {
        timed_with("memory", "remember", OkLevel::Info, |kv| {
            kv.num("chars", text.chars().count()).num("tags", tags.len());
            vault()?.remember(&title, &text, &tags, &source)
        })
    })
    .await?
}

/// The card's Edit: the same file, new text and tags, `created` kept.
#[tauri::command]
pub async fn memory_edit(id: String, text: String, tags: Vec<String>) -> Result<nova_memory::Note, String> {
    blocking(move || {
        timed_with("memory", "edit", OkLevel::Info, |kv| {
            kv.num("chars", text.chars().count()).num("tags", tags.len());
            vault()?.edit(&id, &text, &tags)
        })
    })
    .await?
}

/// Forget: the note goes to the Recycle Bin (after the page asked).
#[tauri::command]
pub async fn memory_forget(window: tauri::WebviewWindow, id: String) -> Result<(), String> {
    // Nova's window owns any prompt Windows shows (0: none known).
    let owner = window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
    blocking(move || timed_with("memory", "forget", OkLevel::Info, |_kv| vault()?.forget(&id, owner))).await?
}

/// Every note, newest first (the Memory card).
#[tauri::command]
pub async fn memory_list() -> Result<Vec<nova_memory::Note>, String> {
    blocking(move || {
        timed_with("memory", "list", OkLevel::Info, |kv| {
            let notes = vault()?.list()?;
            kv.num("count", notes.len());
            Ok(notes)
        })
    })
    .await?
}

/// Settings > Nova AI: the vault folder (also while memory is off), the switch, and whether the
/// "About you" form was shown.
#[tauri::command]
pub async fn memory_dir_get() -> Result<nova_memory::DirInfo, String> {
    blocking(move || {
        timed_with("memory", "dir get", OkLevel::Debug, |kv| {
            let d = nova_memory::dir_info(&settings::load().nova_memory);
            kv.num("on", d.on).num("asked", d.asked);
            Ok(d)
        })
    })
    .await?
}

/// Settings > Nova AI's Change folder, the switch, and marking the "About you" form shown
/// (`None`: unchanged; a blank folder: the default again). Answers what is saved now.
#[tauri::command]
pub async fn memory_dir_set(dir: Option<String>, on: Option<bool>, asked: Option<bool>) -> Result<nova_memory::DirInfo, String> {
    blocking(move || {
        timed_with("memory", "dir set", OkLevel::Info, |kv| {
            let flag = |v: Option<bool>| v.map_or("-", |b| if b { "true" } else { "false" });
            kv.num("dir", dir.is_some()).num("on", flag(on)).num("asked", flag(asked));
            nova_memory::dir_set(dir, on, asked)
        })
    })
    .await?
}

/// Opens the vault folder in Explorer (made when missing; sandbox mode opens nothing).
#[tauri::command]
pub async fn memory_open_dir() -> Result<(), String> {
    blocking(move || {
        timed_with("memory", "open dir", OkLevel::Info, |_kv| {
            let dir = nova_memory::dir_info(&settings::load().nova_memory).dir;
            if dir.is_empty() {
                return Err("memory: no folder".into());
            }
            std::fs::create_dir_all(&dir).map_err(|_| "memory: could not create the folder".to_string())?;
            if e2e::active() {
                return Ok(());
            }
            os::open_path(&dir).map_err(|_| "memory: could not open the folder".to_string())
        })
    })
    .await?
}

// ---- Nova AI's voice sessions (nova_session) --------------------------------------------

/// Starts a Nova AI conversation: picks a key and rung, opens the speaker and the microphone,
/// then runs the session on Tauri's runtime, telling the page through `on_event`. `tools` is the
/// page's tool catalog (`novaTools()`; checked by `nova_live::tool_list`, at most 32 KB): a catalog
/// the check refuses starts Nova AI without tools, talking only (`nova_live::tools_or_talk` logs it).
/// Errors: `EBUSY` (a talk runs; a sample or a said line in the slot is stopped and the talk
/// starts held until it has ended, `Nova::claim`), `ENOKEY` (no usable key), `ENOMIC`.
#[tauri::command]
pub async fn nova_start(
    state: tauri::State<'_, Arc<nova_session::Nova>>,
    listener: tauri::State<'_, Arc<nova_wake::Wake>>,
    samples: tauri::State<'_, Arc<nova_samples::Samples>>,
    on_event: Channel<nova_session::NovaEvent>,
    tools: Option<serde_json::Value>,
    wake: Option<bool>,
) -> Result<(), String> {
    // a warm-up going on (Settings > Nova AI) gives way to the talk, and so does a Play still waiting
    samples.stop_warm();
    samples.plays_off();
    let tools = crate::nova_live::tools_or_talk(tools.unwrap_or(serde_json::Value::Null));
    let (session, listener) = (state.inner().clone(), listener.inner().clone());
    let wake = wake.unwrap_or(false);
    let run = blocking(move || {
        timed_with("nova", "start", OkLevel::Info, |kv| {
            // `wake`: the page starts this talk because the phrase was heard (never for a click, so
            // a click soon after a wake is a talk like any other). Such a talk plays a chime, ends
            // soon when nobody speaks to Nova AI, and gets what was said since the phrase when the
            // listener still has that wake to hand over (nova_session's notes)
            let early = wake.then(|| {
                let claim = listener.claim();
                kv.num("handover", claim.is_some());
                Box::new(move || claim.map(|c| c.take()).unwrap_or_default()) as nova_session::EarlySrc
            });
            kv.num("tools", tools.len() as u64).num("wake", wake);
            nova_session::start_talk(&session, tools, Box::new(move |e| on_event.send(e).is_ok()), early)
        })
    })
    .await??;
    tauri::async_runtime::spawn(run);
    Ok(())
}

/// The page's answer to a Nova AI tool call (`id` is the one its `tool` event carried): the session
/// sends it to Gemini when that call is still pending, else drops it. False when no session runs.
/// Never logged here (the session logs the tool's word, ok and ms).
#[tauri::command]
pub fn nova_tool_result(state: tauri::State<'_, Arc<nova_session::Nova>>, id: String, result: serde_json::Value) -> bool {
    state.tool_result(id, result)
}

/// The voice and style just saved (Settings > Nova AI, or Nova AI's own `nova_settings`) for the running
/// conversation: read from Nova's settings file (never from the page) and handed to the session,
/// which reconnects with them after Nova AI's reply. False when no session runs. Logs only that.
#[tauri::command]
pub async fn nova_restyle(state: tauri::State<'_, Arc<nova_session::Nova>>, seq: Option<u64>) -> Result<bool, String> {
    let session = state.inner().clone();
    // `seq`: the page's number for this save, sent back in the `restyled` event
    blocking(move || {
        let sent = session.restyle_as(nova::prefs_get(), seq.unwrap_or(0));
        tracing::info!(area = "nova", running = sent, "nova restyle sent");
        sent
    })
    .await
}

/// Esc while Nova AI speaks: her voice stops at once and the rest of that reply is dropped; the talk
/// goes on. Answers whether there was a voice to cut (the page then lets the Esc through when
/// not). Logs only that.
#[tauri::command]
pub async fn nova_hush(state: tauri::State<'_, Arc<nova_session::Nova>>) -> Result<bool, String> {
    let cut = state.hush().await;
    tracing::info!(area = "nova", cut, "nova hush");
    Ok(cut)
}

/// A typed turn for the running talk (the page's "Type to Nova AI"): cleaned and cut
/// (`text_turn_text`; empty is `EINVAL: empty`), then `sent`, `queued` (the talk is connecting:
/// it goes once the setup is answered), `busy` (a sample holds the talk, a goodbye is under way,
/// or the text rung) or `none` (no talk). The session logs its length and outcome, never the text.
#[tauri::command]
pub async fn nova_text_turn(state: tauri::State<'_, Arc<nova_session::Nova>>, text: String) -> Result<&'static str, String> {
    let t = nova_session::text_turn_text(&text)?;
    Ok(state.text_turn(t).await)
}

/// Nova's own cue into the running talk (a Claude window finished, failed or waits, a reminder
/// or a timer is due, a project's CI or deploy ended): Rust builds the sentence from its fixed table (`cue_line`, always
/// English: `CUE_RULE` tells Nova AI to say it in the talk's language) with at most 8 window names
/// looked at, each cleaned by `cue_name`; an unknown kind or `n` 0 is `EINVAL`. Then `sent`,
/// `busy` (never queued: the page retries) or `none` (no talk). Logs counts only.
#[tauri::command]
pub async fn nova_cue(state: tauri::State<'_, Arc<nova_session::Nova>>, kind: String, names: Vec<String>, n: u32) -> Result<&'static str, String> {
    let names: Vec<String> = names.into_iter().take(8).collect();
    let line = nova_session::cue_line(&kind, &names, n, "en")?;
    Ok(state.cue(line, names.len()).await)
}

/// Nova AI's planner (slice 5): plans the user's request `ask` into tool calls with the plan
/// catalog the page sends (`catalog`, Nova's own declarations) on the text rung's model, with
/// the key the ladder picks now; one request counted in the usage meter on that key and model.
/// Sandbox mode answers with `nova_plan::SandboxPlan` (no key, no network). Errors: `EINVAL`
/// (an empty request, a catalog over `CATALOG_MAX` characters), `ENOKEY`, `EOUT`, `ENET`,
/// `EREFUSED`, `EPLAN` (an answer that is not a plan), `EFAILED`. The plan is untrusted: the
/// page checks every step. Logs ms, the step count and an outcome word; never the request, the
/// catalog or the plan.
#[tauri::command]
pub async fn nova_plan(state: tauri::State<'_, Arc<nova_session::Nova>>, ask: String, catalog: String) -> Result<crate::nova_plan::Plan, String> {
    let t0 = Instant::now();
    let r = plan_run(state.inner().clone(), &ask, &catalog).await;
    let steps = r.as_ref().map_or(0, |p| p.steps.len());
    tracing::info!(area = "nova", ms = t0.elapsed().as_millis() as u64, steps, outcome = crate::nova_plan::outcome(&r), "nova plan");
    r
}

async fn plan_run(nova: Arc<nova_session::Nova>, ask: &str, catalog: &str) -> Result<crate::nova_plan::Plan, String> {
    use crate::nova_plan;
    if ask.trim().is_empty() || catalog.chars().count() > nova_plan::CATALOG_MAX {
        return Err("EINVAL".into());
    }
    if let Some(sb) = e2e::sandbox() {
        let model = nova_plan::SandboxPlan { root: sb.root().to_path_buf() };
        return nova_plan::plan(&model, String::new(), ask, catalog).await;
    }
    let keys = blocking(nova::usable_keys).await?;
    let key = nova.text_key(&keys, nova_session::unix_now())?;
    let k2 = key.clone();
    let secret = blocking(move || nova::secret(&k2)).await?.ok_or("ENOKEY")?;
    let a = nova_plan::ask(&crate::nova_text::GeminiText, secret, ask, catalog).await;
    nova.text_counted(&key, a.fail, a.tokens, nova_session::unix_now());
    a.plan
}

/// Ends the running session or sample (it sends `resting` and `Ended{stopped}`). Answers
/// whether one was running: false tells the page no `ended` will come, so it clears itself.
#[tauri::command]
pub fn nova_stop(state: tauri::State<'_, Arc<nova_session::Nova>>) -> bool {
    let stopped = state.stop();
    tracing::info!(area = "nova", running = stopped, "nova stop");
    stopped
}

/// Today's Gemini use (Settings > Nova AI keys and usage, Nova AI's `nova_usage` tool): what Nova counted since
/// midnight Pacific per key (its place and label, never the key) and rung, with the free limits
/// kept in code. Logs counts only.
#[tauri::command]
pub async fn nova_usage(state: tauri::State<'_, Arc<nova_session::Nova>>) -> Result<crate::nova_usage::Report, String> {
    let session = state.inner().clone();
    blocking(move || {
        timed_with("nova", "usage", OkLevel::Debug, |kv| {
            let keys: Vec<(String, String)> =
                crate::settings::load().nova_keys.into_iter().map(|k| (k.id, k.label)).collect();
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs() as i64)
                .unwrap_or(0);
            let r = session.usage_report(&keys, now)?;
            kv.num("keys", r.keys.len()).num("talks", r.talks).num("tokens", r.tokens);
            Ok(r)
        })
    })
    .await?
}

// ---- "Hey Nova", the wake word (nova_wake.rs) ---------------------------------------------

/// A sample runs, or a talk with its microphone on: they own the microphone, so the wake word listener lets go of it (not a talk paused because Nova is out of focus).
fn wake_busy(session: &Arc<nova_session::Nova>) -> nova_wake::Busy {
    let s = session.clone();
    Arc::new(move || s.busy_for_wake())
}

/// On a wake Nova's window comes to the front and maximizes (the user's decision, the Nova AI spec
/// of 2026-12-06), before the page hears of the wake: restored when minimized, maximized, then
/// focused the way Tauri does it (when Windows refuses the foreground to a background program,
/// tao taps Alt and asks again). If Nova still is not in front a moment later, its taskbar
/// button flashes; Nova AI answers by voice either way. Never in sandbox mode (a test window never
/// takes the focus). The calls run off the listener's thread; Tauri hands them to the main one.
fn wake_front(window: &tauri::WebviewWindow) {
    if crate::e2e::active() {
        return;
    }
    let w = window.clone();
    let spawned = std::thread::Builder::new().name("nova-wake-front".into()).spawn(move || {
        let minimized = w.is_minimized().unwrap_or(false);
        if minimized {
            let _ = w.unminimize();
        }
        if !w.is_visible().unwrap_or(true) {
            let _ = w.show();
        }
        // a full screen window (F11) already has the whole screen, and
        // maximizing it would change what leaving full screen goes back to
        if !w.is_fullscreen().unwrap_or(false) && !w.is_maximized().unwrap_or(false) {
            let _ = w.maximize();
        }
        let _ = w.set_focus();
        std::thread::sleep(std::time::Duration::from_millis(300));
        let front = w.is_focused().unwrap_or(false);
        if !front {
            let _ = w.request_user_attention(Some(tauri::UserAttentionType::Informational));
        }
        tracing::info!(area = "nova", front, minimized, "nova wake window to the front");
    });
    if spawned.is_err() {
        tracing::warn!(area = "nova", "nova wake window not brought to the front");
    }
}

/// The page is ready for wakes: `on_event` gets `{t:'wake'}` each time the phrase is heard (a new
/// channel replaces the old), and the listener starts when its switch is on and the model files
/// are there. With the switch on and a file missing, the download starts by itself a moment
/// later, once per run (`fetch_at_start`; its progress comes on the same channel). A wake first
/// brings this window to the front (`wake_front`). Answers the switch, the files and the state.
#[tauri::command]
pub async fn nova_wake_watch(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, Arc<nova_session::Nova>>,
    wake: tauri::State<'_, Arc<nova_wake::Wake>>,
    on_event: Channel<nova_wake::WakeEvent>,
) -> Result<nova_wake::WakeInfo, String> {
    let (session, wake) = (state.inner().clone(), wake.inner().clone());
    blocking(move || {
        timed_with("nova", "wake watch", OkLevel::Info, |kv| {
            wake.on_wake(Box::new(move || wake_front(&window)));
            wake.watch(Box::new(move |e| on_event.send(e).is_ok()));
            let i = wake.apply(wake_busy(&session), false);
            wake.fetch_at_start(wake_busy(&session));
            kv.num("on", i.on).num("missing", i.missing.len()).str("state", i.state);
            Ok(i)
        })
    })
    .await?
}

/// Downloads the wake word's missing model files (Settings > Nova AI's Try again): one download at
/// a time, a second call joins the running one; its progress and end come on the wake channel.
/// Nothing while the switch is off. Answers the switch, the files and the state.
#[tauri::command]
pub async fn nova_wake_fetch(
    state: tauri::State<'_, Arc<nova_session::Nova>>,
    wake: tauri::State<'_, Arc<nova_wake::Wake>>,
) -> Result<nova_wake::WakeInfo, String> {
    let (session, wake) = (state.inner().clone(), wake.inner().clone());
    blocking(move || {
        timed_with("nova", "wake fetch", OkLevel::Info, |kv| {
            let i = wake.fetch(wake_busy(&session));
            kv.num("on", i.on).num("missing", i.missing.len()).num("running", i.fetch.running);
            Ok(i)
        })
    })
    .await?
}

/// The wake word's switch, whether its three model files are in `<app data>\wake` (and which
/// are not) and the listener's state.
#[tauri::command]
pub async fn nova_wake_get(wake: tauri::State<'_, Arc<nova_wake::Wake>>) -> Result<nova_wake::WakeInfo, String> {
    let wake = wake.inner().clone();
    blocking(move || wake.info()).await
}

/// Turns the wake word on or off (Settings > Nova AI's switch, Nova AI's own `nova_settings`): saved
/// in Nova's settings file, and the listener starts or ends at once. Turned on without the model
/// files, they are downloaded first; turned off, a running download stops.
#[tauri::command]
pub async fn nova_wake_set(
    state: tauri::State<'_, Arc<nova_session::Nova>>,
    wake: tauri::State<'_, Arc<nova_wake::Wake>>,
    on: bool,
) -> Result<nova_wake::WakeInfo, String> {
    let (session, wake) = (state.inner().clone(), wake.inner().clone());
    blocking(move || {
        timed_with("nova", "wake set", OkLevel::Info, |kv| {
            let i = wake.set(on, wake_busy(&session))?;
            kv.num("on", i.on).num("missing", i.missing.len()).str("state", i.state);
            Ok(i)
        })
    })
    .await?
}

/// The page says the listener must not hear now (Claude's dictation records, Nova AI is switched
/// off, the tour holds Nova AI) or may again. Logs only a change.
#[tauri::command]
pub fn nova_wake_hold(wake: tauri::State<'_, Arc<nova_wake::Wake>>, on: bool) {
    if wake.hold(on) {
        tracing::info!(area = "nova", on, "nova wake hold");
    }
}

/// Opens the folder Nova looks in for the wake word's model files (made when it is not there).
#[tauri::command]
pub async fn nova_wake_folder() -> Result<(), String> {
    blocking(move || {
        timed_with("nova", "wake folder", OkLevel::Info, |_| {
            let dir = nova_wake::dir();
            std::fs::create_dir_all(&dir).map_err(|e| format!("EIO: could not create the folder ({e})"))?;
            // sandbox mode never opens an Explorer window
            if crate::e2e::active() {
                return Ok(());
            }
            os::open_path(&dir.to_string_lossy())
        })
    })
    .await?
}

/// Tests only (sandbox mode; `EPERM` otherwise): `ms` of sound at `level` (0 to 1) for the wake
/// word listener, which never opens a microphone there.
#[tauri::command]
pub fn nova_wake_feed(wake: tauri::State<'_, Arc<nova_wake::Wake>>, ms: u32, level: f32) -> Result<(), String> {
    wake.feed(ms, level)
}

/// The audio devices for Settings > Nova AI (names; the log gets counts only).
#[tauri::command]
pub async fn nova_devices() -> Result<crate::nova_audio::Devices, String> {
    blocking(nova_session::devices).await
}

/// Nova AI check (round 81 B): the microphone privacy switches, the devices, what the ladder would
/// pick now, when today's counts reset and whether Google answers. Sandbox mode answers a fixed
/// fake (no registry, no network). Logs the mic state word, the pick kind, the device counts and
/// whether Google answered; never device names, key labels or the address.
#[tauri::command]
pub async fn nova_check(state: tauri::State<'_, Arc<nova_session::Nova>>) -> Result<nova_check::Check, String> {
    let session = state.inner().clone();
    blocking(move || {
        timed_slow("nova", "check", OkLevel::Info, NOVA_CHECK_SLOW_MS, |kv| {
            let c = if crate::e2e::active() { nova_check::sandbox() } else { nova_check::run(&session) };
            kv.str("mic", c.mic)
                .str("pick", c.pick.kind)
                .num("inputs", c.inputs.len())
                .num("outputs", c.outputs.len())
                .num("google", c.net_ms.is_some());
            if let Some(ms) = c.net_ms {
                kv.num("net_ms", ms);
            }
            Ok(c)
        })
    })
    .await?
}

/// Nova AI check's slow mark: the connection check alone may take its whole timeout.
const NOVA_CHECK_SLOW_MS: u128 = nova_check::NET_TIMEOUT.as_millis() + 1_000;

/// Opens Windows' microphone privacy page (Nova AI check's Fix). Takes nothing from the page; does
/// nothing in sandbox mode.
#[tauri::command]
pub async fn nova_mic_privacy() -> Result<(), String> {
    if crate::e2e::active() {
        return Ok(());
    }
    blocking(|| timed_with("nova", "mic privacy", OkLevel::Info, |_| os::shell_open("ms-settings:privacy-microphone"))).await?
}

/// The key of a sample (`nova_samples::key`): `voice` reads a fixed line with no style, so only
/// `hear` carries the personality, humor and (for "your own") the user's own words.
fn sample_key(kind: &str, lang: &str, p: &settings::NovaPrefs, model: &str) -> String {
    let styled = kind == "hear";
    nova_samples::key(&nova_samples::SampleId {
        model,
        voice: &p.voice,
        lang,
        words: nova_session::sample_text(kind, lang).unwrap_or(""),
        persona: if styled { &p.persona } else { "" },
        humor: if styled { p.humor } else { 0 },
        custom: if styled && p.persona == "custom" { &p.custom } else { "" },
    })
}

/// The prefs a sample plays with: the page's draft (Settings > Nova AI, round 44 A), else the saved
/// ones; `voice` reads in the voice given. Blocking (reads Nova's settings file).
fn sample_prefs(kind: &str, voice: String, draft: Option<settings::NovaPrefs>) -> settings::NovaPrefs {
    let saved = nova::prefs_get();
    let mut p = match draft {
        Some(d) => nova::clean_prefs(settings::NovaPrefs { mic: saved.mic.clone(), ..d }),
        None => saved,
    };
    if kind == "voice" && !voice.is_empty() {
        p.voice = nova::clean_prefs(settings::NovaPrefs { voice, ..settings::NovaPrefs::default() }).voice;
    }
    p
}

/// Play `play` was superseded (a newer Play, the stop button, a talk starting): it gives up.
const SUPERSEDED: &str = "stopped";

/// A sample's claim for Play `play`, again for up to 1.5 s while the slot is an older sample's that
/// is stopping (a newer Play stops the older one; a warm-up goes first). Only the newest Play ever
/// stops anything, so two Plays never stop each other; a superseded one gives up (`stopped`). A
/// talk's `EBUSY` stays.
async fn sample_claim<T: Send + 'static>(
    nova: &Arc<nova_session::Nova>,
    samples: &Arc<nova_samples::Samples>,
    play: u64,
    f: impl FnOnce() -> Result<T, String> + Send + Clone + 'static,
) -> Result<T, String> {
    let end = Instant::now() + Duration::from_millis(1500);
    loop {
        if !samples.play_current(play) {
            return Err(SUPERSEDED.into());
        }
        match blocking(f.clone()).await? {
            Err(e) if e == "EBUSY" && Instant::now() < end => {
                if !samples.play_current(play) {
                    return Err(SUPERSEDED.into());
                }
                samples.stop_warm();
                nova.stop_sample();
                tokio::time::sleep(Duration::from_millis(40)).await;
            }
            r => return r,
        }
    }
}

/// One short session that speaks and closes (Settings > Nova AI's Play and Hear it): `kind` `voice`
/// (a fixed line) or `hear` (good morning in the personality), `lang` `en` or `he`, with the
/// page's draft `prefs` (the saved ones when absent). A sample that played whole is kept
/// (`nova_samples`): a replay plays from there at once with no request. `on` gets
/// `{t:'playing', ms, dur_ms}` when the first audio sounds (`dur_ms` only for a kept one).
/// Answers `hit` or `miss` when it has played (at most 15 s). During a talk it plays beside it
/// and holds it; sandbox mode plays a second of silence on a fake speaker (a miss waits 300 ms).
/// Logs: hit or miss, kind, language, bytes, ms from the press to the first audio; never a voice or words.
#[tauri::command]
pub async fn nova_sample(
    state: tauri::State<'_, Arc<nova_session::Nova>>,
    samples: tauri::State<'_, Arc<nova_samples::Samples>>,
    kind: String,
    voice: String,
    lang: String,
    prefs: Option<settings::NovaPrefs>,
    on: Channel<serde_json::Value>,
) -> Result<String, String> {
    let t0 = Instant::now();
    let (nova, kept) = (state.inner().clone(), samples.inner().clone());
    nova_session::sample_text(&kind, &lang).ok_or("EINVAL: unknown sample")?;
    // this Play's number: a newer Play, the stop button or a talk starting makes it give up
    let play = kept.play_begin();
    let lang_w = nova_session::sample_lang_word(&lang);
    let kind_w = nova_session::sample_kind_word(&kind);
    let sandbox = e2e::active();
    let k2 = kind.clone();
    let (p, keys) = blocking(move || {
        let p = sample_prefs(&k2, voice, prefs);
        (p, if sandbox { Vec::new() } else { nova::usable_keys() })
    })
    .await?;
    let send = {
        let on = on.clone();
        move |ms: u64, dur: Option<u64>| {
            let _ = on.send(serde_json::json!({ "t": "playing", "ms": ms, "dur_ms": dur }));
        }
    };
    // the key: sandbox mode has no rung; the text rung (Windows' voice) is never kept
    let rung = if sandbox { None } else { nova.rung_now(&keys, nova_session::unix_now()) };
    let key = if sandbox {
        Some(sample_key(&kind, &lang, &p, "sandbox"))
    } else {
        rung.filter(|r| !nova_session::text_rung(*r)).map(|r| sample_key(&kind, &lang, &p, crate::nova_ladder::model_id(r)))
    };
    if let Some(k) = &key {
        // a warm-up of this very sample: it is waited for (it is the request this Play needs),
        // unless this Play is superseded meanwhile
        if kept.warming().as_deref() == Some(k.as_str()) {
            let end = Instant::now() + Duration::from_secs(15);
            while kept.warming().as_deref() == Some(k.as_str()) && Instant::now() < end && kept.play_current(play) {
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
        } else {
            kept.stop_warm();
        }
        if !kept.play_current(play) {
            return Err(SUPERSEDED.into());
        }
        let (c, k3) = (kept.clone(), k.clone());
        if let Some(pcm) = blocking(move || c.cache.get(&k3)).await? {
            let dur = pcm.len() as u64 * 1000 / crate::nova_audio::SPEAKER_RATE as u64;
            let device = p.speaker.clone();
            let n2 = nova.clone();
            let run = sample_claim(&nova, &kept, play, move || {
                let spk: Box<dyn crate::nova_audio::Speaker> = if sandbox {
                    Box::new(crate::nova_audio::FakeSpeaker::draining())
                } else {
                    Box::new(crate::nova_audio::CpalSpeaker::new())
                };
                nova_session::play_kept(&n2, pcm.clone(), spk, device.clone())
            })
            .await?;
            let ms = t0.elapsed().as_millis() as u64;
            send(ms, Some(dur));
            tracing::info!(area = "nova", cache = "hit", kind = kind_w, lang = lang_w, bytes = dur * 48, ms, "nova sample");
            let reason = tauri::async_runtime::spawn(run).await.map_err(|e| format!("EIO: the sample failed: {e}"))?;
            return nova_session::sample_result(reason).map(|()| "hit".to_string());
        }
    }
    if sandbox {
        // a miss: as if Google answered in 300 ms with a second of silence
        tokio::time::sleep(Duration::from_millis(300)).await;
        if !kept.play_current(play) {
            return Err(SUPERSEDED.into());
        }
        let (c, k3) = (kept.clone(), key.clone().unwrap_or_default());
        let bytes = blocking(move || c.cache.put(&k3, vec![0; crate::nova_audio::SPEAKER_RATE as usize])).await?;
        let pcm = Arc::new(vec![0i16; crate::nova_audio::SPEAKER_RATE as usize]);
        let n2 = nova.clone();
        let run = sample_claim(&nova, &kept, play, move || {
            nova_session::play_kept(&n2, pcm.clone(), Box::new(crate::nova_audio::FakeSpeaker::draining()), None)
        })
        .await?;
        let ms = t0.elapsed().as_millis() as u64;
        send(ms, Some(1000));
        tracing::info!(area = "nova", cache = "miss", kind = kind_w, lang = lang_w, bytes, ms, "nova sample");
        let reason = tauri::async_runtime::spawn(run).await.map_err(|e| format!("EIO: the sample failed: {e}"))?;
        return nova_session::sample_result(reason).map(|()| "miss".to_string());
    }
    let first_ms = Arc::new(std::sync::atomic::AtomicU64::new(0));
    let cap = {
        let (send, first_ms) = (send.clone(), first_ms.clone());
        nova_samples::Capture::new(Box::new(move || {
            let ms = t0.elapsed().as_millis() as u64;
            first_ms.store(ms, std::sync::atomic::Ordering::Relaxed);
            send(ms, None);
        }))
    };
    let (n2, k2, l2, p2, c2) = (nova.clone(), kind.clone(), lang.clone(), p.clone(), cap.clone());
    let (run, _) = sample_claim(&nova, &kept, play, move || {
        let spk = nova_samples::CaptureSpeaker { inner: Some(Box::new(crate::nova_audio::CpalSpeaker::new())), cap: c2.clone() };
        nova_session::start_sample_as(&n2, &k2, &l2, p2.clone(), Box::new(spk), false)
    })
    .await?;
    let reason = tauri::async_runtime::spawn(run).await.map_err(|e| format!("EIO: the sample failed: {e}"))?;
    // kept only when it played whole on the rung its key names
    let mut bytes = 0;
    if reason == "goodbye"
        && let Some(k) = key
        && nova.rung_now(&keys, nova_session::unix_now()) == rung
        && let Some(pcm) = cap.take()
    {
        let c = kept.clone();
        bytes = blocking(move || c.cache.put(&k, pcm)).await?;
    }
    let ms = first_ms.load(std::sync::atomic::Ordering::Relaxed);
    tracing::info!(area = "nova", cache = "miss", kind = kind_w, lang = lang_w, bytes, ms, total_ms = t0.elapsed().as_millis() as u64, "nova sample");
    nova_session::sample_result(reason).map(|()| "miss".to_string())
}

/// One line in Nova AI's voice outside a talk (an event set to Speak in Settings > Nova AI "Tell me
/// when it is done": a Claude window, CI and deploys, a due reminder or timer): the sentence comes from `cue_line`'s fixed table (`lang`
/// `he` is Hebrew, anything else English; at most 8 window names looked at, each cleaned by
/// `cue_name`) and plays as a sample with `SAMPLE_SYSTEM` in the saved voice and speaker. Never
/// cached; one Gemini request a line. Refused with `EBUSY` while a talk or a sample runs (it
/// never plays beside a talk); `ENOKEY` with no usable key; `EINVAL` for an unknown kind or `n`
/// 0. Answers `said` when it has played (or was stopped). Sandbox mode plays nothing and answers
/// `said` after 300 ms. Logs the kind's fixed word, the names' count, ms and the outcome only.
#[tauri::command]
pub async fn nova_say(
    state: tauri::State<'_, Arc<nova_session::Nova>>,
    kind: String,
    names: Vec<String>,
    n: u32,
    lang: String,
) -> Result<&'static str, String> {
    let t0 = Instant::now();
    let kind_w = nova_session::say_kind_word(&kind);
    let names: Vec<String> = names.into_iter().take(8).collect();
    let count = names.len();
    let r = say_line(state.inner().clone(), &kind, &names, n, &lang).await;
    // the outcome: `said` or the error's code (`EBUSY`, `ENOKEY`, `EINVAL`, a sample's end word)
    let outcome = match &r {
        Ok(w) => w.to_string(),
        Err(e) => e.split(':').next().unwrap_or("").to_string(),
    };
    tracing::info!(area = "nova", kind = kind_w, names = count, ms = t0.elapsed().as_millis() as u64, outcome = outcome.as_str(), "nova say");
    r
}

async fn say_line(nova: Arc<nova_session::Nova>, kind: &str, names: &[String], n: u32, lang: &str) -> Result<&'static str, String> {
    nova.say_ok()?;
    let text = nova_session::cue_line(kind, names, n, lang)?;
    if e2e::active() {
        tokio::time::sleep(Duration::from_millis(300)).await;
        return Ok("said");
    }
    // claim(false): a talk that started since `say_ok` refuses it, as a second sample would be
    // (the accepted gap: one that starts in between is held by it, as by a Play)
    let (run, _) = blocking(move || {
        nova_session::start_line(&nova, text, nova::prefs_get(), Box::new(crate::nova_audio::CpalSpeaker::new()), false)
    })
    .await??;
    let reason = tauri::async_runtime::spawn(run).await.map_err(|e| format!("EIO: the sample failed: {e}"))?;
    nova_session::sample_result(reason).map(|()| "said")
}

/// Stops the sample playing (Play or Hear it pressed again): never a talk. A Play still waiting
/// (on a warm-up, the network or the slot) gives up too.
#[tauri::command]
pub fn nova_sample_stop(state: tauri::State<'_, Arc<nova_session::Nova>>, samples: tauri::State<'_, Arc<nova_samples::Samples>>) -> bool {
    samples.plays_off();
    state.stop_sample()
}

/// Fetches the draft's sample ahead (Settings > Nova AI: a voice, personality or humor picked), so
/// its Play sounds at once: `WARM_WAIT` after the last pick, one at a time (a newer pick stops
/// the one going on), at most `WARM_PER_MIN` a minute, never during a talk or a sample, never
/// without a key, never on the text rung, nothing when it is kept already. It never sounds and
/// counts as one request in the usage meter. Answers a word: `warmed`, `kept`, `busy`, `nokey`,
/// `text`, `superseded`, `limit`, `stopped` or the end reason.
#[tauri::command]
pub async fn nova_sample_warm(
    state: tauri::State<'_, Arc<nova_session::Nova>>,
    samples: tauri::State<'_, Arc<nova_samples::Samples>>,
    prefs: settings::NovaPrefs,
    lang: String,
) -> Result<String, String> {
    let (nova, kept) = (state.inner().clone(), samples.inner().clone());
    nova_session::sample_text("hear", &lang).ok_or("EINVAL: unknown sample")?;
    if nova.busy() {
        return Ok("busy".into());
    }
    let sandbox = e2e::active();
    let (p, keys) = blocking(move || (sample_prefs("hear", String::new(), Some(prefs)), nova::usable_keys())).await?;
    if keys.is_empty() {
        return Ok("nokey".into());
    }
    let rung = if sandbox { None } else { nova.rung_now(&keys, nova_session::unix_now()) };
    let model = if sandbox {
        "sandbox"
    } else {
        match rung {
            None => return Ok("nokey".into()),
            Some(r) if nova_session::text_rung(r) => return Ok("text".into()),
            Some(r) => crate::nova_ladder::model_id(r),
        }
    };
    let key = sample_key("hear", &lang, &p, model);
    {
        let (c, k) = (kept.clone(), key.clone());
        if blocking(move || c.kept(&k)).await? {
            return Ok("kept".into());
        }
    }
    let seq = nova_samples::lock(&kept.gate).pick(&key);
    tokio::time::sleep(nova_samples::WARM_WAIT).await;
    // from here it is the running warm-up (made so under the gate's lock, before anything starts),
    // so a pick or a talk starting always finds it and stops it through `rx`
    let (tx, mut rx) = tokio::sync::watch::channel(false);
    if let Err(w) = nova_samples::lock(&kept.gate).may_start(seq, &key, tx, Instant::now()) {
        return Ok(w.into());
    }
    let out = warm_run(&nova, &kept, &p, &lang, sandbox, rung, &keys, &key, &mut rx).await;
    nova_samples::lock(&kept.gate).done(&key);
    let (reason, bytes, ms) = out?;
    tracing::info!(area = "nova", cache = "warm", lang = nova_session::sample_lang_word(&lang), bytes, ms, end = reason, "nova sample");
    Ok(if reason == "goodbye" && bytes > 0 { "warmed".into() } else { reason.into() })
}

/// The warm-up itself (`nova_sample_warm`, already the running one): (end reason, bytes kept, ms).
/// The sample is kept only when it came whole and the ladder is still on the rung its key names.
#[allow(clippy::too_many_arguments)]
async fn warm_run(
    nova: &Arc<nova_session::Nova>,
    kept: &Arc<nova_samples::Samples>,
    p: &settings::NovaPrefs,
    lang: &str,
    sandbox: bool,
    rung: Option<usize>,
    keys: &[(String, String)],
    key: &str,
    rx: &mut tokio::sync::watch::Receiver<bool>,
) -> Result<(&'static str, u64, u64), String> {
    if *rx.borrow() {
        return Ok(("stopped", 0, 0));
    }
    if nova.busy() {
        return Ok(("busy", 0, 0));
    }
    let t0 = Instant::now();
    let cap = nova_samples::Capture::new(Box::new(|| {}));
    let reason: &'static str = if sandbox {
        tokio::select! {
            _ = tokio::time::sleep(Duration::from_millis(300)) => {
                cap.pcm.lock().unwrap_or_else(|p| p.into_inner()).extend(std::iter::repeat_n(0i16, crate::nova_audio::SPEAKER_RATE as usize));
                "goodbye"
            }
            _ = rx.wait_for(|v| *v) => "stopped",
        }
    } else {
        let (n2, p2, l2, c2) = (nova.clone(), p.clone(), lang.to_string(), cap.clone());
        let started = blocking(move || {
            let spk = nova_samples::CaptureSpeaker { inner: None, cap: c2 };
            nova_session::start_sample_as(&n2, "hear", &l2, p2, Box::new(spk), true)
        })
        .await?;
        let (run, stop) = match started {
            Ok(r) => r,
            Err(e) => {
                tracing::info!(area = "nova", reason = e.as_str(), "nova sample warm failed");
                return Ok(("failed", 0, 0));
            }
        };
        // the gate's stop reaches the session's own stop
        if let Some(stop) = stop {
            let mut rx2 = rx.clone();
            tauri::async_runtime::spawn(async move {
                if rx2.wait_for(|v| *v).await.is_ok() {
                    let _ = stop.send(true);
                }
            });
        }
        tauri::async_runtime::spawn(run).await.map_err(|e| format!("EIO: the warm-up failed: {e}"))?
    };
    let mut bytes = 0;
    if reason == "goodbye"
        && (sandbox || nova.rung_now(keys, nova_session::unix_now()) == rung)
        && let Some(pcm) = cap.take()
    {
        let (c, k) = (kept.clone(), key.to_string());
        bytes = blocking(move || c.cache.put(&k, pcm)).await?;
    }
    Ok((reason, bytes, t0.elapsed().as_millis() as u64))
}

// ---- the backup of the Claude Code and Codex setup (agent_backup) --------------------------------

/// A save with an upload, a restore or a question to GitHub takes seconds, and skills take minutes.
const BACKUP_SLOW_MS: u128 = 10 * 60_000;

/// One call of the backup on a worker thread. Logged: the action and its time, never a name or a repo.
async fn backup<T: Send + 'static>(
    state: tauri::State<'_, Arc<Backup>>,
    action: &'static str,
    ok: OkLevel,
    f: impl FnOnce(&Backup) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let b = state.inner().clone();
    blocking(move || timed_slow("backup", action, ok, BACKUP_SLOW_MS, |_| f(&b))).await?
}

/// What Settings > Backup shows. Reads the kept state only.
#[tauri::command]
pub async fn agent_backup_look(state: tauri::State<'_, Arc<Backup>>) -> Result<agent_backup::Status, String> {
    backup(state, "look", OkLevel::Debug, |b| Ok(b.look())).await
}

/// Turns a part, or the whole backup (`part` null), on or off.
#[tauri::command]
pub async fn agent_backup_set(
    state: tauri::State<'_, Arc<Backup>>,
    part: Option<agent_backup::files::Part>,
    on: bool,
) -> Result<agent_backup::Status, String> {
    backup(state, "set", OkLevel::Info, move |b| b.set(part, on)).await
}

/// Saves now. `anyway`: the click was on Save anyway, for many files that are gone; else it is only another try.
#[tauri::command]
pub async fn agent_backup_save(state: tauri::State<'_, Arc<Backup>>, anyway: bool) -> Result<agent_backup::Status, String> {
    backup(state, "save", OkLevel::Info, move |b| b.save_now(anyway)).await
}

/// The user's own private repos on GitHub, to pick one from.
#[tauri::command]
pub async fn agent_backup_repos(state: tauri::State<'_, Arc<Backup>>) -> Result<Vec<crate::clone::RepoItem>, String> {
    backup(state, "repo list", OkLevel::Info, Backup::repos).await
}

/// Uploads to `repo` from now on; null makes a private one.
#[tauri::command]
pub async fn agent_backup_connect(state: tauri::State<'_, Arc<Backup>>, repo: Option<String>) -> Result<agent_backup::Status, String> {
    backup(state, "connect", OkLevel::Info, move |b| b.connect(repo.as_deref())).await
}

/// The connected backup is this PC's from now on.
#[tauri::command]
pub async fn agent_backup_use_this_pc(state: tauri::State<'_, Arc<Backup>>) -> Result<agent_backup::Status, String> {
    backup(state, "use this pc", OkLevel::Info, Backup::use_this_pc).await
}

/// Deletes the copy on this PC, while the backup is off.
#[tauri::command]
pub async fn agent_backup_delete_copy(state: tauri::State<'_, Arc<Backup>>) -> Result<agent_backup::Status, String> {
    backup(state, "delete copy", OkLevel::Info, Backup::delete_copy).await
}

/// What a restore would change. Changes nothing.
#[tauri::command]
pub async fn agent_backup_restore_plan(state: tauri::State<'_, Arc<Backup>>) -> Result<agent_backup::restore::Plan, String> {
    backup(state, "restore plan", OkLevel::Info, Backup::restore_plan).await
}

/// Restores what the plan `id` showed (`ECHANGED`: it is not what would be restored any more).
#[tauri::command]
pub async fn agent_backup_restore(state: tauri::State<'_, Arc<Backup>>, id: String) -> Result<agent_backup::restore::Done, String> {
    backup(state, "restore", OkLevel::Info, move |b| b.restore(&id)).await
}

/// Where a file that is left out is on this PC, for Show file. `rel` is its name in the backup, one of those the last
/// look left out; anything else is refused.
#[tauri::command]
pub async fn agent_backup_place(state: tauri::State<'_, Arc<Backup>>, rel: String) -> Result<String, String> {
    backup(state, "show file", OkLevel::Debug, move |b| Ok(b.place(&rel)?.to_string_lossy().into_owned())).await
}

/// Tests only (sandbox mode; `EPERM` otherwise): one look for changes, as the timer makes, which never runs there.
#[tauri::command]
pub async fn agent_backup_tick_e2e(state: tauri::State<'_, Arc<Backup>>) -> Result<agent_backup::Status, String> {
    if !e2e::active() {
        return Err("EPERM: only in sandbox mode".into());
    }
    backup(state, "tick", OkLevel::Debug, |b| b.tick().map(|()| b.look())).await
}
