---
status: accepted
---

# The experimental on-device model is Peel Listen 1, on a second runtime

Settings › Dictation offers two transcription models, both Fluid Speech Pro sets: `.tflite` graphs
that LiteRT runs (ADR 0284's memory rule, ADR 0254's provider-first picker). A reader asked for
`BananaPeelLabs/peel-listen-1` to be shipped beside them as an experimental on-device model. It is a
65 M-parameter zipformer transducer published as ONNX for sherpa-onnx — an encoder, a decoder, a
joiner and `tokens.txt` — so LiteRT cannot run a byte of it. Shipping it means a second runtime on
the phone, not another row in the same catalogue.

The decision: Peel Listen 1 is a third transcription row, id `peel`, marked Experimental in its one
static line (“71 MB · Experimental: quick, English only”), downloaded into the same
`local-stt/peel` folder by the same store and chosen by the same rule as the other two. It is never
the model `recommendedId` answers: the recommendation stays the Fluid Speech Pro set this phone's
RAM can hold, and a reader who wants the experimental model downloads and picks it themselves.

- **What runs it.** ONNX Runtime Android (`com.microsoft.onnxruntime:onnxruntime-android`), its Java
  API — the same one the bench on a computer uses, so the code that is timed on a desktop is the
  code that runs on the phone. The AAR costs about 15 MB per ABI in the APK, against models of
  1.2 GB and a llama.cpp runtime already shipped.
- **The three graphs, as exported.** The encoder takes `x` `[1, T, 80]` float frames and `x_lens`
  `[1]`, and answers `encoder_out` `[1, T', 512]` and `encoder_out_lens`. The decoder is stateless
  and takes `y` `[1, 3]` — the last three token ids — for `decoder_out` `[1, 512]`. The joiner takes
  one encoder row and one decoder row for 500 logits. There is no duration head and no recurrent
  state, so a step is one joiner call and the loop is 30 lines (`PeelTransducer`), not the TDT loop
  the Fluid sets use.
- **The frames are kaldi's, and they are ours to write.** The model has no front end: 16 kHz mono
  samples become 80 log-mel energies in a 25 ms Povey-windowed frame every 10 ms, DC removed,
  pre-emphasised at 0.97, over a 512-point spectrum between 20 Hz and 400 Hz below Nyquist
  (`PeelFbank`). The unit test pins those numbers against kaldi's own fbank on a 440 Hz tone; a
  front end that is merely plausible decodes silence into words.
- **The decoder's first history is three ids of nothing.** The exported decoder multiplies the
  embedding of a negative id by zero before its convolution, so `[-1, -1, 0]` is how it is told "no
  previous words yet". Started from `[0, 0, 0]` instead, the first five encoder frames answer junk —
  `Mm` before every recording, and the opening words of a take lost — which is what a first version
  of this shipped before the bench showed it. sherpa-onnx starts from the same `[-1, 0]`; the Kotlin
  loop now starts from `[-1, -1, 0]` and matches it token for token.
- **The words are the model's own marks.** `tokens.txt` holds 500 BPE pieces with `▁` opening a word
  and four marks the model writes instead of casing and punctuation: `<cap>` lifts the first
  lowercase letter of the word before it, `<upp>` uppercases that word whole, `<.>`, `<,>` and `<?>`
  are added to it, and `<unk>` is dropped (`PeelTokens`). `how <cap> many liters <?>` lands as
  `How many liters?`, which is what the model card's own `_tidy` does.
- **Numbers stay words.** The card's default `digits=True` pass turns “fifty three” into 53 through
  some 140 lines of case rules for times, money, places and measurements. None of it is ported:
  Peel's words land as heard, and Smart cleanup — already an option on this screen — is what writes
  the digits. A take read with Peel and Cleanup Normal says “fifty three tablespoons”; with Smart it
  says 53.
- **One on-device model at a time still holds.** Choosing Peel closes the LiteRT sets before it
  loads, `LocalSttEngine.close` and `loaded` report Peel's sessions beside theirs, and the Bubble's
  and composer's paths release Coot Scribe before any transcription as they already did. Peel
  itself is small (71 MB of weights, 209 MB peak for a take measured here) — the rule is kept for
  the LiteRT sets' sake, not its own.
- **Measured against the sets beside it, and it is a cheaper model, not a better one.** On one
  machine, the same 20 s windows, the CPU only, and the same word-error scoring the phone's
  accuracy test uses (`LocalSttAccuracyTest`'s normalisation), over the eight recordings in
  `bench/dictation/fixtures` plus the app's own `stt-sample`:

  | | Peel 71 MB | Fluid Lite 0.66 GB | Fluid Full 1.22 GB |
  | --- | --- | --- | --- |
  | Word error rate, clean speech (seven recordings, no proper nouns) | 0.99 % | 0.99 % | 0.99 % |
  | Word error rate, the names recording (`Haseeb`, `Nous Research`) | 50.0 % | 35.7 % | 35.7 % |
  | Word error rate, the fixtures with white noise at 5 dB | 3.0 % | 2.0 % | 2.0 % |
  | Real-time factor, desktop CPU, 4 threads | 0.017 | 0.025 | 0.077 |
  | Peak memory for one take | 209 MB | 1,519 MB | 3,784 MB |
  | Languages | English | 25 European | 25 European |

  So on clean speech the three are the same model to the word; Peel loses the proper-noun case,
  loses a word in noise here and gains one there (at 10 dB and 0 dB it scored better than either
  Fluid set), and is faster only on a machine with no accelerator: Fluid's Full set runs 117×
  real time on a Snapdragon's NPU and 74× on its GPU, where Peel has one CPU path and nothing
  else. What Peel buys is size and memory — a tenth of Lite's — and it wins the one comparison
  that is real overlapping speech rather than mixed white noise: both of the recordings the model
  card publishes, where both Fluid sets answer “table scores” for “tablespoons”, drop “and what a
  coat” and say “seven air” for “seven am”, Peel is exact.
- **Measured against itself.** Both recordings the model card publishes come back word for word
  on both the 46 MB and the 71 MB sets, at an RTF of 0.02 on a desktop through this same Kotlin
  code (`bench/peel`). Greedy and the card's four-path modified beam search answer identically on
  both.
- **It is the phone's row.** The Mac and Windows shells hear takes with Fluid's `.tflite` graphs
  through their own Rust catalogue and have no ONNX Runtime, so nothing of Peel can run there. The
  Model sheet lists a model only where the device's own state names it — the `peel` row is drawn on
  Android and nowhere else, and a press there is what downloads it.
- **What this means for the row.** Peel is a fourth option, not a replacement: the phone keeps
  recommending the Fluid set its RAM holds (ADR 0254's rule is untouched), and a reader chooses
  Peel for the 71 MB and the room it leaves, knowing it is English only, writes numbers as words
  until Smart cleanup runs, and has no NPU or GPU path. Nothing in the ship needs it to be more
  accurate than what is there.

## Considered options

- **Converting the ONNX graphs to `.tflite` and running them on LiteRT.** Rejected: it needs a
  converter toolchain in the loop, the converted files would no longer be the bytes the publisher
  checksums, and the encoder's zipformer ops are the kind that conversion gets subtly wrong.
- **sherpa-onnx's own runtime.** There is no official Android artifact on Maven Central; the only
  one is a third-party wrapper (`com.bihe0832.android:lib-sherpa-onnx`) with its own JNI and an API
  that is not the model card's. The repository already builds llama.cpp itself rather than trust a
  published AAR (ADR 0285); wrapping a private JNI for one experimental row is the same trade
  refused.
- **The 46 MB set instead of the 71 MB one.** Rejected: the card recommends 71 MB — more accurate
  and, at these sizes, faster on one thread — and 46 MB saves 23 MB of download against a model
  that is already a tenth of the Lite set. The catalogue can offer both later; the store keys
  folders by id, so a second row is a second id.
- **Replacing Fluid Speech Pro with Peel for phones under 8 GB.** Rejected: measured on the same
  recordings Peel is not more accurate (0.99 % against 0.99 % on clean speech), it is worse on
  proper nouns, and its only speed win is on a machine with no NPU or GPU — which is the one thing
  a phone has that a desktop does not. A cheaper row is worth offering; a worse trade is not.
- **Modified beam search, the card's own decode.** Rejected for now: it answers the same text as
  greedy on both published recordings, and it would add a hypothesis tree and a log-probability
  ranking to a loop that is currently one argmax per frame. Worth revisiting if a take reads worse
  than the card claims.
- **Porting the card's digits pass in this change.** Rejected: it is the largest, least
  testable part of the card's own script, Smart cleanup already writes digits, and a half-ported
  number rule would be worse than words. It is the follow-up if readers keep choosing Peel.

**Superseded on this point by [ADR 0369](0369-dictation-runs-nano-and-muesli-on-llama-cpp.md)**: dictation now ships only Cohere Transcribe 2 Nano and Muesli Cleanup, both on llama.cpp, with no developer switch, engine picker, Dictation test or Peel runtime.
