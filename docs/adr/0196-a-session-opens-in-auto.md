# A session opens in Auto, and Accept edits is what a screen shows in Auto's place

A project session's mode was Accept edits unless its reader picked another: Hermes's own behaviour,
and the right default while Auto needed a plugin answer the cursor could not assume. It costs a trip
through Add context on every session that wants the agent to work without asking, which is nearly
every session. The plugin now answers for Auto on the hosts Gots runs against, so the cautious
default bought a prompt instead of a protection.

**The decision: a session whose record names no mode runs in Auto.** The app spells it once, as
`DEFAULT_MODE` in `src/lib/db.ts`, and `sessionMode` reads every record against it — absent takes the
default, `theseus` (the pre-0.42 name) reads as Auto, and a value the app cannot read is Accept edits,
because an unreadable mode must never be the one that grants autonomy. The plugin keeps the same
default in `plugin/store.py` and interpolates it into both tables that store a session, so a start
that names no mode and a session row written by hand agree with the app; `plugin/tests/
test_mode_vocabulary.py` holds the two lists and the two defaults to each other, since neither
language can import the other's.

What the default can be is not what a screen always shows. Auto is answered on the host, so on a bot
whose key is gone `shownMode` shows Accept edits — the mode the session actually runs in — and a new
session on that bot records the pick it was given rather than the fallback. The composer's `+` marks
a session whose mode differs from the one a new session on that bot opens in, so the mark means "not
the ordinary mode here" rather than "not Accept edits", and a mode nobody chose stays unmarked.

The autonomy the default grants is bounded where it always was: Hermes checks its hardline blocklist
before any tool runs, a guardian's DENY is never overridden, Plan still blocks every writing tool, and
the plan card offers Auto and Accept edits side by side at the one moment the choice matters. A
record pulled from another device is read the way this app reads one, so a word the wire carries never
lands on a row as a grant. The rejected alternative — defaulting to Auto only where the plugin answers
— needed a second default for the same screen and moved the decision into a place that cannot see the
host; the display fallback covers that case instead.
