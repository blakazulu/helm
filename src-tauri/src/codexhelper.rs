//! Auto-model for Codex's own helper agents. Codex encrypts the task it gives a helper, so nobody but Codex can judge
//! it: `helm.exe --codex-helper`, a hook only in the windows auto-model runs (codexauto.rs passes it to that window's app
//! server, never into the user's files), tells Codex at the start which models it may choose from and when. Before a
//! helper starts it holds that choice to the user's models and limits. Codex asks the user once to trust it; until then,
//! and on any error, helpers run as Codex would run them. Nothing of the task is read or logged.

use std::io::{Read, Write};
use std::path::Path;

use serde_json::{Value, json};

use crate::codexauto::{EFFORTS, Model, hold};

pub const ARG: &str = "--codex-helper";
/// The user's models for this window, as JSON (the window's app server has it, so its hooks do too).
pub const ENV_MODELS: &str = "HELM_CODEX_MODELS";
const KINDS: [&str; 4] = ["luna", "terra", "sol", "astra"];

/// What Codex's `-c` takes, one value each. None when the path cannot go into it.
pub fn config(exe: &Path) -> Option<Vec<String>> {
    let exe = exe.to_string_lossy().replace('\\', "/");
    if exe.contains(['\'', '"', '$', '`', '\n']) {
        return None;
    }
    let run = format!("hooks=[{{type=\"command\",command='& \"{exe}\" {ARG}',timeout=5,statusMessage=\"Helm auto-model\"}}]");
    Some(vec![
        format!("hooks.SessionStart=[{{{run}}}]"),
        format!("hooks.SubagentStart=[{{{run}}}]"),
        // the tool's full name has a prefix, and the matcher is for the whole name
        format!("hooks.PreToolUse=[{{matcher=\".*spawn_agent\",{run}}}]"),
    ])
}

fn note(models: &[Model]) -> String {
    let about = |k: &str| match k {
        "luna" => "lookups, searches, renames and other small mechanical work",
        "terra" => "work with images and screens, and simple coding",
        "sol" => "normal coding, tests, bugs and reviews",
        "astra" => "hard bugs, design, security, and work where a mistake is costly",
        _ => "other work",
    };
    let list: Vec<String> = models.iter().map(|m| format!("{} (effort {}): {}", m.id, m.efforts.join(", "), about(&m.kind))).collect();
    format!(
        "The user turned on auto-model for helper agents. This is their explicit request to choose a model for each helper: \
         in every spawn_agent call set `model`, `reasoning_effort` and `fork_turns: \"none\"`. Choose the cheapest that will do the task well, \
         only from these, cheapest first: {}. If the user names another model or a higher effort, say that it is off in Helm \
         (Settings > Agents > Codex) and use the closest of these. A helper without your history knows only its message: give it the goal, the files, \
         what you already know, the limits and what to report. This does not ask for more helpers than you would use anyway.",
        list.join("; ")
    )
}

/// The input of a spawn with the choice held to `models`, or None when it already is (or Codex chose nothing).
fn held(input: &Value, parent: &str, models: &[Model]) -> Option<Value> {
    let (want, effort) = (input["model"].as_str(), input["reasoning_effort"].as_str());
    if want.is_none() && effort.is_none() {
        return None;
    }
    let id = want.unwrap_or(parent);
    let m = match models.iter().find(|m| m.id.eq_ignore_ascii_case(id)) {
        Some(m) => m,
        // the model of the window itself is the user's own
        None if want.is_none() => return None,
        None => {
            // one that is off: the same kind, else the next stronger one, else the strongest
            let rank = |k: &str| KINDS.iter().position(|x| *x == k);
            let kind = KINDS.iter().position(|k| id.to_ascii_lowercase().contains(k));
            models.iter().find(|m| kind.is_some() && rank(&m.kind) >= kind).or(models.last())?
        }
    };
    // a level that is not one of ours is above them all (ultra)
    let e = hold(m, effort.map_or("medium", |e| if EFFORTS.contains(&e) { e } else { "max" }));
    let mut out = input.clone();
    if want.is_some() {
        out["model"] = json!(m.id);
    }
    out["reasoning_effort"] = json!(e);
    (out != *input).then_some(out)
}

fn answer(input: &str, models: &[Model]) -> Option<String> {
    let v: Value = serde_json::from_str(input).ok()?;
    if models.is_empty() {
        return None;
    }
    let event = v["hook_event_name"].as_str()?;
    let out = match event {
        "SessionStart" | "SubagentStart" => json!({ "hookEventName": event, "additionalContext": note(models) }),
        "PreToolUse" if v["tool_name"].as_str()?.ends_with("spawn_agent") => {
            let to = held(&v["tool_input"], v["model"].as_str().unwrap_or_default(), models)?;
            json!({ "hookEventName": event, "permissionDecision": "allow", "updatedInput": to })
        }
        _ => return None,
    };
    Some(json!({ "hookSpecificOutput": out }).to_string())
}

/// `helm.exe --codex-helper`: Some(exit code) when this is the hook's run, else None.
pub fn main() -> Option<i32> {
    if std::env::args().nth(1).as_deref() != Some(ARG) {
        return None;
    }
    let models: Vec<Model> = std::env::var(ENV_MODELS).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    let mut input = String::new();
    let _ = std::io::stdin().take(4 << 20).read_to_string(&mut input);
    if let Some(a) = answer(&input, &models) {
        // never println!: it panics when Codex has closed the pipe
        let mut out = std::io::stdout();
        let _ = out.write_all(a.as_bytes()).and_then(|()| out.flush());
    }
    Some(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn models() -> Vec<Model> {
        let m = |id: &str, kind: &str, n: usize| Model { id: id.into(), kind: kind.into(), efforts: EFFORTS[..n].iter().map(|e| e.to_string()).collect(), window: 0 };
        vec![m("gpt-6-luna", "luna", 2), m("gpt-6.2-sol", "sol", 3), m("gpt-6.3-astra", "astra", 3)]
    }

    #[test]
    fn a_choice_is_held_to_the_users_models_and_limits() {
        let t = |model: Option<&str>, effort: Option<&str>| {
            let mut i = json!({ "message": "gAAAsecret", "task_name": "x", "fork_turns": "none" });
            if let Some(m) = model {
                i["model"] = json!(m);
            }
            if let Some(e) = effort {
                i["reasoning_effort"] = json!(e);
            }
            held(&i, "gpt-6.2-sol", &models()).map(|v| {
                assert_eq!((&v["message"], &v["task_name"], &v["fork_turns"]), (&i["message"], &i["task_name"], &i["fork_turns"]));
                format!("{} {}", v["model"].as_str().unwrap_or("-"), v["reasoning_effort"].as_str().unwrap_or("-"))
            })
        };
        // within the limits, or nothing chosen: untouched
        assert_eq!(t(Some("gpt-6-luna"), Some("low")), None);
        assert_eq!(t(Some("gpt-6.3-astra"), Some("high")), None);
        assert_eq!(t(None, None), None);
        // over the limit; no level; a level above them all
        assert_eq!(t(Some("gpt-6-luna"), Some("high")).as_deref(), Some("gpt-6-luna medium"));
        assert_eq!(t(Some("gpt-6.2-sol"), None).as_deref(), Some("gpt-6.2-sol medium"));
        assert_eq!(t(Some("gpt-6.3-astra"), Some("ultra")).as_deref(), Some("gpt-6.3-astra high"));
        // a model that is off: its kind, else the next stronger one, else the strongest
        assert_eq!(t(Some("gpt-6-sol"), Some("high")).as_deref(), Some("gpt-6.2-sol high"));
        assert_eq!(t(Some("gpt-6.1-terra"), Some("low")).as_deref(), Some("gpt-6.2-sol low"));
        assert_eq!(held(&json!({ "model": "gpt-6.3-astra" }), "", &models()[..1]).unwrap()["model"], "gpt-6-luna");
        assert_eq!(t(Some("other"), Some("low")).as_deref(), Some("gpt-6.3-astra low"));
        // only a level: held to the window's own model, and left alone when that is not one of them
        assert_eq!(t(None, Some("max")).as_deref(), Some("- high"));
        assert_eq!(held(&json!({ "reasoning_effort": "max" }), "gpt-5.6-sol", &models()), None);
    }

    #[test]
    fn it_answers_only_its_own_events() {
        let a = |v: Value| answer(&v.to_string(), &models());
        let start = a(json!({ "hook_event_name": "SessionStart" })).unwrap();
        assert!(start.contains("off in Helm (Settings > Agents > Codex) and use"));
        assert!(start.contains("gpt-6-luna (effort low, medium)") && start.contains("additionalContext"));
        assert!(a(json!({ "hook_event_name": "SubagentStart" })).is_some());
        let spawn = |tool: &str| json!({ "hook_event_name": "PreToolUse", "tool_name": tool, "model": "gpt-6.2-sol", "tool_input": { "model": "gpt-6-luna", "reasoning_effort": "max" } });
        assert!(a(spawn("collaborationspawn_agent")).unwrap().contains(r#""permissionDecision":"allow""#));
        assert_eq!(a(spawn("Bash")), None);
        assert_eq!(a(json!({ "hook_event_name": "Stop" })), None);
        assert_eq!(answer("nope", &models()), None);
        assert_eq!(answer(&spawn("spawn_agent").to_string(), &[]), None);
    }

    #[test]
    fn the_hooks_are_toml_and_a_strange_path_gives_none() {
        let c = config(Path::new(r"C:\Users\me\Helm\helm.exe")).unwrap();
        assert_eq!(c.len(), 3);
        assert!(c[2].contains(r#"matcher=".*spawn_agent",hooks=[{type="command",command='& "C:/Users/me/Helm/helm.exe" --codex-helper'"#));
        assert!(config(Path::new(r"C:\it's\helm.exe")).is_none());
    }
}
