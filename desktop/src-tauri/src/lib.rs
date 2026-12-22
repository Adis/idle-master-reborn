mod announce;
mod backlog;
mod core;
mod notify;
mod prefs;
mod tray;

use crate::core::{Attach, Core, STATUS_EVENT};
use std::sync::OnceLock;
use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;

/// Passed when the app starts with the system, so it opens in the tray.
const HIDDEN_ARG: &str = "--hidden";

static CORE: OnceLock<Core> = OnceLock::new();

pub(crate) fn core() -> &'static Core {
    CORE.get_or_init(Core::default)
}

#[tauri::command]
fn core_attach() -> Attach {
    core().attach()
}

#[tauri::command]
fn core_send(line: String) -> Result<(), String> {
    core().send(&line)
}

#[tauri::command]
fn announce(window: tauri::WebviewWindow, text: String) -> Result<(), String> {
    announce::announce(&window, text).map_err(|e| e.to_string())
}

#[tauri::command]
fn prefs_get(app: AppHandle) -> prefs::View {
    prefs::view(&app)
}

#[tauri::command]
fn prefs_set(app: AppHandle, key: String, value: bool) -> Result<prefs::View, String> {
    prefs::set(&app, &key, value)
}

pub fn run() {
    tauri::Builder::default()
        // Opening the app again shows the one already running, which may be in the tray.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::show_window(app)
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![HIDDEN_ARG]),
        ))
        .invoke_handler(tauri::generate_handler![
            core_attach,
            core_send,
            announce,
            prefs_get,
            prefs_set
        ])
        .setup(|app| {
            app.manage(prefs::Store::load(app.handle()));
            tray::build(app.handle())?;
            // The window starts hidden (tauri.conf.json), and stays so at system start.
            if !std::env::args().any(|a| a == HIDDEN_ARG) {
                tray::show_window(app.handle());
            }
            if let Err(error) = core().start(app.handle().clone()) {
                eprintln!("Could not start the idler: {error}");
                let _ = app.emit(STATUS_EVENT, false);
            }
            Ok(())
        })
        // Closing the window keeps idling, unless that is turned off; Quit in the tray
        // menu always ends the app.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                if app.state::<prefs::Store>().get().close_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                } else {
                    app.exit(0);
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("could not start Idle Master")
        .run(|_app, event| {
            if let RunEvent::Exit = event {
                core().stop();
            }
        });
}
