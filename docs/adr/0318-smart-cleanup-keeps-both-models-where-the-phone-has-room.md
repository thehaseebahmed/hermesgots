---
status: accepted
---

**Superseded on the default engine by [ADR 0342](0342-smart-cleanups-rules-act-only-on-plain-commands.md)**
(2026-12-25): Muesli Cleanup stands behind Smart, not Coot Scribe. **And on the Mac by
[ADR 0341](0341-mac-and-android-dictation-stay-in-sync.md)**: it no longer keeps Coot, and shows the
Smart model row too.

# Smart cleanup keeps both models where the phone has room, and Developer picks its model

Three changes to the phone's Smart cleanup, made together because each needed the same rebuilt
llama.cpp bridge (`libllama_jni.so`, ADR 0285).

## Both models stay loaded when the phone can hold them

This supersedes ADR 0284's rule that a phone holds one on-device model at a time. Before each load,
the other model stays loaded only when `ActivityManager.MemoryInfo` says the load fits with a margin
left over: `ModelRoom.fits` asks for `availMem` less what the model needs to leave at least twice the
system's `threshold`, and never less than 768 MB, and it refuses outright while `lowMemory` is set.
Otherwise the other model is released first, as every take did before this.

- **What a model needs** is measured, not its file size: a Smart engine's `residentBytes` is its peak
  resident size answering at the 4096 context, measured on a host with `smart_cli` (Coot Scribe and
  Muesli about 1.2 GB, Emberon-2 about 0.43 GB, each rounded up). Qwen3.5's 248k-token vocabulary
  makes the output buffer most of what the 0.8B models hold beyond their 0.5 GB of weights. The
  transcription model needs its files plus 256 MB.
- **The system can still take them back.** `LocalSttPlugin` registers `ComponentCallbacks2` on the
  application and `BubbleService` overrides `onTrimMemory`: from `TRIM_MEMORY_RUNNING_LOW` while
  running, and every background level, both models are released off the main thread. A model in use
  finishes its take first.
- **A load that fails is unchanged.** The CPU-only retry and its logs (ADR 0284) stand, and the take
  still lands its heard words.

## The turn is written out in full, read once, and decoded with prompt lookup

`Llama.completeTurn` (`nativeCompleteTurn`, `app/jni/smart_complete.h`) replaces `Llama.complete`
for Smart cleanup.

- **No chat template is applied.** Each engine's exact trained format is written by `SmartTurn`. This
  fixes Coot Scribe's prompt, which opened a second, empty assistant turn after its think block: the
  bridge's template closed the user text that already closed itself. The fixed turn leaves the
  bench at 11 of 11 fixtures and 16 of 16 eval cases, as the old one did, and the Mac's `smart.rs`
  sends the same turn.
- **The fixed prefix is read once per load.** A turn is a `prefix` (the instructions) and a `body`
  (the words). The context's state after the prefix is saved with `llama_state_seq_get_data` and
  restored on the next take with the same prefix. On a host this took Coot's prompt reading from
  about 600 ms on the first take to about 160 ms on the next.
- **Prompt lookup decoding.** A cleanup mostly copies its input, so after each token the two latest
  tokens are looked up earlier in the take and the reply, up to three of the tokens that followed are
  proposed, and all of them are checked in one batch. A proposed token is kept only where greedy
  decoding picks it anyway, so the reply is unchanged: the bench's `--no-lookup` runs give the same
  replies. A rejected draft is removed with `llama_memory_seq_rm`, which a hybrid model (Qwen3.5,
  LFM2) can do only for the last `n_rs_seq` positions, so contexts are made with `n_rs_seq = 4`. On a
  4-thread x86 host, three 60–90 word takes wrote 15–17% faster on Coot and Muesli with about 62% of
  proposals kept, and about 4% faster on Emberon. A phone's decode is more memory-bound than a
  desktop's, so it should gain at least as much there, but no phone has measured it yet.

## Developer › Smart model picks the model behind Smart

Smart stays one row everywhere a reader sees it. Developer › Dictation › Smart model, shown on a
phone while Smart Cleanup is on, picks which model stands behind it: Coot Scribe 0.8B (default),
Muesli Cleanup 0.8B v12 (`Muesli-HQ/qwen35-0.8b-muesli-cleanup-v12-gguf`, Apache-2.0) or Emberon-2
350M (`PromethicLabs/Emberon-2`, LFM Open License, English only). Each keeps its own folder, and Coot
keeps `smart`, so a phone that already downloaded it keeps it. A picked engine that is not downloaded
reads as Smart not downloaded, and it downloads from the Model sheet like any other model. The Mac
keeps Coot.

The bench now drives `smart_cli`, the phone's turn built for the host (`build-runner.sh`), with
`--engine`. On the current suites: Coot 11/11 and 16/16, Muesli 11/11 and 15/16, Emberon 10/11 and
14/16. The misses are style calls the suites wrote for Coot ("three o'clock" against "3 o'clock", and
"I was - I'm going" kept as "I was going"), so the suites cannot rank the three yet. Real takes have
to.

## Considered options

- **Asking a model the size of its file.** Rejected: Coot holds more than twice its file once its
  context and output buffer are allocated.
- **llama.cpp's own speculative decoding (`common/speculative`).** Rejected: the bridge builds only
  the core library (`LLAMA_BUILD_COMMON=OFF`), and the n-gram lookup this needs is a few dozen lines
  over the core API.
- **Naming each engine where Smart shows.** Rejected by the owner: Smart keeps its name, and the
  choice is a developer switch.

**Superseded on this point by [ADR 0369](0369-dictation-runs-nano-and-muesli-on-llama-cpp.md)**: dictation now ships only Cohere Transcribe 2 Nano and Muesli Cleanup, both on llama.cpp, with no developer switch, engine picker, Dictation test or Peel runtime.
