//! Nova AI check (round 81 B): what Rust sees of what Nova AI needs. Windows' microphone privacy
//! switches, the audio devices, the key and model the ladder would pick now, when today's
//! counts reset, and whether Google's API answers at all. Runs only when the page asks (the
//! card opens, or Check again), never on a timer. Nothing here is logged; the command logs the
//! mic state word, the pick kind, the device counts and whether Google answered.

use std::time::{Duration, Instant};

use serde::Serialize;

use crate::nova_ladder::{self, Pick, Rung, LADDER};
use crate::nova_session;

/// Google's API root, asked with no key: any HTTP answer (a 404 too) means it is reachable.
const GOOGLE_URL: &str = "https://generativelanguage.googleapis.com/";

/// How long the connection check waits before it says offline.
pub const NET_TIMEOUT: Duration = Duration::from_secs(5);

/// The key and model the ladder would use now: `kind` is `live`, `text`, `out` (every rung used
/// up for today) or `none` (no usable key); `model` is the rung's display name for `live` and
/// `text`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PickState {
    pub kind: &'static str,
    pub model: Option<String>,
}

/// What the page's Nova AI check card gets.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Check {
    /// `device_off`, `apps_off`, `desktop_off` or `allowed` (`mic_access`).
    pub mic: &'static str,
    pub inputs: Vec<String>,
    pub outputs: Vec<String>,
    pub pick: PickState,
    /// When today's counts reset (unix seconds, the next Pacific midnight).
    pub reset_at: i64,
    /// How long Google took to answer, `None` when it did not (offline, refused, timed out).
    pub net_ms: Option<u32>,
}

/// Windows' microphone privacy, from the three `ConsentStore` values (machine, user, desktop
/// apps), checked in that order: exactly `Deny` is off, anything else (missing too) allows.
pub fn mic_access(machine: Option<&str>, user: Option<&str>, desktop: Option<&str>) -> &'static str {
    let off = |v: Option<&str>| v == Some("Deny");
    if off(machine) {
        "device_off"
    } else if off(user) {
        "apps_off"
    } else if off(desktop) {
        "desktop_off"
    } else {
        "allowed"
    }
}

/// The page's view of a ladder pick.
pub fn pick_state(p: &Pick) -> PickState {
    match p {
        Pick::Use { rung, .. } => match LADDER.get(*rung) {
            Some((Rung::Live(_), name, _)) => PickState { kind: "live", model: Some((*name).to_string()) },
            Some((Rung::Text(_), name, _)) => PickState { kind: "text", model: Some((*name).to_string()) },
            None => PickState { kind: "none", model: None },
        },
        Pick::OutForToday => PickState { kind: "out", model: None },
        Pick::NoKeys => PickState { kind: "none", model: None },
    }
}

/// A GET of `url` with no key: any HTTP answer means it was reached and gives the elapsed ms; a
/// transport error (refused, no route, TLS, timeout) gives `None`.
pub fn reach(url: &str, timeout: Duration) -> Option<u32> {
    let t = Instant::now();
    crate::nova::agent_for(timeout).get(url).call().ok()?;
    Some(u32::try_from(t.elapsed().as_millis()).unwrap_or(u32::MAX))
}

const CONSENT: windows::core::PCWSTR = windows::core::w!(
    "Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone"
);
const CONSENT_DESKTOP: windows::core::PCWSTR = windows::core::w!(
    "Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged"
);

/// One `Value` string of a `ConsentStore` key; `None` when it is missing or unreadable.
fn consent_value(root: windows::Win32::System::Registry::HKEY, key: windows::core::PCWSTR) -> Option<String> {
    use windows::Win32::System::Registry::{RRF_RT_REG_SZ, RegGetValueW};
    let mut buf = [0u16; 64];
    let mut len = (buf.len() * 2) as u32;
    // SAFETY: a string value into a buffer of the given size.
    unsafe {
        RegGetValueW(
            root,
            key,
            windows::core::w!("Value"),
            RRF_RT_REG_SZ,
            None,
            Some(buf.as_mut_ptr() as *mut _),
            Some(&mut len),
        )
    }
    .ok()
    .ok()?;
    let n = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    Some(String::from_utf16_lossy(&buf[..n]))
}

/// The microphone's three privacy values: (machine, user, desktop apps).
fn consent() -> (Option<String>, Option<String>, Option<String>) {
    use windows::Win32::System::Registry::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    (
        consent_value(HKEY_LOCAL_MACHINE, CONSENT),
        consent_value(HKEY_CURRENT_USER, CONSENT),
        consent_value(HKEY_CURRENT_USER, CONSENT_DESKTOP),
    )
}

/// The whole check (blocking: the registry, the devices, the settings file, a network round of
/// at most `NET_TIMEOUT`).
pub fn run(nova: &nova_session::Nova) -> Check {
    let (machine, user, desktop) = consent();
    let mic = mic_access(machine.as_deref(), user.as_deref(), desktop.as_deref());
    let devices = nova_session::devices();
    let now = nova_session::unix_now();
    let pick = pick_state(&nova.pick_now(&crate::nova::usable_keys(), now));
    Check {
        mic,
        inputs: devices.inputs,
        outputs: devices.outputs,
        pick,
        reset_at: nova_ladder::next_pacific_midnight(now),
        net_ms: reach(GOOGLE_URL, NET_TIMEOUT),
    }
}

/// Sandbox mode's fixed answer: no registry, no devices, no network.
pub fn sandbox() -> Check {
    Check {
        mic: "allowed",
        inputs: vec!["Mic (Sandbox)".into()],
        outputs: vec!["Speakers (Sandbox)".into()],
        pick: PickState { kind: "live", model: Some("Gemini 4 Live".into()) },
        reset_at: nova_ladder::next_pacific_midnight(nova_session::unix_now()),
        net_ms: Some(42),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test] fn mic_all_unset_is_allowed() { assert_eq!(mic_access(None, None, None), "allowed"); }
    #[test] fn mic_machine_deny_wins() { assert_eq!(mic_access(Some("Deny"), Some("Deny"), Some("Deny")), "device_off"); }
    #[test] fn mic_user_deny() { assert_eq!(mic_access(Some("Allow"), Some("Deny"), None), "apps_off"); }
    #[test] fn mic_desktop_deny() { assert_eq!(mic_access(Some("Allow"), Some("Allow"), Some("Deny")), "desktop_off"); }
    #[test] fn mic_other_words_allow() { assert_eq!(mic_access(Some("Prompt"), Some(""), None), "allowed"); }
    #[test] fn pick_live() { let p = pick_state(&Pick::Use { key_id: "k".into(), rung: 0 }); assert_eq!((p.kind, p.model.as_deref()), ("live", Some("Gemini 4 Live"))); }
    #[test] fn pick_text() { let last = LADDER.len() - 1; assert_eq!(pick_state(&Pick::Use { key_id: "k".into(), rung: last }).kind, "text"); }
    #[test] fn pick_out_and_none() { assert_eq!(pick_state(&Pick::OutForToday).kind, "out"); assert_eq!(pick_state(&Pick::NoKeys).kind, "none"); }
    /// Hands-on aid, not part of the suite: prints what Nova reads from this PC's real registry.
    /// Run: cargo test --lib nova_check::tests::real_registry -- --ignored --nocapture
    #[test] #[ignore] fn real_registry() {
        let (m, u, d) = consent();
        println!("machine={m:?} user={u:?} desktop={d:?} -> {}", mic_access(m.as_deref(), u.as_deref(), d.as_deref()));
    }
    #[test] fn reach_refused_is_none_and_quick() {
        let t = std::time::Instant::now();
        assert_eq!(reach("https://127.0.0.1:9/", Duration::from_secs(5)), None);
        assert!(t.elapsed() < Duration::from_secs(6));
    }
}
