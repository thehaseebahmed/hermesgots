/**
 * Manual host linking: the host's address, then its Hermes sign-in, or its API key run through the
 * same link flow as the `gots://link` QR deep link. Drawn inside the page that links a host, never
 * in a sheet of its own.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react"

import { Said } from "@/components/said"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { isDesktop } from "@/lib/desktop"
import {
  LINK_RETURN_PATH,
  LINK_RETURN_URL,
  SignInError,
  startHermesSignIn,
} from "@/lib/hermes-sign-in"
import { linkErrorText, parseHostLink } from "@/lib/link-host"
import { linkedHosts, linkHostFromEntry } from "@/lib/link-host-runtime"
import { openLink, thisTab } from "@/lib/open-link"
import { isNative } from "@/lib/platform"
import type { LinkState } from "@/lib/setup-threads"
import { play } from "@/lib/sounds"
import { cn } from "@/lib/utils"

const ROW =
  "flex h-12 items-center pl-4 focus-within:ring-[3px] focus-within:ring-ring/60 focus-within:ring-inset"
const FIELD =
  "h-full flex-1 rounded-none border-0 bg-transparent px-0 pr-4 text-base focus-visible:ring-0 md:text-base dark:bg-transparent"

const MAIN =
  "flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-6 text-base font-semibold whitespace-nowrap text-primary-foreground transition-colors disabled:bg-muted disabled:text-muted-foreground"

const SWITCH =
  "-mt-1 min-h-11 self-center px-3 text-sm font-medium whitespace-nowrap text-muted-foreground underline underline-offset-4 disabled:opacity-50"

const TAPS_TO_OFFER_KEY = 5

/** The host's sign-in, as the form offers it. */
export interface SignInOffer {
  busy?: boolean
  onStart: () => void
}

/**
 * The address, with one way in at a time: the host's Hermes sign-in, or its API key. The whole
 * `gots://link` address pasted in either field fills both.
 */
export function HostFields({
  url,
  hostKey,
  busy = false,
  error,
  signIn,
  keyHelp,
  startKeyed = false,
  onChange,
  onSubmit,
}: {
  url: string
  hostKey: string
  busy?: boolean
  error?: string
  /** Absent where this app can't sign in with Hermes. */
  signIn?: SignInOffer
  /** Where the key comes from, drawn on the API key side alone. */
  keyHelp?: ReactNode
  /** Opens on the API key side, for a story of it. */
  startKeyed?: boolean
  onChange: (url: string, key: string) => void
  onSubmit: () => void
}) {
  const [wantsKey, setWantsKey] = useState(startKeyed || hostKey !== "")
  const [keyTaps, setKeyTaps] = useState(0)
  const keyed = wantsKey || !signIn
  const offersKey = keyTaps >= TAPS_TO_OFFER_KEY
  const waiting = busy || Boolean(signIn?.busy)
  const errorId = useId()
  const can = url.trim() !== "" && (!keyed || hostKey.trim() !== "") && !waiting
  // A disabled button takes no click, but Chrome still sends its pointer events.
  const countTap = () => {
    if (!keyed && !can) setKeyTaps((taps) => taps + 1)
  }
  const change = (nextUrl: string, nextKey: string, typed: string) => {
    const link = parseHostLink(typed.trim())
    if (link) {
      setWantsKey(true)
      onChange(link.url, link.key)
    } else onChange(nextUrl, nextKey)
  }
  const swap = () => {
    setWantsKey(!keyed)
    onChange(url, hostKey)
  }
  return (
    <form
      // An address is typed without its scheme, which the browser's own check would refuse.
      noValidate
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (!can) return
        if (keyed) onSubmit()
        else signIn?.onStart()
      }}
    >
      {keyed && keyHelp}
      <div
        className={cn(
          "overflow-hidden rounded-[18px] bg-muted",
          error && "ring-2 ring-destructive ring-inset",
        )}
      >
        <label className={cn(ROW, keyed ? "rounded-t-[18px]" : "rounded-[18px]")}>
          <span className="w-[78px] shrink-0 text-[15px] font-semibold">Address</span>
          <Input
            aria-label="Host address"
            aria-describedby={error ? errorId : undefined}
            readOnly={waiting}
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={url}
            placeholder="https://host.example"
            onChange={(event) => change(event.target.value, hostKey, event.target.value)}
            className={FIELD}
          />
        </label>
        {keyed && (
          <label className={cn(ROW, "rounded-b-[18px] border-t border-border")}>
            <span className="w-[78px] shrink-0 text-[15px] font-semibold">API key</span>
            <Input
              aria-label="API key"
              readOnly={waiting}
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={hostKey}
              placeholder="Paste the key"
              onChange={(event) => change(url, event.target.value, event.target.value)}
              className={FIELD}
            />
          </label>
        )}
      </div>
      {error && (
        <p
          id={errorId}
          role="alert"
          className="m-0 text-sm leading-snug font-medium text-destructive-ink"
        >
          <Said>{error}</Said>
        </p>
      )}
      <button
        type="submit"
        disabled={!can}
        aria-busy={waiting}
        onPointerDown={countTap}
        className={MAIN}
      >
        {waiting && <Spinner className="size-[18px]" />}
        {!keyed ? "Sign in with Hermes" : busy ? "Linking…" : "Link"}
      </button>
      {signIn && (keyed || offersKey) && (
        <button type="button" disabled={waiting} onClick={swap} className={SWITCH}>
          {keyed ? "Sign in with Hermes" : "Sign in with API key instead"}
        </button>
      )}
    </form>
  )
}

export function LinkHostForm({
  keyHelp,
  onLinked,
  onState,
}: {
  keyHelp?: ReactNode
  onLinked?: () => void
  /** Told where the link stands, for a page that shows it. */
  onState?: (state: LinkState) => void
}) {
  const [url, setUrl] = useState("")
  const [key, setKey] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [signingIn, setSigningIn] = useState(false)
  // Without Web Crypto, as on plain http, there is no challenge to make.
  const signsIn = Boolean(globalThis.crypto?.subtle)
  const inApp = isNative() || isDesktop()
  const fail = (reason: unknown) => {
    setError(linkErrorText(reason))
    onState?.("failed")
    play("failure")
  }
  const closed = useRef(false)
  useEffect(() => {
    closed.current = false
    return () => void (closed.current = true)
  }, [])
  // A page brought back from the back-forward cache is as it was left: busy leaving.
  useEffect(() => {
    const back = (event: PageTransitionEvent) => event.persisted && setSigningIn(false)
    window.addEventListener("pageshow", back)
    return () => window.removeEventListener("pageshow", back)
  }, [])
  const startSignIn = async () => {
    setSigningIn(true)
    setError(undefined)
    try {
      const page = await startHermesSignIn(
        url,
        inApp ? LINK_RETURN_URL : `${location.origin}${LINK_RETURN_PATH}`,
        await linkedHosts(),
      )
      // Whoever closed the form while the host was asked has given this sign-in up.
      if (closed.current) return
      // The web leaves this page, so it stays busy until it is gone.
      if (!inApp) return thisTab.go(page)
      if (!(await openLink(page))) fail(new SignInError("no_browser"))
    } catch (reason) {
      if (closed.current) return
      fail(reason)
    }
    setSigningIn(false)
  }
  const submit = async () => {
    setBusy(true)
    setError(undefined)
    onState?.("linking")
    try {
      await linkHostFromEntry(url, key)
      play("connect")
      setUrl("")
      setKey("")
      onState?.("linked")
      onLinked?.()
    } catch (reason) {
      fail(reason)
    } finally {
      setBusy(false)
    }
  }
  return (
    <HostFields
      url={url}
      hostKey={key}
      busy={busy}
      error={error}
      keyHelp={keyHelp}
      signIn={signsIn ? { busy: signingIn, onStart: () => void startSignIn() } : undefined}
      onChange={(nextUrl, nextKey) => {
        setUrl(nextUrl)
        setKey(nextKey)
        if (error) onState?.("idle")
        setError(undefined)
      }}
      onSubmit={() => void submit()}
    />
  )
}
