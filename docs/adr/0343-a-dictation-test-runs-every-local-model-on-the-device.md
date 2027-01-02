---
status: accepted
---

# A dictation test runs every local model on the device

Which model should stand behind Smart cleanup (ADR 0318, ADR 0342) was settled with public datasets on
a host. The owner asked for the same comparison in the app, like the provider Speed test (ADR 0330), with samples
people make from their own voice, since accent, first language and the way someone corrects themselves
are what those datasets lack.

## It runs on the device, with the page open

This is the exception to **Plugin first**: the models being compared are the phone's and the Mac's, and
a host has none of them. Every reply is written as it comes back, so leaving the page or the app stops
the test after the sample in hand and coming back carries it on. Nothing is stuck and nothing is lost.

Both platforms got it in one change (ADR 0341). Each answers three calls that name a model outright, so
a test never changes what the device dictates with, and a time never includes loading the model. One
model runs all its samples before the next loads, after one untimed run.

## A sample is the words heard and the words that should be typed

- Thirty-six are built in, twelve each from three public sets by different authors (CC BY 4.0 and
  Apache 2.0, credited on the sample): half need a fix and half are already right, because a model that rewrites good text is as bad as
  one that misses a slip.
- The rest are made on the device from a recording, a sound file, a recent dictation or typed words. A
  model writes the first answer and the person corrects it. The models take turns at that, so none sets the answers it
  is then scored on. A sample with sound also tests the transcription models, against what was said word for word. With no Smart model on the device, those are
  all the test compares.
- A sample may carry the speaker's country and first language, and has no field for a name.
- **Samples stay on the device.** The owner chose to build it without a way to submit them. A voice
  can't be made anonymous or taken back once published, so that needs a decision of its own.

## The result leads with who won, and says when nobody did

A reply is right when it says the same words as the answer. Case, punctuation, whether a number is in
digits and small filler words don't count, since an answer is one person's style. The most right leads,
then the most words right, then the quicker.

Two things keep a small test honest. The words **As heard** are scored as an entrant, so a model that
does no better than no cleanup is seen to. And first place reads *Too close to call* unless a sign test over the
samples only one of the two got right puts the split under one chance in twenty.

On the built-in samples, run through the Mac's engine on Linux, that matters: Muesli got 29 of 36 right,
Coot Scribe 28, SpeakoFlow Mini and Emberon-2 26 each, and the words as heard 18. No model is told apart from
another. The set shows what each gets wrong; it is too small to pick a default by.

## Considered options

- **Running on the host.** Rejected: it would time and test other builds of the models than the ones
  that type the words.
- **Scoring punctuation.** Rejected: two careful people punctuate a sentence differently. A sample opens
  to every model's reply for reading.
- **Built-in recordings.** Left out: the public ones are read speech without corrections, or carry no licence.

**Superseded on this point by [ADR 0369](0369-dictation-runs-nano-and-muesli-on-llama-cpp.md)**: dictation now ships only Cohere Transcribe 2 Nano and Muesli Cleanup, both on llama.cpp, with no developer switch, engine picker, Dictation test or Peel runtime.
