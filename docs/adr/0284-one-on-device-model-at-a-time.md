---
status: accepted
---

**Superseded on the one-model rule by [ADR 0318](0318-smart-cleanup-keeps-both-models-where-the-phone-has-room.md)**:
the other model now stays loaded where the phone has room for both. The failure it describes, the
load logs and the CPU-only retry stand.

# One on-device model at a time

The phone hears a take with Fluid Speech Pro (0.6 GB for Lite, 1.2 GB for Full) and tidies it with
Coot Scribe (about 0.9 GB resident at the 4096 context the engine asks for). Both were kept loaded:
each engine held its model from the first take to the process's end. On a phone without the room for
both, the second load fails.

- **The failure this fixes.** A Coot Scribe load on a phone that has just transcribed a take answers
  `LlamaException$ModelLoadFailed` — "check … that the device has enough RAM" — even though the GGUF
  is present, passes its checksum, and is an architecture the bundled llama.cpp knows
  (`qwen35`). The device's own numbers at the moment of failure: a 930 MB native heap with 818 MB of
  it in swap, and the load wanting another ~0.9 GB (measured on a host: 48 MB to 903 MB peak RSS).
  Nothing is wrong with the model or the prompt; there is simply no room for a second one.
- **The rule.** A phone holds at most one of the two models. Each engine releases the other before it
  loads its own: `LocalSmartEngine.clean` releases the transcription model (and logs that it did),
  and the transcription paths — the Bubble's take and the composer's `LocalStt.transcribe` — release
  the cleanup model. The first take after a cleaned one reloads the model it needs, which costs a
  second or two and is the price of not losing the take.
- **Why the releases sit where they do.** Each is called from a thread that holds neither engine's
  lock, so the two engines never wait on each other's locks in opposite orders. `clean`'s own release
  is a second line of defence that logs, so a phone that cannot fit even one model says so in
  `gots-smart` instead of failing quietly.
- **A load that fails says what it had.** The runtime's own reason for refusing a GGUF goes to stderr,
  which an app's logcat cannot read, so the engine logs `Llama.getSystemInfo()`, the phone's available
  memory and the file's size before its first load, and every attempt with the `gpuLayers` it used.
  The CPU-only path hands llama.cpp an empty device list and the other leaves it at its default, so a
  failed load is retried once on the other path — both attempts logged.
- **The context stays at 4096.** The buffers are a few tens of MB against the weights' 0.9 GB, so
  shrinking the context would cost long takes their room and buy nothing worth having.

## Considered options

- **Keeping both loaded and retrying the load after the transcription model is freed.** Rejected:
  the retry is the same load, and the words are already out — there is nothing to wait for.
- **Downloading a smaller quant of Coot Scribe.** Rejected for now: Q4_K_M is already the small one
  the publisher ships, and the fault is holding two models, not one model being large.
- **Releasing the cleanup model after every take instead of on the next transcription.** Rejected:
  the same reload, paid on a path that may never come, and it would leave the next take paying it
  twice.
