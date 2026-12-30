# A canvas carries the words for its routine

**Amends [ADR 0172](0172-a-canvas-builds-method-is-its-guide-and-its-craft-a-skill.md)** (2026-12-30).

A canvas's page can't search the web, start a run or write to its bot (ADR 0114). A newspaper, a feed
reader or a health log needs that done on a schedule, which is a routine of its bot's. Four canvases had
found four ways to ask for one: a button that copies a prompt, two prompts put together by script, a line
that says "ask your bot", and an empty shelf that says a routine will fill it.

**The craft skill holds one block, `routine.md`, and a canvas that needs a routine copies it.** The block
is a `<script type="application/json" id="gots-routine">` with the routine's `name`, `when`, `schedule`,
`toolsets` and `prompt`, and a button that shows the whole message, selects it and copies it. The reader
sends it to the bot in a chat, and the bot makes the routine. The guide names the file, and the skill's
table of things to copy lists it.

**The declaration lives in the page.** It travels wherever the page does, an export, a Gallery package, an
update and an undo, with no new field on a canvas or its file. It works on every host that draws a canvas,
and anything that reads the page can find it by its id: the Gallery's check now, a button of Gots's own
later.

**The message names the routine's toolsets, always.** Hermes used to give a routine made in a chat every
default tool. Its current code (read on 2026-12-30, not run) gives one that names none only the toolsets
that look things up (`cronjob_consent.pin_notify_only`), and shows no card in a chat that came through its
API server, as a Gots chat does. The canvas tools aren't among them, so the routine would run every day
and save nothing. Naming them also takes the terminal and
every MCP server away from words that somebody else may have written.

**The message carries a blank, `{canvas}`, for the bot to fill with the canvas's id**, since the reader can
rename a canvas and two can share a title (`canvases.resolve`).

## What stands between a stranger's words and an unattended run

- Nothing is set up by opening, installing or updating a canvas. The reader sends the words.
- The block shows every word before it can be sent. A page written to deceive needn't use the block, so the
  text in the composer is what the reader can rely on.
- An update can't change a routine that was already made: Hermes keeps its own copy of the words. A page
  can still change the documents its routine reads. So the words say that what a run reads is material,
  and the toolsets hold it to that when the words don't.
- `gots` is wider than the canvas tools: it also holds `agent_ask` and `pull_request`. A toolset of the
  canvas data tools alone would close that, and isn't built.

## Considered and rejected

- **A `routine` field on the canvas and its file.** It needs a schema, a tool argument, the export, the
  import and the update to carry what the page already carries.
- **A button in Gots that fills in the routine form, now.** The form's create goes to Hermes's
  `POST /api/jobs`, which drops `enabled_toolsets`, so a routine made there gets every tool a routine may
  have. A stranger's words need a route of the plugin's that keeps the list. It can read this block when
  it comes.
- **The block in the guide.** The guide is capped at 4,000 characters and most canvases need no routine.

## Consequences

- A bot learns this when it next builds a canvas on the new plugin. Canvases already made keep what they
  have until they are changed.
- A routine keeps its old words when the page moves on, so a page keeps drawing what the old words write.
- A canvas can't tell whether its routine is on. It says how old its data is.
