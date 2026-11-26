mod admin;
mod clip;
mod closing;
mod commands;
mod e2e;
mod exec;
mod frame;
mod fsops;
mod git;
mod job;
mod logging;
mod os;
mod perf;
mod pty;
mod settings;
mod transfer;
mod watch;

use std::time::Instant;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // End-to-end tests only (HELM_E2E=1 and its own flag): the clipboard
    // keeper runs instead of the app, and nothing else starts.
    if let Some(code) = clip::e2e_keeper() {
        std::process::exit(code);
    }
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
    // Start as administrator: decided before any window opens. When an
    // elevated copy has started, this process ends here.
    if admin::startup() == admin::Launch::Relaunch {
        return;
    }
    perf::start_sampler();
    // Create the kill-on-close job before any child process starts.
    job::global();
    tauri::Builder::default()
        .manage(pty::Ptys::default())
        .manage(closing::CloseGuard::default())
        // A close request the page does not answer in time closes Helm anyway.
        .on_window_event(closing::on_window_event)
        .setup(move |app| {
            use tauri::Manager;
            // The watcher never reports Helm's own writes (log, settings,
            // WebView2 profile), even inside a watched home folder.
            let own = e2e::own_dirs(&app.config().identifier);
            app.manage(std::sync::Arc::new(watch::Watcher::new(&own)));
            // No Windows title bar: ask for the rounded corners Windows 11
            // gives normal windows (the page draws Helm's own top strip).
            if let Some(main) = app.get_webview_window("main") {
                let _ = logging::timed("window", "round corners", || frame::round_corners(&main));
                // End-to-end tests: the test build creates the window hidden
                // (e2e/tauri.e2e.json); it opens on the test screen, never the
                // primary one first. Normal launches skip this.
                if e2e::active() {
                    let conf = app.config().app.windows.iter().find(|w| w.label == "main");
                    let size = conf.map_or((1280.0, 820.0), |w| (w.width, w.height));
                    e2e::place_window(&main, size, conf.is_none_or(|w| w.focus));
                }
            }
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
            commands::close_ack,
            commands::admin_state,
            commands::set_start_admin,
            commands::restart_app,
            commands::window_frame,
            commands::clip_read,
            commands::clip_write,
            commands::transfer_plan,
            commands::transfer_run,
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
        ])
        .build(tauri::generate_context!())
        .unwrap_or_else(|e| {
            tracing::error!(
                area = "app",
                reason = e.to_string().as_str(),
                "Helm could not run"
            );
            panic!("error while running Helm: {e}");
        })
        // Closing: the page has already asked about unsaved files (its close
        // request handler) before the window goes. When the process ends,
        // Windows closes the kill-on-close job and every child goes with it.
        .run(move |_, event| {
            if let tauri::RunEvent::Exit = event {
                tracing::info!(
                    area = "app",
                    uptime_s = started.elapsed().as_secs(),
                    "Helm closing"
                );
            }
        });
}
