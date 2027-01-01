/**
 * Where a Hermes sign-in comes back to (`/link/return`): it trades the code for the host's key and
 * links the host. It stands outside the setup gate, so a device that holds nothing can finish.
 */
import { useEffect, useEffectEvent, useState } from "react"
import { useNavigate } from "react-router"

import {
  LinkConfirmActions,
  LinkConfirmCard,
  LinkConfirmFailed,
  LinkConfirmRow,
  LinkConfirmShell,
} from "@/components/link-confirm-layout"
import { Mark } from "@/components/mark"
import {
  SIGN_IN_WORDS,
  cancelSignIn,
  noteLinking,
  readSignInReturn,
  takeSignInReturn,
  tradeSignIn,
  type SignInClaim,
} from "@/lib/hermes-sign-in"
import { linkErrorText } from "@/lib/link-host"
import { announceHostLinked, linkHostFromInput } from "@/lib/link-host-runtime"

/** One trade and link for each return: a page drawn twice must not spend its code twice. */
const links = new Map<string, Promise<string>>()
function linkOnce(params: string, claim: SignInClaim | undefined) {
  let running = links.get(params)
  if (!running && claim) {
    running = tradeSignIn(claim)
      .then(linkHostFromInput)
      .then(({ bot }) => bot.name)
    links.set(params, running)
    noteLinking(running)
  }
  return running
}

export type ReturnView =
  | { kind: "working" }
  | { kind: "ask"; typed: string; named: string }
  | { kind: "failed"; said: string }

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
    <LinkConfirmShell>
      {view.kind === "ask" ? (
        <>
          <h1 className="m-0 text-xl font-semibold text-balance">Send the code?</h1>
          <LinkConfirmCard>
            <LinkConfirmRow label="You typed" value={view.typed} mono />
            <LinkConfirmRow label="Signed in at" value={view.named} mono />
          </LinkConfirmCard>
          <LinkConfirmActions confirmLabel="Send code" onCancel={onLeave} onConfirm={onSend} />
        </>
      ) : (
        <LinkConfirmFailed said={view.said} onLeave={onLeave} />
      )}
    </LinkConfirmShell>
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
    await announceHostLinked(name)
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
        if (view.kind === "ask" && claim) cancelSignIn(claim)
        void navigate("/", { replace: true })
      }}
    />
  )
}
