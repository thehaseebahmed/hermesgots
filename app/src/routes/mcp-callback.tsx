// The site's page a Server access flow comes back to: the provider returns the browser here, with
// the code, the flow's state and whatever else it appends to the address, and this page hands that
// address on.
//
// It has to work with no bot set up and no sign-in, because a provider's return may land in a browser
// that holds none of the app's data — the flow it belongs to is the one the app started, recorded in
// `mcp-flows.ts` by its state. A browser that holds a record posts the address itself through the
// delivery route the app already has. One that holds none has nothing it can honestly post, and no
// connection to post it over: it hands the address to Gots over `gots://mcp`, and the app — which
// does hold the bot — finishes the flow.
import { useEffect, useRef, useState } from "react"
import { SquareCheckBigIcon } from "lucide-react"
import { useNavigate, useParams } from "react-router"

import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { botTabPath } from "@/lib/bot-tabs"
import { handoffFor, stateOf } from "@/lib/mcp-access"
import { deliverFlow } from "@/lib/mcp-flows"

/** What the page has to say, once it has said everything it can. */
type Outcome =
  | { kind: "finishing" }
  | { kind: "landed"; profileId: string }
  /** Ended without the grant, in a sentence to show — the Host's own words, or this page's. */
  | { kind: "ended"; reason: string }
  /** The address never reached the bot's host, so the flow is still there to hand over again. */
  | { kind: "unreachable"; reason: string }
  | { kind: "handoff" }

export function McpCallbackPage() {
  const { name = "" } = useParams()
  const navigate = useNavigate()
  const [outcome, setOutcome] = useState<Outcome>({ kind: "finishing" })
  // Bumped by Try again: each attempt is one more hand-over of the same address.
  const [attempt, setAttempt] = useState(0)
  // Posted once per attempt: a second post of an address the Host already took would find the flow
  // spent, which would turn a landed grant into a refusal on the reader's screen.
  const posted = useRef(false)
  // The address the provider ended on, read once. The code, the flow's state and a provider's own
  // `error` are all inside it, and the host is the one place that can judge them; it is held here
  // rather than read off the bar again because the bar is cleaned once it has been handed over.
  const [endedOn] = useState(() => window.location.href)
  const state = stateOf(endedOn)
  // The address to hand to Gots, built once: whatever the provider appended to it is what the app's
  // bot's host will read, and the page never rewrites it.
  const handoff = handoffFor(endedOn)

  // One post per attempt, and this effect is that post: `posted` is the guard, so the dependencies
  // are what a new attempt or a new address would be.
  useEffect(() => {
    if (posted.current) return
    posted.current = true
    void (async () => {
      try {
        const delivered = await deliverFlow(state, name, endedOn)
        // The bar keeps only the path: a landed or refused address is spent, and a Back from the
        // app's screen must not replay one. Try again posts the copy held above, so an `unreachable`
        // page still has the whole address — a reload of it does not. The path stays as it is, since
        // a site may serve the page under one.
        const clean = new URL(endedOn)
        window.history.replaceState(null, "", clean.pathname)
        // No bot of this browser holds the flow: there is no connection to post over, and the app
        // that does hold it is one link away.
        if (delivered.kind === "landed")
          setOutcome({ kind: "landed", profileId: delivered.profileId })
        else if (delivered.kind === "unreachable")
          setOutcome({ kind: "unreachable", reason: delivered.reason })
        else if (delivered.kind === "refused")
          setOutcome({ kind: "ended", reason: delivered.reason })
        else setOutcome({ kind: "handoff" })
      } catch (error) {
        // A read this device refused is no flow finished: say it rather than leaving the page on a
        // spinner for a delivery that has already ended.
        setOutcome({
          kind: "ended",
          reason: error instanceof Error ? error.message : "Server access couldn't be finished.",
        })
      }
    })()
  }, [name, state, endedOn, attempt])

  // A browser that already has Gots is opened without a tap, as `auth/native.html` opens it. The
  // action stays for the browser that did nothing with the address — a desktop tab with no app on it.
  const followed = useRef(false)
  useEffect(() => {
    if (outcome.kind !== "handoff" || followed.current) return
    followed.current = true
    window.location.href = handoff
  }, [outcome.kind, handoff])

  /** Hands the same address over again: nothing was decided, so nothing has been spent. */
  const retry = () => {
    posted.current = false
    setOutcome({ kind: "finishing" })
    setAttempt((count) => count + 1)
  }

  /**
   * Shuts the tab the provider returned to. A browser only closes a tab it opened itself, so one it
   * did not leaves this page standing — and the server's own screen is the way back to where the
   * flow started, rather than a button that does nothing.
   */
  const close = () => {
    window.close()
    if (!window.closed && outcome.kind === "landed") navigate(botTabPath(outcome.profileId, "mcps"))
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4">
      <div className="flex w-full max-w-2xl flex-col gap-4">
        {outcome.kind === "finishing" && (
          <p className="flex items-center gap-2 text-base text-muted-foreground">
            <Spinner />
            Finishing Server access…
          </p>
        )}
        {outcome.kind === "landed" && (
          // A tab that landed here has nothing left to do but close, so the page says so once — and
          // the button is the screen the whole flow was for.
          <div className="flex flex-col items-center gap-6 self-center text-center">
            <SquareCheckBigIcon aria-hidden className="size-14 text-primary" strokeWidth={1.5} />
            <div className="flex flex-col items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">Authentication successful</h1>
              <p className="text-sm text-muted-foreground">
                You can close this tab and return to Gots.
              </p>
            </div>
            <Button className="h-11 rounded-full px-4" onClick={close}>
              Close
            </Button>
          </div>
        )}
        {outcome.kind === "ended" && <p className="text-base text-destructive">{outcome.reason}</p>}
        {outcome.kind === "unreachable" && (
          <>
            <p className="text-base text-destructive">{outcome.reason}</p>
            <p className="text-base text-muted-foreground">
              Nothing was used up: the address is still good. Try again in a moment.
            </p>
            <Button variant="outline" className="h-11 self-start rounded-full px-4" onClick={retry}>
              Try again
            </Button>
          </>
        )}
        {outcome.kind === "handoff" && (
          <>
            <p className="text-base">Finish Server access in Gots.</p>
            <Button
              nativeButton={false}
              render={<a href={handoff} />}
              className="h-11 self-start rounded-full px-4"
            >
              Open Gots
            </Button>
          </>
        )}
      </div>
    </main>
  )
}
