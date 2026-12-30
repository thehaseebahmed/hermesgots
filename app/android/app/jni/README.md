# Vendored llama.cpp for Smart cleanup

This directory and the `dev/ffmpegkit/llama` package next to it are copied from
[llama-android](https://github.com/ffmpegkit-maintained/llama-android) v0.1.1 (MIT): its JNI bridge
(`llama_jni.cpp`), the CMake project that builds it, and the Kotlin wrapper that gives the app
`Llama.loadModel`, `Llama.complete` and `LlamaResult`.

Gots adds one call to that API (ADR 0318), and the rest of the bridge and the Kotlin is upstream's:

- `smart_complete.h`: a whole cleanup turn, which keeps the fixed prompt's state between takes and
  decodes with prompt lookup.
- `llama_jni.cpp`: `nativeCompleteTurn` over it, and a context made with the rollback states it needs.
- `Llama.completeTurn` and the counts it adds to `LlamaResult`: what `LocalSmartEngine` calls.
- `smart_cli.cpp`: the same turn as a host program, for `bench/smart_cleanup`. It is not in the APK.

The llama.cpp underneath differs too: the published AAR pins a July 2026 build, and that build refuses
Coot Scribe's GGUF —

```
llama_model_load: error loading model: missing tensor 'blk.0.ssm_beta.weight'
```

— because it wants a tensor the model does not have. The libraries in
`app/src/main/jniLibs/arm64-v8a` are therefore built from llama.cpp `000778bff`, which loads and runs
that model. ADR 0285 records why; `scripts/build-llama-android.sh` rebuilds them.

`CMakeLists.txt` differs from upstream in one way: llama.cpp is located by `-DLLAMA_DIR` rather than
a fixed `../../../../llama.cpp`, since the tree is cloned by the script instead of vendored here.
