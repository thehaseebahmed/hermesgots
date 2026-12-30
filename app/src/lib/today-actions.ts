/**
 * What Today's rows do in place: mark an idle thread done, take that back, and have a bot ask again
 * for a command that timed out.
 */
import { ChatDriver } from "@/chat-next/driver"
import type { Thread } from "@/components/threads-data"
import type { Profile } from "@/lib/db"
import { expectWorkingUntilSeen, refreshRuns } from "@/lib/live-runs"
import { tell } from "@/lib/tell"
import { archiveThreads, markRead, reopenThread, resolveThreads } from "@/lib/thread-marks"

/** Resolves a coding session or archives any other thread. What it answers takes it back. */
function markDone(bot: Profile, t: Thread): () => void {
  const session = t.kind === "session"
  const say = (refusal?: string) => {
    if (refusal) tell.error(refusal)
  }
  const done = session ? resolveThreads([t.id]) : archiveThreads(bot, [t.id], true).then(say)
  return () =>
    // After the host has the first mark, so the two never land the wrong way round.
    void done
      .catch(() => undefined)
      .then(() => (session ? reopenThread(t.id) : archiveThreads(bot, [t.id], false).then(say)))
}

/** The words a bot reads: an expired request can't be opened again, so it has to make a new one. */
const ASK_AGAIN =
  "I missed your approval request and it timed out. If you still need to run that command, ask me again."

/** Sends the thread a message that has the bot ask again, without leaving the page. */
async function askAgain(bot: Profile, t: Thread) {
  const driver = new ChatDriver(bot.id, { server: bot.baseUrl, key: bot.apiKey }, t.id)
  try {
    await driver.open()
    const sent = driver.get().busy
      ? (await driver.queue(ASK_AGAIN)) !== "refused"
      : await driver.send(ASK_AGAIN)
    if (!sent) return tell.error(`Couldn’t reach ${bot.name}. Try again.`)
    if (driver.session_) expectWorkingUntilSeen(bot.id, driver.session_)
    await markRead(t.id)
    refreshRuns(bot)
  } finally {
    driver.close()
  }
}

/** Today's own actions for a sidebar, each run on the bot whose thread it is. */
export function todayActions(ownerOf: (id: string) => Profile | undefined) {
  return {
    onDone: (t: Thread) => {
      const bot = ownerOf(t.id)
      return bot ? markDone(bot, t) : () => undefined
    },
    onAskAgain: (t: Thread) => {
      const bot = ownerOf(t.id)
      if (bot) void askAgain(bot, t)
    },
  }
}
