---
status: accepted
---

# Mac and Android dictation stay in sync

## Context

The Mac app dictates with the phone's models (ADR 0310), but later work on Smart cleanup landed on the
phone alone: the choice of engine, the read-ahead and keeping both models loaded (ADR 0318), and Muesli
as the default (ADR 0342). The Mac stayed on Coot Scribe.

It did not run it either. Coot Scribe's GGUF joins two tensors that older llama.cpp builds look for
apart, and the llama.cpp in `llama-cpp-2` 0.1.161 stops at `blk.0.ssm_beta.weight` not found: the
failure ADR 0285 fixed on the phone. The Mac's loader is that library, so every take there kept its
heard words and only a line on stderr said why. This was reproduced on Linux with the same crate and
the same file; no gate runs real weights.

## Decision

The owner's rule: Mac and Android dictation are kept in sync for every feature. A change to one lands on
the other in the same pull request, or the pull request says why it can't. `docs/agents/desktop.md`
carries the rule, and the Mac crate's tests read the phone's catalogue, turns, prompts and rule cases,
so the two can't drift silently there.

What the Mac gains:

- **The phone's four Smart engines**, Muesli first, each in a folder of its own, with Developer › Smart
  model shown in the Mac app too. A Mac with Coot Scribe on disk reads Smart as not downloaded until it
  has Muesli, as a phone does, and Coot is one pick away.
- **A llama.cpp that loads all four**: `llama-cpp-2` from git at a pinned revision, until a release
  carries it.
- **The phone's turn and its check on the reply**: a reply several times the take's length is dropped.
  The fixed instructions are read once per load and the read-ahead is the phone's. Where the read-ahead
  fails, the plain loop answers.
- **Both models kept loaded where there is room** (superseding ADR 0310's one model at a time), and both
  released when macOS reports memory pressure. Room is the kernel's available percentage
  (`kern.memorystatus_level`), with 2 GB left over rather than the phone's 768 MB, and none while
  `kern.memorystatus_vm_pressure_level` is above normal. If neither can be read, one model is in memory
  at a time, as before.

On the repository's 27 suite takes the Mac's code and the phone's gave the same words for all four
engines, on a Linux CPU. Metal, the memory readings and the pressure notice have not run on a real Mac.

## Differences that stay

The Bubble and its grants are Android's; the held key, the overlay and Apple Speech are the Mac's. A
phone downloads behind a notification, and a Mac while Gots is open.
