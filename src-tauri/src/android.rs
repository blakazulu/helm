//! Android devices through `adb`: the connected devices, wireless pairing and
//! connecting, installing the newest APK of a project, its files, and pulling
//! files from the phone into the project.
//!
//! `adb` comes from PATH, then the Android SDK (`ANDROID_HOME`,
//! `ANDROID_SDK_ROOT`, `%LOCALAPPDATA%\Android\Sdk`). Every call runs it
//! directly (no shell, so nothing in an argument is ever read by one), with no
//! console window, inside Helm's kill-on-close job, with a timeout. Logcat is a
//! terminal window the page starts (`pty_spawn` with this `adb`).
//!
//! Pairing codes are passed to `adb pair` and forgotten: never stored, never
//! logged. The log gets fixed reasons ("connect failed", "pull failed"), never
//! a device address or a path; the page gets adb's own words.
//!
//! adb starts its server (the daemon that keeps devices connected) from the
//! first client call, inside Helm's kill-on-close job, so closing Helm ends it
//! and the next adb call (Helm's, Android Studio's) starts it again; Wi-Fi
//! devices then need Connect once more. Breaking it out of the job would need
//! the job to allow breakaway for every child, which Helm does not do. Sandbox mode uses the program in `HELM_E2E_ADB` (a fake adb) and
//! never the real one.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use serde::Serialize;

use crate::{e2e, exec};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub serial: String,
    /// "device", "offline", "unauthorized", ...
    pub state: String,
    pub model: String,
    pub product: String,
    /// "usb", "wifi" or "emulator"
    pub via: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdbState {
    /// The adb program, when found.
    pub path: Option<String>,
    pub version: Option<String>,
    pub devices: Vec<Device>,
    /// Why there is no list (no adb, or adb failed).
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteFile {
    pub path: String,
    pub size: u64,
    /// "YYYY-MM-DD HH:MM" as the phone reports it (its local time)
    pub date: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Apk {
    pub path: String,
    pub size: u64,
    /// Last write, ms since 1970.
    pub mtime: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    /// The project folder (a git top or the root).
    pub top: String,
    /// The folder with gradlew (the top, or its `android` folder).
    pub dir: String,
    pub name: String,
    pub app_id: Option<String>,
    pub apk: Option<Apk>,
}

// ---- pure parts (unit-tested) -------------------------------------------------

/// `adb devices -l`: one device per line after the header.
pub fn parse_devices(out: &str) -> Vec<Device> {
    let mut list = Vec::new();
    for line in out.lines() {
        let line = line.trim();
        if line.is_empty()
            || line.starts_with("List of devices")
            || line.starts_with('*')
            || line.starts_with("adb ")
        {
            continue;
        }
        let mut parts = line.split_whitespace();
        let (Some(serial), Some(state)) = (parts.next(), parts.next()) else {
            continue;
        };
        let mut kv: HashMap<&str, &str> = HashMap::new();
        for p in parts {
            if let Some((k, v)) = p.split_once(':') {
                kv.insert(k, v);
            }
        }
        let via = if serial.starts_with("emulator-") {
            "emulator"
        } else if serial.contains(':')
            || serial.contains("._adb-tls-connect.")
            || !kv.contains_key("usb") && serial.contains('.')
        {
            "wifi"
        } else {
            "usb"
        };
        list.push(Device {
            serial: serial.to_string(),
            state: state.to_string(),
            model: kv
                .get("model")
                .map_or_else(String::new, |m| m.replace('_', " ")),
            product: kv
                .get("product")
                .map_or_else(String::new, |p| p.to_string()),
            via: via.into(),
        });
    }
    list
}

/// The battery level from `adb shell dumpsys battery`.
pub fn parse_battery(out: &str) -> Option<u32> {
    out.lines()
        .map(str::trim)
        .find_map(|l| l.strip_prefix("level:"))
        .and_then(|v| v.trim().parse().ok())
}

/// `adb shell ls -lt <dir>...` (toybox): files with their size and date,
/// folders skipped. Several folders come with a "<dir>:" header each.
pub fn parse_ls(out: &str, first_dir: &str) -> Vec<RemoteFile> {
    let mut dir = first_dir.trim_end_matches('/').to_string();
    let mut list = Vec::new();
    for line in out.lines() {
        let l = line.trim_end_matches('\r');
        if l.trim().is_empty() || l.starts_with("total ") {
            continue;
        }
        if l.starts_with('/') && l.ends_with(':') {
            dir = l.trim_end_matches(':').trim_end_matches('/').to_string();
            continue;
        }
        // perms links owner group size date time name...
        let f: Vec<&str> = l.split_whitespace().collect();
        if f.len() < 8 || !f[0].starts_with('-') {
            continue;
        }
        let Ok(size) = f[4].parse::<u64>() else {
            continue;
        };
        if !(f[5].len() == 10 && f[5].as_bytes()[4] == b'-') {
            continue;
        }
        // the name is everything after the time, spaces included
        let Some(at) = find_nth_field(l, 7) else {
            continue;
        };
        let name = &l[at..];
        list.push(RemoteFile {
            path: format!("{dir}/{name}"),
            size,
            date: format!("{} {}", f[5], f[6]),
        });
    }
    list
}

/// Byte offset of whitespace-separated field `n` (0-based) in `line`.
fn find_nth_field(line: &str, n: usize) -> Option<usize> {
    let mut count = 0;
    let mut in_field = false;
    for (i, c) in line.char_indices() {
        if c.is_whitespace() {
            in_field = false;
        } else if !in_field {
            if count == n {
                return Some(i);
            }
            count += 1;
            in_field = true;
        }
    }
    None
}

/// "host:port" for pair and connect: an IPv4 address or a plain host name, and a port.
pub fn valid_host(s: &str) -> bool {
    let Some((h, p)) = s.rsplit_once(':') else {
        return false;
    };
    let port_ok = !p.is_empty()
        && p.len() <= 5
        && p.bytes().all(|b| b.is_ascii_digit())
        && p.parse::<u32>().is_ok_and(|v| (1..=65535).contains(&v));
    let host_ok = !h.is_empty()
        && h.len() <= 253
        && h.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')
        && !h.starts_with('-');
    port_ok && host_ok
}

/// A device serial as adb prints it (USB serials, host:port, mDNS names).
pub fn valid_serial(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 200
        && !s.starts_with('-')
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._:-".contains(&b))
}

/// The six-digit pairing code from the phone's Wireless debugging screen.
pub fn valid_code(s: &str) -> bool {
    s.len() == 6 && s.bytes().all(|b| b.is_ascii_digit())
}

/// A file path on the phone: absolute, one line, no NUL.
pub fn valid_remote(s: &str) -> bool {
    s.starts_with('/')
        && s.len() < 1024
        && !s.contains(['\0', '\n', '\r'])
        && s.split('/').all(|seg| seg != "." && seg != "..")
        && remote_name(s).is_some()
}

/// The file name a pull saves under: the path's last part, never empty and
/// never something Windows would read as a folder or a drive (`\`, `:`).
pub fn remote_name(s: &str) -> Option<&str> {
    let n = s.trim_end_matches('/').rsplit('/').next()?;
    (!n.is_empty() && n != "." && n != ".." && !n.contains(['\\', ':'])).then_some(n)
}

/// A free name in `dir` for `name`: itself, else "name (2).ext", "name (3).ext"...
fn free_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let (stem, ext) = match name.rsplit_once('.') {
        Some((a, b)) if !a.is_empty() => (a, format!(".{b}")),
        _ => (name, String::new()),
    };
    (2..1000)
        .map(|i| dir.join(format!("{stem} ({i}){ext}")))
        .find(|p| !p.exists())
        .unwrap_or(first)
}

/// A pull's destination: an absolute `...\device-pulls` folder whose parent (the
/// project) exists, with no `.` or `..` in the way.
pub fn dest_ok(dest: &Path) -> bool {
    use std::path::Component;
    dest.is_absolute()
        && dest
            .file_name()
            .is_some_and(|n| n.eq_ignore_ascii_case("device-pulls"))
        && !dest
            .components()
            .any(|c| matches!(c, Component::CurDir | Component::ParentDir))
        && dest.parent().is_some_and(Path::is_dir)
}

/// An application id (com.example.app).
pub fn valid_app_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() < 256
        && s.contains('.')
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_')
}

/// The application id from an app's build.gradle or build.gradle.kts
/// (`applicationId "x"`, `applicationId = "x"`, else `namespace`).
pub fn app_id_from_gradle(text: &str) -> Option<String> {
    for key in ["applicationId", "namespace"] {
        for line in text.lines() {
            let l = line.trim();
            if l.starts_with("//") {
                continue;
            }
            for (i, _) in l.match_indices(key) {
                if l[..i]
                    .chars()
                    .next_back()
                    .is_some_and(|c| c.is_alphanumeric() || c == '_')
                {
                    continue;
                }
                let rest = l[i + key.len()..]
                    .trim_start()
                    .trim_start_matches('=')
                    .trim_start();
                let Some(q) = rest.chars().next() else {
                    continue;
                };
                if q != '"' && q != '\'' {
                    continue;
                }
                let v: String = rest[1..].chars().take_while(|c| *c != q).collect();
                if valid_app_id(&v) {
                    return Some(v);
                }
            }
        }
    }
    None
}

/// What adb said when it worked; adb often exits 0 after a failure, so the
/// words count.
pub fn connect_ok(out: &str) -> bool {
    let o = out.to_ascii_lowercase();
    (o.contains("connected to") || o.contains("successfully paired"))
        && !o.contains("cannot")
        && !o.contains("failed")
        && !o.contains("unable")
}

// ---- adb ------------------------------------------------------------------------

/// The adb program: PATH first, then the Android SDK. Sandbox mode: only
/// `HELM_E2E_ADB`.
pub fn find_adb() -> Option<PathBuf> {
    if e2e::active() {
        return std::env::var_os("HELM_E2E_ADB")
            .map(PathBuf::from)
            .filter(|p| p.exists());
    }
    if let Some(path) = std::env::var_os("PATH") {
        for d in std::env::split_paths(&path) {
            let p = d.join("adb.exe");
            if p.is_file() {
                return Some(p);
            }
        }
    }
    let mut sdks: Vec<PathBuf> = ["ANDROID_HOME", "ANDROID_SDK_ROOT"]
        .iter()
        .filter_map(std::env::var_os)
        .map(PathBuf::from)
        .collect();
    if let Some(l) = std::env::var_os("LOCALAPPDATA") {
        sdks.push(PathBuf::from(l).join("Android").join("Sdk"));
    }
    sdks.into_iter()
        .map(|s| s.join("platform-tools").join("adb.exe"))
        .find(|p| p.is_file())
}

#[derive(Default)]
pub struct Adb {
    /// adb version per program path (asked once)
    versions: Mutex<HashMap<PathBuf, String>>,
}

const T_QUICK: u64 = 15_000;

fn run(adb: &Path, args: &[&str], timeout: u64) -> exec::ExecResult {
    let args: Vec<String> = args.iter().map(|s| s.to_string()).collect();
    exec::run_program(&adb.to_string_lossy(), &args, None, &[], timeout)
}

fn need() -> Result<PathBuf, String> {
    find_adb().ok_or_else(|| {
        "adb was not found. Install Android SDK Platform Tools, or add adb to PATH.".to_string()
    })
}

fn out_or_err(r: exec::ExecResult, what: &str) -> Result<String, String> {
    if let Some(f) = r.failure {
        return Err(f);
    }
    if r.signal.is_some() {
        return Err(format!("{what} took too long"));
    }
    if r.code != Some(0) {
        let msg = [r.stderr.trim(), r.stdout.trim()]
            .into_iter()
            .find(|s| !s.is_empty())
            .unwrap_or("no output")
            .lines()
            .last()
            .unwrap_or("")
            .to_string();
        return Err(format!("{what} failed: {msg}"));
    }
    Ok(r.stdout)
}

impl Adb {
    pub fn state(&self) -> AdbState {
        let Some(adb) = find_adb() else {
            return AdbState {
                path: None,
                version: None,
                devices: Vec::new(),
                note: Some(
                    "adb was not found. Install Android SDK Platform Tools, or add adb to PATH."
                        .into(),
                ),
            };
        };
        let version = {
            let mut v = self.versions.lock().unwrap_or_else(|e| e.into_inner());
            if !v.contains_key(&adb) {
                let r = run(&adb, &["version"], T_QUICK);
                let ver = r
                    .stdout
                    .lines()
                    .find_map(|l| {
                        l.trim()
                            .strip_prefix("Version ")
                            .map(|s| s.split('-').next().unwrap_or(s).to_string())
                    })
                    .or_else(|| {
                        r.stdout
                            .lines()
                            .next()
                            .map(|l| l.trim().rsplit(' ').next().unwrap_or("").to_string())
                    })
                    .unwrap_or_default();
                v.insert(adb.clone(), ver);
            }
            v.get(&adb).cloned().filter(|s| !s.is_empty())
        };
        let r = run(&adb, &["devices", "-l"], T_QUICK);
        let (devices, note) = match out_or_err(r, "adb devices") {
            Ok(out) => (parse_devices(&out), None),
            Err(e) => (Vec::new(), Some(e)),
        };
        AdbState {
            path: Some(adb.to_string_lossy().into_owned()),
            version,
            devices,
            note,
        }
    }

    pub fn battery(&self, serial: &str) -> Result<Option<u32>, String> {
        if !valid_serial(serial) {
            return Err("not a device serial".into());
        }
        let out = out_or_err(
            run(
                &need()?,
                &["-s", serial, "shell", "dumpsys", "battery"],
                T_QUICK,
            ),
            "adb shell dumpsys",
        )?;
        Ok(parse_battery(&out))
    }

    /// `adb pair host:port code`. The code is never stored or logged.
    pub fn pair(&self, host: &str, code: &str) -> Result<(), String> {
        if !valid_host(host) {
            return Err(
                "Type the IP address and pairing port the phone shows, like 192.168.1.71:42817"
                    .into(),
            );
        }
        if !valid_code(code) {
            return Err("The pairing code has 6 digits".into());
        }
        let r = run(&need()?, &["pair", host, code], 30_000);
        let all = format!("{}\n{}", r.stdout, r.stderr);
        if r.code == Some(0) && connect_ok(&all) {
            Ok(())
        } else if r.signal.is_some() {
            Err("adb pair got no answer. Is the phone on the same network, with the pairing screen open?".into())
        } else {
            Err(format!("adb pair failed: {}", last_line(&all)))
        }
    }

    pub fn connect(&self, host: &str) -> Result<(), String> {
        if !valid_host(host) {
            return Err("Type the IP address and port, like 192.168.1.71:39001".into());
        }
        let r = run(&need()?, &["connect", host], 20_000);
        let all = format!("{}\n{}", r.stdout, r.stderr);
        if r.signal.is_some() {
            return Err(format!(
                "adb connect {host}: no answer. Is the phone awake with Wireless debugging on?"
            ));
        }
        if connect_ok(&all) {
            Ok(())
        } else {
            Err(format!("adb connect {host}: {}", last_line(&all)))
        }
    }

    pub fn disconnect(&self, host: &str) -> Result<(), String> {
        if !valid_serial(host) {
            return Err("not a device".into());
        }
        out_or_err(
            run(&need()?, &["disconnect", host], T_QUICK),
            "adb disconnect",
        )
        .map(|_| ())
    }

    /// `adb -s serial install -r apk`, then starts the app when its id is known.
    pub fn install(&self, serial: &str, apk: &str, app_id: Option<&str>) -> Result<bool, String> {
        if !valid_serial(serial) {
            return Err("not a device serial".into());
        }
        if !apk.to_ascii_lowercase().ends_with(".apk") || !Path::new(apk).is_file() {
            return Err("No APK at that path".into());
        }
        let adb = need()?;
        let r = run(&adb, &["-s", serial, "install", "-r", apk], 300_000);
        let all = format!("{}\n{}", r.stdout, r.stderr);
        if r.signal.is_some() {
            return Err("adb install took more than 5 minutes".into());
        }
        if !all.lines().any(|l| l.trim() == "Success") {
            return Err(format!("adb install failed: {}", last_line(&all)));
        }
        let Some(id) = app_id.filter(|i| valid_app_id(i)) else {
            return Ok(false);
        };
        let r = run(
            &adb,
            &[
                "-s",
                serial,
                "shell",
                "monkey",
                "-p",
                id,
                "-c",
                "android.intent.category.LAUNCHER",
                "1",
            ],
            T_QUICK,
        );
        Ok(r.code == Some(0))
    }

    /// The newest files in the phone's usual folders (camera, downloads,
    /// screenshots, screen recordings), newest first.
    pub fn files(&self, serial: &str) -> Result<Vec<RemoteFile>, String> {
        if !valid_serial(serial) {
            return Err("not a device serial".into());
        }
        let dirs = [
            "/sdcard/DCIM/Camera",
            "/sdcard/Download",
            "/sdcard/Pictures/Screenshots",
            "/sdcard/Movies",
        ];
        let mut args = vec!["-s", serial, "shell", "ls", "-lt"];
        args.extend(dirs);
        // a missing folder only adds an error line; the others still list
        let r = run(&need()?, &args, T_QUICK);
        if r.failure.is_some() || r.signal.is_some() {
            return Err("adb shell ls did not answer".into());
        }
        let mut list = parse_ls(&r.stdout, dirs[0]);
        list.sort_by(|a, b| b.date.cmp(&a.date));
        list.truncate(40);
        Ok(list)
    }

    /// `adb -s serial pull remote <dest>\<name>` into a project's `device-pulls`
    /// folder (`dest_dir` must be one, inside a folder that exists), never over a
    /// file already there. Returns the local path.
    pub fn pull(&self, serial: &str, remote: &str, dest_dir: &str) -> Result<String, String> {
        if !valid_serial(serial) {
            return Err("not a device serial".into());
        }
        let bad = || "Type a path on the phone, like /sdcard/Download/report.pdf".to_string();
        if !valid_remote(remote) {
            return Err(bad());
        }
        let name = remote_name(remote).ok_or_else(bad)?;
        let dest = Path::new(dest_dir);
        if !dest_ok(dest) {
            return Err("Files from the phone go into a project's device-pulls folder".into());
        }
        std::fs::create_dir_all(dest)
            .map_err(|e| format!("could not create {}: {e}", dest.display()))?;
        let to = free_path(dest, name);
        let r = run(
            &need()?,
            &["-s", serial, "pull", remote, &to.to_string_lossy()],
            600_000,
        );
        out_or_err(r, "adb pull")?;
        Ok(to.to_string_lossy().into_owned())
    }
}

fn last_line(s: &str) -> String {
    s.lines()
        .map(str::trim)
        .rfind(|l| !l.is_empty())
        .unwrap_or("no output")
        .chars()
        .take(200)
        .collect()
}

// ---- projects -------------------------------------------------------------------

fn mtime_ms(p: &Path) -> u64 {
    std::fs::metadata(p)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as u64)
}

/// The newest .apk under `dir`'s build outputs (`*/build/outputs/apk/**`).
pub fn newest_apk(dir: &Path) -> Option<Apk> {
    let mut best: Option<Apk> = None;
    let Ok(mods) = std::fs::read_dir(dir) else {
        return None;
    };
    for m in mods.flatten() {
        let out = m.path().join("build").join("outputs").join("apk");
        if !out.is_dir() {
            continue;
        }
        let mut stack = vec![(out, 0)];
        while let Some((d, depth)) = stack.pop() {
            let Ok(es) = std::fs::read_dir(&d) else {
                continue;
            };
            for e in es.flatten() {
                let p = e.path();
                if p.is_dir() {
                    if depth < 4 {
                        stack.push((p, depth + 1));
                    }
                } else if p.extension().is_some_and(|x| x.eq_ignore_ascii_case("apk")) {
                    let t = mtime_ms(&p);
                    if best.as_ref().is_none_or(|b| t > b.mtime) {
                        best = Some(Apk {
                            size: e.metadata().map_or(0, |m| m.len()),
                            path: p.to_string_lossy().into_owned(),
                            mtime: t,
                        });
                    }
                }
            }
        }
    }
    best
}

/// The Android projects among `tops`: a folder with gradlew and an app module,
/// the top itself or its `android` folder (React Native, Expo, Flutter).
pub fn projects(tops: &[String]) -> Vec<Project> {
    let mut out = Vec::new();
    for top in tops {
        let t = Path::new(top);
        for dir in [t.to_path_buf(), t.join("android")] {
            let gradle = ["build.gradle", "build.gradle.kts"]
                .iter()
                .map(|f| dir.join("app").join(f))
                .find(|p| p.is_file());
            if !(dir.join("gradlew.bat").is_file() || dir.join("gradlew").is_file())
                || gradle.is_none()
            {
                continue;
            }
            let app_id = gradle
                .and_then(|g| std::fs::read_to_string(g).ok())
                .and_then(|s| app_id_from_gradle(&s));
            out.push(Project {
                top: top.clone(),
                dir: dir.to_string_lossy().into_owned(),
                name: t
                    .file_name()
                    .map_or_else(|| top.clone(), |n| n.to_string_lossy().into_owned()),
                app_id,
                apk: newest_apk(&dir),
            });
            break;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn devices_from_adb_devices_l() {
        let out = "* daemon not running; starting now at tcp:5037\r\n* daemon started successfully\r\nList of devices attached\r\n\
3A281FDJH00B3K         device usb:1-4 product:husky model:Pixel_8_Pro device:husky transport_id:1\r\n\
192.168.1.42:41239     device product:husky model:Pixel_8_Pro device:husky transport_id:2\r\n\
adb-R5CT12345-AbCdEf._adb-tls-connect._tcp device product:dm1q model:SM_S911B device:dm1q transport_id:3\r\n\
emulator-5554          offline transport_id:4\r\n\
0123456789ABCDEF       unauthorized usb:1-2 transport_id:5\r\n\r\n";
        let d = parse_devices(out);
        assert_eq!(d.len(), 5);
        assert_eq!(
            d[0],
            Device {
                serial: "3A281FDJH00B3K".into(),
                state: "device".into(),
                model: "Pixel 8 Pro".into(),
                product: "husky".into(),
                via: "usb".into()
            }
        );
        assert_eq!(d[1].via, "wifi");
        assert_eq!(d[1].serial, "192.168.1.42:41239");
        assert_eq!(d[2].via, "wifi");
        assert_eq!(d[2].model, "SM S911B");
        assert_eq!(d[3].via, "emulator");
        assert_eq!(d[3].state, "offline");
        assert_eq!(d[4].state, "unauthorized");
        assert_eq!(d[4].model, "");
        assert!(parse_devices("List of devices attached\n\n").is_empty());
    }

    #[test]
    fn battery_level() {
        assert_eq!(
            parse_battery(
                "Current Battery Service state:\n  AC powered: false\n  USB powered: true\n  level: 82\n  scale: 100\n"
            ),
            Some(82)
        );
        assert_eq!(parse_battery("nothing"), None);
    }

    #[test]
    fn phone_files_from_ls_lt() {
        let out = "/sdcard/DCIM/Camera:\ntotal 12\n-rw-rw---- 1 u0_a312 media_rw 3456789 2026-11-27 10:15 PXL_20261127_101532.jpg\n\
drwxrws--- 2 u0_a312 media_rw 3452 2026-11-20 09:00 .thumbnails\n\n/sdcard/Download:\n\
-rw-rw---- 1 u0_a312 media_rw 12288 2026-11-27 12:20 crash report 1127.txt\nls: /sdcard/Movies: No such file or directory\n";
        let f = parse_ls(out, "/sdcard/DCIM/Camera");
        assert_eq!(f.len(), 2);
        assert_eq!(
            f[0],
            RemoteFile {
                path: "/sdcard/DCIM/Camera/PXL_20261127_101532.jpg".into(),
                size: 3456789,
                date: "2026-11-27 10:15".into()
            }
        );
        // names with spaces stay whole
        assert_eq!(f[1].path, "/sdcard/Download/crash report 1127.txt");
        // one folder: no header line
        let f = parse_ls(
            "-rw-rw---- 1 u0_a1 media_rw 10 2026-01-02 03:04 a.png\n",
            "/sdcard/Pictures/Screenshots/",
        );
        assert_eq!(f[0].path, "/sdcard/Pictures/Screenshots/a.png");
    }

    #[test]
    fn input_checks() {
        assert!(valid_host("192.168.1.71:42817"));
        assert!(valid_host("pixel.local:5555"));
        assert!(!valid_host("192.168.1.71"));
        assert!(!valid_host("192.168.1.71:0"));
        assert!(!valid_host("192.168.1.71:99999"));
        assert!(!valid_host("-s:5555"));
        assert!(!valid_host("a b:5555"));
        assert!(valid_code("482913"));
        assert!(!valid_code("48291"));
        assert!(!valid_code("48291a"));
        assert!(valid_serial("3A281FDJH00B3K"));
        assert!(valid_serial("adb-R5CT12345-AbCdEf._adb-tls-connect._tcp"));
        assert!(valid_serial("192.168.1.42:41239"));
        assert!(!valid_serial("-d"));
        assert!(!valid_serial("a;b"));
        assert!(valid_remote("/sdcard/Download/report.pdf"));
        assert!(valid_remote("/sdcard/DCIM/Camera/"));
        assert!(!valid_remote("/sdcard/../data/x"));
        assert!(!valid_remote("/sdcard/./x"));
        assert!(!valid_remote("/sdcard/a\\b"));
        assert!(!valid_remote("/sdcard/C:x"));
        assert!(!valid_remote("/"));
        assert_eq!(remote_name("/sdcard/DCIM/Camera/"), Some("Camera"));
        let d = tempfile::tempdir().unwrap();
        assert!(dest_ok(&d.path().join("device-pulls")));
        assert!(!dest_ok(&d.path().join("elsewhere")));
        assert!(!dest_ok(&d.path().join("missing").join("device-pulls")));
        assert!(!dest_ok(&d.path().join("..").join("device-pulls")));
        assert!(!dest_ok(Path::new("device-pulls")));
        std::fs::write(d.path().join("a.txt"), "x").unwrap();
        assert_eq!(free_path(d.path(), "a.txt"), d.path().join("a (2).txt"));
        assert_eq!(free_path(d.path(), "b.txt"), d.path().join("b.txt"));
        assert!(!valid_remote("sdcard/x"));
        assert!(!valid_remote("/sdcard/a\nb"));
    }

    #[test]
    fn app_id_from_build_files() {
        assert_eq!(
            app_id_from_gradle(
                "android {\n  defaultConfig {\n    applicationId \"com.nebula.app\"\n  }\n}"
            ),
            Some("com.nebula.app".into())
        );
        // applicationId wins over namespace, wherever each one is
        assert_eq!(
            app_id_from_gradle(
                "android {\n  namespace = \"com.example.kts\"\n  defaultConfig {\n    applicationId = \"com.example.kts.app\"\n  }\n}"
            ),
            Some("com.example.kts.app".into())
        );
        assert_eq!(
            app_id_from_gradle("namespace 'com.only.ns'"),
            Some("com.only.ns".into())
        );
        assert_eq!(
            app_id_from_gradle("// applicationId \"com.commented.out\"\n"),
            None
        );
        assert_eq!(app_id_from_gradle("applicationId \"bad id\""), None);
    }

    #[test]
    fn adb_words_decide_success() {
        assert!(connect_ok("connected to 192.168.1.42:41239\n"));
        assert!(connect_ok("already connected to 192.168.1.42:41239"));
        assert!(connect_ok(
            "Successfully paired to 192.168.1.71:42817 [guid=adb-x]"
        ));
        assert!(!connect_ok(
            "failed to connect to '192.168.1.63:35567': Connection refused"
        ));
        assert!(!connect_ok(
            "cannot connect to 192.168.1.63:35567: No route to host (10065)"
        ));
        assert!(!connect_ok("Failed: Unable to start pairing client."));
    }

    #[test]
    fn android_projects_and_their_newest_apk() {
        let root = tempfile::tempdir().unwrap();
        let rn = root.path().join("nebula-app");
        let app = rn.join("android").join("app");
        std::fs::create_dir_all(app.join("build/outputs/apk/debug")).unwrap();
        std::fs::write(rn.join("android/gradlew.bat"), "@echo off\n").unwrap();
        std::fs::write(
            app.join("build.gradle"),
            "android { defaultConfig { applicationId \"com.nebula.app\" } }",
        )
        .unwrap();
        std::fs::write(app.join("build/outputs/apk/debug/app-debug.apk"), b"PK").unwrap();
        let plain = root.path().join("site");
        std::fs::create_dir_all(&plain).unwrap();
        let tops = vec![
            rn.to_string_lossy().into_owned(),
            plain.to_string_lossy().into_owned(),
        ];
        let p = projects(&tops);
        assert_eq!(p.len(), 1);
        assert_eq!(p[0].name, "nebula-app");
        assert_eq!(p[0].app_id.as_deref(), Some("com.nebula.app"));
        assert!(p[0].dir.ends_with("android"));
        let apk = p[0].apk.as_ref().unwrap();
        assert!(apk.path.ends_with("app-debug.apk"));
        assert_eq!(apk.size, 2);
    }
}
