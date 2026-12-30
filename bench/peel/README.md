# The Peel Listen 1 bench

What the experimental on-device model hears, run on a development machine before an APK is built.
`transcribe.py` is the mirror of the phone's `PeelFbank.kt`, `PeelTransducer.kt` and `PeelTokens.kt`
(ADR 0349): the same 80 kaldi log-mel frames, the same three ONNX graphs in the same order, the same
greedy loop from the same `[-1, -1, 0]` history, and the same folding of the model's `<cap>`, `<upp>`,
`<.>`, `<,>`, `<?>` and `<unk>` marks. Change the Kotlin and change this, or the next reader has no
way to see what the phone is doing without a phone.

## Install

```bash
python3 -m venv .scratch/peel-venv
.scratch/peel-venv/bin/pip install -r bench/peel/requirements.txt
```

Download the model once (the `71mb` folder is what the catalogue ships; `46mb` works too), with
the two recordings the model card publishes:

```bash
mkdir -p ~/.cache/gots-peel
hf download BananaPeelLabs/peel-listen-1 --include "71mb/*" --include "samples/*" \
  --local-dir ~/.cache/gots-peel
```

## Run

From the repository root:

```bash
.scratch/peel-venv/bin/python -m bench.peel.transcribe --self-check
.scratch/peel-venv/bin/python -m bench.peel.transcribe \
  --model ~/.cache/gots-peel/71mb ~/.cache/gots-peel/samples/question-in-noise.wav
.scratch/peel-venv/bin/python -m bench.peel.transcribe \
  --model ~/.cache/gots-peel/71mb ~/.cache/gots-peel/samples/background-talker.wav
```

`--self-check` needs no model: it pins the framing, the log floor and the marks, the same numbers
the Kotlin unit tests hold. Both recordings the model card publishes come back as the card prints
them, less its digits pass:

```
How many liters are there in fifty three tablespoons?
And what a coat sir. Set alarm for seven am.
```

## What it doesn't do

- **No digits.** The card's default turns “fifty three” into 53 through a long pass over times,
  money, places and measurements; the phone does not run it, so neither does this. Smart cleanup is
  what writes digits on a phone.
- **No timings that mean anything about a phone.** A desktop answers in 0.02 times the audio; a phone
  is slower, and this bench says nothing about how much.
