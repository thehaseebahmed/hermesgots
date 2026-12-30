---
status: accepted
---

# Gots is the phone's voice input as a voice-only keyboard

ADR 0350 put Gots on the phone as a `RecognitionService` and refused a keyboard of ours. The
keyboard chooses which recogniser its microphone calls, and the phones' keyboards hardcode their
own engines: Samsung Keyboard's Voice input list offers only Samsung Voice Input and Google Voice
Typing, and its microphone key calls neither Gots nor another third-party recogniser (FUTO Voice
Input documents the same limit, and Gboard behaves the same way). On Android 13 and later,
`Settings.ACTION_VOICE_INPUT_SETTINGS` opens the Digital assistant app screen, so the warning's
Set up button has no voice-input list to open there.

The decision: Gots ships **Gots Voice Typing**, an auxiliary voice-only `InputMethodService`
(`imeSubtypeMode="voice"`). It stands in the phone's keyboard list beside Google Voice Typing and
Samsung Keyboard. The reader picks it as the keyboard, and its panel dictates into the focused field
through the input connection. The `RecognitionService` stays for apps that call `SpeechRecognizer`
and for ROMs that show the system voice-input picker, with the label `Gots Voice Typing` and the
`DEFAULT` category.

- **What it costs.** A keyboard replaces the keyboard: while Gots Voice Typing is active the reader
  has no letters, and each way costs a switch. The panel is a voice surface, not a second keyboard.
- **What it does not promise.** Samsung Keyboard's microphone key still calls only Samsung's or
  Google's engine, and Samsung's own Voice input screen still lists only those two. The reader
  picks Gots Voice Typing in the keyboard list instead.
