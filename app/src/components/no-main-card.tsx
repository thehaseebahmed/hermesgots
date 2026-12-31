/**
 * In the box's place when the bot's Chat has no Main on this device and its host did not answer
 * with one: what happened, and the press that asks the host again (ADR 0361).
 */
import { useState } from "react"
import { CircleAlertIcon } from "lucide-react"

export function NoMainCard({ onRetry }: { onRetry: () => Promise<void> | void }) {
  const [trying, setTrying] = useState(false)
  return (
    <div className="mx-3 flex items-center justify-between gap-3 rounded-3xl bg-muted p-4">
      <p className="flex items-center gap-2 text-sm">
        <CircleAlertIcon className="size-4 shrink-0 text-destructive" aria-hidden />
        Chat couldn’t be opened because the bot is offline.
      </p>
      <button
        type="button"
        disabled={trying}
        onClick={() => {
          setTrying(true)
          void Promise.resolve(onRetry()).finally(() => setTrying(false))
        }}
        className="h-11 shrink-0 rounded-full bg-background px-4 font-semibold whitespace-nowrap shadow-sm disabled:opacity-60"
      >
        {trying ? "Trying…" : "Try again"}
      </button>
    </div>
  )
}
