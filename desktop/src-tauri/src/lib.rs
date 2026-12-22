mod backlog;
mod core;

use crate::core::{Attach, Core, STATUS_EVENT};
use std::sync::OnceLock;
use tauri::{Emitter, RunEvent};

static CORE: OnceLock<Core> = OnceLock::new();

fn core() -> &'static Core {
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
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![core_attach, core_send])
        .setup(|app| {
            if let Err(error) = core().start(app.handle().clone()) {
                eprintln!("Could not start the idler: {error}");
                let _ = app.emit(STATUS_EVENT, false);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("could not start Idle Master")
        .run(|_app, event| {
            if let RunEvent::Exit = event {
                core().stop();
            }
        });
}
