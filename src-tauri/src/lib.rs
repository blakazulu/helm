mod admin;
mod agent_backup;
mod agents;
mod android;
mod automodel;
mod browser;
mod capture;
mod claude;
mod clip;
mod clone;
mod closing;
mod aicli;
mod codex;
mod codexauto;
mod codexhelper;
mod codexhooks;
mod codexmodels;
mod codexsessions;
mod commands;
mod e2e;
mod exec;
mod fileops;
mod frame;
mod fsops;
mod git;
mod grep;
mod job;
mod jobs;
mod locks;
mod logging;
mod machine;
mod media;
mod mods;
mod nova;
mod nova_audio;
mod nova_check;
#[cfg(test)]
mod nova_eval;
mod nova_ladder;
mod nova_link;
mod nova_memory;
mod nova_samples;
mod nova_live;
mod nova_plan;
mod nova_session;
mod nova_text;
mod nova_trace;
mod nova_usage;
mod nova_wake;
mod nova_web;
mod os;
mod patch_check;
mod perf;
mod preview;
mod pathtail;
mod pty;
mod remote;
mod replace;
mod search;
mod servers;
mod settings;
mod statusline;
mod team;
mod team_git;
mod team_guard;
mod team_mem;
mod team_status;
mod transfer;
mod update;
mod watch;
mod winstate;
mod work;

use std::time::Instant;

/// Whether the main window must be shown at startup: it is created hidden, and
/// only sandbox mode shows its own.
fn must_show(sandbox: bool, visible: bool) -> bool {
    !sandbox && !visible
}

/// Turns off WebView2's browser accelerator keys (F5, Ctrl+R, Ctrl+F, Ctrl+P,
/// Alt+Left and the like). The page still gets every key, so a terminal keeps
/// Ctrl+R for its reverse search.
/// The change runs on the main thread after setup and is logged there.
fn browser_keys_off(main: &tauri::WebviewWindow) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
    use windows::core::Interface;
    main.with_webview(|wv| {
        let r = (|| -> windows::core::Result<()> {
            unsafe {
                let settings = wv.controller().CoreWebView2()?.Settings()?;
                settings
                    .cast::<ICoreWebView2Settings3>()?
                    .SetAreBrowserAcceleratorKeysEnabled(false)
            }
        })();
        match r {
            Ok(()) => tracing::info!(area = "window", "browser keys turned off"),
            Err(e) => tracing::warn!(
                area = "window",
                reason = e.to_string().as_str(),
                "could not turn off the browser keys; the page still blocks reloads"
            ),
        }
    })
    .map_err(|e| e.to_string())
}

/// Frames never leave the HTML preview's origin or a dev server on this PC (the
/// preview window): a frame navigation anywhere else (a page setting
/// `location`, a meta refresh, a link) is cancelled before it starts, so the
/// frame keeps its page. Nova has no other frames.
fn frames_stay(main: &tauri::WebviewWindow) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2_4, ICoreWebView2Frame2};
    use webview2_com::{
        FrameCreatedEventHandler, FrameNavigationStartingEventHandler,
        NavigationStartingEventHandler,
    };
    use windows::core::{Interface, PWSTR};
    main.with_webview(|wv| {
        let r = (|| -> windows::core::Result<()> {
            unsafe {
                let core = wv.controller().CoreWebView2()?;
                let mut token = 0i64;
                core.add_FrameNavigationStarting(
                    &NavigationStartingEventHandler::create(Box::new(|_, args| {
                        let Some(args) = args else { return Ok(()) };
                        let mut uri = PWSTR::null();
                        args.Uri(&mut uri)?;
                        let uri = webview2_com::take_pwstr(uri);
                        if !preview::frame_may_load(&uri) {
                            args.SetCancel(true)?;
                            // never the address: it comes from the previewed file
                            tracing::warn!(area = "preview", "frame navigation blocked");
                        }
                        Ok(())
                    })),
                    &mut token,
                )?;
                // Nova's own frames, each by the role it has when created: only the preview window's
                // frame (named DEV_FRAME) may go to a dev server; HTML previews and thumbnails stay
                // on the preview origin, so a page there cannot reach localhost
                let core4: ICoreWebView2_4 = core.cast()?;
                core4.add_FrameCreated(
                    &FrameCreatedEventHandler::create(Box::new(|_, args| {
                        let Some(args) = args else { return Ok(()) };
                        let frame = args.Frame()?;
                        let mut name = PWSTR::null();
                        frame.Name(&mut name)?;
                        let dev = webview2_com::take_pwstr(name) == preview::DEV_FRAME;
                        let frame2: ICoreWebView2Frame2 = frame.cast()?;
                        let mut t = 0i64;
                        frame2.add_NavigationStarting(
                            &FrameNavigationStartingEventHandler::create(Box::new(
                                move |_, args| {
                                    let Some(args) = args else { return Ok(()) };
                                    let mut uri = PWSTR::null();
                                    args.Uri(&mut uri)?;
                                    let uri = webview2_com::take_pwstr(uri);
                                    if !preview::frame_allows(dev, &uri) {
                                        args.SetCancel(true)?;
                                        tracing::warn!(
                                            area = "preview",
                                            dev_frame = dev,
                                            "frame navigation blocked"
                                        );
                                    }
                                    Ok(())
                                },
                            )),
                            &mut t,
                        )
                    })),
                    &mut token,
                )
            }
        })();
        if let Err(e) = r {
            tracing::warn!(
                area = "window",
                reason = e.to_string().as_str(),
                "could not watch frame navigations; the app CSP (frame-src) still blocks them"
            );
        }
    })
    .map_err(|e| e.to_string())
}

/// What Nova does when one of WebView2's processes fails.
#[derive(Debug, PartialEq)]
enum Recovery {
    /// The page's process ended: load the page again (it says so in a toast).
    Reload,
    /// The page died again and again: stop reloading, so a page that crashes at
    /// start does not loop forever (the window can still be closed).
    GiveUp,
    /// The whole WebView2 browser is gone; nothing can be reloaded in it.
    Restart,
    /// Only logged: a busy page (it recovers by itself; a reload would end every
    /// shell), a preview frame, the GPU process (WebView2 starts a new one and
    /// terminals fall back from WebGL), utility processes.
    Log,
}

/// Reloads allowed within `RELOAD_WINDOW` before Nova gives up.
const MAX_RELOADS: usize = 3;
const RELOAD_WINDOW: std::time::Duration = std::time::Duration::from_secs(60);

/// Decides what a process failure of `kind` calls for, given the times of the
/// reloads so far (pruned to `RELOAD_WINDOW` here).
fn recovery(kind: i32, reloads: &mut Vec<Instant>, now: Instant) -> Recovery {
    // COREWEBVIEW2_PROCESS_FAILED_KIND: 0 browser exited, 1 render process
    // exited, 2 render process unresponsive, 3 frame render process exited,
    // 4 utility, 5 sandbox helper, 6 GPU, 7-9 plugins and unknown.
    match kind {
        0 => Recovery::Restart,
        1 => {
            reloads.retain(|t| now.duration_since(*t) < RELOAD_WINDOW);
            if reloads.len() >= MAX_RELOADS {
                return Recovery::GiveUp;
            }
            reloads.push(now);
            Recovery::Reload
        }
        _ => Recovery::Log,
    }
}

/// The page lives in a WebView2 renderer process. If that process ends (a crash,
/// out of memory, the GPU driver taking it down, someone ending it), WebView2
/// leaves the window empty and Nova, whose title bar and controls are part of
/// the page, could not be used or even closed from its own buttons. wry does not
/// watch for this, so Nova does: the page is loaded again (with `#recovered`, so
/// it tells the user). The old page's terminals are ended first: nothing shows
/// them any more, and an agent would go on working unseen (`Ptys::end_all`).
fn page_recovers(main: &tauri::WebviewWindow) -> Result<(), String> {
    use std::sync::Mutex;
    use tauri::Manager;
    use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_PROCESS_FAILED_KIND;
    use webview2_com::ProcessFailedEventHandler;
    use windows::core::{HSTRING, PWSTR};
    let app = main.app_handle().clone();
    main.with_webview(move |wv| {
        let reloads = Mutex::new(Vec::<Instant>::new());
        let r = (|| -> windows::core::Result<()> {
            unsafe {
                let core = wv.controller().CoreWebView2()?;
                let mut token = 0i64;
                core.add_ProcessFailed(
                    &ProcessFailedEventHandler::create(Box::new(move |sender, args| {
                        let (Some(wv), Some(args)) = (sender, args) else {
                            return Ok(());
                        };
                        let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                        args.ProcessFailedKind(&mut kind)?;
                        let mut list = reloads.lock().unwrap_or_else(|e| e.into_inner());
                        match recovery(kind.0, &mut list, Instant::now()) {
                            Recovery::Reload => {
                                tracing::error!(
                                    area = "window",
                                    kind = kind.0,
                                    "page process ended, reloading the page"
                                );
                                let ended = app.state::<pty::Ptys>().end_all();
                                tracing::info!(area = "pty", ended = ended, "terminals of the lost page ended");
                                let mut uri = PWSTR::null();
                                wv.Source(&mut uri)?;
                                let uri = webview2_com::take_pwstr(uri);
                                let base = uri.split('#').next().unwrap_or(&uri).to_string();
                                wv.Navigate(&HSTRING::from(format!("{base}#recovered")))?;
                            }
                            Recovery::GiveUp => tracing::error!(
                                area = "window",
                                kind = kind.0,
                                reloads = MAX_RELOADS,
                                "page process ended again; not reloading any more"
                            ),
                            Recovery::Restart => {
                                tracing::error!(area = "window", "WebView2 browser process ended");
                                if e2e::active() {
                                    app.exit(1);
                                } else {
                                    app.restart();
                                }
                            }
                            Recovery::Log => tracing::warn!(
                                area = "window",
                                kind = kind.0,
                                "a WebView2 process failed"
                            ),
                        }
                        Ok(())
                    })),
                    &mut token,
                )
            }
        })();
        if let Err(e) = r {
            tracing::warn!(
                area = "window",
                reason = e.to_string().as_str(),
                "could not watch the page process"
            );
        }
    })
    .map_err(|e| e.to_string())
}

/// Ctrl+C in a terminal must stop the program running there. Whether a process
/// ignores Ctrl+C is inherited from its parent: a Nova started by a program that
/// ignores it (a test runner, another tool's shell) would hand that on to every
/// shell and program it starts, and Ctrl+C (or the cockpit's Stop) would do
/// nothing. Nova clears it for itself, so its shells start with Ctrl+C working.
fn ctrl_c_reaches_children() {
    use windows::Win32::System::Console::SetConsoleCtrlHandler;
    // SAFETY: no handler routine; only the process's "ignore Ctrl+C" flag changes.
    // It runs before the log starts; a failure only leaves the inherited flag.
    let _ = unsafe { SetConsoleCtrlHandler(None, false) };
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Claude Code's hook (nova.exe --agent-hook): write the state file, exit.
    if let Some(code) = agents::hook_main() {
        std::process::exit(code);
    }
    // The tool an agent in a Nova window asks others with (nova.exe --team-tool): serve it, exit.
    if let Some(code) = team::main() {
        std::process::exit(code);
    }
    // The guard of a team's Claude Code and Codex windows (nova.exe --team-guard): deny the Git commands that are Nova's, exit.
    if let Some(code) = team_guard::main() {
        std::process::exit(code);
    }
    // Codex's hook for its own helper agents (nova.exe --codex-helper): name or hold their model, exit.
    if let Some(code) = codexhelper::main() {
        std::process::exit(code);
    }
    // Claude Code's status line in a Nova window (nova.exe --status-line): keep the row's numbers, exit.
    if let Some(code) = statusline::main() {
        std::process::exit(code);
    }
    // The uninstaller (nova.exe --remove-hooks): take Nova's hooks out, exit.
    if let Some(code) = agents::remove_hooks_main() {
        std::process::exit(code);
    }
    ctrl_c_reaches_children();
    // End-to-end tests only (NOVA_E2E=1 and its own flag): the clipboard
    // keeper runs instead of the app, and nothing else starts.
    if let Some(code) = clip::e2e_keeper() {
        std::process::exit(code);
    }
    let started = Instant::now();
    // SAFETY: first thing in the process; no other thread runs yet.
    let sandbox = unsafe { e2e::prepare() };
    // The log comes next, so everything after it (panics included) is recorded.
    let _log = logging::init(&e2e::logs_dir(), false);
    e2e::log_dev_seed();
    if let Some(sb) = sandbox {
        tracing::info!(
            area = "app",
            root = sb.root().to_string_lossy().as_ref(),
            webview = sb.webview_dir().to_string_lossy().as_ref(),
            "sandbox mode (end-to-end tests)"
        );
    }
    // Start as administrator: decided before any window opens. When an
    // elevated copy has started, this process ends here.
    if admin::startup() == admin::Launch::Relaunch {
        return;
    }
    perf::start_sampler();
    // Create the kill-on-close job before any child process starts.
    job::global();
    // Claude Code hooks: Nova puts them in once (normally the installer already did).
    std::thread::spawn(agents::auto_install_at_start);
    // Installers left by an earlier update check are not kept.
    std::thread::spawn(|| update::clean(&e2e::app_data_dir().join("updates")));
    // The backup of the Claude Code and Codex setup: a look every 5 minutes, on its own thread.
    let backup = std::sync::Arc::new(agent_backup::Backup::real());
    agent_backup::start(&backup);
    tauri::Builder::default()
        .manage(pty::Ptys::default())
        .manage(backup)
        .manage(closing::CloseGuard::default())
        .manage(update::UpdateState::default())
        .manage(preview::Previews::default())
        .manage(std::sync::Arc::new(media::Media::default()))
        .manage(std::sync::Arc::new(search::Names::default()))
        .manage(std::sync::Arc::new(grep::Greps::default()))
        .manage(std::sync::Arc::new(replace::Replaces::default()))
        .manage(std::sync::Arc::new(clone::Clones::default()))
        .manage(std::sync::Arc::new(machine::Machine::default()))
        .manage(std::sync::Arc::new(android::Adb::default()))
        .manage(std::sync::Arc::new(jobs::Tasks::default()))
        // Nova AI: the running voice session and the model ladder (one per run).
        .manage({
            let nova = nova_session::Nova::with_usage(e2e::app_data_dir().join(nova_usage::FILE));
            // whether a Tavily key is saved, for web search (the key commands keep it current)
            nova.set_web_key(nova::search_key().has);
            std::sync::Arc::new(nova)
        })
        // Settings > Nova AI's samples kept (memory and `<app data>\nova\samples`) and its warm-ups.
        .manage(std::sync::Arc::new(nova_samples::Samples::at(&e2e::app_data_dir())))
        // "Hey Nova": the wake word listener (nothing runs while its switch is off).
        .manage(std::sync::Arc::new(nova_wake::Wake::default()))
        .manage(std::sync::Arc::new(commands::AgentsWatcher(
            watch::Watcher::new(&[]),
        )))
        .plugin(tauri_plugin_notification::init())
        // The HTML preview's own origin (a sandboxed frame with its own CSP), and
        // no Tauri global API in frames.
        // A page answers at once; a file of its folder is read on a worker thread.
        .register_asynchronous_uri_scheme_protocol(preview::SCHEME, |ctx, req, responder| {
            use tauri::Manager;
            match ctx.app_handle().state::<preview::Previews>().route(&req) {
                preview::Route::Done(r) => responder.respond(r),
                preview::Route::File { path, mime } => {
                    tauri::async_runtime::spawn_blocking(move || {
                        responder.respond(preview::file_response(&path, mime))
                    });
                }
            }
        })
        // The dev preview's wrapper: a page with no script that frames one dev
        // server address, so Nova's own CSP never has to name localhost.
        .register_uri_scheme_protocol(preview::DEV_SCHEME, |_, req| preview::dev_respond(&req))
        // Video and audio previews: one file per random token, in ranges, read on
        // a worker thread (never the main thread, never a whole file).
        .register_asynchronous_uri_scheme_protocol(media::SCHEME, |ctx, req, responder| {
            use tauri::Manager;
            let m = ctx
                .app_handle()
                .state::<std::sync::Arc<media::Media>>()
                .inner()
                .clone();
            tauri::async_runtime::spawn_blocking(move || responder.respond(m.respond(&req)));
        })
        .plugin(
            tauri::plugin::Builder::<tauri::Wry>::new("nova-frames")
                .js_init_script_on_all_frames(preview::FRAME_GUARD)
                .build(),
        )
        // A close request the page does not answer in time closes Nova anyway.
        .on_window_event(|window, event| {
            winstate::on_window_event(window, event);
            closing::on_window_event(window, event);
            if matches!(event, tauri::WindowEvent::Moved(_)) {
                browser::moved();
            }
            // Nova AI's talk microphone pauses while Nova is not in focus (the user, 2026-12-08).
            // Sandbox mode never: its window never takes the focus by design.
            if let tauri::WindowEvent::Focused(focused) = event
                && window.label() == "main"
                && !e2e::active()
            {
                use tauri::Manager;
                if let Some(nova) = window.try_state::<std::sync::Arc<nova_session::Nova>>() {
                    // a website of the inner browser took the keyboard: the user is still in Nova
                    nova.set_focus(*focused || browser::in_front(window.app_handle()));
                }
            }
        })
        .setup(move |app| {
            use tauri::Manager;
            // The watcher never reports Nova's own writes (log, settings,
            // WebView2 profile), even inside a watched home folder.
            let own = e2e::own_dirs(&app.config().identifier);
            search::set_own_dirs(&own);
            app.manage(std::sync::Arc::new(watch::Watcher::new(&own)));
            // No Windows title bar: ask for the rounded corners Windows 11
            // gives normal windows (the page draws Nova's own top strip).
            if let Some(main) = app.get_webview_window("main") {
                let _ = logging::timed("window", "round corners", || frame::round_corners(&main));
                // End-to-end tests: the test build creates the window hidden
                // (e2e/tauri.e2e.json); it opens on the test screen, never the
                // primary one first. Normal launches skip this.
                let sandbox = e2e::active();
                // Where it was last time (maximized the first time), while it
                // is still hidden. Sandbox mode places its window first.
                if !sandbox {
                    winstate::restore(&main);
                }
                if sandbox {
                    let conf = app.config().app.windows.iter().find(|w| w.label == "main");
                    let size = conf.map_or((1280.0, 820.0), |w| (w.width, w.height));
                    e2e::place_window(&main, size);
                    winstate::restore(&main);
                } else if must_show(sandbox, main.is_visible().unwrap_or(true)) {
                    // The window is created hidden, and shown once in place.
                    if let Err(e) = main.show() {
                        tracing::error!(
                            area = "window",
                            reason = e.to_string().as_str(),
                            "show failed"
                        );
                    }
                    let _ = main.set_focus();
                }
                // No browser keys in an app: F5 or Ctrl+R would reload the page and
                // end every shell. The page blocks them too.
                if let Err(e) = frames_stay(&main) {
                    tracing::warn!(
                        area = "window",
                        reason = e.as_str(),
                        "could not reach the webview to guard frames"
                    );
                }
                if let Err(e) = page_recovers(&main) {
                    tracing::warn!(
                        area = "window",
                        reason = e.as_str(),
                        "could not reach the webview to watch the page process"
                    );
                }
                if let Err(e) = browser_keys_off(&main) {
                    tracing::warn!(
                        area = "window",
                        reason = e.as_str(),
                        "could not reach the webview to turn off the browser keys"
                    );
                }
            }
            tracing::info!(
                area = "startup",
                ms = started.elapsed().as_millis(),
                "app ready"
            );
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::nova_readdir,
            commands::nova_stat,
            commands::nova_path_kind,
            commands::nova_path_tail,
            commands::nova_exists,
            commands::nova_path_state,
            commands::nova_read_file,
            commands::nova_read_text,
            commands::nova_read_bytes,
            commands::preview_put,
            commands::preview_drop,
            commands::media_open,
            commands::media_close,
            commands::os_scrollbars_always,
            commands::nova_write_file,
            commands::nova_exec,
            commands::nova_open_path,
            commands::nova_os,
            commands::nova_e2e,
            commands::git_status,
            commands::find_repos,
            commands::git_last_commit,
            commands::claude_recent,
            commands::claude_last_turn,
            commands::team_status,
            commands::team_summary,
            commands::watch_set,
            commands::log_write,
            commands::log_set_detailed,
            commands::log_open_folder,
            commands::close_ack,
            commands::admin_state,
            commands::set_start_admin,
            commands::update_check,
            commands::update_download,
            commands::update_cancel,
            commands::update_install,
            commands::update_unschedule,
            commands::update_settings,
            commands::changelog,
            commands::restart_app,
            commands::window_frame,
            commands::clip_read,
            commands::clip_write,
            commands::clip_image_save,
            commands::remote_status,
            commands::memory_profile,
            commands::memory_profile_set,
            commands::memory_profile_section,
            commands::memory_recall,
            commands::memory_remember,
            commands::memory_edit,
            commands::memory_forget,
            commands::memory_list,
            commands::memory_dir_get,
            commands::memory_dir_set,
            commands::memory_open_dir,
            commands::nova_keys,
            commands::nova_key_add,
            commands::nova_key_remove,
            commands::nova_key_up,
            commands::nova_key_test,
            commands::nova_key_search,
            commands::nova_key_paste,
            commands::nova_search_key,
            commands::nova_search_key_save,
            commands::nova_search_key_paste,
            commands::nova_search_key_remove,
            commands::nova_search_key_test,
            commands::nova_web_search,
            commands::nova_voices,
            commands::nova_prefs_get,
            commands::nova_prefs_set,
            commands::nova_start,
            commands::nova_stop,
            commands::nova_hush,
            commands::nova_text_turn,
            commands::nova_cue,
            commands::nova_plan,
            commands::nova_tool_result,
            commands::nova_restyle,
            commands::nova_devices,
            commands::nova_check,
            commands::nova_mic_privacy,
            commands::nova_sample,
            commands::nova_say,
            commands::nova_sample_stop,
            commands::nova_sample_warm,
            commands::nova_usage,
            commands::nova_wake_watch,
            commands::nova_wake_get,
            commands::nova_wake_set,
            commands::nova_wake_fetch,
            commands::nova_wake_hold,
            commands::nova_wake_folder,
            commands::nova_wake_feed,
            commands::open_web,
            commands::open_link,
            commands::clip_text,
            commands::transfer_plan,
            commands::transfer_run,
            commands::fs_recycle,
            commands::fs_delete,
            commands::fs_rename,
            commands::fs_new_folder,
            commands::fs_new_file,
            commands::fs_lockers,
            commands::git_run,
            commands::clone_parse,
            commands::clone_start,
            commands::clone_cancel,
            commands::clone_check,
            commands::clone_repos,
            commands::clone_lookup,
            commands::clone_pick_folder,
            commands::agents_info,
            commands::agents_states,
            commands::agents_status,
            commands::codex_limits,
            commands::codex_session,
            commands::ai_agents,
            commands::agents_work,
            commands::agents_click,
            commands::auto_models,
            commands::set_auto_models,
            commands::agents_forget,
            commands::agents_watch,
            commands::hooks_plan,
            commands::hooks_install,
            commands::hooks_auto,
            commands::setup_seen,
            commands::codex_hooks_look,
            commands::codex_hooks_set,
            commands::codex_models,
            commands::codex_auto_set,
            commands::codex_auto_port,
            commands::codex_auto_window,
            commands::codex_auto_gone,
            commands::set_codex_model,
            commands::agent_backup_look,
            commands::agent_backup_set,
            commands::agent_backup_save,
            commands::agent_backup_repos,
            commands::agent_backup_connect,
            commands::agent_backup_use_this_pc,
            commands::agent_backup_delete_copy,
            commands::agent_backup_restore_plan,
            commands::agent_backup_restore,
            commands::agent_backup_place,
            commands::agent_backup_tick_e2e,
            browser::browser_start,
            browser::browser_open,
            browser::browser_go,
            browser::browser_close,
            browser::browser_place,
            browser::browser_blur,
            browser::browser_shot,
            browser::browser_point,
            browser::browser_node,
            browser::browser_act,
            browser::browser_keys,
            browser::browser_clear,
            commands::team_config,
            commands::team_take,
            commands::team_reply,
            commands::team_can,
            commands::team_own,
            commands::team_mem,
            commands::team_snapshot,
            commands::team_add,
            commands::team_ready,
            commands::team_changed,
            commands::team_mockups,
            commands::team_mockups_copy,
            commands::team_remove,
            commands::team_left,
            commands::team_at,
            commands::team_hold,
            commands::team_release,
            commands::team_merge,
            commands::team_absorb,
            commands::team_settle,
            commands::team_undo,
            commands::team_next,
            commands::team_result,
            commands::mods_look,
            commands::mods_install,
            commands::mods_remove,
            commands::hooks_uninstall,
            commands::agent_notify,
            commands::index_start,
            commands::index_query,
            commands::index_info,
            commands::grep_start,
            commands::grep_cancel,
            commands::replace_plan,
            commands::replace_apply,
            commands::replace_undo,
            commands::machine_info,
            commands::machine_sample,
            commands::machine_procs,
            commands::machine_kill,
            commands::machine_power,
            commands::adb_state,
            commands::adb_battery,
            commands::adb_pair,
            commands::adb_connect,
            commands::adb_disconnect,
            commands::adb_install,
            commands::adb_files,
            commands::adb_pull,
            commands::android_projects,
            commands::jobs_list,
            commands::jobs_run,
            commands::jobs_enable,
            commands::jobs_log,
            commands::ports_list,
            commands::port_kill,
            commands::lan_ip,
            commands::open_url,
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_ack,
            pty::pty_kill,
        ])
        .build(tauri::generate_context!())
        .unwrap_or_else(|e| {
            tracing::error!(
                area = "app",
                reason = e.to_string().as_str(),
                "Nova could not run"
            );
            panic!("error while running Nova: {e}");
        })
        // Closing: the page has already asked about unsaved files (its close
        // request handler) before the window goes. When the process ends,
        // Windows closes the kill-on-close job and every child goes with it.
        .run(move |app, event| {
            if let tauri::RunEvent::Exit = event {
                tracing::info!(
                    area = "app",
                    uptime_s = started.elapsed().as_secs(),
                    "Nova closing"
                );
                use tauri::Manager;
                // Nova AI's usage counts not written yet (a talk that ended in the last second, or
                // one going on) are written now.
                if let Some(nova) = app.try_state::<std::sync::Arc<nova_session::Nova>>() {
                    nova.usage_flush();
                }
                // clones still running end and their half folders go
                if let Some(c) = app.try_state::<std::sync::Arc<clone::Clones>>() {
                    c.end_all();
                }
                // the wake word listener lets go of the microphone
                if let Some(wake) = app.try_state::<std::sync::Arc<nova_wake::Wake>>() {
                    wake.stop();
                }
                // Update on next close: the installer was downloaded and checked earlier.
                if let Some(file) = app.try_state::<update::UpdateState>().and_then(|s| s.take_scheduled_file()) {
                    let started = update::start_installer(&file, update::InstallMode::OnClose);
                    tracing::info!(area = "update", ok = started.is_ok(), "installer started at close");
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::{MAX_RELOADS, RELOAD_WINDOW, Recovery, must_show, recovery};
    use std::time::{Duration, Instant};

    #[test]
    fn a_dead_page_is_reloaded_but_not_in_a_loop() {
        let mut reloads = Vec::new();
        let t0 = Instant::now();
        for i in 0..MAX_RELOADS {
            assert_eq!(
                recovery(1, &mut reloads, t0 + Duration::from_secs(i as u64)),
                Recovery::Reload
            );
        }
        // a fourth crash within the minute: give up
        assert_eq!(
            recovery(1, &mut reloads, t0 + Duration::from_secs(10)),
            Recovery::GiveUp
        );
        // later on, a crash is reloaded again
        assert_eq!(
            recovery(
                1,
                &mut reloads,
                t0 + RELOAD_WINDOW + Duration::from_secs(10)
            ),
            Recovery::Reload
        );
    }

    #[test]
    fn only_the_page_process_reloads() {
        let mut reloads = Vec::new();
        let now = Instant::now();
        assert_eq!(recovery(0, &mut reloads, now), Recovery::Restart);
        for kind in [2, 3, 4, 5, 6, 7, 8, 9] {
            assert_eq!(
                recovery(kind, &mut reloads, now),
                Recovery::Log,
                "kind {kind}"
            );
        }
        assert!(reloads.is_empty());
    }

    #[test]
    fn a_hidden_window_is_shown_unless_sandbox_mode_places_it() {
        // A test build started by hand: hidden, no sandbox: show it.
        assert!(must_show(false, false));
        // Sandbox mode shows it on the test screen itself.
        assert!(!must_show(true, false));
        // The shipped app's window is visible from the start.
        assert!(!must_show(false, true));
        assert!(!must_show(true, true));
    }
}
