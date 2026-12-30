# The Smart cleanup prompt bench and eval

What the phone's Smart cleanup models do to a dictation, run on a development machine before an APK
is built. Each engine's prompt is the Android app's own raw resource
(`app-next/android/app/src/main/res/raw/smart_cleanup_prompt*.txt`), so a prompt change is tested
where it lands instead of in the app's build.

The model runs through `smart_cli`: the phone's own turn (`app-next/android/app/jni/smart_complete.h`)
built for this host against the llama.cpp commit the phone's libraries are built from. So the bench
reads the same prompt format, the same kept prefix and the same prompt lookup decoding the phone
does, CPU-only and greedy, with the same token budget, through the same deterministic pass:
`pipeline.py` is the mirror of `SmartPass.kt` (ADR 0287). `--no-pass` runs the model alone, which is
how a fixture shows what the pass is for. The engines are the ones Developer › Smart model offers
(ADR 0318).

| Engine | GGUF | From |
| --- | --- | --- |
| `coot` | `coot-scribe-0.8b-Q4_K_M.gguf` | `Coot-AI/coot-scribe-0.8b` |
| `muesli` (default) | `qwen35-0.8b-muesli-v12-Q4_K_M.gguf` | `Muesli-HQ/qwen35-0.8b-muesli-cleanup-v12-gguf` |
| `emberon` | `Emberon-2-Q4_K_M.gguf` | `PromethicLabs/Emberon-2` |
| `speakoflow` | `SpeakoFlow-Mini-0.8B-Q4_K_M.gguf` | `SpeakoFlow/speakoflow-mini` |

## Install

Build the runner once (git, cmake, ninja or make, a C++17 compiler); it lands in
`.scratch/smart-cli/`:

```bash
bash bench/smart_cleanup/build-runner.sh
```

Download the models you want into `~/.cache/gots-smart-cleanup/`, for example:

```bash
mkdir -p ~/.cache/gots-smart-cleanup
curl -L -o ~/.cache/gots-smart-cleanup/qwen35-0.8b-muesli-v12-Q4_K_M.gguf \
  https://huggingface.co/Muesli-HQ/qwen35-0.8b-muesli-cleanup-v12-gguf/resolve/main/qwen35-0.8b-muesli-v12-Q4_K_M.gguf
```

A missing model prints the `curl` line for its engine.

## Run

From the repository root:

```bash
python3 -m bench.smart_cleanup --self-check
python3 -m bench.smart_cleanup
python3 -m bench.smart_cleanup --engine emberon --eval
python3 -m bench.smart_cleanup --no-pass
python3 -m bench.smart_cleanup --no-lookup
python3 -m bench.smart_cleanup --prompt /tmp/candidate.txt --eval
python3 -m bench.smart_cleanup --fixture filler-cleanup --json
```

A missing runner or model file prints `skipped: …` and exits 0 rather than reporting a pass.
`--self-check` needs neither and checks the prompt files, each engine's turn, fixtures, eval cases
and checks. Every run prints what it cost: prompt reading, writing, and how many lookup proposals
were kept.

| Flag | What it does |
| --- | --- |
| `--engine NAME` | `coot`, `muesli`, `emberon` or `speakoflow`: its prompt, turn and model |
| `--prompt PATH` | test another prompt file without changing the app's |
| `--model PATH` | use another GGUF file (default `~/.cache/gots-smart-cleanup/…`) |
| `--runner PATH` | use another `smart_cli` (default `.scratch/smart-cli/smart_cli`, or `$SMART_CLI`) |
| `--fixture NAME` | run one case (repeatable) |
| `--use USE` | run one use case, such as `corrections` or `safety` (repeatable) |
| `--eval` | run the wider use-case eval suite (`eval.json`) instead of `fixtures.json` |
| `--no-pass` | ask the model alone, with no deterministic pass around it |
| `--no-lookup` | decode token by token; the replies must be the same as with lookup |
| `--replay PATH` | evaluate saved replies from a JSON map instead of running the model |
| `--save-replies PATH` | write each case's reply as JSON |
| `--json` | print the whole record as JSON |
| `--self-check` | check the bench's own files and rules, with no model |

## Fixtures and checks

`fixtures.json` is the small regression suite that must stay green for a prompt change intended to
ship. `eval.json` is the broader model eval, grouped by use case, and reports a score by use case:

- `cleanup`: fillers, stutters, duplicated words and a run-on task list.
- `corrections`: "no wait" self-corrections keep the final version.
- `formatting`: spoken `new line`, quantities and clock times, a counted run as digits, and a
  list the speaker names: `Grocery list` as one `- ` item a line, `Number one` as `1. `.
- `safety`: questions, requests, "summarize this" and "translate this" commands, and named
  requests stay text, not answers.

Coot Scribe's own prompt carries its rules: remove fillers, stutters and false starts, keep
the corrected version of a self-correction, fix punctuation and capitalisation, and turn clearly
meant spoken symbols into symbols. Two shapes are not in its gift, and `pipeline.py` writes them: it
puts a named list on its own lines before the model reads the take, because Coot keeps a list it is
given and never makes one from prose, and it writes a counted run as digits after the reply, because
Coot writes a counted run back to words. A correction said between two items replaces the item before
it. A bare comma list in ordinary speech stays a sentence. The pass acts only on what is plainly a
command (ADR 0342): a mark's name after "a", "the" or "notice" is the thing talked about, and "no wait"
replaces a sentence only when that sentence is started over.

Each case is one dictated text and its checks. A check is one of:

- `equals`: the whole reply matches the string.
- `lines`: the non-empty lines match the list.
- `line_prefix`: every line starts with the string.
- `line_count`: the reply has this many non-empty lines.
- `contains`, `not_contains`: substrings, case-insensitive.
- `regex`, `not_regex`: Python regular expressions over the whole reply.
- `no_bullets`: no line starts with `- `, `* `, `• ` or `1. `.

`pass_cases.txt` is the list of shapes the pass itself must write, one case a line: the words as
heard, a tab, the words that land. `SmartPassTest` (the phone's JVM tier) and `--self-check` both read
it, so a rule that lands in the Kotlin pass and not in the Python mirror fails on both.

Add a fixture before changing the prompt, watch it fail, then change the prompt and watch every
fixture pass. Use `--eval` to see which use cases a prompt candidate still misses, and
`--save-replies` to compare two runs. The eval exits 1 when a case fails, so it is a score to
improve, not a gate that must be green on every prompt.
