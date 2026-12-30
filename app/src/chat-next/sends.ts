/**
 * The sends this device has started and the host has yet to answer, by session. A page left mid-send
 * keeps posting (ADR 0233), so the page that opens the chat again waits on that answer rather than
 * read a host that has not heard of the turn yet as one that never took it.
 */
const open = new Map<string, Promise<string | undefined>>()

/** Opens a send on `session`; the function it answers settles it with the run, or none where it failed. */
export function startSend(session: string): (run?: string) => void {
  let settle!: (run?: string) => void
  const answer = new Promise<string | undefined>((resolve) => (settle = resolve))
  open.set(session, answer)
  return (run) => {
    if (open.get(session) === answer) open.delete(session)
    settle(run)
  }
}

/** The answer a send still on its way to the host will give, where one is. */
export const sendOf = (session: string) => open.get(session)
