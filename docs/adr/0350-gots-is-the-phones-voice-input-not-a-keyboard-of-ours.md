---
status: superseded by ADR 0352
---

# Gots is the phone's voice input, not a keyboard of ours

Dictating into another app has been the **Bubble**'s job: a mark over the keyboard that starts a take
and types its words through the accessibility service. That costs four Android grants, and the
accessibility one is the grant readers distrust and the one a store review asks about. Android has a
second surface that puts speech into another app's field without any of it: a `RecognitionService`,
which another keyboard's own microphone key binds. Gots declares one, and the words land in the field
that keyboard is already typing into.

The decision: this is the surface for dictation outside Gots, and it is not a keyboard of ours. Gots
ships no IME — no letters, no suggestions, no mic panel.

- **Why not an IME.** A keyboard replaces the keyboard: with a mic-only panel the reader loses typing
  while dictating and pays a switch in each direction, and a keyboard of our own is a second product
  with its own privacy policy and its own review. A `RecognitionService` adds no surface the reader
  has to learn.
- **What it costs.** The client chooses. Gboard may send its microphone key to Google's own
  recognizer whatever the reader picks, and no app can set the default itself — the phone holds it in
  `Settings.Secure`, and the row can only read it and open `ACTION_VOICE_INPUT_SETTINGS` where the ROM
  exposes that page. So the first step of this work is a probe: one fixed sentence, no microphone, to
  learn whether a keyboard on that phone reaches Gots at all.
- **What the surface cannot promise.** The client inserts the words, so a partial it has already
  committed cannot be replaced by a tidier final one. Only the Bubble's sink types into another app
  under Gots's control, which is why the Bubble stays rather than being retired.
- **The take is one feature, not two.** A take heard through a keyboard's microphone uses the
  transcriber and the cleanup AI Dictation is set to, logs one row in History like a Bubble take, and
  is a **Take** in the glossary's sense; the Bubble and the voice input are two inputs to one feature.

## Considered options

- **Retire the Bubble once the voice input works.** Refused by the reader: the accessibility path keeps
  working, and it remains the only surface a phone reaches when its keyboard ignores a third-party
  recognizer.
- **The assist role (`VoiceInteractionService`).** Needs the ASSIST role and behaves as an assistant
  rather than a keyboard's microphone, which is a different feature.
