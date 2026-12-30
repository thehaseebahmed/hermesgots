# A take is always heard with its Hearing prompt

The **Hearing prompt** was a comparison. A Developer switch on a bot's profile kept or withheld what
its speech model is given before it listens (ADR 0067), and that record said plainly that withholding
a take's prompt was deliberate rather than a regression. The comparison is over and the prompt stays:
a local take is heard with the host's own initial prompt, the hint naming the bot and its chat, and
the bot's **Vocabulary**, built once at the take's first Piece so every Piece of one take is heard the
same way. A vendor take still sends no prompt at all, since it leaves the host (ADR 0069).

So the switch goes, and the machinery behind it goes with it: the `hearing_prompt` feature, the
`hearing` field on the speech record, the setting's store key, and the write that carried it. Nothing
reads or writes whether a take is prompted, and a host that still advertises the feature or answers
the field changes nothing in the app. One bot runs on this, so nothing keeps a shim for a payload
that carries it.

## Considered options

- **Keeping the switch, off by default.** Rejected: it is one bot's setting, and the record that
  introduced it already named deleting it as where this was heading.
- **Keeping the field and the feature, always `true`.** Rejected: a value nothing can change is a
  setting a reader will go looking for, and a second shape of the same record to keep in step.
- **Keeping the store key, so a bot that turned the prompt off stays off.** Rejected: turning it off
  was the experiment, and the answer is that the prompt is wanted.

## Consequences

- A bot whose prompt was off hears its next take with the prompt, and no screen says so: the row is
  gone rather than drawn on.
- `POST speech` refuses a body carrying only `hearing_prompt`, and the plugin's `info` no longer
  advertises the feature. The plugin and the app ship together, which one bot's install makes free.
