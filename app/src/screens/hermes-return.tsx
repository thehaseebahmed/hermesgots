/**
 * Where a Hermes sign-in comes back to (`/link/return`): it trades the code for the host's key and
 * links the host. It stands outside the setup gate, so a device that holds nothing can finish.
 */
import { useEffect, useEffectEvent, useState } from "react"
import { useNavigate } from "react-router"

import { Said } from "@/components/link-host-form"
import { Mark } from "@/components/mark"
import {
  SIGN_IN_WORDS,
  dropPendingSignIn,
  readSignInReturn,
  takeSignInReturn,
  tradeSignIn,
  type SignInClaim,
} from "@/lib/hermes-sign-in"
import { db } from "@/lib/db"
import { linkErrorText } from "@/lib/link-host"
import { linkHostFromInput } from "@/lib/link-host-runtime"
import { play } from "@/lib/sounds"
import { tell } from "@/lib/tell"

/** One trade and link for each return: a page drawn twice must not spend its code twice. */
const links = new Map<string, Promise<string>>()
function linkOnce(params: string, claim: SignInClaim | undefined) {
  let running = links.get(params)
  if (!running && claim) {
    running = tradeSignIn(claim)
      .then(linkHostFromInput)
      .then(({ bot }) => bot.name)
    links.set(params, running)
  }
  return running
}

export type ReturnView =
  | { kind: "working" }
  | { kind: "ask"; typed: string; named: string }
  | { kind: "failed"; said: string }

const BUTTON =
  "inline-flex h-12 items-center justify-center rounded-full px-6 font-semibold whitespace-nowrap"
const PRIMARY = `${BUTTON} bg-primary text-primary-foreground`

function Address({ label, address }: { label: string; address: string }) {
  return (
    <div className="px-4 py-3">
      <dt className="text-[13px] font-semibold text-muted-foreground">{label}</dt>
      <dd className="m-0 font-mono text-sm break-all">{address}</dd>
    </div>
  )
}

export function HermesReturnView({
  view,
  onSend,
  onLeave,
}: {
  view: ReturnView
  onSend: () => void
  onLeave: () => void
}) {
  if (view.kind === "working") return <Mark />
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-background px-6 pt-[calc(var(--safe-top)+24px)] pb-[calc(var(--safe-bottom)+24px)] text-center text-foreground">
      {view.kind === "ask" ? (
        <>
          <h1 className="m-0 text-xl font-semibold text-balance">Send the code?</h1>
          <dl className="m-0 w-full max-w-[360px] divide-y divide-border rounded-[18px] bg-muted text-left">
            <Address label="You typed" address={view.typed} />
            <Address label="Signed in at" address={view.named} />
          </dl>
          <div className="flex w-full max-w-[360px] gap-3">
            <button
              type="button"
              onClick={onLeave}
              className={`${BUTTON} flex-1 bg-secondary text-secondary-foreground`}
            >
              Cancel
            </button>
            <button type="button" onClick={onSend} className={`${PRIMARY} flex-1`}>
              Send code
            </button>
          </div>
        </>
      ) : (
        <>
          <p role="alert" className="m-0 max-w-[360px] text-lg text-balance">
            <Said>{view.said}</Said>
          </p>
          <button type="button" onClick={onLeave} className={PRIMARY}>
            Go to Gots
          </button>
        </>
      )}
    </main>
  )
}

export function HermesReturn() {
  const navigate = useNavigate()
  const [params] = useState(takeSignInReturn)
  const [back] = useState(() => readSignInReturn(params))
  const claim = back.kind === "refused" ? undefined : back.claim
  const [sending, setSending] = useState(() => back.kind === "ready" || links.has(params))
  const [failed, setFailed] = useState<string>()
  const linked = useEffectEvent(async (name: string) => {
    // First run goes on to meet the bot, where a toast would stand over its button.
    if ((await db.settings.get("setupDone"))?.value === true) tell(`${name} linked`, "connect")
    else play("connect")
    void navigate("/", { replace: true })
  })
  // An Android launch hands its link over twice, so the second draw joins a code already sent.
  const send = useEffectEvent(() => linkOnce(params, claim))
  useEffect(() => {
    if (!sending) return
    let gone = false
    void send()?.then(
      (name) => {
        if (!gone) void linked(name)
      },
      (reason: unknown) => {
        if (!gone) setFailed(linkErrorText(reason))
      },
    )
    return () => {
      gone = true
    }
  }, [sending])

  let view: ReturnView = { kind: "working" }
  if (failed) view = { kind: "failed", said: failed }
  else if (!sending)
    view =
      back.kind === "ask"
        ? { kind: "ask", typed: back.claim.address, named: back.named }
        : { kind: "failed", said: SIGN_IN_WORDS.start_again }
  return (
    <HermesReturnView
      view={view}
      onSend={() => setSending(true)}
      onLeave={() => {
        // Only a Cancel gives up a sign-in: a stranger's return must not end the one waiting.
        if (view.kind === "ask") dropPendingSignIn()
        void navigate("/", { replace: true })
      }}
    />
  )
}
