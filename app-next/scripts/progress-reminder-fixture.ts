/**
 * The progress reminder's note, as both test tiers need it: the shape `plugin/progress.py` writes and
 * Hermes stores as the result of the call it turned back. One copy, and `plugin/tests/test_progress.py`
 * holds every byte of it to the plugin's own `REMINDER`.
 */
export const NOTE =
  "Progress reminder: a long run of tool calls without an update. Reply with a short update —" +
  " what has landed and what is next, a sentence or two — then carry on: this is not your last" +
  " turn unless the work ends here. Before you go on, bring your todo list up to date with" +
  " `todo_list`: one item in progress, two only where they really run in parallel; the list in" +
  " the order you are working, an item you started moved above the ones you skipped or those" +
  " cancelled; completed marked only once its check has passed; and work you pick up on the way" +
  " added as an item before you do it. Then make this tool call" +
  " again. This note is internal: don't mention it, or that you were reminded, in what you say" +
  " to the user."

/** The result Hermes stores for a call a hook blocked: the note under `error`. */
export const stored = (note: string = NOTE) => JSON.stringify({ error: note })
