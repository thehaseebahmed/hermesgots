---
status: accepted
---

# A chat draws the tab its work is in live, under that work, and folds it away after

While a bot works in a tab of your Chrome (ADR 0306), the only way to see the page was to leave the
chat for the tab's full screen. Now the page shows live under the work row that uses it, and once that
work is over it stays four seconds, tagged Done, and folds up into the row.

**The host names the tab, not the transcript.** While a run streams, Hermes's `tool.started` carries only
a preview of a call and `tool.completed` no result, so the app can't read a tab number out of the
calls it is drawing. Every `browse_*` call notes on its tab which chat used it (`browse.used`, kept in
the tab's record beside the hold), and `GET browse/frame?chat=` draws the tab that chat used last
(`browse.watched`). The note is written again only when the chat moves to another tab or 30 s have
passed, so a bot clicking through one page costs no write a call. Handing a tab back keeps the note;
closing it drops it. A chat that hasn't opened its tab yet is asked again each second, since its first
page may be on its way; an older plugin answers nothing the view can draw, so it draws nothing.

**Only a reader who watched the work sees it.** The row stands after every work row that used
`browse_*`, live while that work goes on. A view that mounts on finished work draws nothing, so a chat
opened later, or scrolled back to, holds no pictures of pages that have moved on, and asks the host
nothing for them.

**It folds into its row rather than vanishing.** The track closes, the log's gap above it closes with it,
and the picture shrinks toward the row's head as it fades, over `--dur-medium4`. Reduced motion takes
only the fade. A tap opens the tab whole, where it can be taken over.

**Pictures, not video.** It is the same polled screenshot the full screen draws (`BROWSE_FRAME_MS`),
and a picture that hasn't changed is not sent again. A page that doesn't move costs nearly nothing; one
that does costs what the full screen costs.
