//! Nova runs a vendored Tauri 2.12.7 with one security fix (`vendor/NOVA-PATCH.md`): channel data
//! (`plugin:__TAURI_CHANNEL__|fetch`, terminal output of 8 KB and more by sequential id) is only for
//! Nova's own page. The build fails here if the patched crate is dropped, and the test below checks the
//! rule `on_message` applies (`nova_channel_fetch_allowed`) for every origin a frame in Nova can have.
//! (Tauri's mock runtime cannot run in Nova's test binary: it needs Common Controls 6, which only the
//! app's own manifest brings.)

// a compile-time check: only the patched crate has the marker
const _: () = assert!(
    tauri::NOVA_PATCHED,
    "Nova needs its patched Tauri (vendor/NOVA-PATCH.md)"
);

#[cfg(test)]
mod tests {
    use tauri::Url;
    use tauri::webview::nova_channel_fetch_allowed as allowed;

    const FETCH: &str = "plugin:__TAURI_CHANNEL__|fetch";
    fn u(s: &str) -> Url {
        s.parse().unwrap()
    }

    #[test]
    fn channel_data_is_only_for_novas_own_origin() {
        let app = [u("http://tauri.localhost/"), u("http://tauri.localhost/")];
        assert!(allowed(FETCH, &u("http://tauri.localhost"), &app));
        assert!(allowed(
            FETCH,
            &u("http://tauri.localhost/index.html"),
            &app
        ));
        for o in [
            "http://novapreview.localhost/0123",
            "http://novadev.localhost/?u=x",
            "http://novamedia.localhost/abc",
            "http://ipc.localhost/",
            "http://localhost:5173/",
            "http://127.0.0.1:8000/",
            "https://example.com/",
            "http://tauri.localhost:8080/",
            "https://tauri.localhost/",
            "http://tauri.localhost.evil.test/",
        ] {
            assert!(!allowed(FETCH, &u(o), &app), "{o}");
        }
        // only that command is ever exempt
        assert!(!allowed("nova_exec", &u("http://tauri.localhost"), &app));
    }
}
