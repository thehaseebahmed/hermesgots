//! The parts of hold to dictate only macOS can do: hear the dictation key held in any app, keep the
//! overlay above everything without taking focus, let the person drag it or a corner of it, and put a
//! take's words on the clipboard and paste them where the person was typing.
//!
//! The overlay window never takes a click, so pressing it can't make Gots the active app and take
//! focus from the app being typed in. Its card is dragged through the same tap instead: a press on
//! the card is kept from every app and its moves are handed to `dictation.rs`. That needs the active
//! tap, so without Accessibility the card stays where it is.
//!
//! The shortcut, and Escape while a take runs, are heard through a Quartz event tap: an active one where Accessibility is allowed, so
//! the shortcut's own key can be kept from the app in front, and a listen-only one where only Input
//! Monitoring is. Pasting is a synthetic ⌘V, which needs Accessibility. Neither is granted silently:
//! without them the key does nothing and a take stays on the clipboard.

use std::ffi::c_void;
use std::sync::Mutex;
use std::sync::atomic::{AtomicPtr, Ordering};
use std::time::{Duration, Instant};

use core_foundation::base::TCFType;
use core_foundation::boolean::CFBoolean;
use core_foundation::dictionary::CFDictionary;
use core_foundation::string::CFString;
use gots_dictation::hold::{Action, Combo, Event, Hold, KeyEvent, Matcher};
use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString, NSWindow, NSWindowCollectionBehavior};
use objc2_foundation::NSString;

type CFTypeRef = *const c_void;
type CFMachPortRef = *mut c_void;
type CFRunLoopSourceRef = *mut c_void;
type CGEventRef = *mut c_void;
type CGEventTapProxy = *mut c_void;
type AXUIElementRef = *mut c_void;

type TapCallback = extern "C" fn(CGEventTapProxy, u32, CGEventRef, *mut c_void) -> CGEventRef;

const SESSION_TAP: u32 = 1;
const HEAD_INSERT: u32 = 0;
const LISTEN_ONLY: u32 = 1;
const ACTIVE: u32 = 0;
const LEFT_MOUSE_DOWN: u32 = 1;
const LEFT_MOUSE_UP: u32 = 2;
const LEFT_MOUSE_DRAGGED: u32 = 6;
const KEY_DOWN: u32 = 10;
const KEY_UP: u32 = 11;
const AUTOREPEAT_FIELD: u32 = 8;
const FLAGS_CHANGED: u32 = 12;
const TAP_DISABLED_BY_TIMEOUT: u32 = 0xFFFF_FFFE;
const TAP_DISABLED_BY_USER_INPUT: u32 = 0xFFFF_FFFF;
const KEYCODE_FIELD: u32 = 9;
const KEY_V: u16 = 9;
const KEY_COMMAND: u16 = 55;
const FLAG_COMMAND: u64 = 0x0010_0000;
/// `kCGEventSourceStatePrivate`: a source whose keys don't join the keyboard's shared state.
const SOURCE_PRIVATE: i32 = -1;
const AX_ERROR_SUCCESS: i32 = 0;

#[link(name = "ApplicationServices", kind = "framework")]
unsafe extern "C" {
    fn CGEventTapCreate(
        tap: u32,
        place: u32,
        options: u32,
        events_of_interest: u64,
        callback: TapCallback,
        user_info: *mut c_void,
    ) -> CFMachPortRef;
    fn CGEventTapEnable(tap: CFMachPortRef, enable: bool);
    fn CGEventGetIntegerValueField(event: CGEventRef, field: u32) -> i64;
    fn CGEventGetFlags(event: CGEventRef) -> u64;
    fn CGEventGetLocation(event: CGEventRef) -> Point;
    fn CGEventSourceCreate(state: i32) -> *mut c_void;
    fn CGEventCreateKeyboardEvent(source: *const c_void, keycode: u16, down: bool) -> CGEventRef;
    fn CGEventSetFlags(event: CGEventRef, flags: u64);
    fn CGEventPost(tap: u32, event: CGEventRef);
    fn CGPreflightListenEventAccess() -> bool;
    fn CGRequestListenEventAccess() -> bool;
    fn AXIsProcessTrusted() -> bool;
    fn AXIsProcessTrustedWithOptions(options: CFTypeRef) -> bool;
    fn AXUIElementCreateSystemWide() -> AXUIElementRef;
    fn AXUIElementCopyAttributeValue(
        element: AXUIElementRef,
        attribute: CFTypeRef,
        value: *mut CFTypeRef,
    ) -> i32;
}

#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    fn CFMachPortCreateRunLoopSource(
        allocator: *const c_void,
        port: CFMachPortRef,
        order: isize,
    ) -> CFRunLoopSourceRef;
    fn CFRunLoopGetCurrent() -> *mut c_void;
    fn CFRunLoopAddSource(run_loop: *mut c_void, source: CFRunLoopSourceRef, mode: CFTypeRef);
    fn CFRunLoopRun();
    fn CFRunLoopRunInMode(mode: CFTypeRef, seconds: f64, return_after_source: bool) -> i32;
    fn CFRunLoopRemoveSource(run_loop: *mut c_void, source: CFRunLoopSourceRef, mode: CFTypeRef);
    fn CFMachPortInvalidate(port: CFMachPortRef);
    fn CFRelease(object: CFTypeRef);
    static kCFRunLoopCommonModes: CFTypeRef;
    static kCFRunLoopDefaultMode: CFTypeRef;
}

/// A point on the screens in global points, from the top left of the main display: where a mouse
/// event is, and how Tauri's logical positions count on macOS.
#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

pub use gots_dictation::overlay::{Card, Drag};

/// What the tap tells `dictation.rs` while a card is dragged: how far from the press, and whether
/// the button is up, which ends it.
pub struct Dragged {
    pub drag: Drag,
    pub dx: f64,
    pub dy: f64,
    pub done: bool,
}

type OnDrag = Box<dyn Fn(Dragged) + Send>;
static CARD: Mutex<Option<Card>> = Mutex::new(None);
static DRAGGING: Mutex<Option<(Drag, Point)>> = Mutex::new(None);
static ON_DRAG: Mutex<Option<OnDrag>> = Mutex::new(None);
static ACTIVE_TAP: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Where the card is now, or none once the overlay hides.
pub fn set_card(card: Option<Card>) {
    *CARD.lock().unwrap() = card;
    if card.is_none() {
        *DRAGGING.lock().unwrap() = None;
    }
}

/// A mouse event the tap heard: kept from every app while it presses or drags the card.
fn on_mouse(kind: u32, event: CGEventRef) -> bool {
    if !ACTIVE_TAP.load(Ordering::SeqCst) {
        return false;
    }
    let at = unsafe { CGEventGetLocation(event) };
    let mut dragging = DRAGGING.lock().unwrap();
    let report = match (kind, *dragging) {
        (LEFT_MOUSE_DOWN, _) => {
            let card = *CARD.lock().unwrap();
            *dragging = card
                .and_then(|card| gots_dictation::overlay::drag_at(card, at.x, at.y))
                .map(|drag| (drag, at));
            return dragging.is_some();
        }
        (LEFT_MOUSE_DRAGGED | LEFT_MOUSE_UP, Some((drag, from))) => Dragged {
            drag,
            dx: at.x - from.x,
            dy: at.y - from.y,
            done: kind == LEFT_MOUSE_UP,
        },
        _ => return false,
    };
    if report.done {
        *dragging = None;
    }
    drop(dragging);
    if let Some(on) = ON_DRAG.lock().unwrap().as_ref() {
        on(report);
    }
    true
}

/// What the person has allowed: Accessibility pastes (and hears the key), Input Monitoring hears it.
#[derive(Debug, Clone, Copy, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Permissions {
    pub accessibility: bool,
    pub input_monitoring: bool,
}

/// Accessibility is read live; Input Monitoring is answered once a launch, so a grant made while
/// Gots runs only counts after a restart (System Settings offers Quit & Reopen for it). Accessibility
/// lets the tap hear every app on its own, so with it Input Monitoring is never asked for.
pub fn permissions() -> Permissions {
    unsafe {
        let accessibility = AXIsProcessTrusted();
        Permissions {
            accessibility,
            input_monitoring: accessibility || CGPreflightListenEventAccess(),
        }
    }
}

/// Asks macOS for a permission: its own prompt the first time, System Settings after that.
pub fn request(which: &str) {
    match which {
        "accessibility" => {
            let key = CFString::from_static_string("AXTrustedCheckOptionPrompt");
            let options = CFDictionary::from_CFType_pairs(&[(
                key.as_CFType(),
                CFBoolean::true_value().as_CFType(),
            )]);
            if !unsafe { AXIsProcessTrustedWithOptions(options.as_concrete_TypeRef() as CFTypeRef) }
            {
                open_settings("Privacy_Accessibility");
            }
        }
        "inputMonitoring" if !unsafe { CGRequestListenEventAccess() } => {
            open_settings("Privacy_ListenEvent");
        }
        _ => {}
    }
}

fn open_settings(anchor: &str) {
    let url = format!("x-apple.systempreferences:com.apple.preference.security?{anchor}");
    let _ = std::process::Command::new("open").arg(url).spawn();
}

/// The shortcut being listened for, and the hold it is part of, shared with the tap's callback.
struct Listening {
    combo: Option<Combo>,
    matcher: Matcher,
    hold: Hold,
}

static LISTENING: Mutex<Listening> = Mutex::new(Listening {
    combo: None,
    matcher: Matcher::new(),
    hold: Hold::new(),
});
static CLOCK: std::sync::OnceLock<std::thread::Thread> = std::sync::OnceLock::new();
static TAP: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
type OnAction = Box<dyn Fn(Action) + Send>;
static ON_ACTION: Mutex<Option<OnAction>> = Mutex::new(None);

fn act(action: Option<Action>) {
    if let Some(action) = action
        && let Some(on) = ON_ACTION.lock().unwrap().as_ref()
    {
        on(action);
    }
}

extern "C" fn on_event(
    _proxy: CGEventTapProxy,
    kind: u32,
    event: CGEventRef,
    _info: *mut c_void,
) -> CGEventRef {
    if kind == TAP_DISABLED_BY_TIMEOUT || kind == TAP_DISABLED_BY_USER_INPUT {
        let tap = TAP.load(Ordering::SeqCst);
        if !tap.is_null() {
            unsafe { CGEventTapEnable(tap, true) };
        }
        return event;
    }
    if matches!(kind, LEFT_MOUSE_DOWN | LEFT_MOUSE_DRAGGED | LEFT_MOUSE_UP) {
        return if on_mouse(kind, event) {
            std::ptr::null_mut()
        } else {
            event
        };
    }
    let (action, swallow) = {
        let mut listening = LISTENING.lock().unwrap();
        let Listening {
            combo,
            matcher,
            hold,
        } = &mut *listening;
        let Some(combo) = combo.as_ref() else {
            return event;
        };
        let keycode = unsafe { CGEventGetIntegerValueField(event, KEYCODE_FIELD) };
        let flags = unsafe { CGEventGetFlags(event) };
        let key_event = match kind {
            FLAGS_CHANGED => KeyEvent::Flags { keycode, flags },
            KEY_DOWN => KeyEvent::Down {
                keycode,
                repeat: unsafe { CGEventGetIntegerValueField(event, AUTOREPEAT_FIELD) } != 0,
            },
            KEY_UP => KeyEvent::Up { keycode },
            _ => return event,
        };
        let heard = matcher.on(combo, key_event, flags);
        // Escape is the app's unless it ends a take; then the app never sees it.
        let ends = heard.event == Some(Event::Escape) && hold.escape_ends();
        let action = heard.event.and_then(|heard| hold.on(heard, Instant::now()));
        (action, heard.swallow || ends)
    };
    act(action);
    // An active tap keeps the shortcut's own key from the app in front; a listen-only one can't.
    if swallow {
        return std::ptr::null_mut();
    }
    event
}

/// How often a tap that can't be made yet, or only listens, is tried again.
const RETRY: Duration = Duration::from_secs(3);

/// Makes the tap: active where Accessibility is allowed, else listen-only. Null while neither works.
fn make_tap() -> (CFMachPortRef, bool) {
    let make = |option| unsafe {
        CGEventTapCreate(
            SESSION_TAP,
            HEAD_INSERT,
            option,
            (1 << KEY_DOWN)
                | (1 << KEY_UP)
                | (1 << FLAGS_CHANGED)
                | (1 << LEFT_MOUSE_DOWN)
                | (1 << LEFT_MOUSE_DRAGGED)
                | (1 << LEFT_MOUSE_UP),
            on_event,
            std::ptr::null_mut(),
        )
    };
    if unsafe { AXIsProcessTrusted() } {
        let tap = make(ACTIVE);
        if !tap.is_null() {
            return (tap, true);
        }
    }
    (make(LISTEN_ONLY), false)
}

/// Listens for the dictation key in every app, on a thread of its own, from now until the app quits;
/// `set_key` says which key (or none). The tap is made again every few seconds until macOS allows it,
/// and a listen-only tap is swapped for an active one once Accessibility is granted. A listen-only
/// tap made before Input Monitoring is granted hears only Gots's own windows, and keeps doing so
/// until a restart: that grant is read once a launch.
pub fn listen(
    on_action: impl Fn(Action) + Send + 'static,
    on_drag: impl Fn(Dragged) + Send + 'static,
) {
    *ON_ACTION.lock().unwrap() = Some(Box::new(on_action));
    *ON_DRAG.lock().unwrap() = Some(Box::new(on_drag));
    std::thread::Builder::new()
        .name("gots-hold-key".into())
        .spawn(|| unsafe {
            let run_loop = CFRunLoopGetCurrent();
            loop {
                let (tap, active) = make_tap();
                if tap.is_null() {
                    std::thread::sleep(RETRY);
                    continue;
                }
                let source = CFMachPortCreateRunLoopSource(std::ptr::null(), tap, 0);
                CFRunLoopAddSource(run_loop, source, kCFRunLoopCommonModes);
                TAP.store(tap, Ordering::SeqCst);
                ACTIVE_TAP.store(active, Ordering::SeqCst);
                CGEventTapEnable(tap, true);
                if active {
                    CFRunLoopRun();
                    continue;
                }
                // Listen-only: run in slices, and trade the tap up once Accessibility is allowed. A
                // slice runs before every check, so a Mac that trusts the app yet refuses an active
                // tap rebuilds it once a slice rather than in a busy loop.
                loop {
                    CFRunLoopRunInMode(kCFRunLoopDefaultMode, RETRY.as_secs_f64(), false);
                    if AXIsProcessTrusted() {
                        break;
                    }
                }
                TAP.store(std::ptr::null_mut(), Ordering::SeqCst);
                ACTIVE_TAP.store(false, Ordering::SeqCst);
                CGEventTapEnable(tap, false);
                CFRunLoopRemoveSource(run_loop, source, kCFRunLoopCommonModes);
                CFMachPortInvalidate(tap);
                CFRelease(source);
                CFRelease(tap);
            }
        })
        .expect("the hold key's thread");
    // The tap only hears changes; the hold's start is a matter of time passing. The clock sleeps
    // until the tap wakes it with a shortcut down, and ticks only while it stays down.
    let clock = std::thread::Builder::new()
        .name("gots-hold-clock".into())
        .spawn(|| {
            loop {
                let action = {
                    let mut listening = LISTENING.lock().unwrap();
                    if !listening.hold.held() {
                        drop(listening);
                        std::thread::park();
                        continue;
                    }
                    listening.hold.on(Event::Tick, Instant::now())
                };
                act(action);
                std::thread::sleep(Duration::from_millis(30));
            }
        })
        .expect("the hold key's clock");
    let _ = CLOCK.set(clock.thread().clone());
}

/// Which shortcut starts a take, or `None` while hold to dictate is off or a new one is being
/// recorded. A take in progress is cancelled.
pub fn set_key(combo: Option<Combo>) {
    let mut listening = LISTENING.lock().unwrap();
    let was = listening.hold.active();
    listening.combo = combo;
    listening.matcher = Matcher::new();
    listening.hold = Hold::new();
    drop(listening);
    if was {
        act(Some(Action::Cancel));
    }
}

/// The overlay went away, so a hands-free take it ended on its own is over here too.
pub fn take_over() {
    LISTENING.lock().unwrap().hold.take_over();
}

/// Whether something in the front app holds keyboard focus that a paste could land in. Without
/// Accessibility nothing can be asked, and nothing is pasted.
fn focused_element() -> bool {
    unsafe {
        if !AXIsProcessTrusted() {
            return false;
        }
        let system = AXUIElementCreateSystemWide();
        if system.is_null() {
            return false;
        }
        let attribute = CFString::from_static_string("AXFocusedUIElement");
        let mut value: CFTypeRef = std::ptr::null();
        let error = AXUIElementCopyAttributeValue(
            system,
            attribute.as_concrete_TypeRef() as CFTypeRef,
            &mut value,
        );
        CFRelease(system as CFTypeRef);
        if !value.is_null() {
            CFRelease(value);
        }
        error == AX_ERROR_SUCCESS && !value.is_null()
    }
}

/// The front app, asked when a take starts, while the person is still in it.
pub fn target() -> Option<crate::dictation::Target> {
    if !focused_element() {
        return None;
    }
    let app = objc2_app_kit::NSWorkspace::sharedWorkspace().frontmostApplication()?;
    let name = app
        .localizedName()
        .map(|name| name.to_string())
        .unwrap_or_default();
    let icon = app.icon().and_then(|icon| png_data_url(&icon));
    Some(crate::dictation::Target { name, icon })
}

/// An app's icon drawn at the overlay's size (64 pt, at the screen's scale), as a PNG data URL.
fn png_data_url(icon: &objc2_app_kit::NSImage) -> Option<String> {
    use base64::Engine;
    use objc2::AllocAnyThread;
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep};
    use objc2_foundation::{NSDictionary, NSPoint, NSRect, NSSize};
    let mut rect = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(64.0, 64.0));
    // SAFETY: `rect` outlives the call; no context or hints are passed.
    let image = unsafe { icon.CGImageForProposedRect_context_hints(&mut rect, None, None) }?;
    let rep = NSBitmapImageRep::initWithCGImage(NSBitmapImageRep::alloc(), &image);
    // SAFETY: an empty properties dictionary is of the right type.
    let png = unsafe {
        rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new())
    }?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(png.to_vec());
    Some(format!("data:image/png;base64,{encoded}"))
}

/// Puts `text` on the general pasteboard. Must run on the main thread.
pub fn copy(text: &str) -> bool {
    let pasteboard = NSPasteboard::generalPasteboard();
    pasteboard.clearContents();
    pasteboard.setString_forType(&NSString::from_str(text), unsafe { NSPasteboardTypeString })
}

/// Presses ⌘V in the front app when something there has focus; answers whether it did.
///
/// The presses come from a private source, and ⌘ goes down and up around V: posted from the shared
/// state, as they were, macOS could keep ⌘ down after the paste, so the next key the person typed
/// was a ⌘ shortcut (⌘` or ⌘Tab switched their window).
pub fn paste_if_focused() -> bool {
    if !focused_element() {
        return false;
    }
    unsafe {
        let source = CGEventSourceCreate(SOURCE_PRIVATE);
        if source.is_null() {
            return false;
        }
        let keys = [
            (KEY_COMMAND, true, FLAG_COMMAND),
            (KEY_V, true, FLAG_COMMAND),
            (KEY_V, false, FLAG_COMMAND),
            (KEY_COMMAND, false, 0),
        ];
        let mut sent = true;
        for (key, down, flags) in keys {
            let event = CGEventCreateKeyboardEvent(source as *const c_void, key, down);
            if event.is_null() {
                sent = false;
                break;
            }
            CGEventSetFlags(event, flags);
            CGEventPost(SESSION_TAP, event);
            CFRelease(event as CFTypeRef);
        }
        CFRelease(source as CFTypeRef);
        sent
    }
}

/// Makes the overlay a panel above every app and Space that the mouse goes through, and shows it
/// without making Gots the active app, so the app being dictated into keeps its focus. Must run on
/// the main thread.
pub fn float(ns_window: *mut c_void, show: bool) {
    if ns_window.is_null() {
        return;
    }
    // SAFETY: Tauri hands out its own NSWindow, alive while the window is.
    let window = unsafe { &*(ns_window as *const NSWindow) };
    window.setLevel(objc2_app_kit::NSStatusWindowLevel);
    window.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::Stationary
            | NSWindowCollectionBehavior::IgnoresCycle,
    );
    window.setIgnoresMouseEvents(true);
    window.setHasShadow(false);
    if show {
        window.orderFrontRegardless();
    } else {
        window.orderOut(None);
    }
}

/// `dispatch_source_type_s`, which only libdispatch reads.
#[repr(C)]
struct SourceType([u8; 0]);

unsafe extern "C" {
    #[link_name = "_dispatch_source_type_memorypressure"]
    static MEMORY_PRESSURE: SourceType;
    fn dispatch_get_global_queue(identifier: isize, flags: usize) -> *mut c_void;
    fn dispatch_source_create(
        kind: *const SourceType,
        handle: usize,
        mask: usize,
        queue: *mut c_void,
    ) -> *mut c_void;
    fn dispatch_set_context(object: *mut c_void, context: *mut c_void);
    fn dispatch_source_set_event_handler_f(
        source: *mut c_void,
        handler: extern "C" fn(*mut c_void),
    );
    fn dispatch_resume(object: *mut c_void);
}

/// `DISPATCH_MEMORYPRESSURE_WARN | DISPATCH_MEMORYPRESSURE_CRITICAL`.
const PRESSED: usize = 0x02 | 0x04;

type Pressed = Box<dyn Fn() + Send + Sync>;

/// Calls `then`, off the main thread, whenever macOS asks apps to give memory back: the Mac's
/// `onTrimMemory`. Heard for as long as the app runs.
pub fn on_memory_pressure(then: impl Fn() + Send + Sync + 'static) {
    extern "C" fn asked(context: *mut c_void) {
        let then = unsafe { &*(context as *const Pressed) };
        then();
    }
    unsafe {
        let source = dispatch_source_create(
            &raw const MEMORY_PRESSURE,
            0,
            PRESSED,
            dispatch_get_global_queue(0, 0),
        );
        if source.is_null() {
            return;
        }
        let context: Box<Pressed> = Box::new(Box::new(then));
        dispatch_set_context(source, Box::into_raw(context) as *mut c_void);
        dispatch_source_set_event_handler_f(source, asked);
        dispatch_resume(source);
    }
}
