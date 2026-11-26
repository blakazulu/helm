//! Closing Helm: a safety net under the page's close prompt.
//!
//! The page listens for close requests (the strip's close, Alt+F4, the
//! taskbar) so it can ask about unsaved files first; while it listens, Tauri
//! always keeps the window open and leaves the decision to the page. A page
//! that cannot answer (a long script, a crashed WebView2 renderer) would make
//! Helm impossible to close. So the page acknowledges every request at once
//! (`close_ack`, sending the paths of its unsaved files), and a request that
//! finds the previous one still unanswered after [`ANSWER_WITHIN`] closes
//! Helm anyway. The kill-on-close job then ends every child process.

use std::sync::Mutex;
use std::time::{Duration, Instant};

/// How long the page has to acknowledge a close request.
pub const ANSWER_WITHIN: Duration = Duration::from_secs(3);

/// What to do with a close request.
#[derive(Debug, PartialEq, Eq)]
pub enum Decision {
    /// Leave it to the page.
    Ask,
    /// The page did not answer the previous request in time: close now.
    Force,
}

#[derive(Default)]
struct Inner {
    /// When the oldest unacknowledged request arrived.
    pending: Option<Instant>,
    /// The page's unsaved files at its last acknowledgement (paths only).
    unsaved: Vec<String>,
}

/// Shared state between the window events and the `close_ack` command.
#[derive(Default)]
pub struct CloseGuard {
    inner: Mutex<Inner>,
}

impl CloseGuard {
    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// A close request arrived at `now`.
    pub fn request(&self, now: Instant) -> Decision {
        let mut g = self.lock();
        match g.pending {
            Some(t) if now.saturating_duration_since(t) >= ANSWER_WITHIN => Decision::Force,
            // Still within the time the page has: keep the first request's time,
            // so quick repeats cannot keep pushing the deadline away.
            Some(_) => Decision::Ask,
            None => {
                g.pending = Some(now);
                Decision::Ask
            }
        }
    }

    /// The page answered: its close handler runs, with these unsaved files.
    pub fn ack(&self, unsaved: Vec<String>) {
        let mut g = self.lock();
        g.pending = None;
        g.unsaved = unsaved;
    }

    /// The unsaved files the page last reported.
    pub fn unsaved(&self) -> Vec<String> {
        self.lock().unsaved.clone()
    }
}

/// Window events: a close request the page has not answered in time closes Helm.
pub fn on_window_event<R: tauri::Runtime>(window: &tauri::Window<R>, event: &tauri::WindowEvent) {
    use tauri::Manager;
    if let tauri::WindowEvent::CloseRequested { .. } = event {
        let Some(guard) = window.try_state::<CloseGuard>() else {
            return;
        };
        if guard.request(Instant::now()) == Decision::Force {
            let unsaved = guard.unsaved();
            tracing::warn!(
                area = "window",
                unsaved = unsaved.len(),
                files = unsaved.join("; ").as_str(),
                "the page did not answer a close request within 3 s; closing anyway"
            );
            window.app_handle().exit(0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answered_requests_never_force() {
        let g = CloseGuard::default();
        let t = Instant::now();
        assert_eq!(g.request(t), Decision::Ask);
        g.ack(vec![]);
        assert_eq!(g.request(t + Duration::from_secs(10)), Decision::Ask);
        g.ack(vec![]);
        assert_eq!(g.request(t + Duration::from_secs(20)), Decision::Ask);
    }

    #[test]
    fn unanswered_request_forces_the_next_one_after_the_wait() {
        let g = CloseGuard::default();
        let t = Instant::now();
        assert_eq!(g.request(t), Decision::Ask);
        // Quick repeats wait, and do not move the deadline.
        assert_eq!(g.request(t + Duration::from_secs(1)), Decision::Ask);
        assert_eq!(g.request(t + Duration::from_millis(2900)), Decision::Ask);
        assert_eq!(g.request(t + ANSWER_WITHIN), Decision::Force);
    }

    #[test]
    fn ack_keeps_the_unsaved_files() {
        let g = CloseGuard::default();
        g.ack(vec![r"C:\a\b.txt".into()]);
        assert_eq!(g.unsaved(), vec![r"C:\a\b.txt".to_string()]);
    }
}
