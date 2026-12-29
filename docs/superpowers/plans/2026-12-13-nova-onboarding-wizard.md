# Nova onboarding wizard (round 71 A) and the key's web search check

> **Note, 2026-12-29:** this is a dated record, kept as it was written. The wizard is [part 595](../../../page/script/595-nova-setup-wizard-round-71-a.js), tested in [nova-onboarding.spec.ts](../../../e2e/tests/nova-onboarding.spec.ts). D1 is out of date for new users: since 2026-12-24 the first run has a setup of its own that uses this wizard's steps ([part 597](../../../page/script/597-first-run-setup-round-88-a.js)). In D6 the orb is the resting star now, not a globe. The search check of D4 is `search_body` in [nova.rs](../../../src-tauri/src/nova.rs). It has no spec; the look was round 71 A.

**Goal:** the user's pick, round 71 A "Setup wizard" (`mockups/round71/a-setup-wizard.html`, `r71.css`, `r71.js`), built into Helm word for word, plus a new part of the Google key test: one extra small request that tells whether the key can search the web (the user, 2026-12-13).

**Brief:** the user's request of 2026-12-13 (ROADMAP Batch 1 item 5). Rules: `.claude/rules/architecture.md` (Nova acts, the tour and the one-time card, the keys' `novaAddTested`, `NOVA_PRESS_NEVER`), `docs/DECISIONS.md` (round 36 C, 44 A, 69 C/D/E, 70 A).

## Decisions

- **D1. When it opens.** In the app only, after the first-run tour that started by itself for a new user (`ONB_OLD` false) ends, done or skipped (`onbEnd` with `o.first`); a forced tour (tests, Settings > About) never opens it. Never under automation, never while Nova is switched off, once (`canvas-terminal-nova-setup`). Existing users are never pushed (the one-time card stays as it is). It opens again from Settings > Nova (a "Set up Nova" button in the head) and from a click on NOVA AI with no key (the mockup's "click NOVA AI at the top: it opens the key step again"), at the Google AI key step.
- **D2. One flow per key.** The Google key goes through `novaAddTested` (Save and test, and a new Paste that Rust reads from the clipboard, `nova_key_paste`, as the Tavily key's Paste); every key test (`novaTestKey`) now also runs the search check. The Tavily key goes through `novaWebSave` (generalized to take the wizard's field and message line) and `novaWebTest`. Key buttons act only on `e.isTrusted` and are in `NOVA_PRESS_NEVER`.
- **D3. Voice, personality, Hey Nova, the five events: direct saves**, as Nova's own `nova_settings` does (`novaSet`, `novaWakeSet`, `SET.novaTell*` + `applySettings(true)`): the mockup has no Apply. A Settings draft is untouched (its untouched fields follow, as for any outside change). Hear it and Play play what the wizard picked (`novaPlay(key, over)`).
- **D4. The search check (Rust).** `nova_key_search(id)`: one `generateContent` on the text rung's model with `tools: [{google_search: {}}]` and `maxOutputTokens` 1; 200 is `yes`, 429 or 403 is `no` (a free key is refused only when Google Search is in the request, 2026-12-11), anything else `unknown` (kept as it was). Stored per key id in Helm's settings file (`nova_key_search`, id to bool; no key text), dropped with the key. Sandbox: no network; `ok-free-` secrets `no`, other `ok-` `yes`, anything else `unknown`. Logs `search` word only.
- **D5. Where it shows.** The wizard (the mockup's two sentences; `unknown` says it could not check), each key's row in Settings > Nova API ("Web search: yes" / "Cannot search the web"), and the Web answers' Google lane: what the run saw comes first (`on`, `refused`), else the first key's stored check (`yes` as `on`; `no` a new state `no`, "Not now").
- **D6. The orb.** A small gold globe drawn from `NOVA_SHAPES.globe` on its own canvas, 30 frames a second only while the wizard shows (none hidden, none with reduced motion: one still frame); it brightens for 1.8 s when a key works (the mockup's greet). Board Nova is untouched.

## Tasks

1. Rust (TDD): `SearchCheck`, `search_check_with`, `search_status`, `search_body`, the stored map (`set_search`, `list_infos`), `google_lane`, `paste_google_key`; commands `nova_key_search`, `nova_key_paste`; tests first.
2. Page: part `595-nova-setup-wizard-round-71-a.js`, style `282-nova-setup-wizard-round-71-a.css` (ported from the mockup), `order.txt`, `areas.json`; shims; `novaTestKey` with the check; key rows; Google lane `no`; `novaWebSave(op, ui)`; `novaPlay(key, over)`; tour end, Settings head button, NOVA AI no-key click; `NOVA_PRESS_NEVER`.
3. E2e (TDD): `e2e/tests/nova-onboarding.spec.ts` (`@nova @onboarding`): steps, skip, later, the key paths (can search, cannot, refused), Tavily, the direct saves, Nova cannot press the key buttons, first-run rule; update the specs whose words changed.
4. Docs: CHANGELOG, DECISIONS, ARCHITECTURE, rules; verify the look with agent-browser against the mockup.

## Runs

Only `nova-onboarding`, `onboarding`, `nova-settings`, `nova-web-search` (and specs touched), both projects, `--workers=4`; `cargo test` for `nova::`, `settings::`, `commands::` touched modules; clippy; `check:tags`; `stitch.mjs`. No full suite, no stress, no real key.
