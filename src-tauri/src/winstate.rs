//! Remembers where Helm's window was, and opens it there again.
//!
//! `<app data dir>\window.json` holds the window's normal place and size,
//! whether it was maximized, and the screen it was on. It is written half a
//! second after the last move or resize (so a crash or Restart now keeps it)
//! and on a close request; a minimized or full screen window changes nothing
//! (Helm closed in full screen opens as it was before F11). With no file
//! Helm opens maximized. A place that cannot be reached any more (a screen
//! that is gone or smaller) is moved onto a screen that is there.
//!
//! The window is created hidden (tauri.conf.json) and shown once it is in
//! place. Sandbox mode places its own window (`e2e::place_window`) and skips
//! all of this unless `HELM_E2E_WINDOW` is set.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::{e2e, logging};

/// How long the window must be still before its place is saved.
const QUIET: Duration = Duration::from_millis(500);
/// At least this much of the top strip must be on a screen to reach it.
const GRAB_W: i32 = 160;
const GRAB_H: i32 = 40;
/// A normal window may stand this far above its screen's work area (its
/// invisible border).
const SLACK: i32 = 16;

/// A place in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Place {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Saved {
    /// The place when not maximized: the frame's corner and the inner size.
    pub normal: Place,
    pub maximized: bool,
    /// The top left corner of the screen the window was on.
    pub screen: (i32, i32),
}

/// A screen: its top left corner and its work area (without the taskbar).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Screen {
    pub origin: (i32, i32),
    pub work: Place,
}

fn overlap(a: Place, b: Place) -> (i32, i32) {
    (
        (a.x + a.w).min(b.x + b.w) - a.x.max(b.x),
        (a.y + a.h).min(b.y + b.h) - a.y.max(b.y),
    )
}

/// The top strip can be reached with the mouse on this screen.
fn reachable(p: Place, work: Place) -> bool {
    let strip = Place { h: GRAB_H, ..p };
    let (w, h) = overlap(strip, work);
    w >= GRAB_W.min(p.w) && h >= GRAB_H - SLACK
}

/// `p` moved, and made smaller if it must be, to lie inside `work`.
fn inside(p: Place, work: Place) -> Place {
    let (w, h) = (p.w.min(work.w), p.h.min(work.h));
    Place {
        x: p.x.clamp(work.x, work.x + work.w - w),
        y: p.y.clamp(work.y, work.y + work.h - h),
        w,
        h,
    }
}

/// Where to put the window. `screens` starts with the primary one. A normal
/// window goes back exactly, when its top strip can still be reached. A
/// maximized one needs its normal place on the screen it was maximized on,
/// since Windows maximizes a window on the screen it stands on.
pub fn place_for(saved: &Saved, screens: &[Screen]) -> Option<Place> {
    let p = saved.normal;
    if p.w <= 0 || p.h <= 0 {
        return None;
    }
    if saved.maximized
        && let Some(s) = screens.iter().find(|s| s.origin == saved.screen)
    {
        let (cx, cy) = (p.x + p.w / 2, p.y + p.h / 2);
        let w = s.work;
        let on = cx >= w.x && cx < w.x + w.w && cy >= w.y && cy < w.y + w.h;
        return Some(if on && reachable(p, w) {
            p
        } else {
            inside(p, w)
        });
    }
    if screens.iter().any(|s| reachable(p, s.work)) {
        return Some(p);
    }
    // the screen it overlaps most, else the primary one
    let area = |s: &&Screen| {
        let (w, h) = overlap(p, s.work);
        i64::from(w.max(0)) * i64::from(h.max(0))
    };
    let best = screens.iter().rev().max_by_key(area)?;
    Some(inside(p, best.work))
}

fn path() -> PathBuf {
    e2e::app_data_dir().join("window.json")
}

/// `None` when there is no file, or it cannot be read.
fn load_from(file: &Path) -> Option<Saved> {
    serde_json::from_str(&std::fs::read_to_string(file).ok()?).ok()
}

fn save_to(file: &Path, s: &Saved) -> Result<(), String> {
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(s).map_err(|e| e.to_string())?;
    // A side file swapped in, so a crash never leaves half a file.
    let tmp = file.with_extension("json.tmp");
    std::fs::write(&tmp, text + "\n").map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, file).map_err(|e| e.to_string())
}

/// The last saved state: a maximized window keeps its normal place from here.
static LAST: Mutex<Option<Saved>> = Mutex::new(None);
/// Set once the window is in place: the moves of startup are not the user's.
static READY: AtomicBool = AtomicBool::new(false);
/// Counts moves and resizes, so only the last one's timer saves.
static MOVES: AtomicU64 = AtomicU64::new(0);

/// On in a normal Helm, and in sandbox mode only when a test asks.
fn enabled() -> bool {
    !e2e::active() || std::env::var_os("HELM_E2E_WINDOW").is_some()
}

/// Puts the window where it was (maximized when nothing is saved). Called in
/// setup, before a normal Helm shows its window.
pub fn restore<R: tauri::Runtime>(win: &tauri::WebviewWindow<R>) {
    use tauri::{PhysicalPosition, PhysicalSize};
    if !enabled() {
        return;
    }
    let saved = load_from(&path());
    let _ = logging::timed("window", "restore place", || {
        let mut maximize = true;
        if let Some(s) = &saved {
            maximize = s.maximized;
            let primary = win
                .primary_monitor()
                .ok()
                .flatten()
                .map(|m| (m.position().x, m.position().y));
            let mut screens: Vec<Screen> = win
                .available_monitors()
                .map_err(|e| e.to_string())?
                .iter()
                .map(|m| {
                    let wa = m.work_area();
                    Screen {
                        origin: (m.position().x, m.position().y),
                        work: Place {
                            x: wa.position.x,
                            y: wa.position.y,
                            w: wa.size.width as i32,
                            h: wa.size.height as i32,
                        },
                    }
                })
                .collect();
            screens.sort_by_key(|s| Some(s.origin) != primary);
            if let Some(p) = place_for(s, &screens) {
                let at = PhysicalPosition::new(p.x, p.y);
                // Move first: a screen with another scale makes Windows resize
                // the window, so the size is set there, and the place again.
                win.set_position(at).map_err(|e| e.to_string())?;
                win.set_size(PhysicalSize::new(p.w as u32, p.h as u32))
                    .map_err(|e| e.to_string())?;
                win.set_position(at).map_err(|e| e.to_string())?;
            }
        }
        if maximize {
            win.maximize().map_err(|e| e.to_string())?;
        }
        tracing::info!(
            area = "window",
            saved = saved.is_some(),
            maximized = maximize,
            "window place restored"
        );
        Ok(())
    });
    if let Ok(mut last) = LAST.lock() {
        *last = saved;
    }
    READY.store(true, Ordering::Release);
}

/// The window as it is now; `None` while it is minimized, hidden or in full
/// screen (F11): a full screen window has the whole screen as its place, and
/// that must never become the normal place or change `maximized`. Leaving
/// full screen moves the window back, which saves it as it then is.
fn read<R: tauri::Runtime>(win: &tauri::Window<R>, last: Option<&Saved>) -> Option<Saved> {
    if win.is_minimized().ok()? || !win.is_visible().ok()? || win.is_fullscreen().ok()? {
        return None;
    }
    let maximized = win.is_maximized().ok()?;
    let (at, size) = (win.outer_position().ok()?, win.inner_size().ok()?);
    let now = Place {
        x: at.x,
        y: at.y,
        w: size.width as i32,
        h: size.height as i32,
    };
    let screen = win
        .current_monitor()
        .ok()
        .flatten()
        .map(|m| (m.position().x, m.position().y))?;
    let normal = match (maximized, last) {
        (false, _) => now,
        (true, Some(l)) => l.normal,
        // Maximized since the first start: the size Helm's window has by
        // default, on this screen (`place_for` keeps it inside).
        (true, None) => {
            let k = win.scale_factor().unwrap_or(1.0);
            Place {
                x: screen.0 + 80,
                y: screen.1 + 60,
                w: (1280.0 * k) as i32,
                h: (820.0 * k) as i32,
            }
        }
    };
    Some(Saved {
        normal,
        maximized,
        screen,
    })
}

fn save_now<R: tauri::Runtime>(win: &tauri::Window<R>) {
    // Not held while the window is asked: that waits for the main thread,
    // which takes this lock itself on a close request.
    let last = LAST.lock().ok().and_then(|l| l.clone());
    let Some(now) = read(win, last.as_ref()) else {
        return;
    };
    if last.as_ref() == Some(&now) {
        return;
    }
    match save_to(&path(), &now) {
        Ok(()) => {
            if let Ok(mut l) = LAST.lock() {
                *l = Some(now);
            }
        }
        Err(e) => tracing::warn!(
            area = "window",
            reason = e.as_str(),
            "could not save the window's place"
        ),
    }
}

pub fn on_window_event<R: tauri::Runtime>(window: &tauri::Window<R>, event: &tauri::WindowEvent) {
    if !READY.load(Ordering::Acquire) {
        return;
    }
    match event {
        tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
            let n = MOVES.fetch_add(1, Ordering::AcqRel) + 1;
            // One waiting thread at a time: it saves once the window is still.
            static WAITING: AtomicBool = AtomicBool::new(false);
            if WAITING.swap(true, Ordering::AcqRel) {
                return;
            }
            let win = window.clone();
            std::thread::spawn(move || {
                let mut seen = n;
                loop {
                    std::thread::sleep(QUIET);
                    let now = MOVES.load(Ordering::Acquire);
                    if now == seen {
                        break;
                    }
                    seen = now;
                }
                // Cleared before reading, so a move from here on waits again.
                WAITING.store(false, Ordering::Release);
                save_now(&win);
            });
        }
        tauri::WindowEvent::CloseRequested { .. } => save_now(window),
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MAIN: Screen = Screen {
        origin: (0, 0),
        work: Place {
            x: 0,
            y: 0,
            w: 2560,
            h: 1400,
        },
    };
    const LEFT: Screen = Screen {
        origin: (-1920, 0),
        work: Place {
            x: -1920,
            y: 0,
            w: 1920,
            h: 1040,
        },
    };

    fn at(x: i32, y: i32, w: i32, h: i32) -> Place {
        Place { x, y, w, h }
    }

    fn saved(normal: Place, maximized: bool, screen: (i32, i32)) -> Saved {
        Saved {
            normal,
            maximized,
            screen,
        }
    }

    #[test]
    fn a_normal_window_goes_back_exactly() {
        let both = [MAIN, LEFT];
        for p in [
            at(100, 80, 1280, 820),
            at(-1800, 40, 1000, 700),
            // half off the side or the bottom, or snapped with its border outside
            at(2300, 900, 1280, 820),
            at(-8, -8, 1296, 1416),
            // across two screens
            at(-600, 100, 1280, 820),
        ] {
            assert_eq!(place_for(&saved(p, false, (0, 0)), &both), Some(p));
        }
    }

    #[test]
    fn a_window_on_a_screen_that_is_gone_comes_back_inside() {
        let p = place_for(&saved(at(-1800, 40, 1000, 700), false, (-1920, 0)), &[MAIN]);
        assert_eq!(p, Some(at(0, 40, 1000, 700)));
        // too big for the screen left, and its top strip above it
        let p = place_for(
            &saved(at(5000, -900, 3000, 2000), false, (4000, 0)),
            &[LEFT],
        );
        assert_eq!(p, Some(at(-1920, 0, 1920, 1040)));
        // below the screen: the strip cannot be reached
        let p = place_for(&saved(at(100, 1395, 800, 600), false, (0, 0)), &[MAIN]);
        assert_eq!(p, Some(at(100, 800, 800, 600)));
    }

    #[test]
    fn a_maximized_window_goes_to_the_screen_it_was_on() {
        // its normal place is on the main screen, it was maximized on the left one
        let s = saved(at(100, 80, 1280, 820), true, (-1920, 0));
        assert_eq!(place_for(&s, &[MAIN, LEFT]), Some(at(-1280, 80, 1280, 820)));
        // that screen is gone: the normal place decides
        assert_eq!(place_for(&s, &[MAIN]), Some(at(100, 80, 1280, 820)));
        // the same screen: untouched
        let s = saved(at(100, 80, 1280, 820), true, (0, 0));
        assert_eq!(place_for(&s, &[MAIN, LEFT]), Some(at(100, 80, 1280, 820)));
    }

    #[test]
    fn nonsense_and_no_screens_give_no_place() {
        assert_eq!(
            place_for(&saved(at(0, 0, 0, 0), false, (0, 0)), &[MAIN]),
            None
        );
        assert_eq!(
            place_for(&saved(at(0, 0, 800, 600), false, (0, 0)), &[]),
            None
        );
    }

    #[test]
    fn the_file_round_trips_and_a_bad_one_is_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("data").join("window.json");
        assert_eq!(load_from(&f), None);
        let s = saved(at(-5, 6, 700, 500), true, (-1920, 0));
        save_to(&f, &s).unwrap();
        assert_eq!(load_from(&f), Some(s));
        std::fs::write(&f, "{half").unwrap();
        assert_eq!(load_from(&f), None);
    }
}
