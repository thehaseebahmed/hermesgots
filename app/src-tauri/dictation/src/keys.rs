//! The keys a person can hold, in Windows' virtual-key numbering beside the Mac's key codes, so a
//! hook on Windows hears the shortcut the page recorded, and the rules in `hold.rs` stay the same
//! ones on either system.
//!
//! The names are the page's: `KeyboardEvent.code`, which names the key a person pressed rather than
//! the letter printed on it. Windows names a key by the code its layout reports it under, so the
//! keys a layout places itself (`VK_OEM_*`) are named here as an ANSI layout places them, as the
//! Mac's codes in `hold.rs` are.

use crate::hold::{KEYS, MODIFIERS};

/// Every key the page can record but `Fn`, by its `KeyboardEvent.code`, with the Windows virtual-key
/// code the same physical key reports (`VK_*` in WinUser.h). `Fn` is the one name missing: Windows
/// reports no such key to a hook, so it has no code to hold.
const WINDOWS: [(&str, i64); 90] = [
    // The modifiers: a left and a right key carry a code each, so a side is told from the other.
    ("ControlLeft", 0xA2),
    ("ShiftLeft", 0xA0),
    ("ShiftRight", 0xA1),
    ("MetaLeft", 0x5B),
    ("MetaRight", 0x5C),
    ("AltLeft", 0xA4),
    ("AltRight", 0xA5),
    ("ControlRight", 0xA3),
    // The letters, each at its letter's own code.
    ("KeyA", 0x41),
    ("KeyS", 0x53),
    ("KeyD", 0x44),
    ("KeyF", 0x46),
    ("KeyH", 0x48),
    ("KeyG", 0x47),
    ("KeyZ", 0x5A),
    ("KeyX", 0x58),
    ("KeyC", 0x43),
    ("KeyV", 0x56),
    ("KeyB", 0x42),
    ("KeyQ", 0x51),
    ("KeyW", 0x57),
    ("KeyE", 0x45),
    ("KeyR", 0x52),
    ("KeyY", 0x59),
    ("KeyT", 0x54),
    ("KeyO", 0x4F),
    ("KeyU", 0x55),
    ("KeyI", 0x49),
    ("KeyP", 0x50),
    ("KeyL", 0x4C),
    ("KeyJ", 0x4A),
    ("KeyK", 0x4B),
    ("KeyN", 0x4E),
    ("KeyM", 0x4D),
    // The digits across the top.
    ("Digit1", 0x31),
    ("Digit2", 0x32),
    ("Digit3", 0x33),
    ("Digit4", 0x34),
    ("Digit6", 0x36),
    ("Digit5", 0x35),
    ("Digit9", 0x39),
    ("Digit7", 0x37),
    ("Digit8", 0x38),
    ("Digit0", 0x30),
    // The punctuation, at the `VK_OEM_*` code of its place on an ANSI layout.
    ("Equal", 0xBB),
    ("Minus", 0xBD),
    ("BracketRight", 0xDD),
    ("BracketLeft", 0xDB),
    ("Quote", 0xDE),
    ("Semicolon", 0xBA),
    ("Backslash", 0xDC),
    ("Comma", 0xBC),
    ("Slash", 0xBF),
    ("Period", 0xBE),
    ("Backquote", 0xC0),
    ("IntlBackslash", 0xE2),
    // The keys around the letters, and the arrows.
    ("Enter", 0x0D),
    ("Tab", 0x09),
    ("Space", 0x20),
    ("Backspace", 0x08),
    ("Escape", 0x1B),
    ("Home", 0x24),
    ("PageUp", 0x21),
    ("Delete", 0x2E),
    ("End", 0x23),
    ("PageDown", 0x22),
    ("ArrowLeft", 0x25),
    ("ArrowRight", 0x27),
    ("ArrowDown", 0x28),
    ("ArrowUp", 0x26),
    // The function row, `VK_F1` up.
    ("F1", 0x70),
    ("F2", 0x71),
    ("F3", 0x72),
    ("F4", 0x73),
    ("F5", 0x74),
    ("F6", 0x75),
    ("F7", 0x76),
    ("F8", 0x77),
    ("F9", 0x78),
    ("F10", 0x79),
    ("F11", 0x7A),
    ("F12", 0x7B),
    ("F13", 0x7C),
    ("F14", 0x7D),
    ("F15", 0x7E),
    ("F16", 0x7F),
    ("F17", 0x80),
    ("F18", 0x81),
    ("F19", 0x82),
    ("F20", 0x83),
];

/// The Windows virtual-key code of the key a `KeyboardEvent.code` names, or none where Windows
/// reports no such key: `Fn`.
pub fn windows_code(name: &str) -> Option<i64> {
    WINDOWS
        .iter()
        .find(|(held, _)| *held == name)
        .map(|(_, code)| *code)
}

/// The `KeyboardEvent.code` a Windows virtual-key code is, or none where the page can't record that
/// key.
pub fn windows_name(code: i64) -> Option<&'static str> {
    WINDOWS
        .iter()
        .find(|(_, held)| *held == code)
        .map(|(name, _)| *name)
}

/// A key as the rules know it: the key code the Mac's tap reports for it, and the flag bit of the
/// modifier it is, if it is one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Key {
    pub code: i64,
    pub modifier: Option<u64>,
}

/// The key a Windows virtual-key code is, read in the numbering `hold.rs` holds, so a hook can hand
/// the rules what the Mac's tap would have handed them.
pub fn windows_key(vk: i64) -> Option<Key> {
    let name = windows_name(vk)?;
    if let Some(&(_, code, flag)) = MODIFIERS.iter().find(|(held, ..)| *held == name) {
        return Some(Key {
            code,
            modifier: Some(flag),
        });
    }
    let code = KEYS
        .iter()
        .find(|(held, _)| *held == name)
        .map(|(_, code)| *code)?;
    Some(Key {
        code,
        modifier: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hold::{Action, Event, Hold, KeyEvent, Matcher, Shortcut, START_AFTER};
    use std::time::{Duration, Instant};

    #[test]
    fn every_key_has_a_code_on_both_systems() {
        // Every name the page can record has a code on Windows but `Fn`, which no hook hears there.
        for (name, _, _) in MODIFIERS {
            assert_eq!(
                windows_code(name).is_some(),
                name != "Fn",
                "{name} has a code unless it is the one Windows can't hear"
            );
        }
        for (name, _) in KEYS {
            assert!(windows_code(name).is_some(), "{name} has no Windows code");
        }
        let names: Vec<&str> = MODIFIERS
            .iter()
            .map(|(name, ..)| *name)
            .chain(KEYS.iter().map(|(name, _)| *name))
            .collect();
        assert_eq!(WINDOWS.len(), names.len() - 1, "one row for every name but Fn");
        for (i, (name, vk)) in WINDOWS.iter().enumerate() {
            assert!(names.contains(name), "{name} is no name the page records");
            assert_eq!(windows_name(*vk), Some(*name), "{name} reads back from {vk}");
            assert!(
                !WINDOWS[i + 1..].iter().any(|(n, c)| n == name || c == vk),
                "{name} twice"
            );
        }
    }

    #[test]
    fn the_windows_key_map_reads_a_held_shortcut_as_a_take() {
        let base = Instant::now();
        // The page's default, Right ⌥, which Windows reports as `VK_RMENU`.
        let combo = Shortcut::default().combo().unwrap();
        let mut matcher = Matcher::new();
        let mut hold = Hold::new();
        let alt = windows_key(0xA5).unwrap();
        assert_eq!(alt.modifier, Some(0x40), "the right Option's own bit");
        let heard = matcher.on(
            &combo,
            KeyEvent::Flags {
                keycode: alt.code,
                flags: 0x40,
            },
            0x40,
        );
        assert_eq!(heard.event, Some(Event::Key { down: true }));
        assert_eq!(hold.on(heard.event.unwrap(), base), None);
        assert_eq!(hold.on(Event::Tick, base + START_AFTER), Some(Action::Start));
        assert_eq!(
            hold.on(Event::Key { down: false }, base + Duration::from_millis(900)),
            Some(Action::Stop),
            "letting go ends the take"
        );

        // Ctrl+Space: the space is the shortcut's own key, so the app in front never sees it.
        let combo = Shortcut(vec!["ControlLeft".into(), "Space".into()])
            .combo()
            .unwrap();
        let mut matcher = Matcher::new();
        let control = windows_key(0xA2).unwrap();
        matcher.on(
            &combo,
            KeyEvent::Flags {
                keycode: control.code,
                flags: 0x01,
            },
            0x01,
        );
        let space = windows_key(0x20).unwrap();
        let heard = matcher.on(
            &combo,
            KeyEvent::Down {
                keycode: space.code,
                repeat: false,
            },
            0x01,
        );
        assert_eq!(heard.event, Some(Event::Key { down: true }));
        assert!(heard.swallow, "holding it types no space");
    }
}
