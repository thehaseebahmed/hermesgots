---
status: accepted
---

# A list and a counted number are written by the pass, not the model

Smart cleanup keeps a deterministic pass around Coot Scribe 0.8B: `SmartPass.prepare` before the
model and `SmartPass.settle` after it, mirrored in `bench/smart_cleanup/pipeline.py`. This supersedes
"no deterministic edit runs before or after it" in [ADR 0280](0280-cleanup-is-coot-scribes-reply-unchanged.md).
The model, its prompt, its GGUF and its greedy settings are ADR 0280's, unchanged.

The pass exists because two of the shapes a reader expects from a dictation are not in the model's
gift, measured on the shipped prompt and the shipped GGUF (`sha256 1793963f…`):

- **A list written as prose stays prose.** "Grocery list. Apples, mangoes, bananas. Milk. Oh no. Uh
  Greens." comes back "Grocery list: apples, mangoes, bananas, milk. Oh no—greens." — one line, and
  the corrected item kept beside the one it replaced. Given the same list already on its own `- `
  lines, the model returns it line for line. The shape has to go in before it.
- **A counted number said as words comes back as words.** "Testing one, two, three." comes back
  unchanged, and a counted run already written in digits came back as words in one of five runs. The
  model also writes "three o'clock" as words, so digits have to come out after it.
- **The prompt cannot be taught either rule at this size.** Two candidate prompts that state the
  digit rule and the list rule, one of them with examples, left both takes byte-identical. One of
  them also broke two fixtures the shipped prompt passes: "three o'clock" became "3 o'clock", and
  "new line" stopped splitting the reply.

The pass writes a list only when the speaker names one, and writes one item a line: "- " for a named
list, "1. " for a list the speaker counts ("Number one", "Number two"). A correction said between two
items ("Oh no", "No wait", "Scratch that", "I mean") replaces the item before it. A bare comma list in
ordinary speech stays a sentence, because bulleting every one of them turned prose into a list.

## Considered options

- **A prompt change alone.** Rejected: measured, above. It changes neither reported take, and it costs
  two shapes that already work.
- **A bigger or another on-device model.** Rejected: the phone holds one cleanup model at about
  0.9 GB, and the two rules are the whole of what it misses.
- **Writing the digits before the model.** Rejected: a counted run written before it came back as
  words, so the number is not the model's to keep.
- **Leaving the promise at "removes fillers and fixes punctuation".** Rejected: the takes a person
  dictates are notes, and one line per item and a number as a digit is what a note is read for.

## Consequences

`bench/smart_cleanup` runs the same pass, so a prompt or pass change is measured where it lands:
`python3 -m bench.smart_cleanup` is 11 of 11 fixtures and `--eval` is 16 of 16, and `--no-pass` shows
the same fixtures failing where the model alone answers.

The pass has one call site: `LocalSmartEngine.clean` runs `prepare`, the model call and `settle`, and
it is the only caller of `Llama.complete` in the app, so the composer's local takes and the Bubble's
are tidied by the same code and neither surface can carry its own copy of the rules.

The Kotlin pass and the Python mirror are two implementations of one rule set. The cases they must
agree on live once, in `bench/smart_cleanup/pass_cases.txt`, which `SmartPassTest` and
`python3 -m bench.smart_cleanup --self-check` both read: a rule that lands in one and not the other
fails on both tiers from one edited file.
