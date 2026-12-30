//! The `gots` shim the app puts on the user's `PATH`: a small shell script that runs the app's own
//! Node on its copy of the CLI. It replaces the existing `gots` entry where it sits, else lands in
//! the first writable login-PATH folder, else in `~/.local/bin`.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use crate::shell_path;

/// Where the shim goes: the recorded path from an interrupted run, else the existing `gots` entry
/// on `PATH`, else the first writable folder on `PATH`, else `~/.local/bin`.
pub fn choose(path: &str, home: &Path, recorded: Option<&Path>) -> PathBuf {
    if let Some(recorded) = recorded
        && recorded
            .parent()
            .is_some_and(|parent| is_writable(parent))
    {
        return recorded.to_path_buf();
    }
    if let Some(found) = shell_path::find(path, "gots")
        && found.parent().is_some_and(|parent| is_writable(parent))
    {
        return found;
    }
    for entry in path.split(':').filter(|entry| !entry.is_empty()) {
        let dir = Path::new(entry);
        if is_writable(dir) {
            return dir.join("gots");
        }
    }
    home.join(".local/bin").join("gots")
}

/// Writes the shim at `target`, replacing a file or link there in one move. Answers whether the
/// file changed.
pub fn write(node: &Path, entry: &Path, target: &Path) -> Result<bool, String> {
    let script = format!(
        "#!/bin/sh\nexec {} {} \"$@\"\n",
        quote(node),
        quote(entry)
    );
    if fs::read(target).ok().as_deref() == Some(script.as_bytes()) {
        return Ok(false);
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let temp = target.with_file_name(format!(".gots-shim.{}", std::process::id()));
    fs::write(&temp, script).map_err(|error| error.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&temp, fs::Permissions::from_mode(0o755))
            .map_err(|error| error.to_string())?;
    }
    if let Err(error) = fs::rename(&temp, target) {
        let _ = fs::remove_file(&temp);
        return Err(format!("Couldn’t put gots on PATH: {error}"));
    }
    Ok(true)
}

/// Whether the `gots` entry is an npm package (or `install.sh`'s npm install) rather than a
/// checkout or npx cache. Only an npm package is uninstalled.
pub fn is_npm_package(gots: &Path) -> bool {
    let resolved = fs::canonicalize(gots).unwrap_or_else(|_| gots.to_path_buf());
    let raw = gots.to_string_lossy();
    let resolved = resolved.to_string_lossy();
    if is_npx(&raw) || is_npx(&resolved) {
        return false;
    }
    raw.contains("node_modules") || resolved.contains("node_modules")
}

fn is_npx(path: &str) -> bool {
    path.split(['/', '\\']).any(|part| part == "_npx")
}

fn quote(path: &Path) -> String {
    let text = path.to_string_lossy();
    format!("'{}'", text.replace('\'', "'\\''"))
}

/// Whether this user can write in `dir`: a real create/remove probe, since mode bits say nothing
/// about ownership (`/usr/bin` is 0755 but not writable by its users).
fn is_writable(dir: &Path) -> bool {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    if !dir.is_dir() {
        return false;
    }
    let probe = dir.join(format!(
        ".gots-write-{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    match fs::OpenOptions::new().write(true).create_new(true).open(&probe) {
        Ok(_) => {
            let _ = fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn falls_back_to_local_bin_when_no_path_folder_is_writable() {
        let home = std::env::temp_dir().join(format!("gots-shim-home-{}", std::process::id()));
        let locked = home.join("locked");
        let _ = fs::remove_dir_all(&home);
        fs::create_dir_all(&locked).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&locked, fs::Permissions::from_mode(0o555)).unwrap();
        }
        let target = choose(&locked.to_string_lossy(), &home, None);
        assert_eq!(target, home.join(".local/bin/gots"));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).unwrap();
        }
        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn skips_a_path_folder_the_user_cannot_write() {
        let root_only = Path::new("/usr/bin");
        if !root_only.is_dir() || is_writable(root_only) {
            return;
        }
        let home = std::env::temp_dir().join(format!("gots-shim-access-{}", std::process::id()));
        let _ = fs::remove_dir_all(&home);
        let target = choose(&root_only.to_string_lossy(), &home, None);
        assert_eq!(target, home.join(".local/bin/gots"));
        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn tells_an_npm_package_from_a_checkout_or_npx_copy() {
        assert!(!is_npm_package(Path::new("/code/hermesgots/cli/dist/main.js")));
        assert!(!is_npm_package(Path::new(
            "/Users/x/.npm/_npx/abc/node_modules/@hermesgots/cli/cli/dist/main.js"
        )));
        #[cfg(unix)]
        assert!(is_npm_package(Path::new(
            "/usr/local/lib/node_modules/@hermesgots/cli/cli/dist/main.js"
        )));
    }
}