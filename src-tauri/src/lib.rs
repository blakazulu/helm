mod commands;
mod e2e;
mod exec;
mod fsops;
mod git;
mod job;
mod logging;
mod os;
mod perf;
mod pty;
mod watch;

use std::time::Instant;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let started = Instant::now();
    // SAFETY: first thing in the process; no other thread runs yet.
    let sandbox = unsafe { e2e::prepare() };
    // The log comes next, so everything after it (panics included) is recorded.
    let _log = logging::init(&e2e::logs_dir(), false);
    if let Some(sb) = sandbox {
        tracing::info!(
            area = "app",
            root = sb.root().to_string_lossy().as_ref(),
            webview = sb.webview_dir().to_string_lossy().as_ref(),
            "sandbox mode (end-to-end tests)"
        );
    }
    perf::start_sampler();
    // Create the kill-on-close job before any child process starts.
    job::global();
    tauri::Builder::default()
        .manage(pty::Ptys::default())
        .setup(move |app| {
            use tauri::Manager;
            // The watcher never reports Helm's own writes (log, settings,
            // WebView2 profile), even inside a watched home folder.
            let own = e2e::own_dirs(&app.config().identifier);
            app.manage(std::sync::Arc::new(watch::Watcher::new(&own)));
            tracing::info!(
                area = "startup",
                ms = started.elapsed().as_millis(),
                "app ready"
            );
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::helm_readdir,
            commands::helm_stat,
            commands::helm_exists,
            commands::helm_read_file,
            commands::helm_write_file,
            commands::helm_exec,
            commands::helm_open_path,
            commands::helm_os,
            commands::helm_e2e,
            commands::git_status,
            commands::find_repos,
            commands::watch_set,
            commands::log_write,
            commands::log_set_detailed,
            commands::log_open_folder,
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
        ])
        .run(tauri::generate_context!())
        .unwrap_or_else(|e| {
            tracing::error!(
                area = "app",
                reason = e.to_string().as_str(),
                "Helm could not run"
            );
            panic!("error while running Helm: {e}");
        });
}
