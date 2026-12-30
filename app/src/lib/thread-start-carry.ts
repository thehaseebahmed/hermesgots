import type { Mention } from "@/lib/mention-marker"
import type { ModelChoice } from "@/lib/db"
import type { Thinking } from "@/lib/thinking-level"

/** A local, bot-scoped draft kept between the Threads launcher and its new-thread writer. */
export interface ThreadStartCarry {
  botId: string
  text: string
  files: File[]
  mentions: Mention[]
  modelChoice?: ModelChoice
  thinking?: Thinking
}
