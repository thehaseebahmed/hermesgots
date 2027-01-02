// The Mac app updates itself from the repository's GitHub releases, without the App Store (ADR 0311).
//
// The shell asks its channel's feed a little after launch and then every few hours. A different build
// is downloaded and put in place of the bundle on disk while the window stays open, and only then is
// the user asked: restart now, or later, which is the next launch. There are two channels — Stable,
// the releases, and Dev (`latest`), every merge to main. Dev is a Developer setting: off, checks
// follow Stable while the stored choice stays; on, the page switches between them, or checks the
// picked one at once, through the commands below (ADR 0367).
//
// A build made without the updater's public key (a local `tauri build`, a run before the repository
// had a key) has no `plugins.updater` in its config, so it never checks: the plugin would refuse to
// load without the key, and a shell that cannot check is still a working app.

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::thread;
use std::time::Duration;

use tauri::async_runtime::Mutex as AsyncMutex;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_updater::UpdaterExt;

/// Long enough for the window and its first sync to settle before a download competes with them.
const FIRST_CHECK: Duration = Duration::from_secs(30);
/// A Mac that stays open for days still hears of a build the same day.
const EVERY: Duration = Duration::from_secs(6 * 60 * 60);

/// The releases: the newest one's feed.
const RELEASES: &str =
    "https://github.com/thehaseebahmed/hermesgots/releases/latest/download/latest.json";
/// Every merge to main: `mac.json` on the rolling `latest` pre-release, which macos.yml rewrites
/// (ADR 0311).
const LATEST: &str = "https://github.com/thehaseebahmed/hermesgots/releases/download/latest/mac.json";

#[derive(Clone, Copy, PartialEq, Eq)]
enum Channel {
    Stable,
    /// Shown as Dev in the app; stored and fed as `latest` (ADR 0367).
    Latest,
}

impl Channel {
    fn parse(word: &str) -> Option<Self> {
        match word.trim() {
            "stable" => Some(Self::Stable),
            "latest" => Some(Self::Latest),
            _ => None,
        }
    }

    fn word(self) -> &'static str {
        match self {
            Self::Stable => "stable",
            Self::Latest => "latest",
        }
    }

    fn feed(self) -> &'static str {
        match self {
            Self::Stable => RELEASES,
            Self::Latest => LATEST,
        }
    }
}

/// What the commands share with the checking thread: the chosen channel, a way to wake it, the turn
/// a check holds while it runs, and the build already put in place, if one is.
pub struct Updates {
    channel: Mutex<Channel>,
    wake: Mutex<Option<Sender<()>>>,
    /// One check at a time, whoever starts it, since two would download the same bundle over each
    /// other. A second check waits its turn rather than failing, so a channel switched mid-check is
    /// still checked at once, and the guard is dropped on every path out, a failed check included.
    turn: AsyncMutex<()>,
    installed: Mutex<Option<String>>,
}

/// What a check found.
enum Checked {
    /// This Mac runs the channel's build.
    Current,
    /// This check put the version in place.
    Installed(String),
    /// An earlier check did, and has asked to restart already.
    Waiting(String),
}

/// Checks the picked channel now and installs what it names, for the thread and the button alike.
async fn check(app: &AppHandle) -> Result<Checked, String> {
    let updates = app.state::<Updates>();
    let _turn = updates.turn.lock().await;
    // Read after the turn: the check this one waited for may have installed the build already.
    if let Some(version) = updates.installed.lock().unwrap().clone() {
        return Ok(Checked::Waiting(version));
    }
    let channel = *updates.channel.lock().unwrap();
    let found = install(app, channel)
        .await
        .map_err(|error| error.to_string())?;
    Ok(match found {
        Some(version) => {
            *updates.installed.lock().unwrap() = Some(version.clone());
            Checked::Installed(version)
        }
        None => Checked::Current,
    })
}

/// The file the choice is kept in, beside the app's other data; Stable when it is missing.
fn channel_file(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join("update-channel"))
}

fn stored_channel(app: &AppHandle) -> Channel {
    channel_file(app)
        .and_then(|file| fs::read_to_string(file).ok())
        .and_then(|word| Channel::parse(&word))
        .unwrap_or(Channel::Stable)
}

/// The file that says Developer settings is on, beside the channel choice; missing is off.
fn developer_file(app: &AppHandle) -> Option<PathBuf> {
    channel_file(app).map(|file| file.with_file_name("update-developer"))
}

fn developer_enabled(app: &AppHandle) -> bool {
    developer_file(app)
        .and_then(|file| fs::read_to_string(file).ok())
        .map(|word| word.trim() == "1")
        .unwrap_or(false)
}

/// The channel a check follows: the stored one only while Developer settings is on, else Stable.
fn active_channel(app: &AppHandle) -> Channel {
    if developer_enabled(app) {
        stored_channel(app)
    } else {
        Channel::Stable
    }
}

/// Whether this build was given the updater's config, which carries the key every update is
/// checked against.
fn configured(app: &AppHandle) -> bool {
    app.config().plugins.0.contains_key("updater")
}

/// The channel the device picked, or nothing when this build doesn't update itself. Off Developer
/// settings the choice stays stored while checks follow Stable; it returns when Developer is on.
#[tauri::command]
pub fn update_channel(app: AppHandle) -> Option<&'static str> {
    configured(&app).then(|| stored_channel(&app).word())
}

/// Switches the stored channel, keeps the choice, and checks the active channel's feed at once.
#[tauri::command]
pub fn set_update_channel(
    app: AppHandle,
    updates: State<'_, Updates>,
    channel: String,
) -> Result<(), String> {
    let channel = Channel::parse(&channel).ok_or("no such channel")?;
    let file = channel_file(&app).ok_or("no place to keep the choice")?;
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    }
    fs::write(&file, channel.word()).map_err(|error| error.to_string())?;
    let active = if developer_enabled(&app) {
        channel
    } else {
        Channel::Stable
    };
    *updates.channel.lock().unwrap() = active;
    if let Some(wake) = updates.wake.lock().unwrap().as_ref() {
        let _ = wake.send(());
    }
    Ok(())
}

/// Mirrors Developer settings: off, the stored Dev choice lies dormant and checks follow Stable;
/// on, the stored channel is followed again, checking at once when the active channel moves.
#[tauri::command]
pub fn set_update_developer(
    app: AppHandle,
    updates: State<'_, Updates>,
    on: bool,
) -> Result<(), String> {
    let file = developer_file(&app).ok_or("no place to keep the choice")?;
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    }
    fs::write(&file, if on { "1" } else { "0" }).map_err(|error| error.to_string())?;
    let next = active_channel(&app);
    let changed = {
        let mut held = updates.channel.lock().unwrap();
        let was = *held;
        *held = next;
        was != next
    };
    if changed {
        if let Some(wake) = updates.wake.lock().unwrap().as_ref() {
            let _ = wake.send(());
        }
    }
    Ok(())
}

/// Checks for an update now, from Settings: the version installed, which the restart question
/// follows, or nothing when this is already the channel's build.
#[tauri::command]
pub async fn check_for_update(app: AppHandle) -> Result<Option<String>, String> {
    if !configured(&app) {
        return Err("this build doesn't update itself".into());
    }
    // Asked again for a build already waiting: the press is the user wanting the question back.
    match check(&app).await? {
        Checked::Current => Ok(None),
        Checked::Installed(version) | Checked::Waiting(version) => {
            ask_to_restart(&app, &version);
            Ok(Some(version))
        }
    }
}

/// Starts the checks, once, at boot.
pub fn start(app: &AppHandle) -> tauri::Result<()> {
    let (wake, woken) = mpsc::channel();
    let configured = configured(app);
    app.manage(Updates {
        channel: Mutex::new(active_channel(app)),
        wake: Mutex::new(configured.then_some(wake)),
        turn: AsyncMutex::new(()),
        installed: Mutex::new(None),
    });
    if !configured {
        log::info!("no updater config in this build: it does not update itself");
        return Ok(());
    }
    app.plugin(tauri_plugin_updater::Builder::new().build())?;
    let app = app.clone();
    // A thread of its own rather than a task: it waits for hours, and the only async call it makes
    // is the check, which it blocks on.
    thread::spawn(move || {
        let mut wait = FIRST_CHECK;
        loop {
            match woken.recv_timeout(wait) {
                Ok(()) | Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
            match tauri::async_runtime::block_on(check(&app)) {
                // Installed: the bundle on disk is the new one, so a later check would only fetch it
                // again. One question, and the next launch is the new build either way.
                Ok(Checked::Installed(version)) => {
                    ask_to_restart(&app, &version);
                    return;
                }
                // The button installed it while this check waited its turn, and asked.
                Ok(Checked::Waiting(_)) => return,
                Ok(Checked::Current) => {}
                // Offline, the feed unreachable, a bundle the user can't write: the app keeps working
                // and the next check tries again.
                Err(error) => log::warn!("update check failed: {error}"),
            }
            wait = EVERY;
        }
    });
    Ok(())
}

/// Checks the channel's feed and installs its build when it isn't this one; answers its version.
///
/// Any other version counts, not only a newer one: a channel's build is what this Mac should run,
/// so switching back from Latest to Stable moves to the release, and a main build's version
/// (`0.1.0-beta.main.512`) has no order against the next release's that the updater could trust.
async fn install(
    app: &AppHandle,
    channel: Channel,
) -> tauri_plugin_updater::Result<Option<String>> {
    let Some(update) = app
        .updater_builder()
        .endpoints(vec![channel.feed().parse().expect("a feed is a URL")])?
        .version_comparator(|current, remote| remote.version != current)
        .build()?
        .check()
        .await?
    else {
        return Ok(None);
    };
    log::info!("installing Gots {} from {}", update.version, channel.word());
    update.download_and_install(|_, _| {}, || {}).await?;
    Ok(Some(update.version))
}

fn ask_to_restart(app: &AppHandle, version: &str) {
    let handle = app.clone();
    app.dialog()
        .message(format!("Gots {version} is ready."))
        .title("Update installed")
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Restart".into(),
            "Later".into(),
        ))
        .show(move |restart| {
            if restart {
                handle.restart();
            }
        });
}
