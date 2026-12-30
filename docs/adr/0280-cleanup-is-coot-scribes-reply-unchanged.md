---
status: accepted
---

# Cleanup is Coot Scribe's reply, unchanged

**Superseded on the deterministic pass by [ADR 0287](0287-a-list-and-a-counted-number-are-written-by-the-pass.md)**:
the model, its prompt, its GGUF and its greedy settings stand, and a list and a counted number are
written by `SmartPass` before and after the reply. Everything else here stands.

The phone's Smart cleanup model is Coot Scribe 0.8B (`Coot-AI/coot-scribe-0.8b`, Q4_K_M GGUF,
534,701,696 bytes), not Qwen3.5-0.8B on LiteRT-LM. Its published system prompt is the whole of the
cleanup instruction, and the model's reply is what reaches the user: no deterministic edit runs
before or after it.

- **The model is a GGUF run through llama.cpp.** `LocalSttModels` holds Coot's Q4_K_M file and
  checksum; `LocalModelStore` downloads it into the same verified per-model folder as the speech
  sets. `LocalSmartEngine` loads it through `dev.ffmpegkit-maintained:llama-android:0.1.1`
  (prebuilt llama.cpp b9878, CPU/NEON, arm64-v8a), context 4096, greedy at temperature 0, and
  releases it on teardown.
- **The prompt is Coot's, used as written.** `res/raw/smart_cleanup_prompt.txt` is the publisher's
  system prompt. The user turn is the model card's wrapper:
  `<transcript>\n{words}\n</transcript>\n\nOutput only the cleaned transcript.`. Qwen3.5's own
  template writes a closed `<think>` block when thinking is off, but llama-android's ChatML wrapper
  stops at `<|im_start|>assistant\n`; the engine closes the turn with that block in the user text so
  Coot answers without a thinking trace. The model reply is returned exactly.
- **The static checks are gone.** Fluid Speech Pro's clean-mode edits (`LocalSttClean`) are deleted:
  `LocalSttEngine` answers the transcribed words unchanged, so Normal types the words as heard.
  `SmartText`'s prepare/settle/tidy/polish/word-bound layer is deleted too; the model alone cleans,
  corrects, formats and guards the transcript. `LocalTake` and the Bubble type the cleanup reply
  without trimming or editing it.
- **Failure still costs no words.** A missing model, failed load or empty reply answers `null`, and
  the caller types the words as heard. The bundled llama.cpp AAR ships arm64-v8a only; on another
  ABI Smart cleanup answers `null` and the take lands its heard words. The History row keeps its
  `heard` words beside a `smart` level when the reply differs.
- **An older Smart model on disk is pruned.** Downloading a model deletes any file its folder
  holds that the model's catalogue no longer names, so the old Qwen3.5 `.litertlm` does not sit
  beside Coot's GGUF.
- **The bench measures the shipped path.** `bench/smart_cleanup` runs the same prompt and GGUF with
  `llama-cpp-python`, without a deterministic layer, over Coot-oriented fixtures and eval cases.

## Considered options

- **Keeping the LiteRT-LM runtime and its Qwen3.5-0.8B file.** Rejected: the user asked for Coot
  Scribe, and the publisher ships it as GGUF rather than a `.litertlm` bundle.
- **Keeping `SmartText` around the new model.** Rejected: the request removes static checks; the
  model's prompt covers the cleanup rules, and the reply is returned as it came back.
- **Keeping Fluid Speech Pro's clean-mode edits as Normal.** Rejected: those edits are the static
  layer being removed; Normal is now the words as heard.
