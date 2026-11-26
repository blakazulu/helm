//! The Tauri commands the front end calls. Each one is a thin wrapper that runs
//! its blocking work on a worker thread, off the main thread.

use crate::exec::{self, ExecResult};
use crate::fsops::{self, DirEntry, Stat};
use crate::os::{self, OsInfo};

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| format!("EIO: worker failed: {e}"))
}

#[tauri::command]
pub async fn helm_readdir(path: String) -> Result<Vec<DirEntry>, String> {
    blocking(move || fsops::read_dir(&path)).await?
}

#[tauri::command]
pub async fn helm_stat(path: String) -> Result<Stat, String> {
    blocking(move || fsops::stat(&path)).await?
}

#[tauri::command]
pub async fn helm_exists(path: String) -> Result<bool, String> {
    blocking(move || fsops::exists(&path)).await
}

#[tauri::command]
pub async fn helm_read_file(path: String, encoding: String) -> Result<String, String> {
    blocking(move || fsops::read_file(&path, &encoding)).await?
}

#[tauri::command]
pub async fn helm_write_file(path: String, data: String) -> Result<(), String> {
    blocking(move || fsops::write_file(&path, &data)).await?
}

#[tauri::command]
pub async fn helm_exec(
    command: String,
    cwd: Option<String>,
    timeout_ms: Option<u64>,
) -> Result<ExecResult, String> {
    let timeout = timeout_ms.unwrap_or(exec::DEFAULT_TIMEOUT_MS);
    blocking(move || exec::run_command(&command, cwd.as_deref(), timeout)).await
}

#[tauri::command]
pub async fn helm_open_path(path: String) -> Result<(), String> {
    blocking(move || os::open_path(&path)).await?
}

#[tauri::command]
pub fn helm_os() -> OsInfo {
    os::os_info()
}
