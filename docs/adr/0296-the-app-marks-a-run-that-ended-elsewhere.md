# The app marks a run that ended elsewhere

The hub chrome showed a wait on the menu button and a count of other bots that need you on the
face, but while the reader was inside a thread or on a screen other than the Threads list, a run
that finished in another thread or code session left no mark, and other bots' finished runs never
reached the face at all. A reader inside the app had no way to see that something had ended
somewhere else without opening each place.

The app now shows those indicators from the same unread rule a thread row already uses: a run's end
later than the thread's read point, on a non-archived thread, is news. A place with unread finished
runs (Threads, Code, Rooms) wears the blue unread dot on every tile and its line says `N unread`
where the row has room for words; the phone's
menu button counts this bot's waits and unread finished runs together; an open thread's Back
button counts unread or waiting updates in the bot's other threads and sessions; and a Code row or
card wears the blue Unread dot. Opening the thread moves its read point and clears the mark, on
this device and through the host's read status.

Other bots are read from the same `/runs/live` answer every screen already polls, now watched for
every enabled bot by the hub shell. Each bot's presence comes from its runs — waiting outranks work
in flight, then busy, then ready, with an offline host staying offline — and its unread finished
runs count as news. A room's unread run counts for every bot its roster seats, not the bot that
carried the record here. The face badge counts other bots that wait on you, failed, or hold news,
and Roster and the bot card say `N unread` for a bot with news.

## Considered options

- A toast or banner for each event. Rejected: the app already speaks dots and counts, and a banner
  for every finished run in every bot would interrupt the reader's current thread.
- A new plugin route and push-driven activity feed covering routines, research and meeting
  completions too. Rejected for this change: their lists are host-read screens with their own
  sources, and adding a seventh event source to reach them belongs in a change of its own.
- Counting other bots' finished runs in the face count as one total. Rejected: the face has always
  counted bots, so one bot with three unread runs is one other bot with news.

## Consequences

- `lib/attention.ts` is the one pure rule: unread per kind, waits, the per-row attention count and
  live presence, tested by `scripts/test-attention.mjs`.
- `lib/bot-activity.ts` watches all enabled bots' runs and enriches every bot with presence, news
  and the `N unread` status; the current bot's own place lines and thread counts still come from the
  threads list, which reads the same rule.
- The menu badge's label says `N unread` when only unread runs are counted, keeps `N threads need
  you` for waits alone, and says `N new` when both stand on the button.
