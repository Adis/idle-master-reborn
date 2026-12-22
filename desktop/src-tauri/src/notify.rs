//! System notifications for card drops and finished games, when nobody is looking at the
//! window. The core marks those log lines (and finishing every game) with the "good" tone.

use serde::Deserialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_notification::NotificationExt;

#[derive(Deserialize)]
struct LogEvent {
    #[serde(rename = "type")]
    kind: String,
    line: Option<LogLine>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LogLine {
    text: String,
    tone: String,
    #[serde(default)]
    verbose_only: bool,
}

/// The message to show for a line from the core, if it is worth a notification.
pub fn message(line: &str) -> Option<String> {
    let event: LogEvent = serde_json::from_str(line).ok()?;
    let log = event.line.filter(|_| event.kind == "log")?;
    if log.tone != "good" || log.verbose_only {
        return None;
    }
    // "[12:04:31] Hollow Lantern dropped a card." → without the time.
    let text = match log.text.split_once("] ") {
        Some((stamp, rest)) if stamp.starts_with('[') => rest,
        _ => &log.text,
    };
    // Signing in is "good" too, but not news when the app starts with the system.
    if text.starts_with("Signed in") {
        return None;
    }
    Some(text.to_string())
}

pub fn on_line(app: &AppHandle, line: &str) {
    let Some(text) = message(line) else { return };
    if !app.state::<crate::prefs::Store>().get().notify_drops {
        return;
    }
    let looking = app
        .get_webview_window("main")
        .map(|w| w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false))
        .unwrap_or(false);
    if looking {
        return;
    }
    let _ = app
        .notification()
        .builder()
        .title("Idle Master")
        .body(text)
        .show();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_good_lines_without_their_time() {
        assert_eq!(
            message(
                r#"{"type":"log","line":{"id":1,"text":"[12:04:31] Hollow Lantern dropped a card.","tone":"good"}}"#
            ),
            Some("Hollow Lantern dropped a card.".into())
        );
        assert_eq!(
            message(r#"{"type":"log","line":{"id":2,"text":"[12:04:31] Checking.","tone":"dim"}}"#),
            None
        );
        assert_eq!(
            message(
                r#"{"type":"log","line":{"id":3,"text":"x","tone":"good","verboseOnly":true}}"#
            ),
            None
        );
        assert_eq!(message(r#"{"type":"state","state":{}}"#), None);
        assert_eq!(
            message(
                r#"{"type":"log","line":{"id":4,"text":"[08:00:01] Signed in as adis.","tone":"good"}}"#
            ),
            None
        );
    }
}
