---
status: accepted
---

**Superseded on one point by [ADR 0277](0277-local-transcription-looks-neutral-names-itself-and-hears-the-composer.md)**: the Model sheet no longer says Recommended or names older and newer phones — each model carries one static line (Lite “Faster, good for everyday use”, Pro “Slower, more accurate transcription”). Everything else here stands.

**Superseded on the cleanup model, its prompt and the removal of the static text layer by [ADR 0280](0280-cleanup-is-coot-scribes-reply-unchanged.md)**: Smart cleanup is Coot Scribe 0.8B through llama.cpp with its own prompt, Normal types the words as heard, and neither runs a static cleanup edit around the model. Everything else here stands.

**Changed by [ADR 0288](0288-a-take-the-phone-heard-is-the-sync-servers-default-profiles.md) on where the take is logged**: a take the phone's own model heard is a row on the sync server's default profile, not on the bot it was dictated with, and the coin keeps drawing that bot. Everything else here stands.

# Local transcription hears the take on the phone

Settings › Dictation gains a **Local Transcription** switch. When it is on, the Bubble's takes are
decoded on the phone with Fluid Speech Pro through LiteRT instead of being uploaded to the bot's
host. The Bot row is removed from the Bubble card and a **Model** row replaces it above the footer:
the chosen model's name and a chevron open the Model sheet, where a missing model has an icon-only
Download button, a downloading one shows its percent, and a ready one has an icon-only delete
button. The Model sheet has no explanatory line and no Downloaded label: on newer phones Pro says
“Recommended” and Lite is the Lite model for older phones; on older phones Lite says “Recommended”
and Pro is the Pro model for newer phones.

- **One 20 s model set per backend.** The model publisher ships the same 0.63 B TDT model in
  `f16` encoders for the GPU/NPU and `i8` encoders for the CPU, with separate 10 s, 20 s and 30 s
  graphs. The app ships only the 20 s graph of each set: Full (f16 encoder, 20 s mel, decoder,
  tokenizer) is about 1.2 GB, and Lite (i8 encoder, 20 s mel, decoder, tokenizer) is about 0.7 GB.
  The Full set is recommended from 8 GB of RAM; under that the Lite set is. The reader can still
  choose the other model on the Model sheet, once that model is downloaded: no model is chosen
  automatically and the Model row reads “Not selected” until one is. Audio over 20 s is cut into
  consecutive 20 s windows, each transcribed and the texts joined, so no length is truncated.
- **The weights are downloaded, never packaged.** Files are fetched from
  `litert-community/fluid-speech-pro` into app storage and checked by byte count and SHA-256 before
  a `.verified` marker lets them load. The download runs in a foreground service with an ongoing
  notification showing the percentage and a Cancel action. Each file is fetched into a `.part` file
  and resumed with an HTTP `Range` request after a dropped connection, with backoff retries while
  the service is alive; Cancel keeps the part so pressing Download again resumes it.
- **LiteRT through its Kotlin SDK, with fallback.** The mel front end, encoder and decoder run as
  LiteRT `CompiledModel` graphs; the Full set tries the Qualcomm NPU, then the GPU, then the CPU,
  and the Lite set runs on the CPU. The decoder is always CPU. The Kotlin plugin needed Kotlin
  2.4.0 to read the LiteRT API's metadata.
- **Clean mode lives on the phone; Smart cleanup is an optional second step.** (Cleanup's model,
  prompt and removal of static edits are superseded by [ADR 0280](0280-cleanup-is-coot-scribes-reply-unchanged.md).) A local take's words
  are never sent to a host model for tidying and the host has no cleanup route for them. Fluid
  Speech Pro's clean mode edits repeated words and filler words; the published LiteRT files omit
  the publisher's learned clean-mode adapter, so the engine applies the same text edits locally
  before the take is typed. The Dictation settings also offer **Cleanup: Normal or Smart**: Smart
  downloads Qwen3.5-0.8B packed for LiteRT-LM (0.5 GB, `litert-community/Qwen3.5-0.8B`), the base
  FluidVoice's Fluid-1 Pico builds on, and runs it over the finished words with greedy decoding
  and thinking off (`LocalSmartEngine`). It also interprets spoken formatting directives
  (punctuation names, new lines, bullet points, quantities and named emojis). A reply is accepted
  only inside the take's word bounds (`SmartText.tidy`); otherwise the words as heard land. The
  Cleanup choice is per device, defaults
  to Normal, and deleting the Smart model returns it to Normal. When the phone has a bot, the
  completed take is still logged to its History like any Bubble take; a botless local take just
  types its words.
- **One engine API owns the pipeline.** `LocalSttEngine` takes 16 kHz mono 16-bit PCM (or a WAV),
  cuts 20 s windows through the single 20 s mel/encoder graph, runs the greedy TDT decode, decodes
  token ids with the model's `tokenizer.json`, and cleans the joined text. Loading, inference and
  cleanup are synchronized and `close()` releases every native handle. `LocalSmartEngine` owns the
  optional LiteRT-LM engine behind Smart cleanup on its own lock and releases it on teardown.
