// This Mac as a host (ADR 0345): the commands the page calls to make the Mac a gots CLI host, to
// run its background service and to let it reach a folder. The work is the `gots-local-host` crate
// (`local-host/`), whose tests stand in for the Mac's programs (`macos.yml` runs them; on Linux they
// need OpenSSL's headers); this file finds its folders and programs on the Mac and keeps one setup
// at a time.

use std::path::PathBuf;
use std::thread;
use std::time::Duration;

use gots_local_host::{
    Action, Linked, LocalHost, MigrationStep, State as HostState, Step, SystemFetch, SystemRun,
    TAILSCALE_APP, node_pin,
};
use tauri::async_runtime::Mutex as AsyncMutex;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

/// One setup, service change or launch refresh at a time: two would write the same copy and
/// service over each other.
pub struct Turn(AsyncMutex<()>);

fn host(app: &AppHandle) -> Result<LocalHost, String> {
    let paths = app.path();
    let data_dir = paths.app_data_dir().map_err(|error| error.to_string())?;
    let bundled_cli = paths
        .resource_dir()
        .map_err(|error| error.to_string())?
        .join("cli");
    let home = paths.home_dir().map_err(|error| error.to_string())?;
    let shell = std::env::var_os("SHELL")
        .map(PathBuf::from)
        .filter(|shell| shell.is_absolute())
        .unwrap_or_else(|| PathBuf::from("/bin/zsh"));
    let pin = node_pin(std::env::consts::ARCH)
        .ok_or("This Mac’s processor has no Node build for the gots CLI.")?;
    Ok(LocalHost {
        data_dir,
        bundled_cli,
        home,
        shell,
        tar: PathBuf::from("/usr/bin/tar"),
        pin,
        tailscale_app: PathBuf::from(TAILSCALE_APP),
        run: Box::new(SystemRun),
        fetch: Box::new(SystemFetch),
        health_wait: Duration::from_secs(20),
    })
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn local_host_state(app: AppHandle) -> Result<HostState, String> {
    blocking(move || Ok(host(&app)?.state())).await
}

/// Makes this Mac a host and answers the address and key the page links. Each step it reaches is
/// sent as `local-host://step`.
#[tauri::command]
pub async fn local_host_setup(
    app: AppHandle,
    turn: State<'_, Turn>,
    tailscale: bool,
) -> Result<Linked, String> {
    let _turn = turn.0.lock().await;
    blocking(move || {
        let host = host(&app)?;
        host.setup(tailscale, &|step: Step| {
            let _ = app.emit("local-host://step", step);
        })
    })
    .await
}

/// Migrates a manually installed CLI to the app's copy, uninstalls the old package and puts a
/// `gots` shim on `PATH`. Each step it reaches is sent as `local-host://step`.
#[tauri::command]
pub async fn local_host_migrate(app: AppHandle, turn: State<'_, Turn>) -> Result<Linked, String> {
    let _turn = turn.0.lock().await;
    blocking(move || {
        let host = host(&app)?;
        host.migrate(&|step: MigrationStep| {
            let _ = app.emit("local-host://step", step);
        })
    })
    .await
}

/// Marks the migration done after the page linked its address and key.
#[tauri::command]
pub async fn local_host_migration_done(
    app: AppHandle,
    turn: State<'_, Turn>,
) -> Result<(), String> {
    let _turn = turn.0.lock().await;
    blocking(move || host(&app)?.migration_done()).await
}

#[tauri::command]
pub async fn local_host_service(
    app: AppHandle,
    turn: State<'_, Turn>,
    action: String,
) -> Result<(), String> {
    let action = Action::parse(&action).ok_or("Unknown service action.")?;
    let _turn = turn.0.lock().await;
    blocking(move || host(&app)?.service(action)).await
}

/// Asks for a folder in the Mac's own picker and adds it as a project. Answers the CLI's line, or
/// nothing when the picker was closed.
#[tauri::command]
pub async fn local_host_add_project(app: AppHandle) -> Result<Option<String>, String> {
    blocking(move || {
        let Some(picked) = app.dialog().file().blocking_pick_folder() else {
            return Ok(None);
        };
        let folder = picked.into_path().map_err(|error| error.to_string())?;
        host(&app)?.add_project(&folder).map(Some)
    })
    .await
}

/// At launch, a Mac that is a host gets the CLI and Node this build carries, and its service is
/// moved onto them. It waits for the window to settle first, and logs rather than asks.
pub fn start(app: &AppHandle) {
    app.manage(Turn(AsyncMutex::new(())));
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_secs(5));
        let turn = app.state::<Turn>();
        let _turn = tauri::async_runtime::block_on(turn.0.lock());
        match host(&app).and_then(|host| host.refresh()) {
            Ok(true) => log::info!("the gots CLI was moved onto this build"),
            Ok(false) => {}
            Err(error) => log::warn!("the gots CLI wasn't refreshed: {error}"),
        }
    });
}