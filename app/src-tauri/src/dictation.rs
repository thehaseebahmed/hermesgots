//! Hold to dictate and the Mac's own models, as commands the page calls and events the overlay hears.
//!
//! The engine (`gots-dictation`) hears and tidies; this file wires it to the app: the model card in
//! Settings, the composer's mic, the hold key, the overlay window at the bottom of the screen and the
//! clipboard. The overlay is a page of its own (`hold.html`) in a window that never takes focus: the
//! key's start and stop reach it as events, it records and shows the take, and it hands the finished
//! words back to `hold_deliver`, which copies them and pastes them into the app in front.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use base64::Engine as _;
use gots_dictation::hold::Action;
use gots_dictation::overlay::{Frame, Frames, PAGE_INSET, Placement};
use gots_dictation::room::Memory;
use gots_dictation::settings::{HoldSettings, Look, SettingsFile};
use gots_dictation::{Cleaned, Dictation, ModelsState, Tested};
use serde::Serialize;
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Runtime, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

pub const OVERLAY: &str = "hold";
/// The gap between the overlay's card and the Dock where it starts, in points.
const DOCK_GAP: f64 = 12.0;
/// Tells the overlay and Settings that a look was resized or made more or less transparent.
const FRAMES: &str = "hold://frames";

pub struct State {
    pub dictation: Arc<Dictation>,
    pub settings: SettingsFile,
    pub overlay: Mutex<Overlay>,
    overlay_file: PathBuf,
}

/// The overlay as it stands: what the person left it at, the look it shows, where its card's bottom
/// centre is while it shows, and where the page says its card is, in CSS pixels, so a press can be
/// told to be on it.
#[derive(Debug, Clone, Copy)]
pub struct Overlay {
    pub placement: Placement,
    look: Look,
    anchor: Option<(f64, f64)>,
    card: Option<(f64, f64, f64, f64)>,
    /// The anchor and zoom a drag started from.
    start: Option<((f64, f64), f64)>,
}

impl Overlay {
    fn frame(&self) -> Frame {
        self.placement.frames.of(self.look)
    }

    /// The card on screen, for the tap.
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    fn on_screen(&self) -> Option<crate::mac::Card> {
        let (anchor, (x, y, width, height)) = (self.anchor?, self.card?);
        let frame = self.frame();
        let (left, top) = frame.origin(anchor);
        Some(crate::mac::Card {
            x: left + x * frame.zoom,
            y: top + y * frame.zoom,
            width: width * frame.zoom,
            height: height * frame.zoom,
        })
    }
}

/// Stands the overlay's window for a frame, its card's bottom centre at `anchor`. Never called with
/// the overlay's lock held: a window call waits on the main thread, where a sync command like
/// `hold_card` would be waiting on that lock.
fn stand<R: Runtime>(
    window: &WebviewWindow<R>,
    frame: Frame,
    anchor: (f64, f64),
) -> tauri::Result<()> {
    let (width, height) = frame.size();
    let (x, y) = frame.origin(anchor);
    window.set_size(LogicalSize::new(width, height))?;
    window.set_zoom(frame.zoom)?;
    window.set_position(LogicalPosition::new(x, y))
}

fn read_placement(path: &PathBuf) -> Placement {
    std::fs::read(path)
        .map(|bytes| Placement::parse(&bytes))
        .unwrap_or_default()
}

fn write_placement(path: &PathBuf, placement: &Placement) {
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Ok(bytes) = serde_json::to_vec(placement)
        && let Err(error) = std::fs::write(path, bytes)
    {
        log::warn!("couldn't keep the overlay's place: {error}");
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct HoldEvent {
    action: &'static str,
    settings: HoldSettings,
    /// On a start, the app the words would be pasted into; none where they'd stay on the clipboard.
    target: Option<Target>,
    frames: Frames,
}

/// The app a take's words would be pasted into: its name and its icon as a PNG data URL.
#[derive(Clone, Serialize)]
pub struct Target {
    pub name: String,
    pub icon: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Availability {
    available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    problem: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Delivered {
    copied: bool,
    pasted: bool,
}

#[derive(Serialize)]
pub struct Heard {
    text: String,
}

/// What Windows says of its own memory, in bytes: what is free, and the total.
#[cfg(target_os = "windows")]
fn windows_memory() -> Option<(u64, u64)> {
    use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    let mut status = MEMORYSTATUSEX {
        dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
        dwMemoryLoad: 0,
        ullTotalPhys: 0,
        ullAvailPhys: 0,
        ullTotalPageFile: 0,
        ullAvailPageFile: 0,
        ullTotalVirtual: 0,
        ullAvailVirtual: 0,
        ullAvailExtendedVirtual: 0,
    };
    // SAFETY: `status` is a live structure of the size its own `dwLength` names, and the call writes
    // nothing outside it.
    let answered = unsafe { GlobalMemoryStatusEx(&mut status) };
    (answered != 0).then(|| (status.ullAvailPhys, status.ullTotalPhys))
}

#[cfg(target_os = "windows")]
fn total_memory() -> u64 {
    windows_memory().map(|(_, total)| total).unwrap_or(0)
}

#[cfg(not(target_os = "windows"))]
fn total_memory() -> u64 {
    std::process::Command::new("sysctl")
        .args(["-n", "hw.memsize"])
        .output()
        .ok()
        .and_then(|out| String::from_utf8(out.stdout).ok())
        .and_then(|text| text.trim().parse().ok())
        .unwrap_or(0)
}

/// What Windows says is free. It reports no pressure level an app may read, so the free bytes alone
/// decide, and anything unreadable is no room, which keeps one model in memory at a time (ADR 0347).
#[cfg(target_os = "windows")]
fn memory(_total: u64) -> Memory {
    windows_memory()
        .map(|(available, _)| Memory::from_windows(available))
        .unwrap_or_default()
}

/// What the kernel says is free: the percentage `memory_pressure` prints, and whether it has asked apps
/// to give memory back. Anything unreadable is no room, which keeps one model in memory at a time.
#[cfg(not(target_os = "windows"))]
fn memory(total: u64) -> Memory {
    std::process::Command::new("sysctl")
        .args([
            "-n",
            "kern.memorystatus_level",
            "kern.memorystatus_vm_pressure_level",
        ])
        .output()
        .ok()
        .and_then(|out| String::from_utf8(out.stdout).ok())
        .map(|printed| Memory::from_sysctl(&printed, total))
        .unwrap_or_default()
}

/// Where `libLiteRt` and its Metal accelerator are: the bundle's Frameworks, or `src-tauri/lib` (or
/// `GOTS_LITERT_DIR`) while developing.
fn runtime_dir<R: Runtime>(app: &AppHandle<R>) -> PathBuf {
    if let Some(dir) = std::env::var_os("GOTS_LITERT_DIR") {
        return PathBuf::from(dir);
    }
    if cfg!(debug_assertions) {
        return PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("lib");
    }
    // The Mac's bundle puts the dylibs in `Contents/Frameworks`; a Windows bundle carries them in
    // `lib/` beside the installed exe (`tauri.windows.conf.json`'s resources).
    #[cfg(target_os = "macos")]
    const RUNTIME: &str = "../Frameworks";
    #[cfg(target_os = "windows")]
    const RUNTIME: &str = "lib";
    app.path()
        .resource_dir()
        .map(|resources| resources.join(RUNTIME))
        .unwrap_or_else(|_| PathBuf::from("."))
}

pub fn state<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<State> {
    let data = app.path().app_data_dir()?;
    let config = app.path().app_config_dir()?;
    let total = total_memory();
    let dictation = Dictation::new(data.join("models"), runtime_dir(app), total)
        .with_memory(move || memory(total));
    // Apple Speech's helper is the `gots-speech` sidecar, which Tauri puts beside the app's own
    // binary in a bundle and in a development build alike.
    #[cfg(target_os = "macos")]
    let dictation = match std::env::current_exe() {
        Ok(exe) => dictation.with_apple(
            exe.with_file_name("gots-speech"),
            std::env::temp_dir().join("gots-speech"),
        ),
        Err(_) => dictation,
    };
    let overlay_file = config.join("hold-overlay.json");
    Ok(State {
        dictation: Arc::new(dictation),
        settings: SettingsFile::new(config.join("hold.json")),
        overlay: Mutex::new(Overlay {
            placement: read_placement(&overlay_file),
            look: Look::default(),
            anchor: None,
            card: None,
            start: None,
        }),
        overlay_file,
    })
}

/// Makes the overlay window, hidden, and starts listening for the key when hold to dictate is on.
pub fn setup<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let frame = app.state::<State>().overlay.lock().unwrap().frame();
    let (width, height) = frame.size();
    let overlay = WebviewWindowBuilder::new(app, OVERLAY, WebviewUrl::App("hold.html".into()))
        .title("Gots dictation")
        .inner_size(width, height)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .visible(false)
        .build()?;
    // Always on top and never focusable are the window's above, on either system. What is left is
    // Windows' own: the overlay takes no click, so a press on it reaches the app in front and Gots
    // never becomes the active app. The app being dictated into keeps the caret the words are
    // pasted at (ADR 0347).
    #[cfg(target_os = "windows")]
    overlay.set_ignore_cursor_events(true)?;
    overlay.set_zoom(frame.zoom)?;
    let settings = app.state::<State>().settings.read();
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        let handle = app.clone();
        let dragging = app.clone();
        crate::mac::listen(
            move |action| on_action(&handle, action),
            move |dragged| on_drag(&dragging, dragged),
        );
        crate::mac::set_key(listened(&settings));
        let dictation = app.state::<State>().dictation.clone();
        crate::mac::on_memory_pressure(move || dictation.release());
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let _ = settings;
    Ok(())
}

/// The key moved: the overlay is shown before it is told to start, so its first frames are drawn.
fn on_action<R: Runtime>(app: &AppHandle<R>, action: Action) {
    let settings = app.state::<State>().settings.read();
    // Asked before the overlay shows, though it never takes focus, so the answer is the app the
    // person was typing in.
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    let target = matches!(action, Action::Start)
        .then(crate::mac::target)
        .flatten();
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let target: Option<Target> = None;
    let name = match action {
        Action::Start => {
            if let Err(error) = show_overlay(app, true) {
                log::warn!("couldn't show the dictation overlay: {error}");
            }
            "start"
        }
        Action::Stop => "stop",
        Action::Cancel => "cancel",
    };
    let frames = app
        .state::<State>()
        .overlay
        .lock()
        .unwrap()
        .placement
        .frames;
    let _ = app.emit_to(
        OVERLAY,
        "hold://action",
        HoldEvent {
            action: name,
            settings,
            target,
            frames,
        },
    );
}

/// A card dragged or resized from a corner: the window follows the pointer, or grows and shrinks
/// about its bottom centre; letting go keeps where it is and its size for the next take.
#[cfg(any(target_os = "macos", target_os = "windows"))]
fn on_drag<R: Runtime>(app: &AppHandle<R>, dragged: crate::mac::Dragged) {
    let Some(window) = app.get_webview_window(OVERLAY) else {
        return;
    };
    let state = app.state::<State>();
    // The window is moved with the lock let go (`stand`).
    let mut guard = state.overlay.lock().unwrap();
    let overlay = &mut *guard;
    let Some(anchor) = overlay.anchor else {
        return;
    };
    let mut frame = overlay.frame();
    let (from, from_zoom) = *overlay.start.get_or_insert((anchor, frame.zoom));
    let mut resized = false;
    let mut anchor = anchor;
    match dragged.drag {
        crate::mac::Drag::Move => anchor = (from.0 + dragged.dx, from.1 + dragged.dy),
        crate::mac::Drag::Resize { side, rise } => {
            let (width, height) = overlay.card.map_or(
                (
                    gots_dictation::overlay::PAGE_WIDTH - 2.0 * PAGE_INSET,
                    gots_dictation::overlay::PAGE_HEIGHT - 2.0 * PAGE_INSET,
                ),
                |(_, _, width, height)| (width, height),
            );
            frame.zoom = gots_dictation::overlay::zoom_after(
                from_zoom,
                width * from_zoom,
                height * from_zoom,
                (side, rise),
                dragged.dx,
                dragged.dy,
            );
            overlay.placement.frames.set(overlay.look, frame);
            resized = true;
        }
    }
    overlay.anchor = Some(anchor);
    crate::mac::set_card(overlay.on_screen());
    let kept = dragged.done.then(|| {
        overlay.start = None;
        overlay.placement.anchor = Some(anchor);
        overlay.placement
    });
    drop(guard);
    if resized {
        let _ = stand(&window, frame, anchor);
    } else {
        let (x, y) = frame.origin(anchor);
        let _ = window.set_position(LogicalPosition::new(x, y));
    }
    if let Some(placement) = kept {
        write_placement(&state.overlay_file, &placement);
        let _ = app.emit(FRAMES, placement.frames);
    }
}

/// A screen's work area in points: its left, top, width and height.
fn work_area(monitor: &tauri::Monitor) -> (f64, f64, f64, f64) {
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    (
        area.position.x as f64 / scale,
        area.position.y as f64 / scale,
        area.size.width as f64 / scale,
        area.size.height as f64 / scale,
    )
}

/// Shows the overlay where it was left, or at the bottom centre of the screen the pointer is on, or
/// hides it; never focused.
fn show_overlay<R: Runtime>(app: &AppHandle<R>, visible: bool) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window(OVERLAY) else {
        return Ok(());
    };
    let state = app.state::<State>();
    if visible {
        // Read and written in two short holds, with the monitor and window calls between them
        // (`stand`).
        let look = state.settings.read().look;
        let placement = state.overlay.lock().unwrap().placement;
        let frame = placement.frames.of(look);
        // A place on a screen that is gone is forgotten for the bottom centre of this one.
        let saved = match placement.anchor {
            Some(at) => app
                .available_monitors()?
                .iter()
                .any(|monitor| {
                    let (x, y, width, height) = work_area(monitor);
                    at.0 >= x && at.0 <= x + width && at.1 >= y && at.1 <= y + height
                })
                .then_some(at),
            None => None,
        };
        let anchor = match saved {
            Some(at) => Some(at),
            None => {
                let pointer = app.cursor_position().ok();
                let monitor = match pointer {
                    Some(at) => app.monitor_from_point(at.x, at.y)?,
                    None => None,
                }
                .or(app.primary_monitor()?);
                monitor.map(|monitor| {
                    let (x, y, width, height) = work_area(&monitor);
                    // The page's own inset under the card is on screen too, so it is the least gap.
                    let gap = DOCK_GAP.max(PAGE_INSET * frame.zoom);
                    (x + width / 2.0, y + height - gap)
                })
            }
        };
        if let Some(anchor) = anchor {
            stand(&window, frame, anchor)?;
        }
        let mut overlay = state.overlay.lock().unwrap();
        overlay.look = look;
        overlay.anchor = anchor;
        overlay.start = None;
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        crate::mac::set_card(overlay.on_screen());
    } else {
        let mut overlay = state.overlay.lock().unwrap();
        overlay.anchor = None;
        overlay.start = None;
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        crate::mac::set_card(None);
    }
    // Floating the overlay is the Mac's, because it is its own `NSWindow` that becomes a panel above
    // every Space. Windows' overlay is built with those flags, so showing or hiding it is all that is
    // left there.
    #[cfg(target_os = "macos")]
    {
        let ns_window = window.ns_window()? as usize;
        app.run_on_main_thread(move || {
            crate::mac::float(ns_window as *mut std::ffi::c_void, visible)
        })?;
    }
    #[cfg(not(target_os = "macos"))]
    if visible {
        window.show()?;
    } else {
        window.hide()?;
    }
    Ok(())
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub fn dictation_available(state: tauri::State<'_, State>) -> Availability {
    let problem = state.dictation.problem();
    Availability {
        available: state.dictation.available(),
        problem,
    }
}

#[tauri::command]
pub fn dictation_state(state: tauri::State<'_, State>) -> ModelsState {
    state.dictation.store.state()
}

/// Downloads a model, answering once it is verified or with why it failed. The page polls
/// `dictation_state` for the percent meanwhile.
#[tauri::command]
pub async fn dictation_download(
    state: tauri::State<'_, State>,
    model: String,
) -> Result<(), String> {
    let dictation = state.dictation.clone();
    blocking(move || dictation.store.download(&model, |_| {})).await
}

#[tauri::command]
pub fn dictation_remove(state: tauri::State<'_, State>, model: String) -> Result<(), String> {
    if model == gots_dictation::catalogue::SMART_ID
        || gots_dictation::catalogue::engine_of(&model).is_some()
        || state
            .dictation
            .store
            .selected()
            .is_some_and(|one| one.id == model)
    {
        state.dictation.release();
    }
    state.dictation.store.remove(&model)
}

#[tauri::command]
pub fn dictation_select(state: tauri::State<'_, State>, model: String) -> Result<(), String> {
    state.dictation.store.select(&model)
}

#[tauri::command]
pub fn dictation_set_cleanup(state: tauri::State<'_, State>, mode: String) -> Result<(), String> {
    state.dictation.store.set_cleanup(&mode)
}

/// Developer › Dictation › Smart Cleanup, which the page owns and this side obeys.
#[tauri::command]
pub fn dictation_set_smart_switch(state: tauri::State<'_, State>, on: bool) -> Result<(), String> {
    state.dictation.store.set_smart_switch(on)
}

/// Developer › Dictation › Smart model, mirrored like the switch. The engine left behind is released
/// off this thread: a take being tidied holds it until it is done.
#[tauri::command]
pub fn dictation_set_smart_engine(
    state: tauri::State<'_, State>,
    engine: String,
) -> Result<(), String> {
    if state.dictation.store.set_smart_engine(&engine)? {
        let dictation = state.dictation.clone();
        std::thread::spawn(move || dictation.release_left_engine());
    }
    Ok(())
}

/// Hears one piece: `wav` is base64 of a 16 kHz mono 16-bit WAV.
#[tauri::command]
pub async fn dictation_transcribe(
    state: tauri::State<'_, State>,
    wav: String,
) -> Result<Heard, String> {
    let dictation = state.dictation.clone();
    blocking(move || {
        dictation
            .transcribe_wav(&wav_bytes(&wav)?)
            .map(|text| Heard { text })
    })
    .await
}

#[tauri::command]
pub async fn dictation_clean(
    state: tauri::State<'_, State>,
    text: String,
) -> Result<Cleaned, String> {
    let dictation = state.dictation.clone();
    blocking(move || Ok(dictation.clean(&text))).await
}

/// Developer › Dictation test: one sample's words through one Smart engine, whichever Smart is on.
#[tauri::command]
pub async fn dictation_test_clean(
    state: tauri::State<'_, State>,
    engine: String,
    text: String,
) -> Result<Tested, String> {
    let dictation = state.dictation.clone();
    blocking(move || dictation.test_clean(&engine, &text)).await
}

/// Developer › Dictation test: one sample's audio through one transcription model.
#[tauri::command]
pub async fn dictation_test_hear(
    state: tauri::State<'_, State>,
    model: String,
    wav: String,
) -> Result<Tested, String> {
    let dictation = state.dictation.clone();
    blocking(move || dictation.test_hear(&model, &wav_bytes(&wav)?)).await
}

/// The test stopped or finished, so the models it alone used leave memory.
#[tauri::command]
pub async fn dictation_test_done(state: tauri::State<'_, State>) -> Result<(), String> {
    let dictation = state.dictation.clone();
    blocking(move || {
        dictation.test_done();
        Ok(())
    })
    .await
}

fn wav_bytes(wav: &str) -> Result<Vec<u8>, String> {
    base64::engine::general_purpose::STANDARD
        .decode(wav.trim())
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn hold_settings(state: tauri::State<'_, State>) -> HoldSettings {
    state.settings.read()
}

#[tauri::command]
pub fn hold_set_settings(
    state: tauri::State<'_, State>,
    settings: HoldSettings,
) -> Result<(), String> {
    settings.key.combo()?;
    state.settings.write(&settings)?;
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    crate::mac::set_key(listened(&settings));
    if !settings.enabled {
        state.dictation.release();
    }
    Ok(())
}

/// What the tap listens for: the saved shortcut while hold to dictate is on.
#[cfg(any(target_os = "macos", target_os = "windows"))]
fn listened(settings: &HoldSettings) -> Option<gots_dictation::hold::Combo> {
    settings
        .enabled
        .then(|| settings.key.combo().ok())
        .flatten()
}

/// While Settings records a new shortcut, the old one starts nothing, so pressing it to replace it
/// doesn't open the overlay.
#[tauri::command]
pub fn hold_recording(state: tauri::State<'_, State>, recording: bool) {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    crate::mac::set_key(if recording {
        None
    } else {
        listened(&state.settings.read())
    });
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let _ = (state, recording);
}

#[tauri::command]
pub fn hold_permissions() -> serde_json::Value {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    return serde_json::to_value(crate::mac::permissions()).unwrap_or_default();
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    serde_json::json!({ "accessibility": false, "inputMonitoring": false })
}

#[tauri::command]
pub fn hold_request_permission(which: String) {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    crate::mac::request(&which);
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let _ = which;
}

/// Quits and opens Gots again, for an Input Monitoring grant macOS only hands a new launch.
#[tauri::command]
pub fn hold_restart<R: Runtime>(app: AppHandle<R>) {
    app.restart();
}

/// Where the page drew its card, in CSS pixels from the overlay's top left, so a press on it drags it.
#[tauri::command]
pub fn hold_card(state: tauri::State<'_, State>, x: f64, y: f64, width: f64, height: f64) {
    let mut overlay = state.overlay.lock().unwrap();
    overlay.card = (width > 0.0 && height > 0.0).then_some((x, y, width, height));
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    if overlay.anchor.is_some() {
        crate::mac::set_card(overlay.on_screen());
    }
}

/// Each look's size and transparency, for Settings' Resize.
#[tauri::command]
pub fn hold_frames(state: tauri::State<'_, State>) -> Frames {
    state.overlay.lock().unwrap().placement.frames
}

/// Keeps a look's size and transparency from Settings. An overlay showing that look takes them at
/// once, about its card's bottom centre.
#[tauri::command]
pub fn hold_set_frame<R: Runtime>(app: AppHandle<R>, look: Look, frame: Frame) {
    let state = app.state::<State>();
    let (placement, standing) = {
        let mut overlay = state.overlay.lock().unwrap();
        overlay.placement.frames.set(look, frame);
        let standing = overlay.anchor.filter(|_| overlay.look == look);
        #[cfg(any(target_os = "macos", target_os = "windows"))]
        if standing.is_some() {
            crate::mac::set_card(overlay.on_screen());
        }
        (overlay.placement, standing)
    };
    write_placement(&state.overlay_file, &placement);
    let _ = app.emit(FRAMES, placement.frames);
    if let (Some(anchor), Some(window)) = (standing, app.get_webview_window(OVERLAY))
        && let Err(error) = stand(&window, placement.frames.of(look), anchor)
    {
        log::warn!("couldn't resize the dictation overlay: {error}");
    }
}

#[tauri::command]
pub fn hold_overlay<R: Runtime>(app: AppHandle<R>, visible: bool) -> Result<(), String> {
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    if !visible {
        crate::mac::take_over();
    }
    show_overlay(&app, visible).map_err(|error| error.to_string())
}

/// Copies a finished take's words, then pastes them into the app in front when it is another
/// program's window and the system allows the key — which is what Accessibility is on the Mac, and
/// the focus alone on Windows; otherwise they stay on the clipboard.
#[tauri::command]
pub async fn hold_deliver<R: Runtime>(
    app: AppHandle<R>,
    text: String,
) -> Result<Delivered, String> {
    if text.trim().is_empty() {
        return Ok(Delivered {
            copied: false,
            pasted: false,
        });
    }
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    {
        let (send, receive) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let _ = send.send(crate::mac::copy(&text));
        })
        .map_err(|error| error.to_string())?;
        let copied = blocking(move || receive.recv().map_err(|error| error.to_string())).await?;
        if !copied {
            return Ok(Delivered {
                copied,
                pasted: false,
            });
        }
        // The pasteboard is read by the app that pastes, a moment after it changes.
        let pasted = blocking(|| {
            std::thread::sleep(std::time::Duration::from_millis(40));
            Ok(crate::mac::paste_if_focused())
        })
        .await?;
        Ok(Delivered { copied, pasted })
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = app;
        Ok(Delivered {
            copied: false,
            pasted: false,
        })
    }
}
