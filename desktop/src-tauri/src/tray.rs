//! The tray icon: what the idler is doing, and Show, Pause or Resume, and Quit.

use serde::Deserialize;
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

/// What the tray says and offers for one state of the core.
#[derive(Debug, PartialEq)]
pub struct Summary {
    pub status: String,
    /// The menu item's label, and the command it sends.
    pub action: Option<(&'static str, &'static str)>,
}

#[derive(Deserialize)]
struct StateLine {
    #[serde(rename = "type")]
    kind: String,
    state: Option<State>,
}

#[derive(Deserialize)]
struct State {
    phase: String,
    idling: Option<Idling>,
}

#[derive(Deserialize)]
struct Idling {
    games: Vec<serde_json::Value>,
}

/// Reads a `state` line from the core. Other lines give None.
pub fn summarize(line: &str) -> Option<Summary> {
    let parsed: StateLine = serde_json::from_str(line).ok()?;
    if parsed.kind != "state" {
        return None;
    }
    let state = parsed.state?;
    let games = state.idling.map(|i| i.games.len()).unwrap_or(0);
    let (status, action) = match state.phase.as_str() {
        "idling" => (
            format!(
                "Idling {games} {}",
                if games == 1 { "game" } else { "games" }
            ),
            Some(("Pause", "pause")),
        ),
        "paused" => ("Paused".into(), Some(("Resume", "resume"))),
        "busy-elsewhere" => ("Waiting: Steam in use".into(), None),
        "starting" | "connecting" | "scanning" => ("Starting".into(), None),
        "signed-out" | "signing-in" => ("Not signed in".into(), None),
        "done" => (
            "All cards collected".into(),
            Some(("Start idling", "start")),
        ),
        "error" => ("Stopped by an error".into(), Some(("Try again", "start"))),
        _ => ("Not idling".into(), Some(("Start idling", "start"))),
    };
    Some(Summary { status, action })
}

/// The menu items that change, kept so each new state can update them.
pub struct Tray {
    icon: TrayIcon,
    status: MenuItem<Wry>,
    action: MenuItem<Wry>,
    command: Mutex<Option<&'static str>>,
}

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Show Idle Master", true, None::<&str>)?;
    let status = MenuItem::with_id(app, "status", "Starting", false, None::<&str>)?;
    let action = MenuItem::with_id(app, "action", "Pause", false, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Idle Master", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &show,
            &PredefinedMenuItem::separator(app)?,
            &status,
            &action,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;
    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("Idle Master")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_window(app),
            "action" => {
                let command = app
                    .try_state::<Tray>()
                    .and_then(|tray| *tray.command.lock().unwrap());
                if let Some(command) = command {
                    let _ = crate::core().send(&format!(r#"{{"type":"{command}"}}"#));
                }
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            // Linux trays only open the menu; elsewhere a left click shows the window.
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    let icon = builder.build(app)?;
    app.manage(Tray {
        icon,
        status,
        action,
        command: Mutex::new(None),
    });
    Ok(())
}

/// Called with each line from the core; only `state` lines change the tray.
pub fn update(app: &AppHandle, line: &str) {
    let (Some(tray), Some(summary)) = (app.try_state::<Tray>(), summarize(line)) else {
        return;
    };
    let _ = tray
        .icon
        .set_tooltip(Some(format!("Idle Master: {}", summary.status)));
    let _ = tray.status.set_text(&summary.status);
    match summary.action {
        Some((label, command)) => {
            let _ = tray.action.set_text(label);
            let _ = tray.action.set_enabled(true);
            *tray.command.lock().unwrap() = Some(command);
        }
        None => {
            let _ = tray.action.set_enabled(false);
            *tray.command.lock().unwrap() = None;
        }
    }
}

pub fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state(phase: &str, games: usize) -> String {
        let list = vec!["{}"; games].join(",");
        format!(
            r#"{{"type":"state","state":{{"phase":"{phase}","idling":{{"how":"together","games":[{list}]}}}}}}"#
        )
    }

    #[test]
    fn idling_counts_games_and_offers_pause() {
        assert_eq!(
            summarize(&state("idling", 4)),
            Some(Summary {
                status: "Idling 4 games".into(),
                action: Some(("Pause", "pause"))
            })
        );
        assert_eq!(
            summarize(&state("idling", 1)).unwrap().status,
            "Idling 1 game"
        );
    }

    #[test]
    fn each_phase_offers_what_the_core_accepts() {
        let action = |phase: &str| summarize(&state(phase, 0)).unwrap().action.map(|a| a.1);
        assert_eq!(action("paused"), Some("resume"));
        assert_eq!(action("ready"), Some("start"));
        assert_eq!(action("stopped"), Some("start"));
        assert_eq!(action("error"), Some("start"));
        assert_eq!(action("signed-out"), None);
        assert_eq!(action("scanning"), None);
        assert_eq!(action("busy-elsewhere"), None);
    }

    #[test]
    fn ignores_other_lines() {
        assert_eq!(summarize(r#"{"type":"log","line":{}}"#), None);
        assert_eq!(summarize("not json"), None);
        assert_eq!(
            summarize(r#"{"type":"state","state":{"phase":"ready","idling":null}}"#)
                .unwrap()
                .status,
            "Not idling"
        );
    }
}
