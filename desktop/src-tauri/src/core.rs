//! The core (`idle-master serve --stdio`) as a child process: NDJSON commands on its stdin,
//! events on its stdout. Closing its stdin makes it stop idling, tell Steam and exit.

use crate::backlog::{Backlog, Line};
use serde::Serialize;
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

/// How long the core gets to stop idling and save, once its stdin closes.
const EXIT_GRACE: Duration = Duration::from_secs(10);

pub const LINE_EVENT: &str = "core://line";
pub const STATUS_EVENT: &str = "core://status";

#[derive(Default)]
struct Inner {
    stdin: Option<ChildStdin>,
    backlog: Backlog,
    running: bool,
}

#[derive(Default)]
pub struct Core {
    inner: Mutex<Inner>,
    child: Mutex<Option<Child>>,
}

#[derive(Serialize)]
pub struct Attach {
    pub running: bool,
    pub lines: Vec<Line>,
}

impl Core {
    pub fn start(&'static self, app: AppHandle) -> std::io::Result<()> {
        let mut child = core_command()?
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn()?;
        let stdout = child.stdout.take().expect("stdout is piped");
        {
            let mut inner = self.inner.lock().unwrap();
            inner.stdin = child.stdin.take();
            inner.running = true;
        }
        *self.child.lock().unwrap() = Some(child);

        thread::spawn(move || {
            for text in BufReader::new(stdout).lines() {
                let Ok(text) = text else { break };
                if text.trim().is_empty() {
                    continue;
                }
                // Emitted under the lock, so a window attaching now sees each line once.
                let mut inner = self.inner.lock().unwrap();
                let line = inner.backlog.push(text);
                crate::tray::update(&app, &line.text);
                crate::notify::on_line(&app, &line.text);
                let _ = app.emit(LINE_EVENT, line);
            }
            let mut inner = self.inner.lock().unwrap();
            inner.running = false;
            inner.stdin = None;
            let _ = app.emit(STATUS_EVENT, false);
        });
        Ok(())
    }

    /// What a window needs to catch up. It listens first, then attaches, and drops lines it
    /// already got from the replay.
    pub fn attach(&self) -> Attach {
        let inner = self.inner.lock().unwrap();
        Attach {
            running: inner.running,
            lines: inner.backlog.replay(),
        }
    }

    pub fn send(&self, line: &str) -> Result<(), String> {
        if line.contains('\n') {
            return Err("A command must be one line.".into());
        }
        let mut inner = self.inner.lock().unwrap();
        let stdin = inner.stdin.as_mut().ok_or("The idler is not running.")?;
        stdin
            .write_all(format!("{line}\n").as_bytes())
            .and_then(|()| stdin.flush())
            .map_err(|e| format!("Could not reach the idler: {e}"))
    }

    /// Closes the core's stdin and waits for it to finish, then kills it if it hangs.
    pub fn stop(&self) {
        self.inner.lock().unwrap().stdin = None;
        let Some(mut child) = self.child.lock().unwrap().take() else {
            return;
        };
        let deadline = Instant::now() + EXIT_GRACE;
        while Instant::now() < deadline {
            match child.try_wait() {
                Ok(Some(_)) | Err(_) => return,
                Ok(None) => thread::sleep(Duration::from_millis(50)),
            }
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// The core the app carries (`bundle.externalBin`). Tauri puts it next to the app, without
/// the target triple in its name, in development builds as well as installed ones.
fn core_command() -> std::io::Result<Command> {
    let exe = std::env::current_exe()?;
    let dir = exe
        .parent()
        .ok_or_else(|| std::io::Error::other("The app has no folder."))?;
    let core = dir.join(format!("idle-master{}", std::env::consts::EXE_SUFFIX));
    let mut command = Command::new(core);
    command.args(["serve", "--stdio"]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // No console window for the core.
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    Ok(command)
}
