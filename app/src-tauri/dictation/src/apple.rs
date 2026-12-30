//! Apple Speech: macOS 26's own speech model (the Speech framework's `SpeechTranscriber`), offered
//! beside Fluid Speech Pro on a Mac that can run it. The Swift side is a helper of its own
//! (`src-tauri/apple-speech/gots-speech.swift`, shipped as the `gots-speech` sidecar), so the app's binary
//! needs no Swift runtime and still launches where SpeechAnalyzer doesn't exist. This side runs it:
//! `status` and `install` as one-shot calls, and one long-lived `serve` that hears each piece, so the
//! model stays in memory between pieces of a take.
//!
//! Nothing here is macOS-only: the helper is any program that answers the same JSON lines, which is
//! how the tests drive it.

use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver};
use std::time::Duration;

use serde::Deserialize;

/// The longest a piece may take to be heard before the helper is given up on: a piece is at most
/// 20 s of audio, which the model hears many times faster than it was said.
const HEAR_TIMEOUT: Duration = Duration::from_secs(60);

/// What `gots-speech status` answers.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct Status {
    #[serde(default)]
    pub available: bool,
    /// Whether this Mac's language model is on disk; a fresh Mac downloads it once.
    #[serde(default)]
    pub installed: bool,
    #[serde(default)]
    pub locale: Option<String>,
    #[serde(default)]
    pub problem: Option<String>,
}

#[derive(Deserialize)]
struct Answer {
    text: Option<String>,
    progress: Option<u8>,
    ok: Option<bool>,
    error: Option<String>,
}

struct Serving {
    child: Child,
    stdin: ChildStdin,
    lines: Receiver<String>,
}

impl Drop for Serving {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

pub struct Apple {
    helper: PathBuf,
    scratch: PathBuf,
    status: Mutex<Option<Status>>,
    serving: Mutex<Option<Serving>>,
    piece: AtomicU64,
}

impl Apple {
    /// `helper` is the `gots-speech` program; `scratch` a folder for the pieces it reads.
    pub fn new(helper: PathBuf, scratch: PathBuf) -> Self {
        Self {
            helper,
            scratch,
            status: Mutex::new(None),
            serving: Mutex::new(None),
            piece: AtomicU64::new(0),
        }
    }

    /// What the helper last said of this Mac, asked once and kept until `forget`.
    pub fn status(&self) -> Status {
        let mut held = self.status.lock().unwrap();
        if let Some(status) = held.as_ref() {
            return status.clone();
        }
        let status = self.ask_status();
        *held = Some(status.clone());
        status
    }

    /// Drops the kept status, so the next read asks again: after an install, or a failed piece.
    pub fn forget(&self) {
        *self.status.lock().unwrap() = None;
    }

    fn ask_status(&self) -> Status {
        if !self.helper.is_file() {
            return Status {
                problem: Some("This build of Gots can’t use Apple’s speech model.".into()),
                ..Status::default()
            };
        }
        let output = match Command::new(&self.helper)
            .arg("status")
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .output()
        {
            Ok(output) => output,
            Err(error) => {
                return Status {
                    problem: Some(format!("Apple’s speech model couldn’t start: {error}")),
                    ..Status::default()
                };
            }
        };
        String::from_utf8_lossy(&output.stdout)
            .lines()
            .find_map(|line| serde_json::from_str::<Status>(line).ok())
            .unwrap_or_else(|| Status {
                problem: Some("Apple’s speech model isn’t available on this Mac.".into()),
                ..Status::default()
            })
    }

    pub fn available(&self) -> bool {
        self.status().available
    }

    pub fn ready(&self) -> bool {
        let status = self.status();
        status.available && status.installed
    }

    /// Downloads this Mac's language model through the system, calling `progress` with whole
    /// percents. The system keeps the model and shares it with other apps; Gots stores nothing.
    pub fn install(&self, progress: impl Fn(u8)) -> Result<(), String> {
        let mut child = Command::new(&self.helper)
            .arg("install")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|error| format!("Apple’s speech model couldn’t start: {error}"))?;
        let stdout = child.stdout.take().ok_or("The helper gave no output.")?;
        let mut outcome = Err("Apple’s speech model didn’t finish downloading.".to_string());
        for line in BufReader::new(stdout).lines() {
            let Ok(line) = line else { break };
            let Ok(answer) = serde_json::from_str::<Answer>(&line) else {
                continue;
            };
            if let Some(percent) = answer.progress {
                progress(percent.min(99));
            } else if answer.ok == Some(true) {
                outcome = Ok(());
            } else if let Some(error) = answer.error {
                outcome = Err(error);
            }
        }
        let _ = child.wait();
        self.forget();
        outcome
    }

    /// Hears one 16 kHz mono 16-bit WAV. A helper that fails or hangs is stopped, and the next piece
    /// starts a new one.
    pub fn transcribe(&self, wav: &[u8]) -> Result<String, String> {
        std::fs::create_dir_all(&self.scratch).map_err(|error| error.to_string())?;
        let path = self.scratch.join(format!(
            "piece-{}-{}.wav",
            std::process::id(),
            self.piece.fetch_add(1, Ordering::SeqCst)
        ));
        std::fs::write(&path, wav).map_err(|error| error.to_string())?;
        let heard = self.hear(&path);
        let _ = std::fs::remove_file(&path);
        if heard.is_err() {
            // The language model may have been taken away by the system; ask again next time.
            self.forget();
        }
        heard
    }

    fn hear(&self, path: &Path) -> Result<String, String> {
        let request = serde_json::json!({ "wav": path.to_string_lossy() }).to_string();
        let mut serving = self.serving.lock().unwrap();
        // A helper kept from an earlier piece may have exited since; that one is started again once.
        // A helper that hangs is not: the piece has already waited the whole timeout.
        let mut fresh = serving.is_none();
        let line = loop {
            if serving.is_none() {
                *serving = Some(self.serve()?);
            }
            let helper = serving.as_mut().unwrap();
            let sent = writeln!(helper.stdin, "{request}").and_then(|()| helper.stdin.flush());
            let heard = match sent {
                Ok(()) => helper.lines.recv_timeout(HEAR_TIMEOUT),
                Err(_) => Err(mpsc::RecvTimeoutError::Disconnected),
            };
            match heard {
                Ok(line) => break line,
                Err(mpsc::RecvTimeoutError::Disconnected) if !fresh => {
                    *serving = None;
                    fresh = true;
                }
                Err(_) => {
                    *serving = None;
                    return Err("Apple’s speech model stopped answering.".into());
                }
            }
        };
        let answer: Answer = serde_json::from_str(&line)
            .map_err(|_| "Apple’s speech model answered something unreadable.".to_string())?;
        match (answer.text, answer.error) {
            (Some(text), _) => Ok(text),
            (None, Some(error)) => Err(error),
            (None, None) => Err("Apple’s speech model answered nothing.".into()),
        }
    }

    fn serve(&self) -> Result<Serving, String> {
        let mut child = Command::new(&self.helper)
            .arg("serve")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|error| format!("Apple’s speech model couldn’t start: {error}"))?;
        let stdin = child.stdin.take().ok_or("The helper took no input.")?;
        let stdout = child.stdout.take().ok_or("The helper gave no output.")?;
        let (send, lines) = mpsc::channel();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                let Ok(line) = line else { break };
                if send.send(line).is_err() {
                    break;
                }
            }
        });
        Ok(Serving {
            child,
            stdin,
            lines,
        })
    }

    /// Stops the serving helper, releasing the model it holds.
    pub fn release(&self) {
        *self.serving.lock().unwrap() = None;
    }
}

/// The tests that write a stand-in helper and run it take turns: a helper written while another
/// test's thread forks can be held open for writing by that child, and running it then fails with
/// "Text file busy" (ETXTBSY), which says nothing about the code under test.
#[cfg(all(test, unix))]
pub(crate) static FORKING: Mutex<()> = Mutex::new(());

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    fn folder(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "gots-apple-{name}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// A stand-in helper: a shell script answering the same lines the Swift one does.
    fn helper(dir: &Path, script: &str) -> PathBuf {
        let path = dir.join("gots-speech");
        std::fs::write(&path, format!("#!/bin/sh\n{script}")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    }

    #[test]
    fn a_missing_helper_is_unavailable_and_says_why() {
        let _turn = FORKING.lock().unwrap_or_else(|held| held.into_inner());
        let dir = folder("missing");
        let apple = Apple::new(dir.join("nowhere"), dir.join("scratch"));
        let status = apple.status();
        assert!(!status.available);
        assert!(status.problem.is_some());
        assert!(!apple.ready());
    }

    #[test]
    fn status_is_asked_once_until_forgotten() {
        let _turn = FORKING.lock().unwrap_or_else(|held| held.into_inner());
        let dir = folder("status");
        let count = dir.join("count");
        let script = format!(
            "echo x >> '{}'\necho '{{\"available\":true,\"installed\":false,\"locale\":\"en_US\"}}'\n",
            count.display()
        );
        let apple = Apple::new(helper(&dir, &script), dir.join("scratch"));
        assert!(apple.available());
        assert!(!apple.ready());
        assert_eq!(apple.status().locale.as_deref(), Some("en_US"));
        assert_eq!(std::fs::read_to_string(&count).unwrap().lines().count(), 1);
        apple.forget();
        apple.status();
        assert_eq!(std::fs::read_to_string(&count).unwrap().lines().count(), 2);
    }

    #[test]
    fn install_reports_progress_and_asks_status_again() {
        let _turn = FORKING.lock().unwrap_or_else(|held| held.into_inner());
        let dir = folder("install");
        let script = r#"case "$1" in
install) echo '{"progress":10}'; echo '{"progress":120}'; echo '{"ok":true}' ;;
status) echo '{"available":true,"installed":true}' ;;
esac
"#;
        let apple = Apple::new(helper(&dir, script), dir.join("scratch"));
        let seen = Mutex::new(Vec::new());
        apple.install(|one| seen.lock().unwrap().push(one)).unwrap();
        assert_eq!(*seen.lock().unwrap(), vec![10, 99]);
        assert!(apple.ready());
    }

    #[test]
    fn a_failed_install_says_the_helpers_words() {
        let _turn = FORKING.lock().unwrap_or_else(|held| held.into_inner());
        let dir = folder("install-failed");
        let script = "echo '{\"error\":\"No network.\"}'\n";
        let apple = Apple::new(helper(&dir, script), dir.join("scratch"));
        assert_eq!(apple.install(|_| {}), Err("No network.".into()));
    }

    #[test]
    fn one_helper_hears_every_piece_and_the_files_are_removed() {
        let _turn = FORKING.lock().unwrap_or_else(|held| held.into_inner());
        let dir = folder("serve");
        let starts = dir.join("starts");
        // Answers each request with the size of the file it was pointed at, so the test sees the
        // piece reached it, and counts how many times it was started.
        let script = format!(
            r#"echo x >> '{}'
while read -r line; do
  file=$(printf '%s' "$line" | sed 's/.*"wav":"\([^"]*\)".*/\1/')
  echo "{{\"text\":\"bytes $(wc -c < "$file" | tr -d ' ')\"}}"
done
"#,
            starts.display()
        );
        let scratch = dir.join("scratch");
        let apple = Apple::new(helper(&dir, &script), scratch.clone());
        assert_eq!(apple.transcribe(&[0; 44]).unwrap(), "bytes 44");
        assert_eq!(apple.transcribe(&[0; 46]).unwrap(), "bytes 46");
        assert_eq!(std::fs::read_to_string(&starts).unwrap().lines().count(), 1);
        assert_eq!(std::fs::read_dir(&scratch).unwrap().count(), 0);
        apple.release();
        assert_eq!(apple.transcribe(&[0; 44]).unwrap(), "bytes 44");
        assert_eq!(std::fs::read_to_string(&starts).unwrap().lines().count(), 2);
    }

    #[test]
    fn a_helper_that_dies_is_started_again_for_the_next_piece() {
        let _turn = FORKING.lock().unwrap_or_else(|held| held.into_inner());
        let dir = folder("dies");
        let script = r#"read -r line; echo '{"error":"Busy."}'; exit 0
"#;
        let apple = Apple::new(helper(&dir, script), dir.join("scratch"));
        assert_eq!(apple.transcribe(&[0; 44]), Err("Busy.".into()));
        // The first helper exited after one answer: its pipe is closed, so the piece fails over to a
        // new one rather than hanging.
        assert_eq!(apple.transcribe(&[0; 44]), Err("Busy.".into()));
    }
}
