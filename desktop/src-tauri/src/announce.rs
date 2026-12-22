//! Speaks a message through the screen reader on Linux. Orca ignores live regions in a
//! WebKitGTK window, but it does speak the announcements of the window itself.

use tauri::WebviewWindow;

#[cfg(target_os = "linux")]
pub fn announce(window: &WebviewWindow, text: String) -> tauri::Result<()> {
    let target = window.clone();
    // GTK may only be used on the main thread, and commands run elsewhere.
    window.run_on_main_thread(move || {
        use gtk::glib::{subclass::SignalId, types::StaticType};
        use gtk::prelude::*;

        // Added in ATK 2.46; emitting a signal that isn't there would end the app.
        if SignalId::lookup("announcement", gtk::atk::Object::static_type()).is_none() {
            return;
        }
        let accessible = target.gtk_window().ok().and_then(|w| w.accessible());
        if let Some(accessible) = accessible {
            accessible.emit_by_name::<()>("announcement", &[&text]);
        }
    })
}

/// Elsewhere the web view's own live regions are spoken.
#[cfg(not(target_os = "linux"))]
pub fn announce(_window: &WebviewWindow, _text: String) -> tauri::Result<()> {
    Ok(())
}
