//! When pressing the dictation key is a take, as a rule apart from the keyboard it listens to.
//!
//! Two ways to talk, told apart by how long the key stays down:
//!
//! - **Hold** (push to talk): the take starts once the key has been down `START_AFTER` and ends when it
//!   is let go, if it was down `TAP_UNDER` or longer.
//! - **Tap** (hands free): a press let go sooner starts a take, or keeps the one it started, that runs
//!   with no key down. The next press of the key ends it and keeps what was said.
//!
//! Escape, while a take runs either way, throws it away: nothing is pasted or kept.
//!
//! Any other key pressed while the key is down makes it a chord: nothing starts, and a take already
//! started is cancelled, since the person was typing a character rather than talking. Keys typed
//! during a hands-free take are the person's own.

use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

pub const START_AFTER: Duration = Duration::from_millis(150);
/// A press let go sooner than this is a tap, which leaves the take running hands free.
pub const TAP_UNDER: Duration = Duration::from_millis(300);
/// Escape's key code, which throws a running take away.
pub const ESCAPE: i64 = 53;

/// The keys a person holds, as the page recorded them: `KeyboardEvent.code` names, such as
/// `AltRight`, or `ControlLeft` and `Space`. Some modifiers and at most one other key; a key on its
/// own is a modifier or a function key, so holding it types nothing.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Shortcut(pub Vec<String>);

impl Default for Shortcut {
    fn default() -> Self {
        Shortcut(vec!["AltRight".into()])
    }
}

/// A modifier as macOS reports it: its virtual key code, and the device-dependent flag bit that is
/// set while it is down, so the left key held doesn't read as the right one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Modifier {
    pub keycode: i64,
    pub flag: u64,
}

/// Each modifier's `KeyboardEvent.code`, key code and device-dependent flag (IOKit's `NX_DEVICE*`).
pub(crate) const MODIFIERS: [(&str, i64, u64); 9] = [
    ("ControlLeft", 59, 0x0000_0001),
    ("ShiftLeft", 56, 0x0000_0002),
    ("ShiftRight", 60, 0x0000_0004),
    ("MetaLeft", 55, 0x0000_0008),
    ("MetaRight", 54, 0x0000_0010),
    ("AltLeft", 58, 0x0000_0020),
    ("AltRight", 61, 0x0000_0040),
    ("ControlRight", 62, 0x0000_2000),
    ("Fn", 63, 0x0080_0000),
];

/// Every other key a shortcut can end in: its `KeyboardEvent.code` and its macOS virtual key code
/// (`kVK_*` in Carbon's Events.h, which an ANSI layout names). `keys.rs` holds the same names in
/// Windows' numbering.
pub(crate) const KEYS: [(&str, i64); 82] = [
    ("KeyA", 0),
    ("KeyS", 1),
    ("KeyD", 2),
    ("KeyF", 3),
    ("KeyH", 4),
    ("KeyG", 5),
    ("KeyZ", 6),
    ("KeyX", 7),
    ("KeyC", 8),
    ("KeyV", 9),
    ("KeyB", 11),
    ("KeyQ", 12),
    ("KeyW", 13),
    ("KeyE", 14),
    ("KeyR", 15),
    ("KeyY", 16),
    ("KeyT", 17),
    ("Digit1", 18),
    ("Digit2", 19),
    ("Digit3", 20),
    ("Digit4", 21),
    ("Digit6", 22),
    ("Digit5", 23),
    ("Equal", 24),
    ("Digit9", 25),
    ("Digit7", 26),
    ("Minus", 27),
    ("Digit8", 28),
    ("Digit0", 29),
    ("BracketRight", 30),
    ("KeyO", 31),
    ("KeyU", 32),
    ("BracketLeft", 33),
    ("KeyI", 34),
    ("KeyP", 35),
    ("Enter", 36),
    ("KeyL", 37),
    ("KeyJ", 38),
    ("Quote", 39),
    ("KeyK", 40),
    ("Semicolon", 41),
    ("Backslash", 42),
    ("Comma", 43),
    ("Slash", 44),
    ("KeyN", 45),
    ("KeyM", 46),
    ("Period", 47),
    ("Tab", 48),
    ("Space", 49),
    ("Backquote", 50),
    ("Backspace", 51),
    ("Escape", 53),
    ("F17", 64),
    ("F18", 79),
    ("F19", 80),
    ("F20", 90),
    ("F5", 96),
    ("F6", 97),
    ("F7", 98),
    ("F3", 99),
    ("F8", 100),
    ("F9", 101),
    ("F11", 103),
    ("F13", 105),
    ("F16", 106),
    ("F14", 107),
    ("F10", 109),
    ("F12", 111),
    ("F15", 113),
    ("Home", 115),
    ("PageUp", 116),
    ("Delete", 117),
    ("F4", 118),
    ("End", 119),
    ("F2", 120),
    ("PageDown", 121),
    ("F1", 122),
    ("ArrowLeft", 123),
    ("ArrowRight", 124),
    ("ArrowDown", 125),
    ("ArrowUp", 126),
    ("IntlBackslash", 10),
];

/// Every modifier's flag bit together.
const ALL_MODIFIERS: u64 = {
    let mut mask = 0;
    let mut i = 0;
    while i < MODIFIERS.len() {
        mask |= MODIFIERS[i].2;
        i += 1;
    }
    mask
};

/// A shortcut macOS can hear: the modifiers held, and the one other key, if any.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Combo {
    pub modifiers: Vec<Modifier>,
    pub key: Option<i64>,
}

impl Shortcut {
    /// What the tap listens for, or why this shortcut can't be held.
    pub fn combo(&self) -> Result<Combo, String> {
        let mut modifiers = Vec::new();
        let mut key = None;
        let mut function = false;
        for code in &self.0 {
            if let Some(&(_, keycode, flag)) = MODIFIERS.iter().find(|(name, ..)| name == code) {
                if !modifiers.iter().any(|m: &Modifier| m.keycode == keycode) {
                    modifiers.push(Modifier { keycode, flag });
                }
            } else if let Some(&(name, keycode)) = KEYS.iter().find(|(name, _)| name == code) {
                if key.is_some_and(|k| k != keycode) {
                    return Err("Use one key besides the modifiers.".into());
                }
                key = Some(keycode);
                function = name.starts_with('F') && name[1..].parse::<u8>().is_ok();
            } else {
                return Err(format!("{code} can't be part of a shortcut."));
            }
        }
        if modifiers.is_empty() && key.is_none() {
            return Err("Press at least one key.".into());
        }
        if modifiers.is_empty() && !function {
            return Err("Add a modifier, like ⌥ or ⌃.".into());
        }
        Ok(Combo { modifiers, key })
    }
}

/// What a keyboard event means for the shortcut: whether it is now held, whether another key joined
/// in, and whether the event is the shortcut's own key, which an active tap keeps from the app.
#[derive(Debug, Default)]
pub struct Matcher {
    key_down: bool,
    /// The key's down was kept from the app, so its up is kept too.
    swallowed: bool,
    held: bool,
}

/// A keyboard event as the tap reports it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KeyEvent {
    /// A modifier changed; `flags` is every modifier bit now set.
    Flags {
        keycode: i64,
        flags: u64,
    },
    Down {
        keycode: i64,
        repeat: bool,
    },
    Up {
        keycode: i64,
    },
}

/// What the matcher makes of one event.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Heard {
    /// For the hold: the shortcut went down or up, or another key joined in.
    pub event: Option<Event>,
    /// The event is the shortcut's own key while its modifiers are held: the app in front never
    /// sees it, so holding ⌃Space types no space.
    pub swallow: bool,
}

impl Matcher {
    pub const fn new() -> Self {
        Self {
            key_down: false,
            swallowed: false,
            held: false,
        }
    }

    pub fn on(&mut self, combo: &Combo, event: KeyEvent, flags: u64) -> Heard {
        let ours = combo.modifiers.iter().fold(0, |mask, m| mask | m.flag);
        // Any other modifier down makes it a different shortcut, whichever went down first.
        let others = flags & ALL_MODIFIERS & !ours != 0;
        let modifiers_held = !others && combo.modifiers.iter().all(|m| flags & m.flag != 0);
        let mut heard = Heard::default();
        match event {
            KeyEvent::Flags { keycode, .. } => {
                let ours = combo.modifiers.iter().any(|m| m.keycode == keycode);
                if !ours && self.held && flags_gained(keycode, flags) {
                    // Another modifier joined in: a shortcut of the app's, not a take.
                    heard.event = Some(Event::Other);
                    return heard;
                }
            }
            KeyEvent::Down { keycode, repeat } => {
                if Some(keycode) == combo.key {
                    heard.swallow = modifiers_held || self.swallowed;
                    if repeat {
                        return heard;
                    }
                    self.key_down = true;
                    self.swallowed = heard.swallow;
                } else {
                    if keycode == ESCAPE && !repeat {
                        heard.event = Some(Event::Escape);
                    } else if self.held {
                        heard.event = Some(Event::Other);
                    }
                    return heard;
                }
            }
            KeyEvent::Up { keycode } => {
                if Some(keycode) == combo.key {
                    heard.swallow = self.swallowed;
                    self.key_down = false;
                    self.swallowed = false;
                } else {
                    return heard;
                }
            }
        }
        let held = modifiers_held && (combo.key.is_none() || self.key_down);
        if held != self.held {
            self.held = held;
            heard.event = Some(Event::Key { down: held });
        }
        heard
    }
}

/// Whether the modifier with this key code is down now, by its own flag bit.
fn flags_gained(keycode: i64, flags: u64) -> bool {
    MODIFIERS
        .iter()
        .find(|(_, code, _)| *code == keycode)
        .is_some_and(|(_, _, flag)| flags & flag != 0)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Event {
    /// The key changed: down or up.
    Key { down: bool },
    /// Any other key went down.
    Other,
    /// Escape went down, whatever else is held.
    Escape,
    /// Time passed with nothing pressed.
    Tick,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    Start,
    Stop,
    Cancel,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
enum Phase {
    #[default]
    Idle,
    /// The key is down. `started` once the take has; `chord` once another key joined in.
    Down {
        at: Instant,
        started: bool,
        chord: bool,
    },
    /// A tap left the take running with no key down.
    HandsFree,
    /// A press ended a hands-free take; its release is nothing.
    Ending,
}

#[derive(Debug, Default)]
pub struct Hold {
    phase: Phase,
}

impl Hold {
    pub const fn new() -> Self {
        Self { phase: Phase::Idle }
    }

    pub fn on(&mut self, event: Event, now: Instant) -> Option<Action> {
        let (phase, action) = match (self.phase, event) {
            (Phase::Idle, Event::Key { down: true }) => (
                Phase::Down {
                    at: now,
                    started: false,
                    chord: false,
                },
                None,
            ),
            (Phase::Down { at, started, chord }, Event::Key { down: false }) => {
                if chord {
                    (Phase::Idle, None)
                } else if now.duration_since(at) < TAP_UNDER {
                    (Phase::HandsFree, (!started).then_some(Action::Start))
                } else {
                    (Phase::Idle, started.then_some(Action::Stop))
                }
            }
            (Phase::Down { at, started, .. }, Event::Other) => (
                Phase::Down {
                    at,
                    started: false,
                    chord: true,
                },
                started.then_some(Action::Cancel),
            ),
            (Phase::Down { started: true, .. }, Event::Escape) => {
                (Phase::Ending, Some(Action::Cancel))
            }
            (Phase::Down { at, .. }, Event::Escape) => (
                Phase::Down {
                    at,
                    started: false,
                    chord: true,
                },
                None,
            ),
            (
                Phase::Down {
                    at,
                    started: false,
                    chord: false,
                },
                Event::Tick,
            ) if now.duration_since(at) >= START_AFTER => (
                Phase::Down {
                    at,
                    started: true,
                    chord: false,
                },
                Some(Action::Start),
            ),
            (Phase::HandsFree, Event::Key { down: true }) => (Phase::Ending, Some(Action::Stop)),
            (Phase::HandsFree, Event::Escape) => (Phase::Idle, Some(Action::Cancel)),
            (Phase::Ending, Event::Key { down: false }) => (Phase::Idle, None),
            (phase, _) => (phase, None),
        };
        self.phase = phase;
        action
    }

    /// Whether the key is down, so time passing can start a take.
    pub fn held(&self) -> bool {
        matches!(self.phase, Phase::Down { .. })
    }

    /// Whether Escape would throw a take away now, so the tap keeps it from the app in front.
    pub fn escape_ends(&self) -> bool {
        matches!(
            self.phase,
            Phase::HandsFree | Phase::Down { started: true, .. }
        )
    }

    /// Whether a take may be running: the key is down, or a tap left one going.
    pub fn active(&self) -> bool {
        self.phase != Phase::Idle
    }

    /// The page ended a hands-free take itself (its longest take, or a refusal), so the next press
    /// starts one rather than ending a take that is already gone.
    pub fn take_over(&mut self) {
        if self.phase == Phase::HandsFree {
            self.phase = Phase::Idle;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(ms: u64, base: Instant) -> Instant {
        base + Duration::from_millis(ms)
    }

    #[test]
    fn a_hold_is_a_take_from_press_to_release() {
        let base = Instant::now();
        let mut hold = Hold::default();
        assert_eq!(hold.on(Event::Key { down: true }, base), None);
        assert_eq!(hold.on(Event::Tick, at(100, base)), None);
        assert_eq!(hold.on(Event::Tick, at(160, base)), Some(Action::Start));
        assert_eq!(hold.on(Event::Tick, at(400, base)), None);
        assert_eq!(
            hold.on(Event::Key { down: false }, at(900, base)),
            Some(Action::Stop)
        );
    }

    #[test]
    fn a_tap_starts_a_take_hands_free_and_the_next_press_ends_it() {
        let base = Instant::now();
        let mut hold = Hold::default();
        hold.on(Event::Key { down: true }, base);
        assert_eq!(
            hold.on(Event::Key { down: false }, at(80, base)),
            Some(Action::Start),
            "a quick tap starts it on release"
        );
        assert!(!hold.held(), "no clock runs hands free");
        assert_eq!(hold.on(Event::Tick, at(2000, base)), None);
        assert_eq!(
            hold.on(Event::Other, at(2100, base)),
            None,
            "typing is the person's own"
        );
        assert_eq!(
            hold.on(Event::Key { down: true }, at(5000, base)),
            Some(Action::Stop),
            "the next press ends it at once"
        );
        assert_eq!(hold.on(Event::Tick, at(5400, base)), None);
        assert_eq!(hold.on(Event::Key { down: false }, at(5600, base)), None);
        hold.on(Event::Key { down: true }, at(6000, base));
        assert_eq!(
            hold.on(Event::Tick, at(6200, base)),
            Some(Action::Start),
            "and it is ready again"
        );
    }

    #[test]
    fn a_tap_after_the_take_started_keeps_it_running() {
        let base = Instant::now();
        let mut hold = Hold::default();
        hold.on(Event::Key { down: true }, base);
        assert_eq!(hold.on(Event::Tick, at(160, base)), Some(Action::Start));
        assert_eq!(hold.on(Event::Key { down: false }, at(250, base)), None);
        assert!(hold.escape_ends());
        assert_eq!(hold.on(Event::Escape, at(3000, base)), Some(Action::Cancel));
        assert!(!hold.escape_ends(), "a later Escape is the app's");
        assert!(!hold.active());
        assert_eq!(hold.on(Event::Escape, at(3100, base)), None);
    }

    #[test]
    fn escape_throws_a_held_take_away_and_its_release_is_nothing() {
        let base = Instant::now();
        let mut hold = Hold::default();
        hold.on(Event::Key { down: true }, base);
        hold.on(Event::Tick, at(160, base));
        assert_eq!(hold.on(Event::Escape, at(900, base)), Some(Action::Cancel));
        assert_eq!(hold.on(Event::Key { down: false }, at(1200, base)), None);
    }

    #[test]
    fn a_take_the_page_ended_leaves_the_next_press_to_start_one() {
        let base = Instant::now();
        let mut hold = Hold::default();
        hold.on(Event::Key { down: true }, base);
        hold.on(Event::Key { down: false }, at(80, base));
        hold.take_over();
        hold.on(Event::Key { down: true }, at(1000, base));
        assert_eq!(hold.on(Event::Tick, at(1200, base)), Some(Action::Start));
        hold.take_over();
        assert!(hold.held(), "a held key is not the page's to end");
    }

    #[test]
    fn escape_before_a_take_is_a_chord() {
        let base = Instant::now();
        let mut hold = Hold::default();
        hold.on(Event::Key { down: true }, base);
        assert!(!hold.escape_ends());
        assert_eq!(hold.on(Event::Escape, at(50, base)), None);
        assert_eq!(hold.on(Event::Tick, at(300, base)), None);
        assert_eq!(hold.on(Event::Key { down: false }, at(400, base)), None);
    }

    #[test]
    fn a_chord_never_starts_and_cancels_a_take() {
        let base = Instant::now();
        let mut hold = Hold::default();
        hold.on(Event::Key { down: true }, base);
        hold.on(Event::Other, at(50, base));
        assert_eq!(hold.on(Event::Tick, at(200, base)), None);
        assert_eq!(
            hold.on(Event::Key { down: false }, at(250, base)),
            None,
            "a chord let go quickly is no tap"
        );

        hold.on(Event::Key { down: true }, at(1000, base));
        assert_eq!(hold.on(Event::Tick, at(1200, base)), Some(Action::Start));
        assert_eq!(hold.on(Event::Other, at(1300, base)), Some(Action::Cancel));
        assert_eq!(hold.on(Event::Key { down: false }, at(1400, base)), None);
    }

    #[test]
    fn a_repeated_down_keeps_the_first_press() {
        let base = Instant::now();
        let mut hold = Hold::default();
        hold.on(Event::Key { down: true }, base);
        hold.on(Event::Key { down: true }, at(140, base));
        assert_eq!(hold.on(Event::Tick, at(150, base)), Some(Action::Start));
    }

    fn shortcut(keys: &[&str]) -> Shortcut {
        Shortcut(keys.iter().map(|key| key.to_string()).collect())
    }

    #[test]
    fn a_shortcut_reads_as_the_page_recorded_it() {
        let read: Shortcut = serde_json::from_str(r#"["ControlLeft","Space"]"#).unwrap();
        assert_eq!(read, shortcut(&["ControlLeft", "Space"]));
        assert_eq!(
            serde_json::to_string(&Shortcut::default()).unwrap(),
            r#"["AltRight"]"#
        );
        let combo = read.combo().unwrap();
        assert_eq!(combo.key, Some(49));
        assert_eq!(
            combo.modifiers,
            vec![Modifier {
                keycode: 59,
                flag: 1
            }]
        );
    }

    #[test]
    fn a_shortcut_that_would_type_is_refused() {
        assert!(shortcut(&["KeyD"]).combo().is_err(), "a letter alone types");
        assert!(shortcut(&["Space"]).combo().is_err());
        assert!(shortcut(&[]).combo().is_err());
        assert!(
            shortcut(&["AltLeft", "KeyD", "KeyF"]).combo().is_err(),
            "two keys"
        );
        assert!(
            shortcut(&["AltLeft", "MediaPlay"]).combo().is_err(),
            "a code with no key code"
        );
        assert!(
            shortcut(&["F13"]).combo().is_ok(),
            "a function key alone types nothing"
        );
        assert!(shortcut(&["Fn"]).combo().is_ok());
        assert!(shortcut(&["MetaRight", "AltRight"]).combo().is_ok());
    }

    #[test]
    fn every_key_has_one_code() {
        for (i, (name, code)) in KEYS.iter().enumerate() {
            assert!(
                !KEYS[i + 1..].iter().any(|(n, c)| n == name || c == code),
                "{name} twice"
            );
        }
    }

    const RIGHT_OPTION: u64 = 0x40;
    const LEFT_OPTION: u64 = 0x20;
    const LEFT_CONTROL: u64 = 0x01;

    #[test]
    fn escape_is_heard_held_or_not() {
        let combo = shortcut(&["AltRight"]).combo().unwrap();
        let mut m = Matcher::default();
        let escape = KeyEvent::Down {
            keycode: ESCAPE,
            repeat: false,
        };
        assert_eq!(m.on(&combo, escape, 0).event, Some(Event::Escape));
        let repeat = KeyEvent::Down {
            keycode: ESCAPE,
            repeat: true,
        };
        assert_eq!(m.on(&combo, repeat, 0).event, None);
    }

    #[test]
    fn a_modifier_alone_is_held_by_its_own_side() {
        let combo = shortcut(&["AltRight"]).combo().unwrap();
        let mut m = Matcher::default();
        let left = KeyEvent::Flags {
            keycode: 58,
            flags: LEFT_OPTION,
        };
        assert_eq!(
            m.on(&combo, left, LEFT_OPTION).event,
            None,
            "the left key is not it"
        );
        let right = KeyEvent::Flags {
            keycode: 61,
            flags: RIGHT_OPTION,
        };
        assert_eq!(
            m.on(&combo, right, RIGHT_OPTION).event,
            Some(Event::Key { down: true })
        );
        let typed = KeyEvent::Down {
            keycode: 2,
            repeat: false,
        };
        assert_eq!(m.on(&combo, typed, RIGHT_OPTION).event, Some(Event::Other));
        assert!(
            !m.on(&combo, typed, RIGHT_OPTION).swallow,
            "an app's key is the app's"
        );
        let up = KeyEvent::Flags {
            keycode: 61,
            flags: 0,
        };
        assert_eq!(m.on(&combo, up, 0).event, Some(Event::Key { down: false }));
    }

    #[test]
    fn a_modifier_and_a_key_hold_together_and_the_key_never_types() {
        let combo = shortcut(&["ControlLeft", "Space"]).combo().unwrap();
        let mut m = Matcher::default();
        let control = KeyEvent::Flags {
            keycode: 59,
            flags: LEFT_CONTROL,
        };
        assert_eq!(
            m.on(&combo, control, LEFT_CONTROL).event,
            None,
            "half of it"
        );
        let space = KeyEvent::Down {
            keycode: 49,
            repeat: false,
        };
        let heard = m.on(&combo, space, LEFT_CONTROL);
        assert_eq!(heard.event, Some(Event::Key { down: true }));
        assert!(heard.swallow);
        let again = m.on(
            &combo,
            KeyEvent::Down {
                keycode: 49,
                repeat: true,
            },
            LEFT_CONTROL,
        );
        assert_eq!(
            again,
            Heard {
                event: None,
                swallow: true
            },
            "a repeat is still ours"
        );
        let released = m.on(&combo, KeyEvent::Up { keycode: 49 }, LEFT_CONTROL);
        assert_eq!(
            released,
            Heard {
                event: Some(Event::Key { down: false }),
                swallow: true
            }
        );
        // Space without Control is the app's.
        let off = KeyEvent::Flags {
            keycode: 59,
            flags: 0,
        };
        m.on(&combo, off, 0);
        let plain = m.on(
            &combo,
            KeyEvent::Down {
                keycode: 49,
                repeat: false,
            },
            0,
        );
        assert_eq!(plain, Heard::default());
    }

    #[test]
    fn letting_go_of_the_modifier_first_ends_the_hold_and_still_keeps_the_key_up() {
        let combo = shortcut(&["ControlLeft", "Space"]).combo().unwrap();
        let mut m = Matcher::default();
        m.on(
            &combo,
            KeyEvent::Flags {
                keycode: 59,
                flags: LEFT_CONTROL,
            },
            LEFT_CONTROL,
        );
        m.on(
            &combo,
            KeyEvent::Down {
                keycode: 49,
                repeat: false,
            },
            LEFT_CONTROL,
        );
        let off = m.on(
            &combo,
            KeyEvent::Flags {
                keycode: 59,
                flags: 0,
            },
            0,
        );
        assert_eq!(off.event, Some(Event::Key { down: false }));
        let up = m.on(&combo, KeyEvent::Up { keycode: 49 }, 0);
        assert!(
            up.swallow,
            "its down was kept from the app, so its up is too"
        );
    }

    #[test]
    fn a_modifier_already_down_makes_it_another_shortcut() {
        let combo = shortcut(&["AltRight"]).combo().unwrap();
        let mut m = Matcher::default();
        let mut hold = Hold::default();
        let base = Instant::now();
        let command = 0x10;
        assert_eq!(
            m.on(
                &combo,
                KeyEvent::Flags {
                    keycode: 54,
                    flags: command
                },
                command
            )
            .event,
            None
        );
        let both = command | RIGHT_OPTION;
        let heard = m.on(
            &combo,
            KeyEvent::Flags {
                keycode: 61,
                flags: both,
            },
            both,
        );
        assert_eq!(heard.event, None, "⌘⌥ is the app's, not a take");
        if let Some(event) = heard.event {
            hold.on(event, base);
        }
        assert_eq!(hold.on(Event::Tick, at(200, base)), None);
        // A function key alone is refused with any modifier down too.
        let f13 = shortcut(&["F13"]).combo().unwrap();
        let mut m = Matcher::default();
        let down = m.on(
            &f13,
            KeyEvent::Down {
                keycode: 105,
                repeat: false,
            },
            LEFT_CONTROL,
        );
        assert_eq!(down, Heard::default());
        let alone = m.on(
            &f13,
            KeyEvent::Down {
                keycode: 105,
                repeat: true,
            },
            0,
        );
        assert!(alone.swallow || alone.event.is_none());
    }

    #[test]
    fn another_modifier_joining_is_a_chord() {
        let combo = shortcut(&["AltRight"]).combo().unwrap();
        let mut m = Matcher::default();
        m.on(
            &combo,
            KeyEvent::Flags {
                keycode: 61,
                flags: RIGHT_OPTION,
            },
            RIGHT_OPTION,
        );
        let both = RIGHT_OPTION | 0x10;
        let command = m.on(
            &combo,
            KeyEvent::Flags {
                keycode: 54,
                flags: both,
            },
            both,
        );
        assert_eq!(command.event, Some(Event::Other));
    }
}
