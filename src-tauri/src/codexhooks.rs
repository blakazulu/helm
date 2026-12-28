//! Live status of Codex windows: Codex runs `nova.exe --codex-hook` for a few of its events, and that writes the
//! window's state file as Claude Code's hooks do (agents.rs: never a prompt or an answer). The hooks go into Codex's
//! own `hooks.json` only on the user's click, next to what is there and after a backup. Codex asks the user once
//! whether it may run them. A window Nova opened with Codex has `NOVA_AI=codex`: a Codex that Claude started, or the
//! other way round, says nothing about the window it runs in.
//! With them goes the team's guard (`nova.exe --team-guard`, team_guard.rs): before each shell command, in the windows of
//! a team, as Claude Code's windows have it from their own settings file.

use std::path::{Path, PathBuf};

use serde_json::{Value, json};

use crate::{agents, codex, settings, team_guard};

pub const ARG: &str = "--codex-hook";
const EVENTS: [&str; 7] = ["UserPromptSubmit", "PermissionRequest", "Stop", "Interrupt", "SessionStart", "SubagentStart", "SubagentStop"];
const GUARD_EVENT: &str = "PreToolUse";
/// What Codex calls every shell command, PowerShell's too.
const GUARD_MATCHER: &str = "Bash";
const CREATED: &str = "codex-hooks-created.json";

pub fn file() -> Option<PathBuf> {
    codex::home().map(|h| h.join("hooks.json"))
}

/// Codex runs a hook in PowerShell on Windows, where a quoted program needs `&` before it.
fn command(exe: &Path, arg: &str) -> String {
    format!("& \"{}\" {arg}", exe.to_string_lossy().replace('\\', "/"))
}

fn entry(exe: &Path) -> Value {
    json!({ "hooks": [{ "type": "command", "command": command(exe, ARG), "timeout": 3, "statusMessage": "Nova live status" }] })
}

/// Codex trusts a hook by its place in the file and by a hash of its matcher, command, timeout and status text: another
/// word here, or `onFailure`, asks every user again who has trusted it.
fn guard_hook(command: &str) -> Value {
    json!({ "type": "command", "command": command, "timeout": 10, "statusMessage": "Nova team guard" })
}

fn guard_entry(exe: &Path) -> Value {
    json!({ "hooks": [guard_hook(&command(exe, team_guard::ARG))], "matcher": GUARD_MATCHER })
}

/// The command of a guard hook that is Nova's own: exactly what `guard_hook` makes, for a Nova at any path.
fn own_guard(hook: &Value) -> Option<&str> {
    let command = hook["command"].as_str()?;
    let path = command.strip_prefix("& \"")?.strip_suffix(team_guard::ARG)?.strip_suffix("\" ")?;
    let nova = !path.contains(['"', '\\']) && path.rsplit('/').next()?.eq_ignore_ascii_case("nova.exe");
    (nova && *hook == guard_hook(command)).then_some(command)
}

fn is_guard_group(group: &Value) -> bool {
    group["matcher"] == GUARD_MATCHER
}

/// The commands of Nova's own guard hooks, in the file's order.
fn guards(v: &Value) -> Vec<&str> {
    let groups = v["hooks"][GUARD_EVENT].as_array().into_iter().flatten().filter(|g| is_guard_group(g));
    groups.filter_map(|g| g["hooks"].as_array()).flatten().filter_map(own_guard).collect()
}

/// Goes over Nova's own guard hooks and takes out those that `keep` says no to, and a group that this left empty.
fn retain_guards(groups: &mut Vec<Value>, mut keep: impl FnMut(&mut Value) -> bool) {
    groups.retain_mut(|g| {
        if !is_guard_group(g) {
            return true;
        }
        let Some(hooks) = g.get_mut("hooks").and_then(Value::as_array_mut) else { return true };
        let before = hooks.len();
        hooks.retain_mut(|h| own_guard(h).is_none() || keep(h));
        hooks.len() == before || !hooks.is_empty()
    });
}

/// `v` with one guard hook, for this Nova: the one that is there stays where it is, one of another Nova path is pointed
/// at this one, and a new one goes last, so no other hook changes its place. Whether the event's list is new.
fn merge_guard(v: &mut Value, exe: &Path) -> Result<bool, String> {
    let want = command(exe, team_guard::ARG);
    let own = guards(v);
    let (none, stays) = (own.is_empty(), own.iter().position(|c| *c == want).unwrap_or(0));
    let hooks = v["hooks"].as_object_mut().ok_or("\"hooks\" in hooks.json is not an object")?;
    let created = !hooks.contains_key(GUARD_EVENT);
    let groups = hooks.entry(GUARD_EVENT).or_insert_with(|| json!([]));
    let groups = groups.as_array_mut().ok_or_else(|| format!("\"hooks.{GUARD_EVENT}\" in hooks.json is not a list"))?;
    if none {
        groups.push(guard_entry(exe));
        return Ok(created);
    }
    let mut at = 0;
    retain_guards(groups, |h| {
        at += 1;
        if at - 1 == stays {
            h["command"] = json!(want);
        }
        at - 1 == stays
    });
    Ok(created)
}

/// Whether the live status of any Nova is in, for some event at least.
fn has_status(v: &Value) -> bool {
    EVENTS.iter().any(|e| !agents::ours_for(v, e).is_empty())
}

/// In for every event, for this Nova, and the guard too. Who has only a part of them sees Install again in Settings.
/// They go in on that click, or with `keep` after Nova's own uninstall took the live status out.
pub fn on(path: &Path, exe: &Path) -> Result<bool, String> {
    let (v, _) = agents::read_settings(path)?;
    let want = &entry(exe)["hooks"][0]["command"];
    let status = EVENTS.iter().all(|e| agents::ours_for(&v, e).iter().any(|c| Some(c.as_str()) == want.as_str()));
    Ok(status && guards(&v).contains(&command(exe, team_guard::ARG).as_str()))
}

/// Whether Codex runs Nova's hook for the end of a subagent: it is in the file, and the user trusted it at that place
/// (Codex's config.toml keeps that). Who had the live status before this hook came has only the one for the start.
pub fn tells_ends() -> bool {
    let (Some(path), Some(home)) = (file(), codex::home()) else { return false };
    let Ok((v, _)) = agents::read_settings(&path) else { return false };
    std::fs::read_to_string(home.join("config.toml")).is_ok_and(|config| trusted(&v, &path, &config, "SubagentStop", "subagent_stop"))
}

fn trusted(v: &Value, path: &Path, config: &str, event: &str, label: &str) -> bool {
    let Ok(config) = config.parse::<toml_edit::DocumentMut>() else { return false };
    let Some(states) = config.get("hooks").and_then(|h| h.get("state")).and_then(|s| s.as_table_like()) else { return false };
    let ours = |h: &Value| h["command"].as_str().is_some_and(|c| c.ends_with(ARG) && c.to_lowercase().contains("nova"));
    let groups = v["hooks"][event].as_array().into_iter().flatten().enumerate();
    let places = groups.flat_map(|(g, group)| {
        let hooks = group["hooks"].as_array().into_iter().flatten().enumerate();
        hooks.filter(|(_, h)| ours(h)).map(move |(i, _)| format!("{}:{label}:{g}:{i}", path.display()))
    });
    places.into_iter().any(|place| {
        states.iter().any(|(k, s)| {
            k.replace('/', "\\").eq_ignore_ascii_case(&place.replace('/', "\\"))
                && s.get("trusted_hash").is_some()
                && s.get("enabled").and_then(|e| e.as_bool()) != Some(false)
        })
    })
}

pub fn install(path: &Path, exe: &Path, backups: &Path) -> Result<(), String> {
    let (v, _) = agents::read_settings(path)?;
    if on(path, exe)? && guards(&v).len() == 1 {
        return Ok(());
    }
    let (mut merged, mut created) = agents::merge_for(v, &EVENTS, &entry(exe))?;
    if merge_guard(&mut merged, exe)? {
        created.push(GUARD_EVENT.into());
    }
    agents::backup_as(path, backups, "codex-hooks-")?;
    agents::note_created(&backups.join(CREATED), created)?;
    agents::write_settings(path, &merged)
}

pub fn remove(path: &Path, backups: &Path) -> Result<bool, String> {
    let (v, _) = agents::read_settings(path)?;
    if !has_status(&v) && guards(&v).is_empty() {
        return Ok(false);
    }
    let note = backups.join(CREATED);
    let created = agents::read_created(&note);
    agents::backup_as(path, backups, "codex-hooks-")?;
    let mut v = agents::unmerge_for(v, &EVENTS, &created);
    if let Some(hooks) = v.get_mut("hooks").and_then(Value::as_object_mut)
        && let Some(groups) = hooks.get_mut(GUARD_EVENT).and_then(Value::as_array_mut)
    {
        retain_guards(groups, |_| false);
        if groups.is_empty() && created.iter().any(|c| c == GUARD_EVENT) {
            hooks.shift_remove(GUARD_EVENT);
        }
    }
    agents::write_settings(path, &v)?;
    let _ = std::fs::remove_file(note);
    Ok(true)
}

/// Nova itself goes: its hooks go too, and `app` notes it, so the next Nova puts them back. Not where the guard stood
/// alone: that user had taken the live status out, so nothing comes back.
pub fn remove_with_nova(path: &Path, backups: &Path, app: &mut settings::AppSettings) {
    let had = agents::read_settings(path).is_ok_and(|(v, _)| has_status(&v));
    if remove(path, backups) == Ok(true) && had {
        app.codex_hooks_back = true;
    }
}

pub fn keep(path: &Path, exe: &Path, backups: &Path, app: &mut settings::AppSettings) -> Result<(), String> {
    if app.codex_hooks_back {
        install(path, exe, backups)?;
        app.codex_hooks_back = false;
    }
    // Live status put in by an older Nova lacks the events added since (SubagentStop): the start adds those alone,
    // so nobody has to click Install again. Nothing is added to a user who took the live status out.
    let Ok((v, _)) = agents::read_settings(path) else { return Ok(()) };
    let want = entry(exe)["hooks"][0]["command"].clone();
    let missing = |e: &str| !agents::ours_for(&v, e).iter().any(|c| json!(c) == want);
    if !has_status(&v) || !EVENTS.iter().any(|e| missing(e)) {
        return Ok(());
    }
    let (merged, created) = agents::merge_for(v, &EVENTS, &entry(exe))?;
    agents::backup_as(path, backups, "codex-hooks-")?;
    agents::note_created(&backups.join(CREATED), created)?;
    agents::write_settings(path, &merged)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn goes_in_beside_the_users_hooks_and_out_again() {
        let t = tempfile::tempdir().unwrap();
        let (path, bk, exe) = (t.path().join("hooks.json"), t.path().join("bk"), Path::new(r"C:\Nova\nova.exe"));
        let mine = json!({"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "echo mine"}]}]}});
        std::fs::write(&path, mine.to_string()).unwrap();
        assert!(!on(&path, exe).unwrap());
        install(&path, exe, &bk).unwrap();
        install(&path, exe, &bk).unwrap();
        assert!(on(&path, exe).unwrap());
        let (v, _) = agents::read_settings(&path).unwrap();
        assert_eq!(v["hooks"]["Stop"].as_array().unwrap().len(), 2);
        assert_eq!(v["hooks"]["PermissionRequest"][0]["hooks"][0]["command"], "& \"C:/Nova/nova.exe\" --codex-hook");
        assert_eq!(std::fs::read_dir(&bk).unwrap().count(), 2, "one backup and the note");
        // Nova goes and comes back, then the user takes them out
        let mut app = settings::AppSettings::default();
        remove_with_nova(&path, &bk, &mut app);
        assert!(app.codex_hooks_back && !on(&path, exe).unwrap());
        keep(&path, exe, &bk, &mut app).unwrap();
        assert!(!app.codex_hooks_back && on(&path, exe).unwrap());
        assert!(remove(&path, &bk).unwrap() && !remove(&path, &bk).unwrap());
        assert_eq!(agents::read_settings(&path).unwrap().0, mine);
        keep(&path, exe, &bk, &mut app).unwrap();
        assert!(!on(&path, exe).unwrap());
    }

    #[test]
    fn an_older_live_status_gets_the_new_events_at_the_start_alone() {
        let t = tempfile::tempdir().unwrap();
        let (path, bk, exe) = (t.path().join("hooks.json"), t.path().join("bk"), Path::new(r"C:\Nova\nova.exe"));
        let mut app = settings::AppSettings::default();
        // what the last version put in: every event but SubagentStop, and the guard
        install(&path, exe, &bk).unwrap();
        let mut v = saved(&path);
        v["hooks"].as_object_mut().unwrap().remove("SubagentStop");
        std::fs::write(&path, v.to_string()).unwrap();
        assert!(!on(&path, exe).unwrap());
        let guard_before = v["hooks"][GUARD_EVENT].clone();
        keep(&path, exe, &bk, &mut app).unwrap();
        assert!(on(&path, exe).unwrap());
        assert_eq!(saved(&path)["hooks"][GUARD_EVENT], guard_before);
        // the new event is the only one that is added, and it goes out with the others when Nova's own is removed
        assert!(remove(&path, &bk).unwrap());
        assert_eq!(saved(&path), json!({"hooks": {}}));
        // a user who took the live status out gets nothing back at the start
        keep(&path, exe, &bk, &mut app).unwrap();
        assert_eq!(saved(&path), json!({"hooks": {}}));
    }

    #[test]
    fn the_end_of_a_subagent_counts_only_once_trusted() {
        let path = Path::new(r"C:\Users\me\.codex\hooks.json");
        let mine = json!({"hooks": [{"type": "command", "command": "echo mine"}]});
        let v = json!({"hooks": {"SubagentStop": [mine, entry(Path::new(r"C:\Nova\nova.exe"))]}});
        let config = |event: &str, at: &str, more: &str| {
            format!("model = \"x\"\n[hooks.state.'C:\\Users\\me\\.codex\\hooks.json:{event}:{at}']\ntrusted_hash = \"sha256:1\"\n{more}")
        };
        let ok = |v: &Value, c: &str| trusted(v, path, c, "SubagentStop", "subagent_stop");
        assert!(ok(&v, &config("subagent_stop", "1:0", "")));
        // a CODEX_HOME written with forward slashes
        assert!(trusted(&v, Path::new("C:/Users/me/.codex/hooks.json"), &config("subagent_stop", "1:0", ""), "SubagentStop", "subagent_stop"));
        // the user's own hook, another event, switched off, not in the file, nothing trusted
        assert!(!ok(&v, &config("subagent_stop", "0:0", "")));
        assert!(!ok(&v, &config("subagent_start", "1:0", "")));
        assert!(!ok(&v, &config("subagent_stop", "1:0", "enabled = false\n")));
        assert!(!ok(&json!({"hooks": {"SubagentStop": [mine]}}), &config("subagent_stop", "0:0", "")));
        assert!(!ok(&json!({}), &config("subagent_stop", "0:0", "")));
        assert!(!ok(&v, "model = \"x\"") && !ok(&v, "not toml ["));
    }

    fn saved(path: &Path) -> Value {
        agents::read_settings(path).unwrap().0
    }

    /// The guard as it already stands, and is trusted, in a user's file (2026-12-28), beside a hook of the user's own.
    const THERE: &str = r#"{"hooks": {"PreToolUse": [
        {"hooks": [{"command": "echo mine", "type": "command", "timeout": 10}], "matcher": "Bash"},
        {"hooks": [{"type": "command", "command": "& \"C:/Nova/nova.exe\" --team-guard", "timeout": 10, "statusMessage": "Nova team guard"}], "matcher": "Bash"}
    ]}}"#;

    #[test]
    fn the_guard_goes_in_as_it_is_trusted_and_out_again() {
        let t = tempfile::tempdir().unwrap();
        let (path, bk, exe) = (t.path().join("hooks.json"), t.path().join("bk"), Path::new(r"C:\Nova\nova.exe"));
        install(&path, exe, &bk).unwrap();
        let there: Value = serde_json::from_str(THERE).unwrap();
        // the same bytes, not only the same values
        assert_eq!(saved(&path)["hooks"]["PreToolUse"].to_string(), json!([there["hooks"]["PreToolUse"][1]]).to_string());
        assert!(remove(&path, &bk).unwrap());
        assert_eq!(saved(&path), json!({"hooks": {}}));
    }

    #[test]
    fn a_guard_that_is_there_is_nova_s_own() {
        let t = tempfile::tempdir().unwrap();
        let (path, bk, exe) = (t.path().join("hooks.json"), t.path().join("bk"), Path::new(r"C:\Nova\nova.exe"));
        std::fs::write(&path, THERE).unwrap();
        let there = saved(&path);
        assert!(!on(&path, exe).unwrap(), "the live status is not in");
        install(&path, exe, &bk).unwrap();
        assert_eq!(saved(&path)["hooks"]["PreToolUse"], there["hooks"]["PreToolUse"]);
        // with all of it in, the file is not written again
        let text = std::fs::read_to_string(&path).unwrap() + "\n\n";
        std::fs::write(&path, &text).unwrap();
        install(&path, exe, &bk).unwrap();
        assert!(on(&path, exe).unwrap());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), text);
        assert!(remove(&path, &bk).unwrap() && !remove(&path, &bk).unwrap());
        assert_eq!(saved(&path), json!({"hooks": {"PreToolUse": [there["hooks"]["PreToolUse"][0]]}}));
        // alone, without the live status, it goes too
        std::fs::write(&path, THERE).unwrap();
        assert!(remove(&path, &bk).unwrap());
        assert_eq!(saved(&path)["hooks"]["PreToolUse"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn a_guard_that_stood_alone_brings_nothing_back() {
        let t = tempfile::tempdir().unwrap();
        let (path, bk, exe) = (t.path().join("hooks.json"), t.path().join("bk"), Path::new(r"C:\Nova\nova.exe"));
        std::fs::write(&path, THERE).unwrap();
        let mine = json!({"hooks": {"PreToolUse": [saved(&path)["hooks"]["PreToolUse"][0]]}});
        let mut app = settings::AppSettings::default();
        remove_with_nova(&path, &bk, &mut app);
        assert!(!app.codex_hooks_back);
        assert_eq!(saved(&path), mine);
        keep(&path, exe, &bk, &mut app).unwrap();
        assert_eq!(saved(&path), mine);
    }

    #[test]
    fn who_has_only_the_live_status_gets_the_guard_with_install() {
        let t = tempfile::tempdir().unwrap();
        let (path, bk, exe) = (t.path().join("hooks.json"), t.path().join("bk"), Path::new(r"C:\Nova\nova.exe"));
        let (before, created) = agents::merge_for(json!({}), &EVENTS, &entry(exe)).unwrap();
        std::fs::write(&path, before.to_string()).unwrap();
        agents::note_created(&bk.join(CREATED), created).unwrap();
        assert!(!on(&path, exe).unwrap(), "Settings shows Install");
        // a start of Nova adds nothing by itself
        keep(&path, exe, &bk, &mut settings::AppSettings::default()).unwrap();
        assert_eq!(saved(&path), before);
        install(&path, exe, &bk).unwrap();
        assert!(on(&path, exe).unwrap());
        for e in EVENTS {
            assert_eq!(saved(&path)["hooks"][e], before["hooks"][e]);
        }
        assert!(remove(&path, &bk).unwrap());
        assert_eq!(saved(&path), json!({"hooks": {}}));
    }

    #[test]
    fn one_guard_stays_and_runs_this_nova() {
        let t = tempfile::tempdir().unwrap();
        let (path, bk, exe) = (t.path().join("hooks.json"), t.path().join("bk"), Path::new(r"D:\New\nova.exe"));
        let (old, new) = (guard_entry(Path::new("C:/Nova/nova.exe")), guard_entry(exe));
        let mine = json!({"matcher": "Bash", "hooks": [{"type": "command", "command": "echo mine"}]});
        let mut shared = mine.clone();
        shared["hooks"].as_array_mut().unwrap().push(old["hooks"][0].clone());
        let mut moved = mine.clone();
        moved["hooks"].as_array_mut().unwrap().push(new["hooks"][0].clone());
        for (before, after) in [
            (json!([old, mine]), json!([new, mine])),
            (json!([mine, old, new]), json!([mine, new])),
            (json!([new, new]), json!([new])),
            (json!([shared]), json!([moved])),
        ] {
            std::fs::write(&path, json!({"hooks": {"PreToolUse": before}}).to_string()).unwrap();
            install(&path, exe, &bk).unwrap();
            assert_eq!(saved(&path)["hooks"]["PreToolUse"], after);
            assert!(on(&path, exe).unwrap());
            // the same with the live status in, when `on` is true already
            let mut full = saved(&path);
            full["hooks"]["PreToolUse"] = json!([old, mine, new]);
            std::fs::write(&path, full.to_string()).unwrap();
            assert!(on(&path, exe).unwrap());
            install(&path, exe, &bk).unwrap();
            full["hooks"]["PreToolUse"] = json!([mine, new]);
            assert_eq!(saved(&path), full);
        }
    }

    #[test]
    fn a_guard_of_another_shape_is_not_nova_s_to_change() {
        let t = tempfile::tempdir().unwrap();
        let (path, bk, exe) = (t.path().join("hooks.json"), t.path().join("bk"), Path::new(r"C:\Nova\nova.exe"));
        let own = guard_entry(exe);
        let with = |key: &str, value: Value| {
            let mut e = own.clone();
            e["hooks"][0][key] = value;
            e
        };
        let mut wide = own.clone();
        wide["matcher"] = json!("Bash|apply_patch");
        let others = [
            wide,
            with("timeout", json!(5)),
            with("onFailure", json!("block")),
            with("statusMessage", json!("My guard")),
            with("command", json!("\"C:/Nova/nova.exe\" --team-guard")),
            with("command", json!("& \"C:/Tools/guard.exe\" --team-guard")),
            with("command", json!("& \"C:\\Nova\\nova.exe\" --team-guard")),
            with("command", json!("& \"C:/Nova/guard.exe\" --team-guard")),
            with("command", json!("& \"C:/Tools/my-nova-guard.exe\" --team-guard")),
            with("command", json!("& \"C:/x.exe\" \"C:/Nova/nova.exe\" --team-guard")),
        ];
        let before = json!({"hooks": {"PreToolUse": others}});
        std::fs::write(&path, before.to_string()).unwrap();
        assert!(!remove(&path, &bk).unwrap());
        install(&path, exe, &bk).unwrap();
        let mut all = others.to_vec();
        all.push(own);
        assert_eq!(saved(&path)["hooks"]["PreToolUse"], json!(all));
        assert!(remove(&path, &bk).unwrap());
        assert_eq!(saved(&path), before);
    }

    #[test]
    fn a_list_nova_cannot_add_to_stays() {
        let t = tempfile::tempdir().unwrap();
        let path = t.path().join("hooks.json");
        let odd = r#"{"hooks":{"PreToolUse":{}}}"#;
        std::fs::write(&path, odd).unwrap();
        assert!(install(&path, Path::new("nova.exe"), t.path()).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), odd);
    }

    #[test]
    fn a_file_nova_cannot_read_stays() {
        let t = tempfile::tempdir().unwrap();
        let path = t.path().join("hooks.json");
        std::fs::write(&path, "{ nope").unwrap();
        assert!(install(&path, Path::new("nova.exe"), t.path()).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ nope");
    }
}
