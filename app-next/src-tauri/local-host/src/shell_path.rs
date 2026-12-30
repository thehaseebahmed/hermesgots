//! The `PATH` the user's terminal has. An app opened from the Finder or the Dock gets launchd's
//! short `PATH` (`/usr/bin:/bin:/usr/sbin:/sbin`), which finds neither `claude` nor most `git`s, and
//! the CLI saves whatever `PATH` installs its service into the service (`cli/AGENTS.md`). So the
//! login shell is asked for its own, and the usual install folders are added after it.

use std::path::{Path, PathBuf};
use std::time::Duration;

use crate::run::Run;

const MARK: &str = "__GOTS_PATH__";

/// The login shell's `PATH`, then the usual places Claude Code, Homebrew and the system put
/// programs, without repeats. `first` comes before all of them (the app's own Node).
pub fn login_path(run: &dyn Run, shell: &Path, home: &Path, first: Option<&Path>) -> String {
    let script = format!("printf '{MARK}%s{MARK}' \"$PATH\"");
    let asked = run
        .run(shell, &["-ilc", &script], &[], Duration::from_secs(10))
        .ok()
        .filter(|out| out.status == 0)
        .and_then(|out| between_marks(&out.stdout));
    let mut entries: Vec<String> = Vec::new();
    let mut add = |entry: String| {
        if !entry.is_empty() && !entries.contains(&entry) {
            entries.push(entry);
        }
    };
    if let Some(first) = first {
        add(first.to_string_lossy().into_owned());
    }
    for entry in asked.unwrap_or_default().split(':') {
        add(entry.to_string());
    }
    for entry in usual(home) {
        add(entry.to_string_lossy().into_owned());
    }
    entries.join(":")
}

/// The text between the two marks: a shell's start-up files may print around it.
fn between_marks(stdout: &str) -> Option<String> {
    let start = stdout.find(MARK)? + MARK.len();
    let end = stdout[start..].find(MARK)? + start;
    Some(stdout[start..end].to_string())
}

fn usual(home: &Path) -> Vec<PathBuf> {
    vec![
        home.join(".local/bin"),
        home.join(".claude/local"),
        PathBuf::from("/opt/homebrew/bin"),
        PathBuf::from("/usr/local/bin"),
        PathBuf::from("/usr/bin"),
        PathBuf::from("/bin"),
        PathBuf::from("/usr/sbin"),
        PathBuf::from("/sbin"),
    ]
}

/// The first executable file called `name` along `path`.
pub fn find(path: &str, name: &str) -> Option<PathBuf> {
    path.split(':')
        .filter(|entry| !entry.is_empty())
        .map(|entry| Path::new(entry).join(name))
        .find(|candidate| is_executable(candidate))
}

#[cfg(unix)]
fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    path.metadata()
        .map(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
        .unwrap_or(false)
}

#[cfg(not(unix))]
fn is_executable(path: &Path) -> bool {
    path.is_file()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_only_between_the_marks() {
        assert_eq!(
            between_marks("Welcome!\n__GOTS_PATH__/a:/b__GOTS_PATH__\nbye"),
            Some("/a:/b".into())
        );
        assert_eq!(between_marks("no marks here"), None);
    }
}
