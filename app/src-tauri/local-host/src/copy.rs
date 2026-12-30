//! The app's copy of the CLI. The bundle carries a built CLI (`Contents/Resources/cli`), but the
//! service never runs it from there: the app may be opened from a disk image, a Downloads folder or
//! a path macOS moved it to, and an update replaces the bundle under a running service. So the
//! bundled copy is put in the app's own data folder, and put there again when the app carries a
//! different build (its `dist/build-info.json` differs).

use std::fs;
use std::path::Path;

/// The file whose bytes name a build: version, commit and build time.
const BUILD_INFO: &str = "dist/build-info.json";

/// Puts `bundled` at `current` unless it holds the same build. Answers whether it changed anything.
/// The new copy is written beside the old one and moved in place, so a copy cut short never stands
/// where the service looks.
pub fn ensure(bundled: &Path, current: &Path) -> Result<bool, String> {
    let wanted = fs::read(bundled.join(BUILD_INFO)).map_err(|_| {
        "This build of Gots carries no gots CLI. Build it with `pnpm desktop:cli`.".to_string()
    })?;
    if fs::read(current.join(BUILD_INFO)).ok().as_deref() == Some(wanted.as_slice())
        && current.join("dist/main.js").is_file()
    {
        return Ok(false);
    }
    let parent = current.parent().ok_or("No folder for the CLI.")?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let next = parent.join(".next");
    let old = parent.join(".old");
    let _ = fs::remove_dir_all(&next);
    let _ = fs::remove_dir_all(&old);
    copy_tree(bundled, &next).map_err(|error| format!("Couldn’t copy the gots CLI: {error}"))?;
    if current.exists() {
        fs::rename(current, &old).map_err(|error| error.to_string())?;
    }
    fs::rename(&next, current).map_err(|error| error.to_string())?;
    let _ = fs::remove_dir_all(&old);
    Ok(true)
}

/// Copies a folder, keeping links as links (`node_modules/.bin`) and each file's mode.
fn copy_tree(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let target = to.join(entry.file_name());
        if kind.is_symlink() {
            link(&fs::read_link(entry.path())?, &target)?;
        } else if kind.is_dir() {
            copy_tree(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), &target)?;
        }
    }
    Ok(())
}

#[cfg(unix)]
fn link(points_to: &Path, at: &Path) -> std::io::Result<()> {
    std::os::unix::fs::symlink(points_to, at)
}

#[cfg(not(unix))]
fn link(_points_to: &Path, _at: &Path) -> std::io::Result<()> {
    Ok(())
}

/// The build a CLI folder holds, as `gots --version` names it: `v0.1.0 · abc1234`.
pub fn version(cli: &Path) -> Option<String> {
    let info: serde_json::Value =
        serde_json::from_slice(&fs::read(cli.join(BUILD_INFO)).ok()?).ok()?;
    let version = info.get("version")?.as_str()?;
    let commit = info
        .get("commit")
        .and_then(|commit| commit.as_str())
        .map(|commit| commit.chars().take(7).collect::<String>())
        .unwrap_or_else(|| "dev".into());
    Some(format!("v{version} · {commit}"))
}
