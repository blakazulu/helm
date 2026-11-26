mod commands;
mod exec;
mod fsops;
mod job;
mod logging;
mod os;
mod perf;
mod pty;

use std::time::Instant;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let started = Instant::now();
    // The log comes first, so everything after it (panics included) is recorded.
    let _log = logging::init(&logging::default_dir(), false);
    perf::start_sampler();
    // Create the kill-on-close job before any child process starts.
    job::global();
    tauri::Builder::default()
        .manage(pty::Ptys::default())
        .setup(move |_| {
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
