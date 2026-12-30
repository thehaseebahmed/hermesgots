---
status: accepted
---

# Smart cleanup's rules act only on plain commands, and Muesli stands behind Smart

`SmartPass` (ADR 0287) wraps the Smart model in rules. Scored on public dictation sets for the first
time, the rules turned out to break correct text whichever model ran: of 1,494 already right lines
in one dataset, the rules alone changed the words of 104.

- "no wait" deleted everything said before it, not the part being corrected. "The budget is fine. We
  ship on Thursday, no wait, Friday." landed as "Friday."
- A mark's name always became the mark: "The trial period ends on Monday" landed as "The trial. ends
  on Monday". In that dataset "period" is a command once and a noun 43 times.
- A long sentence holding the word "list" or "bullet points" was cut into a list.

## The rules act only on what is plainly a command

- **"no wait"** replaces a sentence only when that sentence is started over ("send it to Maya no wait
  send it to Tom"), and nothing before that sentence is touched. Any other correction is the model's.
- **A mark's name** after a word such as "a", "the" or "notice", or before one such as "is" or "of",
  is the thing talked about and keeps its word. "Period" is a mark only at the end of a take.
- **A list** needs a short heading and short items, and "bullet point" has to be said as one.
- **Numbers** said with "hundred", "thousand" or "point" go to the model whole, and two numbers joined
  by "and" are not a count.
- **"um", "uh" and small words stumbled over** ("the the", "I was, I was") go before the model reads
  the take. SpeakoFlow Mini expects a rule stage to have done this.
- **The model may break prose into lines.** Its reply is held to a shape only where the pass wrote the
  lines itself.

The rules alone now change 11 of those 1,494 lines. On lines that need a fix they bring 131 closer and
take 1 further away, against 105 and 51 before. The Kotlin, Rust and Python versions give the same
output on 5,748 dataset lines.

## Muesli is the default, and SpeakoFlow Mini a fourth engine

Muesli Cleanup replaces Coot Scribe as the default (ADR 0318), by the owner's choice on the
scores below. A phone that ran Coot by default reads Smart as not downloaded until it has Muesli, and
types the words as heard meanwhile; Coot's file stays, so picking it in Developer brings it straight
back. The Mac app follows (ADR 0341).

Developer › Smart model also offers SpeakoFlow Mini 0.8B (`SpeakoFlow/speakoflow-mini`, a
Qwen3.5-0.8B fine-tune, Apache-2.0, 0.5 GB), with its published prompt and turn. Lines that came out exactly right, ignoring number style and small filler words, with the
rules above:

| Set | Lines | SpeakoFlow Mini | Muesli | Coot Scribe | Emberon-2 |
| --- | --- | --- | --- | --- | --- |
| dictation-cleanup-dataset | 92 to fix | 52 | 35 | 23 | 21 |
| | 115 already right | 106 | 96 | 89 | 96 |
| Vox and Handy, 300 lines | 156 to fix | 44 | 67 | 53 | 44 |
| | 144 already right | 135 | 126 | 121 | 135 |

The first set is by SpeakoFlow Mini's own author, who trained it on the same collection's other lines,
so it flatters that model: its lead over Muesli is gone on the other two, which are by other authors.
Muesli is ahead of Coot on both. Whether Muesli, Coot or Emberon saw any of the three in training is
not known. The scores ignore punctuation, and there SpeakoFlow Mini is weaker: it left the question
mark off "what time does the meeting start tomorrow", which the other three add. On the repository's
own suites it passes 9 of 11 and 13 of 16; Muesli passes 11 and 15, Coot 11 and 16, Emberon 11 and 15.
SpeakoFlow Mini and Muesli take the same time on a host, and Coot about 12% longer.

## Replies cross JNI as ASCII

`NewStringUTF` reads modified UTF-8, so an emoji in a reply, or a character the token cap cut in half,
can abort the app. `smart::json_escape` now writes everything past ASCII as `\uXXXX` and drops
incomplete characters. Only `libllama_jni.so` was rebuilt.

## Considered options

- **A better Muesli prompt.** Four were tuned on separate lines. The best, with worked examples, fixed
  more lines and broke as many more, for no net gain on either held-out set.
- **Dropping the rules.** Rejected: the shapes in `pass_cases.txt` are ones Coot does not write.
- **SpeakoFlow Mini as the default.** Rejected: its lead holds only on its own author's lines.
