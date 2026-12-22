//! Settings that belong to this computer rather than to the idler, kept by the app in
//! prefs.json in its config folder. Starting with the system is kept by the OS instead.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};
use tauri_plugin_autostart::ManagerExt;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Prefs {
    /// Closing the window keeps idling in the tray.
    pub close_to_tray: bool,
    /// A system notification for each card drop and finished game, while the window is
    /// hidden or in the background.
    pub notify_drops: bool,
}

impl Default for Prefs {
    fn default() -> Self {
        Prefs {
            close_to_tray: true,
            notify_drops: true,
        }
    }
}

/// Prefs as the window sees them, with the OS's answer for starting with the system.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    #[serde(flatten)]
    pub prefs: Prefs,
    pub start_with_system: bool,
}

pub struct Store {
    path: Option<PathBuf>,
    prefs: Mutex<Prefs>,
}

impl Store {
    pub fn load(app: &AppHandle) -> Store {
        let path = app
            .path()
            .app_config_dir()
            .ok()
            .map(|d| d.join("prefs.json"));
        let prefs = path
            .as_ref()
            .and_then(|p| fs::read_to_string(p).ok())
            .map(|text| parse(&text))
            .unwrap_or_default();
        Store {
            path,
            prefs: Mutex::new(prefs),
        }
    }

    pub fn get(&self) -> Prefs {
        self.prefs.lock().unwrap().clone()
    }

    fn save(&self, prefs: Prefs) -> Result<(), String> {
        let path = self.path.as_ref().ok_or("No config folder.")?;
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let text = serde_json::to_string_pretty(&prefs).map_err(|e| e.to_string())?;
        fs::write(path, text + "\n").map_err(|e| format!("Could not save: {e}"))?;
        *self.prefs.lock().unwrap() = prefs;
        Ok(())
    }
}

/// A broken or old file falls back to the defaults for what it lacks.
fn parse(text: &str) -> Prefs {
    serde_json::from_str(text).unwrap_or_default()
}

pub fn view(app: &AppHandle) -> View {
    View {
        prefs: app.state::<Store>().get(),
        start_with_system: app.autolaunch().is_enabled().unwrap_or(false),
    }
}

/// Changes one pref by its name in the window's spelling.
pub fn set(app: &AppHandle, key: &str, value: bool) -> Result<View, String> {
    let store = app.state::<Store>();
    let mut prefs = store.get();
    match key {
        "closeToTray" => prefs.close_to_tray = value,
        "notifyDrops" => prefs.notify_drops = value,
        "startWithSystem" => {
            let launcher = app.autolaunch();
            let result = if value {
                launcher.enable()
            } else {
                launcher.disable()
            };
            result.map_err(|e| format!("Could not change starting with the system: {e}"))?;
            return Ok(view(app));
        }
        _ => return Err(format!("Unknown setting {key}.")),
    }
    store.save(prefs)?;
    Ok(view(app))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_or_broken_files_use_the_defaults() {
        assert_eq!(parse("{}"), Prefs::default());
        assert_eq!(parse("not json"), Prefs::default());
        assert_eq!(
            parse(r#"{"closeToTray":false}"#),
            Prefs {
                close_to_tray: false,
                notify_drops: true
            }
        );
    }
}
