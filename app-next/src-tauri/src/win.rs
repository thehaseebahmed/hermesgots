//! The parts of hold to dictate only Windows can do: hear the dictation key held in any app, keep the
//! overlay above every window without taking the focus, name the app in front, and put a take's words
//! on the clipboard and paste them where the person was typing.
//!
//! The shortcut, and Escape while a take runs, are heard through a low-level keyboard hook
//! (`WH_KEYBOARD_LL`) on a thread of its own that does nothing but pump the messages the hook is
//! called from. Each key it hears is read in the numbering the Mac's tap reports
//! (`gots_dictation::keys`), so the rules in `gots_dictation::hold` — the 150 ms start, the tap, the
//! chord and Escape — are the same rules on both systems, and the shortcut the page recorded means
//! the same keys on either.
//!
//! Windows drops a hook whose callback takes long, so the callback answers at once with whether the
//! key is the shortcut's own, and leaves the hold to a clock thread: a take starts when time has
//! passed, not when a key is pressed, and neither the overlay nor the page is ever in the hook's way.
//!
//! The overlay's window is built above every window, click-through and unable to take the focus
//! (`dictation.rs`), so the app being dictated into keeps the caret the words are pasted at. That
//! also means nothing on Windows drags the card: a press on the overlay goes to the app in front.
//!
//! Nothing here is granted by asking. A desktop app is allowed a low-level hook and a synthesized
//! key, so `permissions` answers that both are allowed and the page draws no grant row (ADR 0347).

use std::collections::VecDeque;
use std::ffi::c_void;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use gots_dictation::hold::{Action, Combo, Event, Hold, KeyEvent, Matcher};
use gots_dictation::keys;
use windows_sys::Win32::Foundation::{CloseHandle, GlobalFree, HWND, LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
};
use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
use windows_sys::Win32::System::Threading::{
    GetCurrentProcessId, OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_CONTROL, VK_LCONTROL,
    VK_LMENU, VK_LSHIFT, VK_MENU, VK_RCONTROL, VK_RMENU, VK_RSHIFT, VK_SHIFT, VK_V,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, GetForegroundWindow, GetMessageW, GetWindowThreadProcessId,
    KBDLLHOOKSTRUCT, LLKHF_EXTENDED, MSG, SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx,
    WH_KEYBOARD_LL, WM_KEYDOWN, WM_KEYUP, WM_SYSKEYDOWN, WM_SYSKEYUP,
};

pub use gots_dictation::overlay::{Card, Drag};

/// What the hook tells `dictation.rs` while a card is dragged: how far from the press, and whether
/// the button is up, which ends it. Nothing drags the card here, since the overlay takes no press,
/// but `dictation.rs` keeps one set of call sites for both systems.
pub struct Dragged {
    pub drag: Drag,
    pub dx: f64,
    pub dy: f64,
    pub done: bool,
}

/// Where the card is now, or none once the overlay hides. The overlay is click-through, so no press
/// ever lands on its card and there is nothing to keep it for.
pub fn set_card(_card: Option<Card>) {}

/// What the person has allowed. Windows grants a desktop app nothing for a low-level hook or a
/// synthesized key, so both are always allowed and the page, which draws a row only for a permission
/// it is told is missing, draws none.
#[derive(Debug, Clone, Copy, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Permissions {
    pub accessibility: bool,
    pub input_monitoring: bool,
}

pub fn permissions() -> Permissions {
    Permissions {
        accessibility: true,
        input_monitoring: true,
    }
}

/// Asks Windows for a permission. There is none to ask for — the hook and the injected key are the
/// app's to use — so this is the name `dictation.rs` calls on either system, and nothing more.
pub fn request(_which: &str) {}

/// The shortcut being listened for, and what the hook has made of it: the keys held, the hold they
/// are part of, and the events the clock thread has still to run on it.
struct Listening {
    combo: Option<Combo>,
    matcher: Matcher,
    hold: Hold,
    /// Every flag bit of a modifier that is down now, as the Mac's tap reports them, so the matcher
    /// reads a Windows key the way it reads a Mac one. It is kept from the keys the hook hears; a
    /// key-up it never hears — one let go while an elevated window had the focus — leaves that key's
    /// bit set until the key is pressed and let go again, which is the Mac's own way back.
    flags: u64,
    /// The keys that are down, so a second down of one is read as the keyboard's own repeat.
    down: [bool; 256],
    /// What the matcher heard, in order, for the clock thread to run the hold on.
    heard: VecDeque<Event>,
}

static LISTENING: Mutex<Listening> = Mutex::new(Listening {
    combo: None,
    matcher: Matcher::new(),
    hold: Hold::new(),
    flags: 0,
    down: [false; 256],
    heard: VecDeque::new(),
});
static CLOCK: OnceLock<std::thread::Thread> = OnceLock::new();
type OnAction = Box<dyn Fn(Action) + Send>;
static ON_ACTION: Mutex<Option<OnAction>> = Mutex::new(None);

/// A key code for a key the page can't name, such as a media key: it is never the shortcut's own key
/// and never Escape, so the rules read it as no key of the shortcut's, and, while the shortcut is
/// held, as another key joining in.
const UNKNOWN: i64 = -1;
/// The scan code of the right Shift, which Windows reports under the generic `VK_SHIFT` with no
/// extended flag to tell the two sides apart.
const RIGHT_SHIFT_SCAN: u32 = 0x36;
/// `CF_UNICODETEXT`, the clipboard format of UTF-16 text. `windows-sys` keeps the clipboard format
/// numbers in `Win32::System::Ole`, which the shell's `windows-sys` features leave out: OLE is a
/// library of its own and this is one number from it.
const CF_UNICODETEXT: u32 = 13;
/// Room for a program's path. `QueryFullProcessImageNameW` fails on a buffer too small rather than
/// cutting the path short, and a path that doesn't fit answers no name at all.
const PATH_UNITS: usize = 1024;

fn act(action: Option<Action>) {
    if let Some(action) = action
        && let Some(on) = ON_ACTION.lock().unwrap().as_ref()
    {
        on(action);
    }
}

/// The virtual-key code of a key, by the side of the keyboard it is on. A right Ctrl or right Alt can
/// arrive under its generic code with the extended flag set, and the right Shift by its scan code,
/// while the page's names — `ControlRight`, `AltRight`, `ShiftRight` — hold the two sides apart.
fn side(vk: i64, scan: u32, flags: u32) -> i64 {
    let extended = flags & LLKHF_EXTENDED != 0;
    if vk == VK_CONTROL as i64 {
        return (if extended { VK_RCONTROL } else { VK_LCONTROL }) as i64;
    }
    if vk == VK_MENU as i64 {
        return (if extended { VK_RMENU } else { VK_LMENU }) as i64;
    }
    if vk == VK_SHIFT as i64 {
        return (if scan == RIGHT_SHIFT_SCAN {
            VK_RSHIFT
        } else {
            VK_LSHIFT
        }) as i64;
    }
    vk
}

/// Reads one key as the Mac's tap would have reported it, queues what the hold needs, and answers
/// whether the app in front must not see the key. Nothing here waits: the hook is dropped if it does.
fn heard(key: &KBDLLHOOKSTRUCT, message: u32) -> bool {
    let down = match message {
        WM_KEYDOWN | WM_SYSKEYDOWN => true,
        WM_KEYUP | WM_SYSKEYUP => false,
        _ => return false,
    };
    let mut listening = LISTENING.lock().unwrap_or_else(|error| error.into_inner());
    let Listening {
        combo,
        matcher,
        hold,
        flags,
        down: keys,
        heard: pending,
    } = &mut *listening;
    let vk = side(key.vkCode as i64, key.scanCode, key.flags);
    let (keycode, modifier) = match keys::windows_key(vk) {
        Some(named) => (named.code, named.modifier),
        None => (UNKNOWN, None),
    };
    let slot = usize::try_from(vk).ok().filter(|slot| *slot < keys.len());
    let repeat = down && slot.is_some_and(|slot| keys[slot]);
    if let Some(slot) = slot {
        keys[slot] = down;
    }
    // The word is kept whether or not a combo is set: switching the key while the old one is held
    // would otherwise leave its bit behind, and no take could start until it was pressed again.
    if let Some(flag) = modifier {
        if down {
            *flags |= flag;
        } else {
            *flags &= !flag;
        }
    }
    let Some(combo) = combo.as_ref() else {
        return false;
    };
    // A modifier is told as the flag word changing, as the Mac's tap tells it, rather than as a key
    // going down or up; that is what makes holding one side of a modifier a take and the other side
    // no take at all.
    let event = match modifier {
        Some(flag) if down => {
            *flags |= flag;
            KeyEvent::Flags {
                keycode,
                flags: *flags,
            }
        }
        Some(flag) => {
            *flags &= !flag;
            KeyEvent::Flags {
                keycode,
                flags: *flags,
            }
        }
        None if down => KeyEvent::Down { keycode, repeat },
        None => KeyEvent::Up { keycode },
    };
    let heard = matcher.on(combo, event, *flags);
    // Escape is the app's unless it ends a take; then the app never sees it.
    let ends = heard.event == Some(Event::Escape) && hold.escape_ends();
    let queued = heard.event.is_some();
    if let Some(event) = heard.event {
        pending.push_back(event);
    }
    drop(listening);
    // The clock sleeps with no key down, so a key going down wakes it at once. Waking it is all the
    // hook does with what it heard: the hold itself runs there.
    if queued && let Some(clock) = CLOCK.get() {
        clock.unpark();
    }
    heard.swallow || ends
}

/// The hook Windows calls for every key, wherever the focus is. It answers 1 for a key the app in
/// front must not see, and the rest on to the app otherwise.
unsafe extern "system" fn on_key(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    // A negative code is a message Windows passes on without a key in it.
    if code < 0 {
        return unsafe { CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam) };
    }
    // SAFETY: a code of nothing this message carries a live `KBDLLHOOKSTRUCT` in `lparam`.
    let key = unsafe { &*(lparam as *const KBDLLHOOKSTRUCT) };
    if heard(key, wparam as u32) {
        return 1;
    }
    unsafe { CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam) }
}

/// Runs the hold on what the hook has heard, and on time passing while a key is down, then tells
/// `dictation.rs`. This is the only thread that starts, stops or cancels a take.
fn run() {
    let actions = {
        let mut listening = LISTENING.lock().unwrap_or_else(|error| error.into_inner());
        let mut actions = Vec::new();
        while let Some(event) = listening.heard.pop_front() {
            if let Some(action) = listening.hold.on(event, Instant::now()) {
                actions.push(action);
            }
        }
        if listening.hold.held()
            && let Some(action) = listening.hold.on(Event::Tick, Instant::now())
        {
            actions.push(action);
        }
        actions
    };
    for action in actions {
        act(Some(action));
    }
}

/// How often the clock wakes while a key is down, so a take starts within the 150 ms the rules wait.
const SLICE: Duration = Duration::from_millis(10);
/// How long the clock sleeps with no key down, until the hook wakes it with one.
const IDLE: Duration = Duration::from_millis(250);

/// Listens for the dictation key in every app, from now until the app quits; `set_key` says which key
/// (or none). Windows tells a hook about every key of every app, so there is nothing to ask for and
/// nothing to try again: a hook that can't be set at all leaves hold to dictate off until a restart.
pub fn listen(
    on_action: impl Fn(Action) + Send + 'static,
    _on_drag: impl Fn(Dragged) + Send + 'static,
) {
    *ON_ACTION.lock().unwrap() = Some(Box::new(on_action));
    // The clock first, so a key pressed in the first moment of the app's life still wakes it.
    let clock = std::thread::Builder::new()
        .name("gots-hold-clock".into())
        .spawn(|| {
            loop {
                run();
                let slice = if LISTENING
                    .lock()
                    .unwrap_or_else(|error| error.into_inner())
                    .hold
                    .held()
                {
                    SLICE
                } else {
                    IDLE
                };
                std::thread::park_timeout(slice);
            }
        })
        .expect("the hold key's clock");
    let _ = CLOCK.set(clock.thread().clone());
    std::thread::Builder::new()
        .name("gots-hold-key".into())
        .spawn(|| {
            // A low-level hook is called on the thread that set it, while that thread pumps
            // messages, so this thread does nothing else for as long as the app runs.
            let hook = unsafe {
                SetWindowsHookExW(WH_KEYBOARD_LL, Some(on_key), std::ptr::null_mut(), 0)
            };
            if hook.is_null() {
                log::warn!("couldn't hear the dictation key: Windows refused the hook");
                return;
            }
            let mut message = MSG::default();
            // -1 is an error and 0 is `WM_QUIT`, which nothing posts: both end the loop.
            while unsafe { GetMessageW(&mut message, std::ptr::null_mut(), 0, 0) } > 0 {
                unsafe {
                    TranslateMessage(&message);
                    DispatchMessageW(&message);
                }
            }
            unsafe { UnhookWindowsHookEx(hook) };
        })
        .expect("the hold key's thread");
}

/// Which shortcut starts a take, or `None` while hold to dictate is off or a new one is being
/// recorded. A take in progress is cancelled.
pub fn set_key(combo: Option<Combo>) {
    let mut listening = LISTENING.lock().unwrap_or_else(|error| error.into_inner());
    let was = listening.hold.active();
    listening.combo = combo;
    listening.matcher = Matcher::new();
    listening.hold = Hold::new();
    listening.heard.clear();
    drop(listening);
    if was {
        act(Some(Action::Cancel));
    }
}

/// The overlay went away, so a hands-free take it ended on its own is over here too.
pub fn take_over() {
    LISTENING
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .hold
        .take_over();
}

/// The window in front, or none where Windows has none: a moment of none, or the lock screen.
fn foreground() -> Option<HWND> {
    let window = unsafe { GetForegroundWindow() };
    (!window.is_null()).then_some(window)
}

/// The name of the program that owns a window, as its own file is named without its extension:
/// `notepad`, `Code`. None where Windows won't open the program to ask, as for one that runs
/// elevated.
fn program(window: HWND) -> Option<String> {
    let mut owner = 0;
    unsafe { GetWindowThreadProcessId(window, &mut owner) };
    let program = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, owner) };
    if program.is_null() {
        return None;
    }
    let mut path = [0u16; PATH_UNITS];
    let mut length = path.len() as u32;
    let read = unsafe { QueryFullProcessImageNameW(program, 0, path.as_mut_ptr(), &mut length) };
    unsafe { CloseHandle(program) };
    if read == 0 {
        return None;
    }
    let path = String::from_utf16_lossy(&path[..length as usize]);
    std::path::Path::new(&path)
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
}

/// The app in front, asked when a take starts, while the person is still in it. It is named by its
/// program and drawn with no icon: an icon needs the system's icon table and a PNG encoder, so the
/// overlay draws its own mark instead.
pub fn target() -> Option<crate::dictation::Target> {
    Some(crate::dictation::Target {
        name: program(foreground()?)?,
        icon: None,
    })
}

/// Puts `text` on the clipboard as Unicode text, and answers whether it landed. Windows lets one
/// thread open the clipboard at a time, so a moment when another app holds it answers false and the
/// words stay where they are.
pub fn copy(text: &str) -> bool {
    let mut units: Vec<u16> = text.encode_utf16().collect();
    units.push(0);
    unsafe {
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            return false;
        }
        let block = GlobalAlloc(GMEM_MOVEABLE, std::mem::size_of_val(units.as_slice()));
        let at = if block.is_null() {
            std::ptr::null_mut()
        } else {
            GlobalLock(block) as *mut u16
        };
        if at.is_null() {
            if !block.is_null() {
                GlobalFree(block);
            }
            CloseClipboard();
            return false;
        }
        std::ptr::copy_nonoverlapping(units.as_ptr(), at, units.len());
        GlobalUnlock(block);
        // The clipboard takes the block as its own once it is set, so the block is freed only where
        // it is never set: freeing it after would leave the clipboard holding nothing.
        let copied = EmptyClipboard() != 0 && !SetClipboardData(CF_UNICODETEXT, block).is_null();
        if !copied {
            GlobalFree(block);
        }
        CloseClipboard();
        copied
    }
}

/// Presses Ctrl+V in the app in front when it is another program's window, and answers whether it
/// did. Windows sends a key to whatever holds the focus, so a paste into Gots's own window would type
/// the words into the app rather than the app the person meant.
pub fn paste_if_focused() -> bool {
    let Some(window) = foreground() else {
        return false;
    };
    let mut owner = 0;
    unsafe { GetWindowThreadProcessId(window, &mut owner) };
    if owner == 0 || owner == unsafe { GetCurrentProcessId() } {
        return false;
    }
    let keys = [
        (VK_CONTROL, false),
        (VK_V, false),
        (VK_V, true),
        (VK_CONTROL, true),
    ];
    let mut sent = 0;
    for (key, up) in keys {
        let input = INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: key,
                    wScan: 0,
                    dwFlags: if up { KEYEVENTF_KEYUP } else { 0 },
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        };
        sent += unsafe { SendInput(1, &input, std::mem::size_of::<INPUT>() as i32) };
    }
    sent == keys.len() as u32
}

/// Floats the overlay above every window without taking the focus, and shows or hides it. Windows
/// sets those flags where the window is built — above every window, click-through, not focusable —
/// and `dictation.rs` shows and hides it there, so this answers the name the Mac's side answers and
/// has nothing of its own to do.
#[allow(
    dead_code,
    reason = "one set of names for both platforms: Windows' overlay is built with the flags this would set"
)]
pub fn float(_window: *mut c_void, _show: bool) {}

/// Calls `then` when Windows asks apps to give memory back. It reports no pressure level, and what
/// it does report of low memory is a notification object this app doesn't open, so nothing calls
/// `then`: Windows' room rule is decided on the free bytes alone (ADR 0347).
pub fn on_memory_pressure(_then: impl Fn() + Send + Sync + 'static) {}
