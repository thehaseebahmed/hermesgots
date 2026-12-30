# What the reader sends stands in the thread from the press until the host holds it

Haseeb reported a message sent while a turn ran a long tool call: it reached Hermes, and the thread showed
nothing of it until the turn came back, so it looked as if it had not been sent. Reproduced against the
mock, three ways in had a gap between the press and the host's own record of the message:

- **A steer.** Hermes writes a steer's row only once the agent reads it, after the tool call that is
  running. Until then chat-next drew it only on the live turn, and that turn is rebuilt from nothing when
  the run is joined again (a phone coming back, a stream that reconnects) or is not there yet (a run the
  page had not joined).
- **A share into a running chat.** The share sheet posted the turn itself, into a chat chat-next draws from
  the host. Hermes admits a turn posted while another runs to the session's own line (`queued`, no row,
  upstream `api_server_runs.py`, read 2026-12-09), so the thread drew nothing until the running turn ended:
  23s on the mock.
- **A queued message.** Its row went when the plugin answered, a beat before the plugin's item reached
  the thread's state.

**The decision: whatever the reader sends is drawn at the press and stays drawn until the host's own
record of it is on screen in its place.**

- **A steer is kept beside the live turn** (`ThreadState.steering`, kept on the device) and stands at the
  foot of the last turn wherever that turn holds no part for it. It goes when the transcript's row lands,
  when the run ends (one Hermes hands back unread is the plugin's queued message, which the queue draws),
  when a new turn is sent, or when the host says nothing runs.
- **A steer still waits for the reply's typing** ([ADR 0203](0203-a-reply-types-its-words-and-what-follows-them-waits.md)):
  Haseeb chose this on 2026-12-09 over standing it under words still typing. It keeps the place it was
  drawn at (`SentSteer.reached`, the words and calls the reply had at the press), so words written after
  it stand under it and never hold it back once it shows.
- **A run joined again stands on the turn on screen** wherever the transcript's copy holds less of it
  (`LiveTurn.replay.copy`): Hermes writes a round's words only once its call returns, so a replay drawn
  from the transcript's copy typed them out again and hid the steer under them. A stream let go of (a
  phone waking, a dead connection) joins a run still going without a transcript read first. A page
  opened again still types the running round's words out once, and the steer waits for them.
- **A send outlives the page** (`sends.ts`): leaving a chat while its message is on the way no longer
  cancels the post. What the host answers lands in the chat's store, and a page opened again waits for
  that answer before it asks the host which run it has, so it neither marks the message as one the host
  never took nor draws an empty chat. A reload or a closed app still cancels a post that has not left
  the device, which then reads as not sent, with Retry.
- **A share into a chat-next chat is handed to the chat** (`Handover.queue`), as a new chat's first message
  is (ADR 0111): the thread sends it, and queues it where the host lists a run for the session.
- **A queued message's echo stands until the plugin's item is drawn**, or five seconds pass, and a read
  of the queue asked before the plugin held the item is not taken.

## Considered

- **Post the share as a turn and draw it from the run.** The run Hermes queues writes no row and streams
  nothing until it starts, so there is nothing to draw it from.
- **Re-add a steer to the rebuilt live turn.** The replay would type the reply out below it, and the steer
  would stand above words it was sent after.
