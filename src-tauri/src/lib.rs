mod commands;
mod exec;
mod fsops;
mod job;
mod os;
mod pty;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Create the kill-on-close job before any child process starts.
    job::global();
    tauri::Builder::default()
        .manage(pty::Ptys::default())
        .invoke_handler(tauri::generate_handler![
            commands::helm_readdir,
            commands::helm_stat,
            commands::helm_exists,
            commands::helm_read_file,
            commands::helm_write_file,
            commands::helm_exec,
            commands::helm_open_path,
            commands::helm_os,
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Helm");
}
