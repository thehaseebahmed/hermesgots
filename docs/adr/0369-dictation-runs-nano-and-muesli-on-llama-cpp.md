# Dictation runs Cohere Transcribe 2 Nano and Muesli on llama.cpp

**Supersedes ADR 0279 (the Smart Cleanup developer switch), ADR 0318 (the Smart engine picker and the
resident co-loading rule), ADR 0343 (the Developer Dictation test) and ADR 0349 (the Peel ONNX
runtime).**

Dictation has one transcription model and one cleanup engine on every platform. **Cohere Transcribe
2 Nano** hears the take (`ggml-org/cohere-transcribe-2.0-nano-GGUF`, decoder + mmproj) and **Muesli
Cleanup 0.8B** tidies it, both through llama.cpp — on Android through the bundled llama.cpp and its
mtmd audio runtime (`libmtmd.so`), on the Mac through `llama-cpp-2`'s mtmd feature. The bench
measured Nano at 2.63% micro WER over the 20 fixtures after Muesli, ahead of TinyASR, and Muesli
ties or beats the other cleanup engines while being Apache-2.0 and the fastest.

## What is removed

- Fluid Speech Pro (Full and Lite), Peel Listen 1, Apple Speech, Coot Scribe, Emberon-2 and
  SpeakoFlow Mini, with their prompts and files.
- LiteRT, ONNX Runtime, the Apple Speech sidecar helper, `LocalSttTokenizer.kt`, `TdtDecoder.kt`
  and the Mac `litert.rs`/`tdt.rs`/`tokenizer.rs`/`apple.rs`.
- Developer › Dictation: the Smart Cleanup switch, the Smart model picker (and its sheet), and the
  Dictation test page and its stored samples/tables (Dexie version 13 drops them).

## What stays

- Smart cleanup is an ordinary per-device choice in the Model sheet (Normal or Smart); it runs when
  Smart is chosen and its model is on disk, with no developer gate.
- Both models stay loaded together only while `ModelRoom` (Android) or `room.rs` (Mac) reports room,
  and release on memory pressure.
- Nano is the only recommended model; TinyASR is not shipped unless 75 languages becomes a hard
  requirement and then needs its own runtime.
