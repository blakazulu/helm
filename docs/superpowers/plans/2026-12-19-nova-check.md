# Nova check (round 81 B) Implementation Plan

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The Rust side is [nova_check.rs](../../../src-tauri/src/nova_check.rs), the card [part 76992](../../../page/script/76992-nova-s-check-round-81-b.js), the tests [nova-check.spec.ts](../../../e2e/tests/nova-check.spec.ts). The row texts below say "Helm" where the app now says Nova, and `use_helm` is `use_app`. What the card shows when the check itself fails was ruled after this plan ("Nova AI check" in [DECISIONS.md](../../DECISIONS.md)). The spec is the section below; there is no separate file.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One Nova card, "Nova check", that checks everything Nova needs (key, web search, microphone, speaker, wake word, today's use, connection) and puts a Fix button on each problem.

**Architecture:** A new Rust module `nova_check.rs` answers one command, `nova_check`: the parts only Rust can see (Windows' microphone privacy switches, the audio devices, the ladder's pick, whether Google answers). A new page part reads that answer plus what the page already knows (keys, Tavily key, the wake word state, the picked devices), turns it into rows through one pure function, and shows them as a Nova surface card kind `check`. The card opens from three places: a talk that cannot start, Nova's menu, and Nova herself (the `show` tool).

**Tech Stack:** Rust (Tauri 2, `windows` 0.62 registry calls, `ureq` 3), the page's vanilla JS, Playwright e2e.

**Spec:** this plan's "Spec" section below, and the picked mockup `mockups/round81/b-nova-card.html` (with `r81.css`, `r81.js`). There is no separate spec doc: the user skipped the design talk ("dive in") and picked round 81 B on 2026-12-19.

## Spec

- **What the user picked (2026-12-19):** round 81 B, a Nova card. It shows only what is wrong; the rows that are fine fold under "N things are fine". The header meta says "N to look at" or "all good". A Check again control runs the checks again.
- **How it opens:**
  - **A talk that cannot start** opens the card instead of the one-line caption. This covers a missing microphone (`ENOMIC`), the microphone not allowed (`EMIC`), a missing speaker (`ENOSPEAKER`) and any other start error. The failure scatter (`novaFail('start')`) stays. A missing key (`ENOKEY`) and a busy start (`EBUSY`) keep today's behavior.
  - **Nova's menu** gets a new item, "Check Nova".
  - **By voice:** "Hey Nova, is everything set up?" goes through the `show` tool with `{kind:'check'}`. She says the short version and the card holds the rest.
- **The seven rows, in this order:** Google AI key, Web search, Microphone, Speaker, Hey Nova, Today's Gemini use, Connection. Each row's state is `ok`, `warn`, `bad` or `busy`. The copy is fixed in Task 2.
- **Fix buttons** act only on the user's own click. Nova's `use_helm` refuses them (`NOVA_PRESS_NEVER`), because one of them opens Windows Settings, outside Helm.
- **Builder's calls (mine, not the user's):**
  - The mockup footer's "Also in Settings > Nova" is dropped, since round 81 A was not picked. The footer says "Checked HH:MM".
  - The key row does not claim a "tested N minutes ago" time: Helm does not store one.

## Global Constraints

- Both worlds:
  - In the app, everything above.
  - In the demo, the card and its rows from a demo answer (no Rust). The microphone, speaker and Hey Nova rows say "In the Helm app." with state `ok`.
- Sandbox mode (`e2e::active()`): `nova_check` answers a fixed fake with no network and no registry read: mic `allowed`, one input `Mic (Sandbox)`, one output `Speakers (Sandbox)`, pick `live` on `Gemini 4 Live`, `net_ms: 42`.
- Logging: `nova_check` logs only the mic state word, the pick kind, the device counts, whether Google answered, and the ms. Never device names, key labels, last4 or the URL. The page logs `nova check {op, n}` with counts and fixed words only.
- Copy: no em or en dashes, no emojis.
- Animations: reuse the card's existing open and fold motion. The rows' only new motion is the busy spinner (CSS rotate) and a 420 ms green settle on a row that just turned ok. Reduced motion stops both.
- Performance: the checks run only when the card opens or on Check again, never on a timer. While a download runs, the Hey Nova row repaints from the existing wake fetch event (`novaWakeFetchEvent`), at most once per frame.
- `KEYS` is untouched (no new shortcut). The menu item has no KEYS id, like the other items in Nova's menu.
- A Nova tool needs an eval case (`src-tauri/tests/fixtures/nova/eval-cases.json`).
- Every change gets an entry under `## [Unreleased]` in `CHANGELOG.md`.

## Review Focus

1. **No key at all:** the key row is `bad` with Add a key. Today's Gemini use says "Needs a key first." (`warn`, no Fix). The card must not throw on an empty key list or on `pick.kind === 'none'`. Test: `nkRows` with `keys: []` (Task 2).
2. **A picked device that was unplugged:** the row is `warn` and names the device Nova falls back to. It must not say "No microphone found" while other inputs exist. Test: `nkRows` with `prefs.mic` missing from `inputs` (Task 2).
3. **Check again while a check runs:** a second click does nothing until the first answers, so two answers never paint over each other. Test: a double click calls `nkRun` once (Task 3).
4. **The card opens from a failed start while no talk runs, or with Nova hidden in the hub:** it must open in the dock layer like any other card. Test: `novaStartFail('EMIC', false)` with no talk opens the `check` card (Task 3).
5. **Offline:** `nova_check` must answer within its 5 s timeout with `net_ms: null`, never hang the card. Test: `reach` against an address that refuses, under 6 s (Task 1).

---

### Task 1: Rust `nova_check`

**Files:**
- Create: `src-tauri/src/nova_check.rs`
- Modify: `src-tauri/src/lib.rs` (add `mod nova_check;` and register `commands::nova_check` and `commands::nova_mic_privacy` in the invoke handler)
- Modify: `src-tauri/src/commands.rs` (two commands, after `nova_devices` at about line 2719)
- Modify: `page/script/560-function-tauridesktop.js` (shims `novaCheck:()=>call('nova_check')` and `novaMicPrivacy:()=>call('nova_mic_privacy')`, next to `novaDevices`)
- Modify: `e2e/areas.json` (`"nova_check.rs": { "tags": ["@novacheck", "@nova"] }` in `rust`; `"@novacheck"` in `areas`)
- Test: the `#[cfg(test)] mod tests` in `nova_check.rs`

**Interfaces:**
- Produces:
  - `pub fn mic_access(machine: Option<&str>, user: Option<&str>, desktop: Option<&str>) -> &'static str` returns `"device_off"`, `"apps_off"`, `"desktop_off"` or `"allowed"`.
  - `#[derive(Serialize)] pub struct PickState { pub kind: &'static str, pub model: Option<String> }`, where `kind` is `"live"`, `"text"`, `"out"` or `"none"`.
  - `pub fn pick_state(p: &Pick) -> PickState`
  - `pub fn reach(url: &str, timeout: Duration) -> Option<u32>`
  - `#[derive(Serialize)] pub struct Check { pub mic: &'static str, pub inputs: Vec<String>, pub outputs: Vec<String>, pub pick: PickState, pub reset_at: i64, pub net_ms: Option<u32> }`
  - Page: `desktop.helm.novaCheck(): Promise<Check>` and `desktop.helm.novaMicPrivacy(): Promise<void>`.

- [ ] **Step 1: Write the failing tests** in `nova_check.rs`:

```rust
#[test] fn mic_all_unset_is_allowed() { assert_eq!(mic_access(None, None, None), "allowed"); }
#[test] fn mic_machine_deny_wins() { assert_eq!(mic_access(Some("Deny"), Some("Deny"), Some("Deny")), "device_off"); }
#[test] fn mic_user_deny() { assert_eq!(mic_access(Some("Allow"), Some("Deny"), None), "apps_off"); }
#[test] fn mic_desktop_deny() { assert_eq!(mic_access(Some("Allow"), Some("Allow"), Some("Deny")), "desktop_off"); }
#[test] fn mic_other_words_allow() { assert_eq!(mic_access(Some("Prompt"), Some(""), None), "allowed"); }
#[test] fn pick_live() { let p = pick_state(&Pick::Use { key_id: "k".into(), rung: 0 }); assert_eq!((p.kind, p.model.as_deref()), ("live", Some("Gemini 4 Live"))); }
#[test] fn pick_text() { let last = LADDER.len() - 1; assert_eq!(pick_state(&Pick::Use { key_id: "k".into(), rung: last }).kind, "text"); }
#[test] fn pick_out_and_none() { assert_eq!(pick_state(&Pick::OutForToday).kind, "out"); assert_eq!(pick_state(&Pick::NoKeys).kind, "none"); }
#[test] fn reach_refused_is_none_and_quick() {
    let t = std::time::Instant::now();
    assert_eq!(reach("https://127.0.0.1:9/", Duration::from_secs(5)), None);
    assert!(t.elapsed() < Duration::from_secs(6));
}
```

- [ ] **Step 2: Run them and check that they fail**

Run: `cargo test --manifest-path src-tauri/Cargo.toml --lib -- nova_check::`
Expected: does not compile, because `mic_access` and the rest are not defined yet.

- [ ] **Step 3: Implement the module**
  - **`mic_access`:** a value of exactly `"Deny"` counts as off; anything else counts as allowed. Check in the order machine, user, desktop.
  - **Registry reader** (`fn consent() -> (Option<String>, Option<String>, Option<String>)`): `RegGetValueW` with `RRF_RT_REG_SZ`, following `machine.rs:855`. It reads value `Value` of `Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone` under `HKEY_LOCAL_MACHINE` (machine) and `HKEY_CURRENT_USER` (user), and of `...\microphone\NonPackaged` under `HKEY_CURRENT_USER` (desktop). A missing value is `None`.
  - **`pick_state`:** the rung's `LADDER` entry gives the name and whether it is `Rung::Text` or `Rung::Live`.
  - **`reach`:** a GET of `url` through `nova::agent_for(timeout)`. Any HTTP answer, including 4xx, means it was reached and returns the elapsed ms. A transport error returns `None`. The URL is `https://generativelanguage.googleapis.com/`, sent with no key.
  - **`pub fn run(nova: &nova_session::Nova) -> Check`:**
    - `mic` comes from `consent()`.
    - The devices come from `nova_session::devices()`.
    - `pick` comes from `nova.pick(&nova::usable_keys(), now)`, through a new `pub fn pick_now(&self, keys, now) -> Pick` on the handle next to `rung_now`. Today's `pick` is `pub(super)`.
    - `reset_at` comes from the usage meter's report (`nova.meter()`'s `reset_at`, as `nova_usage` builds it).
    - `net_ms` comes from `reach`.
  - **`pub fn sandbox() -> Check`:** the fixed fake from Global Constraints.

- [ ] **Step 4: Add the commands** in `commands.rs`:
  - `pub async fn nova_check(state: tauri::State<'_, Arc<nova_session::Nova>>) -> Result<nova_check::Check, String>`: through `blocking`; `sandbox()` when `e2e::active()`. Logged with `timed_with("nova", "check", ...)` and the kv fields from Global Constraints.
  - `pub async fn nova_mic_privacy() -> Result<(), String>`: opens the fixed `ms-settings:privacy-microphone` through `os::shell_open`. Make that function `pub(crate)`. It takes no argument from the page. In sandbox mode it does nothing and returns `Ok(())`.
  - Register both in `lib.rs`. Add the two shims and the `areas.json` entries.

- [ ] **Step 5: Run the tests and clippy**

Run: `cargo test --manifest-path src-tauri/Cargo.toml --lib -- nova_check::` then `cargo clippy --manifest-path src-tauri/Cargo.toml`
Expected: 9 passed, and no new clippy warnings.

- [ ] **Step 6: Commit**

```bash
git add src-tauri/src/nova_check.rs src-tauri/src/lib.rs src-tauri/src/commands.rs src-tauri/src/nova_session/handle.rs src-tauri/src/os.rs page/script/560-function-tauridesktop.js e2e/areas.json
git commit -m "Nova check: what Rust sees (microphone privacy, devices, pick, connection)"
```

### Task 2: The rows (pure) and the run

**Files:**
- Create: `page/script/76992-nova-s-check-round-81-b.js` (after `76991-nova-s-task-round-68-f.js` in `page/order.txt`; in `e2e/areas.json` `html.parts` with `["@novacheck", "@novasurface", "@nova"]`)
- Test: `e2e/tests/nova-check.spec.ts` (`describe('nova check rows @novacheck')`, both projects)

**Interfaces:**
- Consumes: `desktop.helm.novaCheck()` (Task 1), `desktop.helm.novaKeys()` (`KeyInfo[]`: `{id,label,last4,missing,unreadable,search}`), `wsKeyState()` (`{has}`), `NWK` (`{on,installed,state,fetch:{running,done,total,failed}}`), `novaKeysOpen()`, `novaWebOpen()`, `novaWakeFetch()`, `timeHm(ms)`, and the picked devices from Nova's prefs (`desktop.helm.novaPrefsGet()`'s `mic` and `speaker`; empty means the Windows default).
- Produces:
  - `nkRows(i: {keys, tavily:boolean, check, wake, prefs:{mic,speaker}, demo:boolean}) -> Row[]`, where `Row = {id, s, n, t, pct?, fix?: {label, act}}` and `act` is one of `'keys' | 'web' | 'mic' | 'nova' | 'wake' | 'again'`.
  - `async nkRun() -> Row[]`: it fills `NK.rows` and `NK.at` (ms), and refuses to start while `NK.busy`.
  - `nkFix(act)`: maps `act` to `novaKeysOpen`, `novaWebOpen`, `desktop.helm.novaMicPrivacy`, Settings > Nova (`PF.last='nova'` and its opener, as Nova's menu does), `novaWakeFetch`, or `nkRun`.
  - `NK = {rows: [], at: 0, busy: false}`.

**Row copy (exact):**

| id | condition | s | t | fix |
|---|---|---|---|---|
| key | no keys | bad | No Google AI key yet. | Add a key / keys |
| key | first key `missing` or `unreadable` | bad | Helm cannot read the key ending in {last4} from Credential Manager. | Add a key / keys |
| key | `check.pick.kind==='none'` with keys | bad | Google refused every key. | Open Nova API / keys |
| key | else | ok | Works. Ending in {last4}. | |
| web | first key `search===true` | ok | Through Google Search on your key. | |
| web | `tavily` | ok | Through Tavily, since this key cannot search. | |
| web | `search===false` | warn | This key cannot search the web, and there is no Tavily key. | Add a search key / web |
| web | `search==null` (and no keys: same) | warn | Not checked yet. | Open Nova API / keys |
| mic | demo | ok | In the Helm app. | |
| mic | `mic==='device_off'` | bad | Microphone access is off for this PC in Windows. | Open Windows settings / mic |
| mic | `mic==='apps_off'` | bad | Windows blocks apps from using the microphone. | Open Windows settings / mic |
| mic | `mic==='desktop_off'` | bad | Windows blocks desktop apps from using the microphone. | Open Windows settings / mic |
| mic | no inputs | bad | No microphone found. | Open Settings / nova |
| mic | `prefs.mic` set and not in inputs | warn | {prefs.mic} is not connected. Nova uses {inputs[0]}. | Open Settings / nova |
| mic | else | ok | {prefs.mic or inputs[0]}. | |
| spk | demo | ok | In the Helm app. | |
| spk | no outputs | bad | No speaker found. | Open Settings / nova |
| spk | `prefs.speaker` set and not in outputs | warn | {prefs.speaker} is not connected. Nova uses {outputs[0]}. | Open Settings / nova |
| spk | else | ok | {prefs.speaker or outputs[0]}. | |
| wake | demo | ok | In the Helm app. | |
| wake | `!wake.on` | ok | Off. | |
| wake | `fetch.running` | busy (pct = round(done/total*100), 0 when total is 0) | Downloading the wake word model, {pct}%. | |
| wake | on, not installed, `fetch.failed` | warn | The wake word model did not download. | Try again / wake |
| wake | else | ok | Ready. Say "Hey Nova" to start a talk. | |
| use | no keys or `pick.kind==='none'` | warn | Needs a key first. | |
| use | `live` | ok | Voice talk on {pick.model}. | |
| use | `text` | warn | Voice talk is used up on this key for now. Nova answers in text mode meanwhile. | Add a second key / keys (only with one key) |
| use | `out` | bad | Every model is used up on this key until {timeHm(reset_at*1000)}. | Add a second key / keys (only with one key) |
| net | `net_ms==null` | bad | Helm cannot reach Google. Check the internet connection. | Check again / again |
| net | else | ok | Google answers in {net_ms} ms. | |

Row names (`n`): Google AI key, Web search, Microphone, Speaker, Hey Nova, Today's Gemini use, Connection. The demo's `check` is `{mic:'allowed', inputs:[], outputs:[], pick:{kind:'live', model:'Gemini 4 Live'}, reset_at:0, net_ms:38}`, with `demo:true`.

- [ ] **Step 1: Write the failing tests** in `nova-check.spec.ts`. Each one calls `page.evaluate(i => nkRows(i), input)` from a base input that is all fine. Base: one key `{last4:'a9F2', search:true}`, `check` as in sandbox, `wake {on:true, installed:true, fetch:{running:false}}`, `prefs {mic:'', speaker:''}`, `demo:false`.
  - `all fine`: 7 rows, every `s==='ok'`, ids in the order above.
  - `no key`: `keys: []` gives `key.s==='bad'`, `key.fix.act==='keys'`, `use.t==='Needs a key first.'` and `use.fix` undefined.
  - `desktop apps blocked`: `check.mic='desktop_off'` gives `mic.s==='bad'`, the exact text, and `fix.act==='mic'`.
  - `picked mic unplugged`: `prefs.mic='USB Mic'`, `inputs:['Mic (Sandbox)']` gives `s==='warn'` and `t==='USB Mic is not connected. Nova uses Mic (Sandbox).'`
  - `wake downloading`: `fetch {running:true, done:62, total:100}` gives `s==='busy'` and `pct===62`.
  - `text mode, one key`: `pick.kind='text'` gives `warn` and `fix.act==='keys'`. With two keys, `fix` is undefined.
  - `offline`: `net_ms:null` gives `bad` and `fix.act==='again'`.
  - `demo`: `demo:true` gives mic, spk and wake `t==='In the Helm app.'`

- [ ] **Step 2: Run them and check that they fail**

Run (in `e2e`): `npm run e2e:area -- novacheck`
Expected: FAIL with `nkRows is not defined`.

- [ ] **Step 3: Implement** `NK`, `nkRows`, `nkRun` and `nkFix` in the new part, following the table. `nkRun` reads its inputs in parallel. In the demo (`!IN_TAURI`) it uses the demo check and `desktop`-free stand-ins: the demo key list, `WS.demoKey`, and `NWK` as is. It logs `nova check {op:'run', n: problems}`.

- [ ] **Step 4: Run them and check that they pass**

Run: `npm run e2e:area -- novacheck`
Expected: all of the above pass in both projects, and `npm run check:tags` passes.

- [ ] **Step 5: Commit** the part, `page/order.txt`, `e2e/areas.json` and the spec.

### Task 3: The card and its three ways in

**Files:**
- Modify: `page/script/76992-nova-s-check-round-81-b.js` (the card kind and the voice entry)
- Create: `page/style/2xx-nova-s-check.css`, numbered just after the last Nova card style part. Add it to `page/order.txt` and `html.parts`.
- Modify: `page/script/650-the-failure-scatter-round-57-b.js` (the `catch` of the start, at about line 140, and `novaMenu` at line 371)
- Modify: `page/script/690-nova-sees-and-uses-helm.js` (`NOVA_PRESS_NEVER`: `{sel:'[data-nk-fix]', why:'Only you fix that: click the button on the Nova check card.'}`)
- Modify: `src-tauri/tests/fixtures/nova/eval-cases.json` (two cases)
- Test: `e2e/tests/nova-check.spec.ts` (`describe('nova check card @novacheck @novasurface')`)

**Interfaces:**
- Consumes: Task 2's `NK`, `nkRun` and `nkFix`, plus `nsReg`, `nsOpen` and `timeHm`.
- Produces:
  - `nsReg('check', {...})`.
  - `novaStartFail(code: string, wake: boolean)`: the start's failure handling, moved out of the `catch` so it can be tested.
  - The menu item `data-mid="nova.check"`.

- [ ] **Step 1: Write the failing tests:**
  - `opens from the menu`: open Nova's menu (`novaMenu` on `#nova-ai`), click `[data-mid="nova.check"]`, and expect `article.ns-card[data-kind="check"]` visible within 3 s, with meta `all good` (sandbox and demo are all fine).
  - `problems first, fine rows folded`: stub `nkRun` to return two problems and five ok rows, then open. Expect 2 `li` in `.nk-bad`, the fold button reading `5 things are fine`, and `.nk-good` hidden. After a click on the fold, `.nk-good` shows 5 rows.
  - `Check again runs once on a double click`: count the `nkRun` calls through a page-side wrapper and double-click `[data-nk-again]`. Expect 1 call.
  - `a failed start opens the card`: `page.evaluate(() => novaStartFail('EMIC', false))` with no talk. Expect the `check` card open, and no caption with "privacy settings".
  - `ENOKEY keeps opening the keys`: `novaStartFail('ENOKEY', false)` opens Settings at Nova API, and no `check` card appears.
  - `use_helm refuses a Fix`: with a stubbed problem row, Nova's press refuses `[data-nk-fix]` with the why text.

- [ ] **Step 2: Run them and check that they fail**

Run: `npm run e2e:area -- novacheck`
Expected: FAIL, because there is no `check` kind and no `novaStartFail`.

- [ ] **Step 3: Implement the card.**
  - **Kind:** `nsReg('check', {title:'Nova check', icon: pulse (the mockup's path), color:'var(--gold)', w:420, label:()=>'Check', meta:()=>problems ? problems + ' to look at' : 'all good', body:b=>nkBody(b), open:()=>nkRun().then(nkPaint), line, params:{type:'object',properties:{}}, act, nd:()=>'Nova check'})`.
  - **Body** (round 81 B):
    - `ul.nk-bad` holds the problem rows. With none, it shows one ok row: "Nova is ready" / "Everything she needs works."
    - `button.nk-fold` shows "N things are fine" (or "1 thing is fine") with a chevron that turns 90deg.
    - `ul.nk-good` holds the ok rows, `hidden` until the fold is clicked.
    - The footer has "Checked {timeHm(NK.at)}" and `button[data-nk-again]` "Check again". While a check runs, the button is disabled and reads "Checking...".
  - **Rows:** each row is the mockup's `li` (status tile, name, text, optional `.nk-bar` with the pct, optional `button[data-nk-fix]`). `bad` rows' fix uses the gold button style; the others use the plain one. All text is set as text (`textContent`).
  - **Styles:** port the `.ck` rules from `mockups/round81/r81.css` under `.ns-card[data-kind="check"]`, with the class prefix `nk-`.
  - **Voice entry:** `line: "check whether Nova has everything she needs (key, web search, microphone, speaker, wake word, today's use, connection), when the user asks if everything is set up or why Nova cannot hear or answer"`. `act` runs `nkRun()`, opens the card, and answers `{ok:true, said}`:
    - with no problems: "Everything is set up.";
    - with problems: "{n} thing(s) to look at: " followed by the first problem's name and text, cut to 160 characters.
  - **Failed start:** move the `catch`'s branches into `novaStartFail(code, wake)`. `ENOMIC`, `EMIC`, `ENOSPEAKER` and any other code except `EBUSY` and `ENOKEY` call `nsOpen('check')` instead of `novaCaption(...)`. Keep `novaFail('start')` exactly as today.
  - **Menu:** in `novaMenu`, after "What Nova did", add an item "Check Nova" (`data-mid="nova.check"`) that calls `nsOpen('check')`.
  - **Eval cases:**

```json
{ "name": "show-check-en", "turns": ["is everything set up?"], "tool": "show", "args": ["kind"] },
{ "name": "show-check-he", "turns": ["הכול מוגדר?"], "say": ["הַכֹּל מֻגְדָּר?"], "tool": "show", "args": ["kind"] }
```

- [ ] **Step 4: Run the tests**

Run: `npm run e2e:area -- novacheck novasurface` and `cargo test --manifest-path src-tauri/Cargo.toml --lib -- nova_eval::`
Expected: all pass. The eval's catalog test accepts the new kind.

- [ ] **Step 5: Docs.**
  - `docs/ARCHITECTURE.md`: a "Nova check (round 81 B)" section after Nova's memory card. It covers the command, the rows, the three ways in, sandbox and logging.
  - `docs/DECISIONS.md`: the round 81 pick and the builder's calls from the Spec.
  - `docs/ROADMAP.md` Batch 1 item 5: note that the wizard (round 71 A) and the check (round 81 B) are built.
  - `CHANGELOG.md` `[Unreleased]` > Added: "Nova check: a card that checks everything Nova needs (key, web search, microphone, speaker, wake word, today's use, connection) and offers a fix for each problem. It opens when a talk cannot start, from Nova's menu, or when you ask Nova whether everything is set up."

- [ ] **Step 6: Commit** the part, the style, `650`, `690`, the eval cases, `order.txt`, `areas.json`, the spec and the docs.
