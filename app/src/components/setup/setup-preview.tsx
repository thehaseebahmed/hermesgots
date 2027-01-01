/**
 * First run on made-up bots, for its stories: started at any moment and played on from there. The
 * link step takes any address and key, except the key "wrong", which the host refuses.
 */
import { useEffect, useState } from "react"

import { HostFields } from "@/components/link-host-form"
import { LinkStep } from "@/components/link-step"
import { SetupView, type SetupBot } from "@/components/setup/setup-view"
import { ThisMacSetup } from "@/components/this-mac"
import { HermesReturnView, type ReturnView } from "@/screens/hermes-return"
import { HostLinkConfirmView } from "@/screens/host-link-confirm"
import type { LocalHostState } from "@/lib/desktop-local-host"
import { READY_FACES, faceOf, readyFace, sameFace } from "@/lib/face"
import { SIGN_IN_WORDS } from "@/lib/hermes-sign-in"
import { faceType } from "@/lib/new-face"
import type { Step } from "@/lib/setup-step"
import type { LinkState } from "@/lib/setup-threads"

const bot = (name: string, face: number, away = false): SetupBot => ({
  id: name.toLowerCase(),
  name,
  face: faceOf(readyFace(face), name.toLowerCase()),
  host: away ? "homelab.local" : "hermes.local",
  away,
})
const FOUR = [bot("Hermes", 0), bot("Scout", 4), bot("Milo", 2, true), bot("Ada", 7)]

export type SetupStart =
  | "welcome"
  | "mac-welcome"
  | "link"
  | "linking"
  | "wrong"
  | "asking"
  | "api-key"
  | "no-hermes"
  | "address"
  | "start-again"
  | "confirm-link"
  | "mac"
  | "one"
  | "four"
  | "away"
  | "synced"
  | "unsaved"

const STEPS: Record<SetupStart, Step> = {
  welcome: "welcome",
  "mac-welcome": "welcome",
  link: "link",
  linking: "link",
  wrong: "link",
  asking: "link",
  "api-key": "link",
  "no-hermes": "link",
  address: "link",
  "start-again": "link",
  "confirm-link": "link",
  mac: "mac",
  one: "meet",
  four: "meet",
  away: "meet",
  synced: "meet",
  unsaved: "meet",
}

const RETURNS: Partial<Record<SetupStart, ReturnView>> = {
  address: { kind: "ask", typed: "https://hermes.local", named: "http://homelab.local:8642" },
  "start-again": { kind: "failed", said: SIGN_IN_WORDS.start_again },
}
const CONFIRM_LINK = {
  kind: "ask" as const,
  summary: {
    origin: "http://homelab.local:8642",
    address: "http://homelab.local:8642",
    plainHttp: true,
    schemeLabel: "HTTP (unencrypted)",
    syncImpact: "Becomes this device’s sync server",
    sharesAccount: true,
  },
}
const LINKS: Partial<Record<SetupStart, LinkState>> = {
  linking: "linking",
  wrong: "failed",
  "no-hermes": "failed",
}
const WRONG_KEY = "The host didn’t accept that key."
const REFUSALS: Partial<Record<SetupStart, string>> = { "no-hermes": SIGN_IN_WORDS.no_sign_in }

const THIS_MAC: LocalHostState = {
  setUp: false,
  url: null,
  running: false,
  version: null,
  claude: true,
  tailscale: { address: "https://studio.tail.ts.net:8443", port: "free" },
  migration: null,
}

export function SetupPreview({ start }: { start: SetupStart }) {
  const [step, setStep] = useState<Step>(STEPS[start])
  const [link, setLink] = useState<LinkState>(LINKS[start] ?? "idle")
  const typed = start === "linking" || start === "wrong"
  const addressed = typed || start === "asking" || start === "api-key" || start === "no-hermes"
  const [url, setUrl] = useState(addressed ? "https://hermes.local" : "")
  const [key, setKey] = useState(typed ? "wrong" : "")
  const [signingIn, setSigningIn] = useState(start === "asking")
  const [refusal, setRefusal] = useState(REFUSALS[start] ?? WRONG_KEY)
  const [view, setView] = useState(RETURNS[start])
  const [confirming, setConfirming] = useState(start === "confirm-link")
  const [asked, setAsked] = useState(false)
  const [copies, setCopies] = useState(0)
  const [bots, setBots] = useState(start === "one" ? FOUR.slice(0, 1) : FOUR)
  const [selected, setSelected] = useState(start === "four" ? 1 : start === "away" ? 2 : 0)
  const [picking, setPicking] = useState(start !== "synced")
  const [error, setError] = useState(
    start === "unsaved" ? "Couldn’t reach hermes.local." : undefined,
  )
  const mac = start === "mac-welcome" || start === "mac"

  useEffect(() => {
    if (!asked) return
    const answer = window.setTimeout(() => {
      setLink(key === "wrong" ? "failed" : "linked")
      if (key === "wrong") setAsked(false)
    }, 1400)
    const meet = window.setTimeout(() => key !== "wrong" && setStep("meet"), 1900)
    return () => {
      window.clearTimeout(answer)
      window.clearTimeout(meet)
    }
  }, [asked, key])

  const own = bots[selected]
  const change = (next: Partial<SetupBot>) => {
    setError(undefined)
    setBots(bots.map((one) => (one === own ? { ...one, ...next } : one)))
  }
  const go = (next: Step) => {
    setLink("idle")
    setAsked(false)
    setStep(next)
  }
  const used = new Set(bots.filter((one) => one !== own).map((one) => faceType(one.face)))
  if (confirming)
    return (
      <HostLinkConfirmView
        state={CONFIRM_LINK}
        onConfirm={() => setConfirming(false)}
        onCancel={() => setConfirming(false)}
      />
    )
  if (view)
    return (
      <HermesReturnView
        view={view}
        onSend={() => setView(undefined)}
        onLeave={() => setView(undefined)}
      />
    )
  return (
    <SetupView
      step={step}
      link={link}
      linkStep={
        <LinkStep
          onCopied={() => setCopies(copies + 1)}
          form={(keyHelp) => (
            <HostFields
              keyHelp={keyHelp}
              startKeyed={start === "api-key"}
              url={url}
              hostKey={key}
              busy={link === "linking"}
              error={link === "failed" ? refusal : undefined}
              signIn={{ busy: signingIn, onStart: () => setSigningIn(true) }}
              onChange={(nextUrl, nextKey) => {
                setSigningIn(false)
                setRefusal(WRONG_KEY)
                setUrl(nextUrl)
                setKey(nextKey)
                setLink("idle")
              }}
              onSubmit={() => {
                setLink("linking")
                setAsked(true)
              }}
            />
          )}
        />
      }
      macStep={
        <ThisMacSetup host={{ state: THIS_MAC, failed: undefined, reload: async () => {} }} />
      }
      copies={copies}
      bots={bots}
      selected={selected}
      faces={
        picking
          ? READY_FACES.map(({ name }, i) => {
              const face = faceOf(readyFace(i), own.id)
              const on = sameFace(face, own.face)
              return { name, face, on, taken: used.has(faceType(face)) && !on }
            })
          : undefined
      }
      busy={false}
      error={error}
      onLink={() => go("link")}
      onMac={mac ? () => go("mac") : undefined}
      onBack={() => go("welcome")}
      onSelect={(index) => {
        setSelected(index)
        setPicking(true)
        setError(undefined)
      }}
      onFace={(index) => change({ face: faceOf(readyFace(index), own.id) })}
      onName={(name) => change({ name })}
      onDone={() => go("welcome")}
      onSkip={error ? () => go("welcome") : undefined}
    />
  )
}
