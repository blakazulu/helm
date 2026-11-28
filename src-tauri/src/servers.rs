//! Dev servers (round 11): the listening TCP ports on this PC with the process
//! that holds each one, the PC's LAN address, ending what holds a port, and
//! opening a dev server's address in the system browser.
//!
//! The page asks for `list` only while something shows ports (the cockpit's
//! Servers tab, a server card, a preview window) and once when Helm gets the
//! focus back; nothing here runs on a timer of its own.
//!
//! - Ports: `GetExtendedTcpTable` (IPv4 and IPv6, listeners with their owning
//!   process id), parsed from the raw table bytes (`parse_v4`, `parse_v6`).
//! - Each process: its name (Toolhelp), command line
//!   (`NtQueryInformationProcess`, `ProcessCommandLineInformation`), working
//!   folder (read from its process parameters) and start time.
//! - A listener belongs to a Helm terminal when the terminal's shell is one of
//!   its parents (`terminal_of`), and to a project when its folder, command line
//!   or program is inside the project (`project_of`).
//! - Only listeners worth showing go to the page: the ones under a Helm
//!   terminal, the ones a dev runtime holds (node, python, bun, deno, ...) and
//!   the ones whose folder or command line is under the sidebar's root or a
//!   project. Other users' processes, services and Helm itself never do.
//! - Sandbox mode (the end-to-end tests) lists only listeners under a Helm
//!   terminal or in the sandbox folder, never the user's own servers.
//! - Ending one goes through the Machine dropdown's End (`machine::end_tree`):
//!   Windows' own processes, services, other users' processes, Helm and its
//!   parts are refused, a reused process id is never ended. In sandbox mode only
//!   Helm's own child processes and processes whose folder or command line is in
//!   the sandbox may be ended.
//!
//! Logged: counts and timings, a killed process's name, and an opened address as
//! host and port only. Never command lines or full addresses.

use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, UdpSocket};

use serde::Serialize;

use crate::machine::{self, Killed};
use crate::{admin, e2e, os};

/// One listening socket from the TCP table.
#[derive(Debug, Clone, PartialEq)]
pub struct RawListen {
    pub port: u16,
    pub pid: u32,
    pub addr: IpAddr,
}

/// One port as the page sees it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Listener {
    pub port: u16,
    pub pid: u32,
    pub name: String,
    /// The command line (empty when Windows would not tell).
    pub cmd: String,
    /// The process's working folder (empty when it could not be read).
    pub cwd: String,
    /// FILETIME ticks as decimal text (past 2^53): sent back with a kill.
    pub started: String,
    /// Bound to loopback addresses only: no other device can reach it.
    pub local_only: bool,
    /// The Helm terminal (pty id) whose shell started it.
    pub term: Option<u32>,
    /// The project (one of the tops the page sent) it belongs to.
    pub top: Option<String>,
}

// ---- pure parts (unit-tested) -------------------------------------------------

const V4_ROW: usize = 24;
const V6_ROW: usize = 56;

fn u32_at(b: &[u8], i: usize) -> u32 {
    u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]])
}

/// The rows of a `MIB_TCPTABLE_OWNER_PID` (a count, then rows of state, local
/// address, local port, remote address, remote port, owning pid). Ports are
/// stored in network byte order in the low two bytes; the address in network
/// order as it lies in memory.
pub fn parse_v4(buf: &[u8]) -> Vec<RawListen> {
    if buf.len() < 4 {
        return Vec::new();
    }
    let n = u32_at(buf, 0) as usize;
    let mut out = Vec::new();
    for i in 0..n {
        let o = 4 + i * V4_ROW;
        if o + V4_ROW > buf.len() {
            break;
        }
        let r = &buf[o..o + V4_ROW];
        out.push(RawListen {
            addr: IpAddr::V4(Ipv4Addr::new(r[4], r[5], r[6], r[7])),
            port: u16::from_be_bytes([r[8], r[9]]),
            pid: u32_at(r, 20),
        });
    }
    out
}

/// The rows of a `MIB_TCP6TABLE_OWNER_PID` (a count, then rows of local
/// address (16 bytes), scope, port, remote address, scope, port, state, pid).
pub fn parse_v6(buf: &[u8]) -> Vec<RawListen> {
    if buf.len() < 4 {
        return Vec::new();
    }
    let n = u32_at(buf, 0) as usize;
    let mut out = Vec::new();
    for i in 0..n {
        let o = 4 + i * V6_ROW;
        if o + V6_ROW > buf.len() {
            break;
        }
        let r = &buf[o..o + V6_ROW];
        let mut a = [0u8; 16];
        a.copy_from_slice(&r[0..16]);
        out.push(RawListen {
            addr: IpAddr::V6(Ipv6Addr::from(a)),
            port: u16::from_be_bytes([r[20], r[21]]),
            pid: u32_at(r, 52),
        });
    }
    out
}

/// One entry per (port, process), sorted by port: `local_only` when every
/// address it listens on is a loopback one.
pub fn merge(rows: &[RawListen]) -> Vec<(u16, u32, bool)> {
    let mut m: HashMap<(u16, u32), bool> = HashMap::new();
    for r in rows {
        if r.port == 0 {
            continue;
        }
        let e = m.entry((r.port, r.pid)).or_insert(true);
        *e &= r.addr.is_loopback();
    }
    let mut v: Vec<(u16, u32, bool)> = m.into_iter().map(|((p, pid), l)| (p, pid, l)).collect();
    v.sort();
    v
}

/// A path for comparing: lower case, backslashes, no trailing separator.
fn norm(p: &str) -> String {
    p.replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase()
}

/// `inside` is `top` or below it (both normalized).
fn under(inside: &str, top: &str) -> bool {
    !top.is_empty()
        && (inside == top
            || inside
                .strip_prefix(top)
                .is_some_and(|rest| rest.starts_with('\\')))
}

/// The project a process belongs to: the deepest of `tops` that its working
/// folder is in, else one that its command line names a path in, else the one
/// its program lives in.
pub fn project_of(cwd: &str, cmd: &str, image: &str, tops: &[String]) -> Option<String> {
    let mut by_len: Vec<(&String, String)> = tops.iter().map(|t| (t, norm(t))).collect();
    by_len.sort_by_key(|(_, n)| std::cmp::Reverse(n.len()));
    let c = norm(cwd);
    if !c.is_empty()
        && let Some((t, _)) = by_len.iter().find(|(_, n)| under(&c, n))
    {
        return Some((*t).clone());
    }
    // a path named on the command line
    if let Some((t, _)) = by_len.iter().find(|(_, n)| names_path(cmd, n)) {
        return Some((*t).clone());
    }
    let im = norm(image);
    by_len
        .iter()
        .find(|(_, n)| !im.is_empty() && under(&im, n))
        .map(|(t, _)| (*t).clone())
}

/// Whether a command line names `top` (normalized) or a path inside it: the
/// folder followed by a separator, a quote, a space or the end, and not in the
/// middle of a longer name (`C:\Code\poc2` does not name `C:\Code\poc`).
pub fn names_path(cmd: &str, top: &str) -> bool {
    if top.is_empty() {
        return false;
    }
    let line = cmd.replace('/', "\\").to_ascii_lowercase();
    let mut from = 0;
    while let Some(i) = line[from..].find(top) {
        let start = from + i;
        let end = start + top.len();
        let before = line[..start].chars().next_back();
        let next = line[end..].chars().next();
        if matches!(before, None | Some('"' | '\'' | ' ' | '='))
            && matches!(next, None | Some('\\' | '"' | '\'' | ' '))
        {
            return true;
        }
        from = end;
    }
    false
}

/// The Helm terminal a process runs under: the first of its parents (itself
/// included) that is a terminal's shell. A parent may not be younger than its
/// child (or its id was reused); the walk stops after 32 steps.
pub fn terminal_of(
    pid: u32,
    parent: &HashMap<u32, u32>,
    shells: &HashMap<u32, u32>,
    mut started: impl FnMut(u32) -> Option<u64>,
) -> Option<u32> {
    let mut cur = pid;
    for _ in 0..32 {
        if let Some(id) = shells.get(&cur) {
            return Some(*id);
        }
        let pp = *parent.get(&cur)?;
        if pp == 0 || pp == cur {
            return None;
        }
        if let (Some(c), Some(p)) = (started(cur), started(pp))
            && p > c
        {
            return None;
        }
        cur = pp;
    }
    None
}

/// Programs that run dev servers. A listener one of them holds is shown even
/// when it cannot be tied to a project.
const DEV: &[&str] = &[
    "node.exe",
    "bun.exe",
    "deno.exe",
    "python.exe",
    "python3.exe",
    "pythonw.exe",
    "py.exe",
    "ruby.exe",
    "php.exe",
    "java.exe",
    "javaw.exe",
    "dotnet.exe",
    "hugo.exe",
    "caddy.exe",
    "nginx.exe",
    "httpd.exe",
    "uvicorn.exe",
    "flask.exe",
    "esbuild.exe",
    "wrangler.exe",
    "miniflare.exe",
];

pub fn dev_runtime(name: &str) -> bool {
    DEV.iter().any(|d| d.eq_ignore_ascii_case(name))
}

/// An address the page may open in the system browser: http or https on this
/// PC (localhost, 127.0.0.1, [::1]) or on a private LAN address, with no user
/// name or password in it.
pub fn url_ok(url: &str) -> bool {
    let Ok(u) = tauri::Url::parse(url) else {
        return false;
    };
    if !matches!(u.scheme(), "http" | "https") || !u.username().is_empty() || u.password().is_some()
    {
        return false;
    }
    let Some(h) = u.host_str() else {
        return false;
    };
    if h.eq_ignore_ascii_case("localhost") {
        return true;
    }
    if let Ok(a) = h.parse::<Ipv4Addr>() {
        return a.is_loopback() || a.is_private();
    }
    h.strip_prefix('[')
        .and_then(|x| x.strip_suffix(']'))
        .and_then(|x| x.parse::<Ipv6Addr>().ok())
        .is_some_and(|a| a.is_loopback())
}

/// "localhost:5173": what the log gets of an address (never its path or query).
pub fn host_port(url: &str) -> String {
    tauri::Url::parse(url)
        .ok()
        .map(|u| {
            format!(
                "{}:{}",
                u.host_str().unwrap_or("?"),
                u.port_or_known_default().unwrap_or(0)
            )
        })
        .unwrap_or_else(|| "?".into())
}

/// A LAN address a phone on the same network can use: IPv4, not loopback,
/// not link-local (169.254.x.x, no DHCP answer), not unspecified.
pub fn usable_lan(ip: IpAddr) -> Option<Ipv4Addr> {
    match ip {
        IpAddr::V4(a) if !a.is_loopback() && !a.is_link_local() && !a.is_unspecified() => Some(a),
        _ => None,
    }
}

// ---- Windows ------------------------------------------------------------------

/// The listener table of one address family, as raw bytes.
fn table(family: u16) -> Vec<u8> {
    use windows::Win32::NetworkManagement::IpHelper::{
        GetExtendedTcpTable, TCP_TABLE_OWNER_PID_LISTENER,
    };
    let mut size = 0u32;
    // the size first, then the table; it may grow in between, so try a few times
    for _ in 0..4 {
        let mut buf = vec![0u8; size as usize + 1024];
        let mut n = buf.len() as u32;
        // SAFETY: the buffer is `n` bytes long; Windows writes at most that.
        let r = unsafe {
            GetExtendedTcpTable(
                Some(buf.as_mut_ptr().cast()),
                &mut n,
                false,
                u32::from(family),
                TCP_TABLE_OWNER_PID_LISTENER,
                0,
            )
        };
        if r == 0 {
            buf.truncate(n as usize);
            return buf;
        }
        // ERROR_INSUFFICIENT_BUFFER: n holds the size needed
        if r != 122 {
            return Vec::new();
        }
        size = n;
    }
    Vec::new()
}

/// Every listening TCP socket on the PC.
fn listeners_raw() -> Vec<RawListen> {
    let mut v = parse_v4(&table(2));
    v.extend(parse_v6(&table(23)));
    v
}

/// A UNICODE_STRING in our own buffer (the command line query returns one).
fn unicode_in(buf: &[u8]) -> Option<String> {
    if buf.len() < 16 {
        return None;
    }
    let len = u16::from_le_bytes([buf[0], buf[1]]) as usize;
    let ptr = usize::from_le_bytes(buf[8..16].try_into().ok()?);
    let base = buf.as_ptr() as usize;
    let off = ptr.checked_sub(base)?;
    if off + len > buf.len() || !len.is_multiple_of(2) {
        return None;
    }
    Some(utf16_le(&buf[off..off + len]))
}

/// UTF-16 (little endian) bytes as a string.
fn utf16_le(b: &[u8]) -> String {
    let w: Vec<u16> = b
        .as_chunks::<2>()
        .0
        .iter()
        .map(|c| u16::from_le_bytes(*c))
        .collect();
    String::from_utf16_lossy(&w)
}

/// What can be read of a process's command line (query rights only) and, when
/// `deep`, its working folder (that needs reading the process's memory, so it
/// is asked only of dev runtimes and processes under a Helm terminal).
fn cmd_and_cwd(pid: u32, deep: bool) -> (String, String) {
    use windows::Wdk::System::Threading::{
        NtQueryInformationProcess, ProcessBasicInformation, ProcessCommandLineInformation,
    };
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::Debug::ReadProcessMemory;
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_QUERY_INFORMATION, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_VM_READ,
    };
    let mut cmd = String::new();
    let mut cwd = String::new();
    // SAFETY: query handles, buffers of the stated sizes, closed before returning.
    unsafe {
        if let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
            let mut buf = vec![0u8; 4096];
            let mut need = 0u32;
            for _ in 0..2 {
                let st = NtQueryInformationProcess(
                    h,
                    ProcessCommandLineInformation,
                    buf.as_mut_ptr().cast(),
                    buf.len() as u32,
                    &mut need,
                );
                if st.is_ok() {
                    cmd = unicode_in(&buf).unwrap_or_default();
                    break;
                }
                if need as usize <= buf.len() || need > 1 << 20 {
                    break;
                }
                buf = vec![0u8; need as usize];
            }
            let _ = CloseHandle(h);
        }
        // the working folder lives in the process's own memory: PEB, then its
        // process parameters (x64 layout: +0x20, then CurrentDirectory at +0x38)
        if !deep {
            return (cmd, cwd);
        }
        if let Ok(h) = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, false, pid) {
            let mut pbi = [0usize; 6];
            let mut n = 0u32;
            let st = NtQueryInformationProcess(
                h,
                ProcessBasicInformation,
                pbi.as_mut_ptr().cast(),
                size_of_val(&pbi) as u32,
                &mut n,
            );
            let read = |addr: usize, out: &mut [u8]| {
                ReadProcessMemory(h, addr as _, out.as_mut_ptr().cast(), out.len(), None).is_ok()
            };
            if st.is_ok() && pbi[1] != 0 {
                let mut p = [0u8; 8];
                if read(pbi[1] + 0x20, &mut p) {
                    let params = usize::from_le_bytes(p);
                    let mut us = [0u8; 16];
                    if params != 0 && read(params + 0x38, &mut us) {
                        let len = u16::from_le_bytes([us[0], us[1]]) as usize;
                        let at = usize::from_le_bytes(us[8..16].try_into().unwrap_or([0; 8]));
                        if len > 0 && len <= 2048 && len.is_multiple_of(2) && at != 0 {
                            let mut s = vec![0u8; len];
                            if read(at, &mut s) {
                                cwd = utf16_le(&s);
                            }
                        }
                    }
                }
            }
            let _ = CloseHandle(h);
        }
    }
    (cmd, cwd.trim_end_matches('\\').to_string())
}

/// The ports worth showing, with their processes. `root` is the sidebar's
/// folder, `tops` the known projects, `shells` the live terminals' shells
/// (process id to terminal id).
pub fn list(root: Option<&str>, tops: &[String], shells: &HashMap<u32, u32>) -> Vec<Listener> {
    let own = std::process::id();
    let own_session = machine::session_of(own);
    let all = machine::snapshot();
    let names: HashMap<u32, &str> = all.iter().map(|e| (e.pid, e.name.as_str())).collect();
    let parent: HashMap<u32, u32> = all.iter().map(|e| (e.pid, e.ppid)).collect();
    let mut starts: HashMap<u32, Option<u64>> = HashMap::new();
    let mut started = |p: u32| {
        *starts
            .entry(p)
            .or_insert_with(|| machine::detail(p, false).map(|d| d.started))
    };
    let root_n = root.map(norm).unwrap_or_default();
    let mut details: HashMap<u32, (String, String, String)> = HashMap::new();
    let mut out = Vec::new();
    for (port, pid, local_only) in merge(&listeners_raw()) {
        if pid == own || pid == 0 || pid == 4 {
            continue;
        }
        let Some(name) = names.get(&pid).copied() else {
            continue;
        };
        // services and other users' processes are none of Helm's business
        let session = machine::session_of(pid);
        if session == Some(0)
            || (session.is_some() && own_session.is_some() && session != own_session)
        {
            continue;
        }
        // Helm's own window processes
        if name.eq_ignore_ascii_case("msedgewebview2.exe") {
            continue;
        }
        let term = terminal_of(pid, &parent, shells, &mut started);
        let deep = term.is_some() || dev_runtime(name);
        let (cmd, cwd, image) = details
            .entry(pid)
            .or_insert_with(|| {
                let (c, w) = cmd_and_cwd(pid, deep);
                let img = machine::detail(pid, true)
                    .and_then(|d| d.path)
                    .unwrap_or_default();
                (c, w, img)
            })
            .clone();
        let top = project_of(&cwd, &cmd, &image, tops);
        let in_root = !root_n.is_empty()
            && (under(&norm(&cwd), &root_n)
                || under(&norm(&image), &root_n)
                || names_path(&cmd, &root_n));
        if term.is_none() && top.is_none() && !in_root && !dev_runtime(name) {
            continue;
        }
        // sandbox mode (the tests): only the sandbox's own processes, never the user's
        if e2e::active() && term.is_none() && !in_root {
            continue;
        }
        out.push(Listener {
            port,
            pid,
            name: name.to_string(),
            cmd,
            cwd,
            started: started(pid).unwrap_or(0).to_string(),
            local_only,
            term,
            top,
        });
    }
    out
}

/// True when a process's folder, command line or program is inside the sandbox
/// folder (sandbox mode only; always false outside).
fn in_sandbox(pid: u32) -> bool {
    let Some(sb) = e2e::sandbox() else {
        return false;
    };
    let root = norm(&sb.root().to_string_lossy());
    if root.len() < 4 {
        return false;
    }
    let (cmd, cwd) = cmd_and_cwd(pid, true);
    let image = machine::detail(pid, true)
        .and_then(|d| d.path)
        .unwrap_or_default();
    under(&norm(&cwd), &root) || under(&norm(&image), &root) || names_path(&cmd, &root)
}

/// Ends what holds a port (after the page asked the user): the Machine
/// dropdown's End with its checks; in sandbox mode also a process of the
/// sandbox that Helm did not start (an orphan dev server).
pub fn kill(pid: u32, name: &str, started: Option<u64>) -> Result<Killed, String> {
    let free = e2e::active() && in_sandbox(pid);
    machine::end_tree(pid, name, started, free)
}

/// The PC's address on its network (the adapter with the default route):
/// a UDP socket "connected" to an outside address sends nothing, but makes
/// Windows pick the outgoing interface.
pub fn lan_ip() -> Option<String> {
    // sandbox mode: the tests fix the address (HELM_E2E_LAN), so the QR is the same on every machine
    if e2e::active()
        && let Ok(v) = std::env::var("HELM_E2E_LAN")
    {
        return v.parse::<Ipv4Addr>().ok().map(|a| a.to_string());
    }
    let s = UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect("192.0.2.1:9").ok()?;
    usable_lan(s.local_addr().ok()?.ip()).map(|a| a.to_string())
}

/// Opens a dev server's address in the system browser, never elevated (an
/// elevated Helm starts it as the desktop user). Sandbox mode only logs it.
pub fn open_url(url: &str) -> Result<(), String> {
    if !url_ok(url) {
        return Err("Helm only opens addresses on this PC or its network".into());
    }
    // the parsed form (percent-encoded, nothing stray) is what goes to the shell
    let url = tauri::Url::parse(url).map_err(|e| e.to_string())?;
    let url = url.as_str();
    if e2e::active() {
        tracing::info!(
            area = "servers",
            at = host_port(url).as_str(),
            "open in browser (sandbox: not opened)"
        );
        return Ok(());
    }
    os::open_url(url, admin::is_elevated())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v4_row(state: u32, addr: [u8; 4], port: u16, pid: u32) -> Vec<u8> {
        let mut r = Vec::new();
        r.extend(state.to_le_bytes());
        r.extend(addr);
        let p = port.to_be_bytes();
        r.extend([p[0], p[1], 0, 0]);
        r.extend([0u8; 4]);
        r.extend([0u8; 4]);
        r.extend(pid.to_le_bytes());
        r
    }

    fn v6_row(addr: Ipv6Addr, port: u16, pid: u32) -> Vec<u8> {
        let mut r = Vec::new();
        r.extend(addr.octets());
        r.extend(0u32.to_le_bytes());
        let p = port.to_be_bytes();
        r.extend([p[0], p[1], 0, 0]);
        r.extend([0u8; 16]);
        r.extend(0u32.to_le_bytes());
        r.extend(0u32.to_le_bytes());
        r.extend(2u32.to_le_bytes());
        r.extend(pid.to_le_bytes());
        r
    }

    #[test]
    fn the_ipv4_table_gives_ports_addresses_and_owners() {
        let mut b = 2u32.to_le_bytes().to_vec();
        b.extend(v4_row(2, [127, 0, 0, 1], 5173, 20032));
        b.extend(v4_row(2, [0, 0, 0, 0], 8080, 30412));
        // a short table (the count says more than it holds) stops at the end
        let mut short = 3u32.to_le_bytes().to_vec();
        short.extend(v4_row(2, [127, 0, 0, 1], 3000, 1));
        assert_eq!(
            parse_v4(&b),
            vec![
                RawListen {
                    port: 5173,
                    pid: 20032,
                    addr: "127.0.0.1".parse().unwrap()
                },
                RawListen {
                    port: 8080,
                    pid: 30412,
                    addr: "0.0.0.0".parse().unwrap()
                },
            ]
        );
        assert_eq!(parse_v4(&short).len(), 1);
        assert!(parse_v4(&[]).is_empty());
        assert!(parse_v4(&[1, 0]).is_empty());
    }

    #[test]
    fn the_ipv6_table_gives_ports_addresses_and_owners() {
        let mut b = 2u32.to_le_bytes().to_vec();
        b.extend(v6_row(Ipv6Addr::LOCALHOST, 5173, 20032));
        b.extend(v6_row(Ipv6Addr::UNSPECIFIED, 4321, 777));
        let rows = parse_v6(&b);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].port, 5173);
        assert_eq!(rows[0].pid, 20032);
        assert!(rows[0].addr.is_loopback());
        assert_eq!(rows[1].port, 4321);
        assert_eq!(rows[1].pid, 777);
        assert!(rows[1].addr.is_unspecified());
    }

    #[test]
    fn merged_ports_are_local_only_when_every_address_is_loopback() {
        let r = |port, pid, a: &str| RawListen {
            port,
            pid,
            addr: a.parse().unwrap(),
        };
        let m = merge(&[
            r(5173, 1, "::1"),
            r(5173, 1, "127.0.0.1"),
            r(3000, 2, "127.0.0.1"),
            r(3000, 2, "::"),
            r(8000, 3, "0.0.0.0"),
            r(0, 9, "0.0.0.0"),
        ]);
        assert_eq!(m, vec![(3000, 2, false), (5173, 1, true), (8000, 3, false)]);
    }

    #[test]
    fn a_process_maps_to_its_project_by_folder_then_command_line_then_program() {
        let tops = vec![
            r"C:\Code\Work\poc".to_string(),
            r"C:\Code\Work\poc\api".to_string(),
            r"C:\Code\Personal\helm".to_string(),
            r"C:\Code\Work\songhunt".to_string(),
        ];
        // the folder wins, the deepest project first
        assert_eq!(
            project_of(r"C:\Code\Work\poc\api\src", "node server.js", "", &tops).as_deref(),
            Some(r"C:\Code\Work\poc\api")
        );
        assert_eq!(
            project_of(r"c:/code/work/POC/", "", "", &tops).as_deref(),
            Some(r"C:\Code\Work\poc")
        );
        // a path on the command line (Vite started through node)
        assert_eq!(
            project_of(
                r"C:\Windows\System32",
                r#""C:\Program Files\nodejs\node.exe" C:\Code\Work\songhunt\node_modules\vite\bin\vite.js"#,
                "",
                &tops
            )
            .as_deref(),
            Some(r"C:\Code\Work\songhunt")
        );
        // a quoted project path at the end, forward slashes
        assert_eq!(
            project_of(
                "",
                r#"python -m http.server -d "C:/Code/Personal/helm""#,
                "",
                &tops
            )
            .as_deref(),
            Some(r"C:\Code\Personal\helm")
        );
        // a longer name that merely starts like a project is not that project
        assert_eq!(
            project_of("", r"node C:\Code\Work\poc2\x.js", "", &tops),
            None
        );
        assert_eq!(project_of(r"C:\Code\Work\pocket", "", "", &tops), None);
        // the program itself (a built server in the project)
        assert_eq!(
            project_of("", "orbit.exe", r"C:\Code\Work\poc\bin\orbit.exe", &tops).as_deref(),
            Some(r"C:\Code\Work\poc")
        );
        assert_eq!(project_of("", "", "", &tops), None);
        // a project path inside a longer name does not count either
        assert_eq!(
            project_of("", r"node D:\old\C:\Code\Work\pocx.js", "", &tops),
            None
        );
        assert!(names_path(
            r#"node "c:\code\work\poc\x.js""#,
            r"c:\code\work\poc"
        ));
        assert!(names_path(r"--root=c:\code\work\poc", r"c:\code\work\poc"));
        assert!(!names_path(
            r"node c:\code\work\poc-old\x.js",
            r"c:\code\work\poc"
        ));
        assert!(!names_path(
            r"node xc:\code\work\poc\x.js",
            r"c:\code\work\poc"
        ));
        assert!(!names_path("anything", ""));
        assert_eq!(project_of(r"C:\Code\Work\poc", "", "", &[]), None);
    }

    #[test]
    fn a_listener_belongs_to_the_terminal_whose_shell_started_it() {
        // helm 10 -> pwsh 20 (terminal 1) -> cmd 30 (npm) -> node 40
        let parent: HashMap<u32, u32> = [(20, 10), (30, 20), (40, 30), (50, 10), (60, 99)]
            .into_iter()
            .collect();
        let shells: HashMap<u32, u32> = [(20, 1)].into_iter().collect();
        let t = |p: u32| Some(u64::from(p));
        assert_eq!(terminal_of(40, &parent, &shells, t), Some(1));
        assert_eq!(terminal_of(20, &parent, &shells, t), Some(1));
        assert_eq!(terminal_of(50, &parent, &shells, t), None);
        assert_eq!(terminal_of(60, &parent, &shells, t), None);
        // a "parent" younger than its child had its id reused: not a parent
        let reused = |p: u32| Some(if p == 20 { 1000 } else { u64::from(p) });
        assert_eq!(terminal_of(30, &parent, &shells, reused), None);
        // a loop in the table ends the walk
        let looped: HashMap<u32, u32> = [(1, 2), (2, 1)].into_iter().collect();
        assert_eq!(terminal_of(1, &looped, &shells, |_| None), None);
    }

    #[test]
    fn dev_runtimes_are_known_by_name() {
        assert!(dev_runtime("node.exe"));
        assert!(dev_runtime("Python.exe"));
        assert!(dev_runtime("bun.exe"));
        assert!(!dev_runtime("svchost.exe"));
        assert!(!dev_runtime("chrome.exe"));
    }

    #[test]
    fn only_local_and_lan_addresses_open_in_the_browser() {
        assert!(url_ok("http://localhost:5173/"));
        assert!(url_ok("http://127.0.0.1:8000/docs?x=1"));
        assert!(url_ok("https://localhost:3000"));
        assert!(url_ok("http://192.168.1.24:5173/"));
        assert!(url_ok("http://10.0.0.5:3000/"));
        assert!(url_ok("http://[::1]:4321/"));
        assert!(!url_ok("http://example.com/"));
        assert!(!url_ok("http://localhost.evil.test/"));
        assert!(!url_ok("http://8.8.8.8/"));
        assert!(!url_ok("file:///C:/Windows/notepad.exe"));
        assert!(!url_ok("javascript:alert(1)"));
        assert!(!url_ok("http://user:pw@localhost:5173/"));
        assert!(!url_ok("ms-settings:"));
        assert!(!url_ok("not a url"));
        assert_eq!(
            host_port("http://localhost:5173/a?token=secret"),
            "localhost:5173"
        );
        assert_eq!(host_port("http://127.0.0.1/"), "127.0.0.1:80");
    }

    #[test]
    fn a_phone_needs_a_real_ipv4_address() {
        assert_eq!(
            usable_lan("192.168.1.24".parse().unwrap()),
            Some(Ipv4Addr::new(192, 168, 1, 24))
        );
        assert_eq!(usable_lan("127.0.0.1".parse().unwrap()), None);
        assert_eq!(usable_lan("169.254.3.4".parse().unwrap()), None);
        assert_eq!(usable_lan("0.0.0.0".parse().unwrap()), None);
        assert_eq!(usable_lan("::1".parse().unwrap()), None);
    }

    #[test]
    fn only_a_deep_read_reads_the_folder() {
        let (cmd, cwd) = cmd_and_cwd(std::process::id(), false);
        assert!(!cmd.is_empty());
        assert!(cwd.is_empty());
    }

    #[test]
    fn this_process_reads_its_own_command_line_and_folder() {
        let (cmd, cwd) = cmd_and_cwd(std::process::id(), true);
        assert!(!cmd.is_empty(), "command line");
        let here = std::env::current_dir().unwrap();
        assert_eq!(norm(&cwd), norm(&here.to_string_lossy()), "working folder");
    }

    #[test]
    fn a_real_listener_is_listed_with_its_process() {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let raw = listeners_raw();
        let me = std::process::id();
        let mine: Vec<_> = merge(&raw)
            .into_iter()
            .filter(|(p, pid, _)| *p == port && *pid == me)
            .collect();
        assert_eq!(mine, vec![(port, me, true)]);
    }

    #[test]
    fn the_lan_address_is_usable_when_there_is_one() {
        if let Some(ip) = lan_ip() {
            let a: Ipv4Addr = ip.parse().unwrap();
            assert!(!a.is_loopback() && !a.is_link_local());
        }
    }
}
