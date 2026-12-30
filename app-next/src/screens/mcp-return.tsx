/**
 * Where an MCP server's own sign-in sends the browser back to (`/mcp/callback/<server>`): it hands
 * the address to the bot's host, then opens what the bot has added. A browser that didn't start the
 * sign-in, as Android's own didn't, hands the address to the app, which opens this page on it.
 */
import { useEffect, useEffectEvent, useState } from "react"
import { useNavigate } from "react-router"

import { Mark } from "@/components/mark"
import { deliverSignIn, handoffFor, type Delivery } from "@/lib/mcp-access"
import { tell } from "@/lib/tell"

/** One delivery for each address: a page drawn twice must not spend a single-use code twice. */
const deliveries = new Map<string, Promise<Delivery>>()
function deliverOnce(address: string) {
  const running = deliveries.get(address)
  if (running) return running
  const delivery = deliverSignIn(address).then((answer) => {
    if (answer.kind === "unreachable") deliveries.delete(address)
    return answer
  })
  deliveries.set(address, delivery)
  return delivery
}

const BUTTON =
  "inline-flex h-12 items-center justify-center rounded-full bg-primary px-6 font-semibold text-primary-foreground"

export function McpReturn() {
  const navigate = useNavigate()
  const [address] = useState(
    () => new URLSearchParams(location.search).get("ended") ?? location.href,
  )
  const [answer, setAnswer] = useState<Delivery>()
  const [round, setRound] = useState(0)
  const landed = useEffectEvent((now: Delivery) => {
    if (now.kind !== "landed") return setAnswer(now)
    tell(`Signed in to ${now.name}`, "unlock")
    void navigate(`/bot/${encodeURIComponent(now.profileId)}/market/added`, { replace: true })
  })
  useEffect(() => {
    let gone = false
    void deliverOnce(address).then((now) => {
      if (!gone) landed(now)
    })
    return () => {
      gone = true
    }
  }, [address, round])
  if (!answer || answer.kind === "landed") return <Mark />
  return (
    <main className="flex h-dvh flex-col items-center justify-center gap-6 bg-background p-6 text-center text-foreground">
      <p className="max-w-[360px] text-lg text-balance">
        {answer.kind === "unclaimed" ? "Finish signing in in the Gots app." : answer.said}
      </p>
      {answer.kind === "unclaimed" ? (
        <a href={handoffFor(address)} className={BUTTON}>
          Open Gots
        </a>
      ) : answer.kind === "unreachable" ? (
        <button
          type="button"
          onClick={() => {
            setAnswer(undefined)
            setRound((n) => n + 1)
          }}
          className={BUTTON}
        >
          Try again
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void navigate("/", { replace: true })}
          className={BUTTON}
        >
          Go to Gots
        </button>
      )}
    </main>
  )
}
