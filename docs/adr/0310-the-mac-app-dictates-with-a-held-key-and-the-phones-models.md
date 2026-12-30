---
status: accepted
---

**Superseded on the one-model rule by [ADR 0341](0341-mac-and-android-dictation-stay-in-sync.md)**
(2026-12-25): both models stay loaded where the Mac has room, and Smart runs any of the phone's four
engines, Muesli Cleanup by default, rather than Coot Scribe alone.

# The Mac app dictates with a held key and the phone's models

The phone dictates into any app through the Bubble: a bot over the keyboard, the Fluid Speech Pro
models heard on the phone, Smart cleanup through Coot Scribe, the words typed into the field in
front. The Mac app (ADR 0308) gets the same take with no Bubble: a key held anywhere records, an
overlay shows the take at the bottom centre of the screen, and the words land on the clipboard and
are pasted where the person was typing.

## The take runs in the shell's own process, through the same files

Everything that decides what a take becomes is shared with the phone rather than re-made: the model
catalogue (`src/lib/local-model.ts`, which the Rust catalogue's test reads), the Smart prompt
(`android/.../res/raw/smart_cleanup_prompt.txt`, compiled in) and the SmartPass cases
(`bench/smart_cleanup/pass_cases.txt`, which the Rust port's test runs, beside the Kotlin and Python
tiers). The engine is `app-next/src-tauri/dictation`, a crate of its own so its tests run on Linux:

- **LiteRT 2.4.1**, the version Android's Gradle pins, from Google's prebuilt macOS arm64 dylibs.
  They are loaded at run time (`dlopen`) rather than linked, so an app that cannot load them — an
  Intel Mac, macOS before 14, which is the dylibs' own minimum — opens and says local transcription
  isn't available instead of failing to launch. `scripts/fetch-litert.mjs` fetches them by hash and
  the bundle carries them in `Contents/Frameworks`; nothing binary is committed.
- **llama.cpp through `llama-cpp-2`** for Smart cleanup, on Metal, built only for Apple Silicon.
- **One model in memory at a time** (ADR 0284), the same release order as the phone's.
- **The models download from Hugging Face** into the app's data folder, resumed and checked by
  sha256, the same files the phone downloads.

A take is recorded by the overlay page with the composer's `LocalTake`, so it is cut at pauses and
each piece is heard while the person still talks; the composer's mic in the Mac app uses the same
bridge once a model is chosen. The page lives in the shell's window, so this needs the app open —
the window can be closed, and closing it hides it while Hold to dictate is on.

## The key is a recorded shortcut, heard by an event tap

The person records the shortcut in Settings by pressing it, rather than picking from a list. It is
kept as `KeyboardEvent.code` names, which the page records and the shell maps to macOS key codes
(`hold.rs`, `lib/hold-shortcut.ts`, and a test holding their tables to one another). Modifiers are
read by their device-dependent flag bits, so Right ⌥ is told from Left ⌥. A shortcut is modifiers
and at most one other key, and a key on its own must be a modifier or a function key, so holding
it types nothing. The shortcut counts after 150 ms held; any other key or modifier while it is
down makes the press an app's shortcut, which starts nothing or cancels the take.

The tap is active where Accessibility is allowed, so it can keep the shortcut's own key (Space in
⌃ Space) from the app in front, and listen-only where only Input Monitoring is, which hears the keys
but can't keep one from typing. The tap is made once, so allowing Accessibility later takes a
relaunch to stop that key typing.

## Paste only where it can land

The words go to `NSPasteboard` every time. A ⌘V is posted only where Accessibility is allowed and the
app in front has a focused element; otherwise the words stay on the clipboard and the overlay says
Copied. A paste into nothing is worse than none, since the person cannot tell whether it went.

## The overlay never takes focus

The overlay is a second, transparent webview window (`hold.html`) built `focusable(false)`, raised
with `orderFrontRegardless` at the status level, in every space and over full-screen apps, ignoring
the mouse. Taking focus would move the paste target away from the field the person was typing in.
Its look is a setting: the Dune view or a compact pill like a hosted take's.

## What it costs

- About 17 MB of dylibs and llama.cpp's Metal build in every bundle, Intel's slice included.
- Two macOS permissions plus the microphone, each asked in place.
- Untested on a real Mac in this repository: CI builds and packages it, and the engine's LiteRT path
  is tested on Linux over stand-in graphs with the same runtime version.

## Amendment (2026-12-23): tap for hands free

Holding stays push to talk, and a tap now starts a take too. A press let go within 300 ms leaves
the take running with no key down; the next press of the shortcut, or Escape, stops it, and Escape
also stops a held take. Before this a tap did nothing, which is why it was safe for Right ⌥ to type
⌥-letter characters. A chord still starts nothing. A lone tap of the key now opens the overlay,
which is the point of the change. The overlay going away also ends a hands-free take in the shell,
so a take the page ended by itself (its ten-minute limit, or a refusal) doesn't leave the next press
stopping nothing.


A listen-only tap is also traded for an active one once Accessibility is allowed, so allowing it
later no longer takes a relaunch.

## Amendment (2026-12-24): Escape throws a take away, and the card moves

Escape now cancels a take, held or hands free, and the next press of the shortcut is the one way to
keep it. Two ways to end a take that both keep it left no way to say "not that". The overlay starts
at 0.375 of its page and can be dragged anywhere, or resized from a corner, and keeps both. The
window still never takes a click, so the press is heard by the same event tap as the key and kept
from the app below: a click on a window of Gots would make Gots the active app and move focus away
from the text being dictated into.

## Amendment (2026-12-24): each look has its own size and transparency, set in Settings too

Resize, under the overlay pictures, draws the chosen look at the size it has on screen, with a corner
to drag and a transparency slider; dragging a corner of the overlay itself still works. The two looks
no longer share a zoom, since a pill and a card want different ones, and `hold-overlay.json` keeps the
card's bottom centre rather than the window's top left, so a new size or the other look stands on the
same spot. An older file's one zoom becomes both looks'. Transparency fades the card's surface and not
its words, up to 80%: a whole overlay faded is one that can't be read. Both cards are 0.8 of their
earlier width.

A local take's bars came from the 4096-sample chunks its audio is cut from, four a second. They are
now read from the mic 20 times a second, as a hosted take's are.
