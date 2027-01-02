/** Has a bot ask again for a command that timed out, from a list that isn't the thread's own page. */
import { ChatDriver } from "@/chat-next/driver"
import type { Thread } from "@/components/threads-data"
import type { Profile } from "@/lib/db"
import { expectWorkingUntilSeen, refreshRuns } from "@/lib/live-runs"
import { tell } from "@/lib/tell"
import { markRead } from "@/lib/thread-marks"

/** The words a bot reads: an expired request can't be opened again, so it has to make a new one. */
const ASK_AGAIN =
  "I missed your approval request and it timed out. If you still need to run that command, ask me again."

/** Sends the thread a message that has the bot ask again, without leaving the page. */
export async function askAgain(bot: Profile, t: Thread) {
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
