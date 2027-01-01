// The web app is the whole of the main window: this crate is the frame around it — the window at
// `frontendDist`, links handed to the system browser, a log for a build nobody can debug on the
// machine that made it, and hold to dictate (`dictation.rs`), which needs a window and a key of its
// own outside the page. It also updates itself from the releases (`update.rs`, ADR 0311), and can
// make this Mac a gots CLI host (`local_host.rs`, ADR 0345).
mod dictation;
mod local_host;
// Hold to dictate answers to one set of names on either system: `dictation.rs` reaches
// `crate::mac` wherever a key, a paste or the overlay's window is the platform's, and Windows' side
// of those is this module under the same name, so neither file carries a second set of call sites.
#[cfg(target_os = "macos")]
mod mac;
#[cfg(target_os = "windows")]
#[path = "win.rs"]
mod mac;
mod update;

use tauri::{AppHandle, Manager, RunEvent, WindowEvent};
use tauri_plugin_deep_link::DeepLinkExt;

/// Brings the main window back, which closing only puts away while hold to dictate is on.
fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        // Windows puts the window away in the taskbar, where it has to be taken out of again.
        #[cfg(not(target_os = "macos"))]
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // First, so a second launch ends before any other plugin starts. A `gots://` link on Windows is
    // one such launch: the deep-link feature hands its address to the open app, and the window comes
    // forward. macOS gives a link to the running app itself.
    #[cfg(target_os = "windows")]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        show_main(app)
    }));
    let builder = builder
        // A link in a chat or on a code row opens outside the app: a Tauri webview draws no new
        // window of its own, so `window.open` in the page reaches this plugin instead.
        .plugin(tauri_plugin_opener::init())
        // `gots://` addresses, which the page reads for itself (`lib/desktop.ts`): a server's sign-in
        // ends in the browser and comes back through one (ADR 0324).
        .plugin(tauri_plugin_deep_link::init())
        // The updater's restart question, and the folder picker a host's project is added with.
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            let state = dictation::state(app.handle())?;
            app.manage(state);
            dictation::setup(app.handle())?;
            update::start(app.handle())?;
            local_host::start(app.handle());
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |_| show_main(&handle));
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window puts it away while hold to dictate is on, so the key keeps working
            // and the app is a click away. A Mac app hides its window and the Dock icon brings it
            // back; a hidden window has no taskbar button on Windows, and this scope has no tray
            // icon, so there it is minimised and the taskbar keeps it (ADR 0347).
            if let WindowEvent::CloseRequested { api, .. } = event
                && window.label() == "main"
                && window.state::<dictation::State>().settings.read().enabled
            {
                api.prevent_close();
                #[cfg(target_os = "macos")]
                let _ = window.hide();
                #[cfg(not(target_os = "macos"))]
                let _ = window.minimize();
            }
        })
        .invoke_handler(tauri::generate_handler![
            dictation::dictation_available,
            dictation::dictation_state,
            dictation::dictation_download,
            dictation::dictation_remove,
            dictation::dictation_select,
            dictation::dictation_set_cleanup,
            dictation::dictation_set_smart_switch,
            dictation::dictation_set_smart_engine,
            dictation::dictation_transcribe,
            dictation::dictation_clean,
            dictation::dictation_test_clean,
            dictation::dictation_test_hear,
            dictation::dictation_test_done,
            dictation::hold_settings,
            dictation::hold_set_settings,
            dictation::hold_recording,
            dictation::hold_permissions,
            dictation::hold_request_permission,
            dictation::hold_restart,
            dictation::hold_overlay,
            dictation::hold_card,
            dictation::hold_frames,
            dictation::hold_set_frame,
            dictation::hold_deliver,
            update::update_channel,
            update::set_update_channel,
            update::set_update_developer,
            update::check_for_update,
            local_host::local_host_state,
            local_host::local_host_setup,
            local_host::local_host_migrate,
            local_host::local_host_migration_done,
            local_host::local_host_service,
            local_host::local_host_add_project,
        ]);

    // WebView2 raises a permission request for the microphone and keeps the answer in the webview's
    // profile, so one accidental Deny would end dictation with no way back inside the app. A native
    // app asks the operating system, not the webview: the shell grants the microphone and leaves every
    // other kind to the webview's own prompt (ADR 0347). The Mac's webview asks macOS instead, so its
    // answer does not change.
    #[cfg(target_os = "windows")]
    let builder = {
        use tauri::webview::{PermissionKind, PermissionResponse};
        builder.on_permission_request(|_webview, kind| match kind {
            PermissionKind::Microphone => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
    };

    let app = builder
        .build(tauri::generate_context!())
        .expect("error while building Gots");
    app.run(|app, event| {
        #[cfg(target_os = "macos")]
        if let RunEvent::Reopen { .. } = event {
            show_main(app);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app, event);
    });
}