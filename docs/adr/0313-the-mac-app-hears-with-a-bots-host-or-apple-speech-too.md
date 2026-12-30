---
status: accepted
---

# The Mac app hears with a bot's host or Apple Speech too

ADR 0310 gave the Mac app one way to hear a held take: the phone's Fluid Speech Pro models, run in
the shell. The phone's Bubble has a second, its Local Transcription switch: off, the take goes to a
bot's host and is heard by whatever speech-to-text that host is set up with, a cloud provider
included. macOS 26 also brings a speech model of its own. The Mac app now offers both.

## Local Transcription is the phone's switch, on the Hold to dictate card

The card draws the Bubble card's Local Transcription switch. On, the Model and Cleanup rows; off,
the Bot row and the phone's Bot sheet, and a held take is a hosted `Take`, the composer's own, so
the host's live words, its cleanup and its refusals are the composer's too. The bot is the device's
one bot for dictation (`bubbleProfileId`), so there is no second pick to keep in step.

The switch is kept in the shell's `hold.json` beside the key, as `localTranscription`, and unset
until first switched. Unset, it reads as whether a model is chosen: that is what decided the
composer's mic before the switch existed, so a Mac that dictated locally keeps doing so and one
that went to its host keeps that. The composer's mic follows the same switch on the Mac.

A Mac that can run no model of its own draws no switch; its takes go to a bot's host.

## Apple Speech is a model in the Model sheet, run by a helper process

Apple Speech is the Speech framework's `SpeechTranscriber` (macOS 26), listed after the two Fluid
Speech Pro sets where the framework says this Mac can run it and knows its language. It is a model
rather than a third switch position because it is one: it hears the same 16 kHz pieces, cut at
pauses, and Smart cleanup tidies its words the same way. Its download is macOS's own
(`AssetInventory`): the system keeps the language's model and shares it with other apps, so it has
no delete.

The Swift side is `gots-speech`, a helper the bundle carries as a Tauri sidecar beside the app's
binary, rather than Swift linked into the app. SpeechAnalyzer exists only on macOS 26 and is
Swift-only; linking it would make the app's binary need the Swift runtime and the 26 symbols weakly
linked, and a mistake there stops the app launching on an older Mac. A process of its own costs a
pipe and fails alone: the shell asks it `status` and `install` once each, and keeps one `serve`
process for the pieces, with the model kept in memory for the process (`modelRetention:
.processLifetime`). It is built from source on the Mac by `scripts/build-apple-speech.mjs`, for
macOS 14 and both architectures, and says on an older macOS that it needs 26.

## Considered

- **Apple's model instead of Smart cleanup.** Apple's published numbers and others' tests are word
  error rates on read speech (LibriSpeech), where it beats Whisper Small. Read speech has no
  "um", restarts or "Tuesday, no, Wednesday", which is what Smart cleanup is for, so those numbers
  say nothing about whether cleanup is still wanted. Smart stays a choice over any model.
- **The older recognizer (`SFSpeechRecognizer`, `DictationTranscriber`).** Its accuracy in the same
  tests is well below the new model's (9.0% against 2.1% word error rate on LibriSpeech clean, in
  Inscribe's benchmark), and below Whisper Small's; it is not offered.
- **Apple's Foundation Models for cleanup.** A cleanup with nothing to download on Apple
  Intelligence Macs. Not built: it would be a second cleanup to keep in step with the phone's prompt
  and SmartPass.
