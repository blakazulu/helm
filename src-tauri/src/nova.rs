//! Nova's Google AI keys: stored, listed, removed and tested.
//!
//! The secret of each key lives in Windows Credential Manager (service
//! `Helm Nova`, user = the key's id); Helm's settings file (`settings.rs`,
//! `nova_keys`) holds only the id and the label, in failover order. In sandbox
//! mode (`e2e::active()`) the secrets go to `<data dir>\nova-keys.json` instead
//! and a key test never touches the network: a secret starting `ok-` tests Ok,
//! `quota-` Quota, anything else Invalid.
//!
//! Logging: counts, states and reasons only; never a key (or its label).

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;

use crate::e2e;
use crate::settings::{self, NovaKey};

/// Credential Manager service name.
const SERVICE: &str = "Helm Nova";
/// Most characters kept of a label.
const LABEL_MAX: usize = 60;
/// Google's model list: any valid key may read it, and it costs no quota.
const TEST_URL: &str = "https://generativelanguage.googleapis.com/v1beta/models";
/// Serializes every change of the key list (load, change, save).
static LOCK: Mutex<()> = Mutex::new(());

/// Where the secrets are kept.
pub trait Secrets {
    fn get(&self, id: &str) -> Result<Option<String>, String>;
    fn set(&self, id: &str, key: &str) -> Result<(), String>;
    /// Removing a secret that is not there is fine.
    fn remove(&self, id: &str) -> Result<(), String>;
}

/// Windows Credential Manager.
pub struct CredStore;

/// A message about a Credential Manager failure that can never hold the key.
fn cred_err(e: keyring::Error) -> String {
    match e {
        keyring::Error::BadEncoding(_) => "EIO: the stored key is not text".into(),
        keyring::Error::TooLong(..) => "EINVAL: the key is too long for Credential Manager".into(),
        keyring::Error::Invalid(..) => "EINVAL: Credential Manager refused the key".into(),
        other => format!("EIO: Windows Credential Manager failed: {other}"),
    }
}

impl CredStore {
    fn entry(id: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(SERVICE, id).map_err(cred_err)
    }
}

impl Secrets for CredStore {
    fn get(&self, id: &str) -> Result<Option<String>, String> {
        match Self::entry(id)?.get_password() {
            Ok(k) => Ok(Some(k)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(cred_err(e)),
        }
    }
    fn set(&self, id: &str, key: &str) -> Result<(), String> {
        Self::entry(id)?.set_password(key).map_err(cred_err)
    }
    fn remove(&self, id: &str) -> Result<(), String> {
        match Self::entry(id)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(cred_err(e)),
        }
    }
}

/// A JSON file of `id -> key`: sandbox mode and the unit tests (never the user's real keys).
pub struct FileStore {
    pub path: PathBuf,
}

impl FileStore {
    fn read(&self) -> Result<BTreeMap<String, String>, String> {
        match std::fs::read_to_string(&self.path) {
            Ok(text) => serde_json::from_str(&text)
                .map_err(|e| format!("EIO: the key file is not valid: {e}")),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(BTreeMap::new()),
            Err(e) => Err(format!("EIO: could not read the key file: {e}")),
        }
    }
    fn write(&self, map: &BTreeMap<String, String>) -> Result<(), String> {
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir)
                .map_err(|e| format!("EIO: could not create the key folder: {e}"))?;
        }
        let text = serde_json::to_string(map).map_err(|e| e.to_string())?;
        let tmp = self.path.with_extension("json.tmp");
        std::fs::write(&tmp, text).map_err(|e| format!("EIO: could not write the key file: {e}"))?;
        std::fs::rename(&tmp, &self.path).map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            format!("EIO: could not write the key file: {e}")
        })
    }
}

impl Secrets for FileStore {
    fn get(&self, id: &str) -> Result<Option<String>, String> {
        Ok(self.read()?.get(id).cloned())
    }
    fn set(&self, id: &str, key: &str) -> Result<(), String> {
        let mut map = self.read()?;
        map.insert(id.to_string(), key.to_string());
        self.write(&map)
    }
    fn remove(&self, id: &str) -> Result<(), String> {
        let mut map = self.read()?;
        if map.remove(id).is_some() {
            self.write(&map)?;
        }
        Ok(())
    }
}

/// The store for this run: the sandbox's file, or Credential Manager.
fn store() -> Box<dyn Secrets> {
    match e2e::sandbox() {
        Some(sb) => Box::new(FileStore { path: sb.data_dir().join("nova-keys.json") }),
        None => Box::new(CredStore),
    }
}

/// A key as the page sees it. The secret never leaves Rust; `last4` is all it shows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct KeyInfo {
    pub id: String,
    pub label: String,
    pub last4: String,
    /// The list has the key but the secret store does not (removed from Credential Manager by hand).
    pub missing: bool,
}

/// Why a key test came out as it did.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum TestReason {
    Ok,
    Invalid,
    Quota,
    Network,
    Other,
}

impl TestReason {
    fn as_str(self) -> &'static str {
        match self {
            TestReason::Ok => "ok",
            TestReason::Invalid => "invalid",
            TestReason::Quota => "quota",
            TestReason::Network => "network",
            TestReason::Other => "other",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TestResult {
    pub reason: TestReason,
    /// The HTTP status, when Google answered.
    pub status: Option<u16>,
}

/// What the user pasted, as a key: trimmed, one pair of surrounding quotes
/// removed, never empty, never with a space inside. No prefix is checked
/// (Google's keys start `AQ.` or `AIza`, and may change again).
pub fn clean_key(raw: &str) -> Option<String> {
    let mut k = raw.trim();
    for q in ['"', '\''] {
        if k.len() >= 2 && k.starts_with(q) && k.ends_with(q) {
            k = k[1..k.len() - 1].trim();
            break;
        }
    }
    if k.is_empty() || k.chars().any(char::is_whitespace) {
        None
    } else {
        Some(k.to_string())
    }
}

/// Google's answer to the model list, as a reason.
pub fn classify(status: u16) -> TestReason {
    match status {
        200 => TestReason::Ok,
        400 | 401 | 403 => TestReason::Invalid,
        429 => TestReason::Quota,
        _ => TestReason::Other,
    }
}

/// The last four characters of a key (the whole key when it is shorter).
fn last4(key: &str) -> String {
    let n = key.chars().count();
    key.chars().skip(n.saturating_sub(4)).collect()
}

/// A random 16-digit hex id.
fn new_id() -> Result<String, String> {
    let mut b = [0u8; 8];
    getrandom::fill(&mut b).map_err(|e| format!("EIO: no random source: {e}"))?;
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}

/// The listed keys with their last four characters; a key whose secret cannot be read is `missing`.
pub fn list_infos(list: &[NovaKey], store: &dyn Secrets) -> Vec<KeyInfo> {
    list.iter()
        .map(|k| {
            let secret = store.get(&k.id).ok().flatten();
            KeyInfo {
                id: k.id.clone(),
                label: k.label.clone(),
                last4: secret.as_deref().map(last4).unwrap_or_default(),
                missing: secret.is_none(),
            }
        })
        .collect()
}

/// Stores `raw` and appends it to `list`. The secret is written first, so a store
/// that fails leaves the list as it was.
pub fn add(
    list: &mut Vec<NovaKey>,
    store: &dyn Secrets,
    label: &str,
    raw: &str,
) -> Result<KeyInfo, String> {
    let key = clean_key(raw).ok_or("EINVAL: that does not look like a key")?;
    let label: String = label.trim().chars().take(LABEL_MAX).collect();
    let label = if label.is_empty() { format!("Key {}", list.len() + 1) } else { label };
    let id = new_id()?;
    store.set(&id, &key)?;
    list.push(NovaKey { id: id.clone(), label: label.clone() });
    Ok(KeyInfo { id, last4: last4(&key), label, missing: false })
}

/// Removes the secret, then the list entry (a failing store keeps the entry, so
/// the key can be removed again). An unknown id is not an error.
pub fn remove(list: &mut Vec<NovaKey>, store: &dyn Secrets, id: &str) -> Result<(), String> {
    store.remove(id)?;
    list.retain(|k| k.id != id);
    Ok(())
}

/// Tests `key`: in sandbox mode by its prefix, else with `net`.
pub fn test_key_with(sandbox: bool, key: &str, net: impl FnOnce(&str) -> TestResult) -> TestResult {
    if sandbox {
        let reason = if key.starts_with("ok-") {
            TestReason::Ok
        } else if key.starts_with("quota-") {
            TestReason::Quota
        } else {
            TestReason::Invalid
        };
        return TestResult { reason, status: None };
    }
    net(key)
}

/// Asks Google's model list with the key in a header (never in the URL, so no
/// error text can echo it). Anything but an answer is `Network`.
fn call_google(key: &str) -> TestResult {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .http_status_as_error(false)
        .https_only(true)
        .tls_config(
            ureq::tls::TlsConfig::builder()
                .provider(ureq::tls::TlsProvider::NativeTls)
                .root_certs(ureq::tls::RootCerts::PlatformVerifier)
                .build(),
        )
        .timeout_global(Some(Duration::from_secs(10)))
        .user_agent("Helm")
        .build()
        .into();
    match agent.get(TEST_URL).header("x-goog-api-key", key).call() {
        Ok(resp) => {
            let status = resp.status().as_u16();
            TestResult { reason: classify(status), status: Some(status) }
        }
        Err(_) => TestResult { reason: TestReason::Network, status: None },
    }
}

// ---- the four commands' work (commands.rs wraps these) ---------------------------------

/// Nova's keys, in failover order.
pub fn keys() -> Vec<KeyInfo> {
    let _g = LOCK.lock().unwrap_or_else(|p| p.into_inner());
    list_infos(&settings::load().nova_keys, store().as_ref())
}

/// Adds a key: its secret to the store, its id and label to the settings file.
/// Returns the new count too, for the log.
pub fn key_add(label: &str, key: &str) -> Result<(KeyInfo, usize), String> {
    let _g = LOCK.lock().unwrap_or_else(|p| p.into_inner());
    let store = store();
    let mut s = settings::load();
    let info = add(&mut s.nova_keys, store.as_ref(), label, key)?;
    if let Err(e) = settings::save(&s) {
        let _ = store.remove(&info.id); // no secret without a list entry
        return Err(e);
    }
    Ok((info, s.nova_keys.len()))
}

/// Removes a key; returns how many are left.
pub fn key_remove(id: &str) -> Result<usize, String> {
    let _g = LOCK.lock().unwrap_or_else(|p| p.into_inner());
    let store = store();
    let mut s = settings::load();
    remove(&mut s.nova_keys, store.as_ref(), id)?;
    settings::save(&s)?;
    Ok(s.nova_keys.len())
}

/// Tests one stored key. The secret is read here and never returned.
pub fn key_test(id: &str) -> Result<TestResult, String> {
    let secret = {
        let _g = LOCK.lock().unwrap_or_else(|p| p.into_inner());
        if !settings::load().nova_keys.iter().any(|k| k.id == id) {
            return Err("ENOENT: no such key".into());
        }
        store().get(id)?
    }
    .ok_or("ENOENT: the key is missing from Credential Manager")?;
    Ok(test_key_with(e2e::active(), &secret, call_google))
}

/// What the log says about a test.
pub fn reason_str(r: &TestResult) -> &'static str {
    r.reason.as_str()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::collections::HashMap;

    /// A secret store that fails on `set`.
    struct Broken;
    impl Secrets for Broken {
        fn get(&self, _: &str) -> Result<Option<String>, String> {
            Ok(None)
        }
        fn set(&self, _: &str, _: &str) -> Result<(), String> {
            Err("the store is locked".into())
        }
        fn remove(&self, _: &str) -> Result<(), String> {
            Ok(())
        }
    }

    /// An in-memory secret store.
    #[derive(Default)]
    struct Mem(RefCell<HashMap<String, String>>);
    impl Secrets for Mem {
        fn get(&self, id: &str) -> Result<Option<String>, String> {
            Ok(self.0.borrow().get(id).cloned())
        }
        fn set(&self, id: &str, key: &str) -> Result<(), String> {
            self.0.borrow_mut().insert(id.into(), key.into());
            Ok(())
        }
        fn remove(&self, id: &str) -> Result<(), String> {
            self.0.borrow_mut().remove(id);
            Ok(())
        }
    }

    #[test]
    fn clean_key_trims_and_unquotes() {
        assert_eq!(clean_key("  \"AIzaABC\"\n").as_deref(), Some("AIzaABC"));
        assert_eq!(clean_key("'AQ.abc'").as_deref(), Some("AQ.abc"));
        assert_eq!(clean_key("AQ.no-prefix-check").as_deref(), Some("AQ.no-prefix-check"));
        assert_eq!(clean_key("   "), None);
        assert_eq!(clean_key("\"\""), None);
        assert_eq!(clean_key("AIza A"), None);
    }

    #[test]
    fn classify_maps_statuses() {
        assert_eq!(classify(200), TestReason::Ok);
        for s in [400, 401, 403] {
            assert_eq!(classify(s), TestReason::Invalid);
        }
        assert_eq!(classify(429), TestReason::Quota);
        assert_eq!(classify(500), TestReason::Other);
    }

    #[test]
    fn reasons_serialize_lowercase() {
        let r = TestResult { reason: TestReason::Quota, status: Some(429) };
        assert_eq!(
            serde_json::to_string(&r).unwrap(),
            r#"{"reason":"quota","status":429}"#
        );
    }

    #[test]
    fn file_store_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let s = FileStore { path: dir.path().join("sub").join("nova-keys.json") };
        assert_eq!(s.get("a").unwrap(), None);
        s.set("a", "secret-a").unwrap();
        s.set("b", "secret-b").unwrap();
        assert_eq!(s.get("a").unwrap().as_deref(), Some("secret-a"));
        s.remove("a").unwrap();
        assert_eq!(s.get("a").unwrap(), None);
        assert_eq!(s.get("b").unwrap().as_deref(), Some("secret-b"));
        s.remove("a").unwrap(); // removing a missing one is fine
    }

    /// Touches the real Credential Manager (a throwaway entry): run with `-- --ignored`.
    #[test]
    #[ignore]
    fn cred_store_round_trip() {
        let s = CredStore;
        let id = format!("test-{}", new_id().unwrap());
        assert_eq!(s.get(&id).unwrap(), None);
        s.set(&id, "AQ.secret-value").unwrap();
        assert_eq!(s.get(&id).unwrap().as_deref(), Some("AQ.secret-value"));
        s.remove(&id).unwrap();
        assert_eq!(s.get(&id).unwrap(), None);
        s.remove(&id).unwrap();
    }

    /// Uses the network (a made-up key must be refused): run with `-- --ignored`.
    #[test]
    #[ignore]
    fn google_refuses_a_made_up_key() {
        let r = call_google("AQ.not-a-real-key");
        assert_eq!(r.reason, TestReason::Invalid, "{r:?}");
    }

    #[test]
    fn add_list_remove() {
        let dir = tempfile::tempdir().unwrap();
        let store = FileStore { path: dir.path().join("nova-keys.json") };
        let mut list = Vec::new();
        let info = add(&mut list, &store, "Main", " abcd1234 ").unwrap();
        assert_eq!(info.label, "Main");
        assert_eq!(info.last4, "1234");
        assert!(!info.missing);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, info.id);
        assert_eq!(store.get(&info.id).unwrap().as_deref(), Some("abcd1234"));

        // order is the failover order; a short key shows whole
        let short = add(&mut list, &store, "Short", "ab").unwrap();
        assert_eq!(short.last4, "ab");
        let infos = list_infos(&list, &store);
        assert_eq!(infos.iter().map(|i| i.label.as_str()).collect::<Vec<_>>(), ["Main", "Short"]);

        // a secret that is gone lists as missing
        store.remove(&short.id).unwrap();
        let infos = list_infos(&list, &store);
        assert!(!infos[0].missing && infos[1].missing);

        remove(&mut list, &store, &info.id).unwrap();
        remove(&mut list, &store, &short.id).unwrap();
        assert!(list.is_empty());
        assert_eq!(store.get(&info.id).unwrap(), None);
    }

    #[test]
    fn add_refuses_a_bad_key_and_names_a_blank_label() {
        let store = Mem::default();
        let mut list = Vec::new();
        assert!(add(&mut list, &store, "x", "  ").is_err());
        assert!(add(&mut list, &store, "x", "a b").is_err());
        assert!(list.is_empty());
        let info = add(&mut list, &store, "   ", "abcd").unwrap();
        assert!(!info.label.is_empty());
    }

    #[test]
    fn add_is_atomic() {
        let mut list = Vec::new();
        let err = add(&mut list, &Broken, "Main", "abcd1234").unwrap_err();
        assert!(err.contains("the store is locked"), "{err}");
        assert!(!err.contains("abcd1234"));
        assert!(list.is_empty());
    }

    #[test]
    fn ids_are_unique_hex() {
        let a = new_id().unwrap();
        let b = new_id().unwrap();
        assert_ne!(a, b);
        assert_eq!(a.len(), 16);
        assert!(a.bytes().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn sandbox_test_never_calls_out() {
        let net = |_: &str| -> TestResult { panic!("the sandbox must not use the network") };
        let t = |k: &str| test_key_with(true, k, net);
        assert_eq!(t("ok-123").reason, TestReason::Ok);
        assert_eq!(t("quota-123").reason, TestReason::Quota);
        assert_eq!(t("whatever").reason, TestReason::Invalid);
        assert_eq!(t("ok-123").status, None);
    }

    #[test]
    fn outside_the_sandbox_the_network_answers() {
        let net = |k: &str| {
            assert_eq!(k, "ok-123");
            TestResult { reason: TestReason::Network, status: None }
        };
        assert_eq!(test_key_with(false, "ok-123", net).reason, TestReason::Network);
    }
}
