/**
 * A bot's phone with its host behind it: the Phone card on its profile's Browser tab, which pairs a
 * phone and opens it, and the phone over the whole app, where you watch it, take it over and hand it
 * back. `phone-screen.tsx` draws the phone; this is where the host comes in.
 */
import { ExternalLinkIcon, HandIcon, SmartphoneIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { Banner, Retry } from "@/components/banner"
import { PhoneScreen } from "@/components/phone-screen"
import { SettingsRow, SettingsSection } from "@/components/profile-parts"
import { Presence } from "@/components/presence"
import { BottomSheet } from "@/components/sheets"
import { Button } from "@/components/ui/button"
import { openLink } from "@/lib/open-link"
import {
  DROIDPOD_URL,
  pairingEnded,
  phoneLine,
  type PhoneAction,
  type PhoneRecord,
} from "@/lib/phone"
import {
  holdPhone,
  pairPhone,
  phoneOwnerLink,
  sendPhone,
  unpairPhone,
  usePhone,
  usePhoneFrame,
} from "@/lib/phone-host"
import type { HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"
import { tell } from "@/lib/tell"

/** The Phone card, read from the bot's host. */
export function PhoneHere({
  name,
  host,
  onOpen,
}: {
  name: string
  host: HostConnection
  onOpen: () => void
}) {
  const phone = usePhone(host, name)
  if (!phone.record)
    return phone.failed ? (
      <Banner action={<Retry onRetry={async () => phone.again()} />}>{phone.failed}</Banner>
    ) : null
  const record = phone.record
  return (
    <PhoneCard
      record={record}
      onOpen={onOpen}
      onPair={async (url) => {
        try {
          phone.keep(await pairPhone(host, url))
          return true
        } catch (error) {
          tell.error(words(error, "The phone didn’t answer."))
          return false
        }
      }}
      onCancel={async () => {
        try {
          phone.keep(await unpairPhone(host))
        } catch (error) {
          tell.error(words(error, "Couldn’t stop pairing."))
        }
      }}
    />
  )
}

/** What the card draws, told what was pressed. */
export function PhoneCard({
  record,
  onOpen,
  onPair,
  onCancel,
}: {
  record: PhoneRecord
  onOpen: () => void
  /** Answers whether pairing started. */
  onPair: (url: string) => Promise<boolean>
  onCancel: () => void
}) {
  const [asking, setAsking] = useState(false)
  if (record.status === "unknown") return null
  if (record.status === "not_paired")
    return (
      <SettingsSection title="Phone">
        <SettingsRow
          icon={SmartphoneIcon}
          title={phoneLine(record)}
          sub={pairingEnded(record.failed)}
        />
        <div className="px-4 py-3">
          <Button
            className="h-11 w-full bg-(--hub) hover:bg-(--hub)/85"
            onClick={() => setAsking(true)}
          >
            Pair a phone
          </Button>
          <a
            href={DROIDPOD_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Learn more about DroidPod"
            onClick={(event) => {
              event.preventDefault()
              openLink(DROIDPOD_URL)
            }}
            className="-mb-2 flex h-11 items-center justify-center gap-1.5 rounded-full text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground"
          >
            Learn more <ExternalLinkIcon className="size-4" aria-hidden />
          </a>
        </div>
        <Presence>
          {asking && (
            <PairSheet
              onClose={() => setAsking(false)}
              onPair={async (url) => {
                if (await onPair(url)) setAsking(false)
              }}
            />
          )}
        </Presence>
      </SettingsSection>
    )
  if (record.status === "pairing" && record.pairing) {
    const { code, url } = record.pairing
    return (
      <SettingsSection title="Phone">
        <SettingsRow icon={SmartphoneIcon} title={phoneLine(record)} value={code} />
        <div className="flex flex-col gap-1 px-4 py-3">
          <Button
            className="h-11 w-full bg-(--hub) hover:bg-(--hub)/85"
            onClick={() => openLink(url)}
          >
            Approve on the phone
          </Button>
          <button
            type="button"
            onClick={onCancel}
            className="h-11 rounded-full text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            Cancel
          </button>
        </div>
      </SettingsSection>
    )
  }
  return (
    <SettingsSection title="Phone">
      <SettingsRow
        icon={record.waiting || record.held ? HandIcon : SmartphoneIcon}
        accent={Boolean(record.waiting)}
        title={record.model || "Phone"}
        value={record.held ? "You’re using it" : (record.waiting?.message ?? phoneLine(record))}
        onClick={onOpen}
      />
    </SettingsSection>
  )
}

/** The phone's MCP URL, typed or pasted from DroidPod's Home tab. */
function PairSheet({
  onClose,
  onPair,
}: {
  onClose: () => void
  onPair: (url: string) => Promise<void>
}) {
  const [draft, setDraft] = useState("")
  const [sending, setSending] = useState(false)
  return (
    <BottomSheet label="Pair a phone" onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (!draft.trim() || sending) return
          setSending(true)
          void onPair(draft.trim()).finally(() => setSending(false))
        }}
      >
        <label className="flex flex-col gap-2 px-1">
          <span className="font-semibold">MCP URL</span>
          <input
            autoFocus
            value={draft}
            inputMode="url"
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://droidpod.tail1234.ts.net/mcp"
            onChange={(event) => setDraft(event.target.value)}
            className="h-12 rounded-2xl bg-muted px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <div className="flex items-center gap-2">
          <span className="flex-1" />
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-full px-4 font-medium whitespace-nowrap hover:bg-accent"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            className="h-11 rounded-full bg-(--hub) px-5 font-semibold whitespace-nowrap text-primary-foreground disabled:opacity-50"
          >
            Pair
          </button>
        </div>
      </form>
    </BottomSheet>
  )
}

interface Queued {
  action: PhoneAction
  done: ((took: boolean) => void)[]
}

/** The phone over the whole app. */
export function PhonePage({
  name,
  host,
  onClose,
}: {
  name: string
  host: HostConnection
  onClose: () => void
}) {
  const { frame, failed, gone, now } = usePhoneFrame(host)
  const [busy, setBusy] = useState(false)
  const queue = useRef<Queued[]>([])
  const sending = useRef(false)
  // A point is sent with the size of the newest picture, which is the one the finger was on.
  const latest = useRef(frame)
  useEffect(() => {
    latest.current = frame
  }, [frame])

  // One at a time, in the order they were made: a letter must not overtake the tap before it.
  const drain = async () => {
    if (sending.current || !latest.current) return
    sending.current = true
    for (let next = queue.current.shift(); next; next = queue.current.shift()) {
      const { action, done } = next
      try {
        await sendPhone(host, action, latest.current)
        done.forEach((one) => one(true))
      } catch (error) {
        const dropped = queue.current.splice(0)
        for (const one of [...done, ...dropped.flatMap((q) => q.done)]) one(false)
        tell.error(words(error, "The phone didn’t take that."))
      }
      now()
    }
    sending.current = false
  }
  const act = (action: PhoneAction) =>
    new Promise<boolean>((resolve) => {
      queue.current.push({ action, done: [resolve] })
      void drain()
    })
  const hold = async (held: boolean) => {
    setBusy(true)
    try {
      await holdPhone(host, held)
      now()
    } catch (error) {
      tell.error(words(error, held ? "Couldn’t take it over." : "Couldn’t hand it back."))
    } finally {
      setBusy(false)
    }
  }
  const owner = async () => {
    try {
      openLink(await phoneOwnerLink(host))
    } catch (error) {
      tell.error(words(error, "The phone didn’t offer Take Control."))
    }
  }
  const unpair = async () => {
    try {
      await unpairPhone(host)
      onClose()
    } catch (error) {
      tell.error(words(error, "Couldn’t unpair the phone."))
    }
  }
  return (
    <PhoneScreen
      name={name}
      frame={frame}
      gone={gone}
      notice={failed && <Banner action={<Retry onRetry={async () => now()} />}>{failed}</Banner>}
      busy={busy}
      onHold={(held) => void hold(held)}
      onAct={act}
      onOwner={() => void owner()}
      onUnpair={() => void unpair()}
      onClose={onClose}
    />
  )
}
