mod backlog;
mod core;
mod tray;

use crate::core::{Attach, Core, STATUS_EVENT};
use std::sync::OnceLock;
use tauri::{Emitter, RunEvent, WindowEvent};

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

pub fn run() {
    tauri::Builder::default()
        // Opening the app again shows the one already running, which may be in the tray.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::show_window(app)
        }))
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![core_attach, core_send])
        .setup(|app| {
            tray::build(app.handle())?;
            if let Err(error) = core().start(app.handle().clone()) {
                eprintln!("Could not start the idler: {error}");
                let _ = app.emit(STATUS_EVENT, false);
            }
            Ok(())
        })
        // Closing the window keeps idling; Quit in the tray menu ends the app.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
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
