/**
 * Manual host linking: the host's address and API key, run through the same link flow as the
 * `gots://link` QR deep link. It also offers to sign in with the host's Hermes. Drawn
 * inside the page that links a host, never in a sheet of its own.
 */
import { Browser } from "@capacitor/browser"
import { useState } from "react"

import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { isDesktop, openInBrowser } from "@/lib/desktop"
import {
  LINK_RETURN_PATH,
  LINK_RETURN_URL,
  SignInError,
  startHermesSignIn,
} from "@/lib/hermes-sign-in"
import { linkErrorText, parseHostLink } from "@/lib/link-host"
import { linkHostFromEntry } from "@/lib/link-host-runtime"
import { isNative } from "@/lib/platform"
import type { LinkState } from "@/lib/setup-threads"
import { play } from "@/lib/sounds"
import { cn } from "@/lib/utils"

const ROW =
  "flex h-12 items-center pl-4 focus-within:ring-[3px] focus-within:ring-ring/60 focus-within:ring-inset"
const FIELD =
  "h-full flex-1 rounded-none border-0 bg-transparent px-0 pr-4 text-base focus-visible:ring-0 md:text-base dark:bg-transparent"

const SIGN_IN =
  "flex h-11 items-center justify-center gap-2 rounded-full bg-secondary px-6 text-base font-semibold whitespace-nowrap text-secondary-foreground transition-colors disabled:bg-muted disabled:text-muted-foreground"

/** Words that may name a command in backticks, which is set in code type. */
export function Said({ children }: { children: string }) {
  return children.split("`").map((part, index) =>
    index % 2 ? (
      <code key={index} className="font-mono text-[0.92em]">
        {part}
      </code>
    ) : (
      part
    ),
  )
}

/** The host's sign-in, as the form offers it: where it leads is shown before it is opened. */
export interface SignInOffer {
  busy?: boolean
  found?: { webapp: string; page: string }
  onStart: () => void
  /** Opens the page outside an app's own webview; the web follows a link to it instead. */
  onOpen?: (page: string) => void
}

/** The two fields and their button. The whole `gots://link` address pasted in either fills both. */
export function HostFields({
  url,
  hostKey,
  busy = false,
  error,
  signIn,
  onChange,
  onSubmit,
}: {
  url: string
  hostKey: string
  busy?: boolean
  error?: string
  /** Absent where this app can't sign in with Hermes. */
  signIn?: SignInOffer
  onChange: (url: string, key: string) => void
  onSubmit: () => void
}) {
  const can = url.trim() !== "" && hostKey.trim() !== "" && !busy
  const change = (nextUrl: string, nextKey: string, typed: string) => {
    const link = parseHostLink(typed.trim())
    if (link) onChange(link.url, link.key)
    else onChange(nextUrl, nextKey)
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (can) onSubmit()
      }}
    >
      <div
        className={cn(
          "overflow-hidden rounded-[18px] bg-muted",
          error && "ring-2 ring-destructive ring-inset",
        )}
      >
        <label className={cn(ROW, "rounded-t-[18px]")}>
          <span className="w-[78px] shrink-0 text-[15px] font-semibold">Address</span>
          <Input
            aria-label="Host address"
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
        <label className={cn(ROW, "rounded-b-[18px] border-t border-border")}>
          <span className="w-[78px] shrink-0 text-[15px] font-semibold">API key</span>
          <Input
            aria-label="API key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={hostKey}
            placeholder="Paste the key"
            onChange={(event) => change(url, event.target.value, event.target.value)}
            className={FIELD}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="m-0 text-sm leading-snug font-medium text-destructive-ink">
          <Said>{error}</Said>
        </p>
      )}
      <button
        type="submit"
        disabled={!can}
        className="flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-6 text-base font-semibold whitespace-nowrap text-primary-foreground transition-colors disabled:bg-muted disabled:text-muted-foreground"
      >
        {busy ? (
          <>
            <Spinner className="size-[18px]" />
            Linking…
          </>
        ) : (
          "Link"
        )}
      </button>
      {signIn &&
        (signIn.found ? (
          <>
            <p className="m-0 text-center font-mono text-[13px] break-all text-muted-foreground">
              {signIn.found.webapp}
            </p>
            {signIn.onOpen ? (
              <button
                type="button"
                onClick={() => signIn.onOpen?.(signIn.found!.page)}
                className={SIGN_IN}
              >
                Open sign-in page
              </button>
            ) : (
              <a href={signIn.found.page} className={SIGN_IN}>
                Open sign-in page
              </a>
            )}
          </>
        ) : (
          <button
            type="button"
            disabled={!url.trim() || busy || signIn.busy}
            onClick={signIn.onStart}
            className={SIGN_IN}
          >
            {signIn.busy && <Spinner className="size-[18px]" />}
            Sign in with Hermes
          </button>
        ))}
    </form>
  )
}

export function LinkHostForm({
  onLinked,
  onState,
}: {
  onLinked?: () => void
  /** Told where the link stands, for a page that shows it. */
  onState?: (state: LinkState) => void
}) {
  const [url, setUrl] = useState("")
  const [key, setKey] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [signingIn, setSigningIn] = useState(false)
  const [found, setFound] = useState<SignInOffer["found"] & { typed: string }>()
  // Without Web Crypto, as on plain http, there is no challenge to make.
  const signsIn = Boolean(globalThis.crypto?.subtle)
  const inApp = isNative() || isDesktop()
  const fail = (reason: unknown) => {
    setError(linkErrorText(reason))
    onState?.("failed")
    play("failure")
  }
  const startSignIn = async () => {
    setSigningIn(true)
    setError(undefined)
    try {
      const returnTo = inApp ? LINK_RETURN_URL : `${location.origin}${LINK_RETURN_PATH}`
      const started = await startHermesSignIn(url, returnTo)
      setFound({ ...started, typed: url })
    } catch (reason) {
      fail(reason)
    } finally {
      setSigningIn(false)
    }
  }
  const openSignInPage = async (page: string) => {
    setError(undefined)
    const opened = isDesktop()
      ? await openInBrowser(page)
      : await Browser.open({ url: page }).then(
          () => true,
          () => false,
        )
    if (!opened) fail(new SignInError("no_browser"))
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
      signIn={
        signsIn
          ? {
              busy: signingIn,
              // An address typed since is another host's.
              found: found?.typed === url ? found : undefined,
              onStart: () => void startSignIn(),
              onOpen: inApp ? (page) => void openSignInPage(page) : undefined,
            }
          : undefined
      }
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
