/**
 * Manual host linking: the host's address and API key, run through the same link flow as the
 * `gots://link` QR deep link. Drawn inside the page that links a host, never in a sheet of its own.
 */
import { useState } from "react"

import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { HostLinkError, parseHostLink } from "@/lib/link-host"
import { linkHostFromEntry } from "@/lib/link-host-runtime"
import type { LinkState } from "@/lib/setup-threads"
import { play } from "@/lib/sounds"
import { cn } from "@/lib/utils"
import { spoken } from "@/lib/words"

const ROW =
  "flex h-12 items-center pl-4 focus-within:ring-[3px] focus-within:ring-ring/60 focus-within:ring-inset"
const FIELD =
  "h-full flex-1 rounded-none border-0 bg-transparent px-0 pr-4 text-base focus-visible:ring-0 md:text-base dark:bg-transparent"

/** What a refused key says. The host only answers with its status. */
function linkErrorText(reason: unknown) {
  if (reason instanceof HostLinkError && reason.status === 401)
    return "The host didn’t accept that key."
  return spoken(reason, "Couldn’t reach that host. Check the address and that the host is running.")
}

/** The two fields and their button. The whole `gots://link` address pasted in either fills both. */
export function HostFields({
  url,
  hostKey,
  busy = false,
  error,
  onChange,
  onSubmit,
}: {
  url: string
  hostKey: string
  busy?: boolean
  error?: string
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
          {error}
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
      setError(linkErrorText(reason))
      onState?.("failed")
      play("failure")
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
