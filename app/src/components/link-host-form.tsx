/**
 * Manual host linking: the host's address and API key, run through the same link flow as the
 * `gots://link` QR deep link. Drawn inside the page that links a host, never in a sheet of its own.
 */
import { useState } from "react"

import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { linkHostFromEntry } from "@/lib/link-host-runtime"
import { play } from "@/lib/sounds"

export function LinkHostForm({ onLinked }: { onLinked?: () => void }) {
  const [url, setUrl] = useState("")
  const [key, setKey] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const can = url.trim() !== "" && key.trim() !== "" && !busy
  const submit = async () => {
    if (!can) return
    setBusy(true)
    setError(undefined)
    try {
      await linkHostFromEntry(url, key)
      play("connect")
      setUrl("")
      setKey("")
      onLinked?.()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t link the host.")
      play("failure")
    } finally {
      setBusy(false)
    }
  }
  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[13px] font-semibold text-muted-foreground">Host address</span>
          <Input
            aria-label="Host address"
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={url}
            placeholder="https://host.example"
            onChange={(event) => {
              setUrl(event.target.value)
              setError(undefined)
            }}
            className="h-11 rounded-[14px] border-border bg-muted/60 px-3.5 text-[15px]"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[13px] font-semibold text-muted-foreground">API key</span>
          <Input
            aria-label="API key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={key}
            placeholder="Paste the host’s API key"
            onChange={(event) => {
              setKey(event.target.value)
              setError(undefined)
            }}
            className="h-11 rounded-[14px] border-border bg-muted/60 px-3.5 text-[15px]"
          />
        </label>
      </div>
      {error && (
        <p
          role="alert"
          className="m-0 rounded-xl bg-destructive/10 px-3 py-2 text-[13px] leading-snug text-destructive-ink"
        >
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={!can}
        className="flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-5 text-[15px] font-semibold whitespace-nowrap text-primary-foreground transition-opacity disabled:bg-muted disabled:text-muted-foreground"
      >
        {busy ? (
          <>
            <Spinner className="size-4" />
            Linking…
          </>
        ) : (
          "Link"
        )}
      </button>
    </form>
  )
}
