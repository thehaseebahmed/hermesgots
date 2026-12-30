# 0285 — The app builds its own llama.cpp

Date: 2026-12-18
Status: Accepted

## Context

Smart cleanup runs Coot Scribe 0.8B Q4_K_M, a GGUF, through `dev.ffmpegkit-maintained:llama-android`
v0.1.1. Every cleanup failed on the phone with the library's generic `ModelLoadFailed`, in about half
a second, while the file on disk was byte-identical to the catalogue (`1793963f…175`).

The library's own reason goes to stderr, which an app cannot read. Building the llama.cpp that AAR
pins (`2da668617612d2df773f966e3b0ee22dc2beef7b`, its submodule at the v0.1.1 tag) and loading the
model on a desktop reproduced it exactly:

```
llama_model_load: error loading model: missing tensor 'blk.0.ssm_beta.weight'
```

The AAR's runtime requires `blk.N.ssm_beta.weight` for this architecture; Coot Scribe has no such
tensor — not in its GGUF, not in its source weights, whose only `ssm` names are `A_log`, `dt_bias`,
`conv1d` and `norm`. The AAR is from July 2026, the model from December 2026: the loader predates the
model, and no app-side change can bridge that. Freeing memory first (ADR 0284) did not help, because
memory was never the problem.

No newer AAR exists — v0.1.1 is the library's only release and its submodule has not moved since.
llama.cpp `000778bff` (current master) loads and runs the same file, and with the app's exact prompt
it passes the cleanup bench 8 of 8.

## Decision

The app carries its own llama.cpp. `app/src/main/jniLibs/arm64-v8a` holds `libllama.so`, `libggml.so`,
`libggml-base.so`, `libggml-cpu.so` and `libllama_jni.so`, built for arm64-v8a from llama.cpp
`000778bff` with NDK r28, stripped, 16 KB page aligned. The AAR dependency is gone.

The Kotlin wrapper (`dev.ffmpegkit.llama`) and the JNI bridge (`app/jni/llama_jni.cpp`) are vendored
from llama-android v0.1.1 unchanged, so `LocalSmartEngine` keeps the API it already called. Only
`CMakeLists.txt` is adapted: llama.cpp is found by `-DLLAMA_DIR` instead of a path relative to a
submodule.

`scripts/build-llama-android.sh` rebuilds all five libraries from the pinned commit; moving to a newer
llama.cpp is that script plus a bench run.

## Consequences

- Smart cleanup runs the model it was designed around, on a runtime that reads it, and the bench's
  8 of 8 is the app's own build rather than a desktop stand-in.
- The repository now holds ~7 MB of native libraries, and updating them is a rebuild we own rather
  than a dependency bump. The script and the pinned commit make that a routine job; the price is that
  security or performance fixes in llama.cpp reach the app only when someone runs it.
- Nothing changes for other ABIs: the app ships arm64-v8a only, as before.
- If llama.cpp later drops this model's architecture, the pin stays where it is until the bench is
  re-run against the newer build — the bench, not the version number, is what decides.
