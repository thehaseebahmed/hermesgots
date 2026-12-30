/**
 * What another app shared, and where it goes. Saved to Shelf, the opening bot's host keeps it and
 * reads it, when that host has Shelf. A tap on a bot opens a new thread with it instead: the shared
 * words in the box and the files staged, so you can add a line before you send. What couldn't be
 * taken is said once, in passing.
 */
import { useLiveQuery } from "dexie-react-hooks"
import { BookmarkPlusIcon, FileIcon, LinkIcon, XIcon } from "lucide-react"
import { useEffect, useMemo, useState, useSyncExternalStore } from "react"
import { useNavigate, useSearchParams } from "react-router"

import type { Bot } from "@/components/bots"

import { FloatButton } from "@/components/float-button"
import { Mark, Redirect } from "@/components/mark"
import { HomeTitle, INPUT, PillButton } from "@/components/page-frame"
import { Responsive } from "@/components/responsive"
import { RosterRow } from "@/components/roster"
import { db } from "@/lib/db"
import { openingBot, useHubBots, useRecentBots } from "@/lib/hub-bots"
import { usePluginInfo, type HostConnection } from "@/lib/plugin-info"
import { words as said } from "@/lib/profile-words"
import {
  clearShare,
  onShare,
  readWebShare,
  shareNow,
  shareText,
  type IncomingShare,
} from "@/lib/share"
import { SHELF_FEATURES, saveToShelf, uploadToShelf } from "@/lib/shelf-host"
import { tell } from "@/lib/tell"

export function ShareScreen() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const id = params.get("id")
  // The share is the screen's while it shows, so letting it go on a pick or Cancel draws nothing new.
  const live = useSyncExternalStore(onShare, shareNow)
  const [share, setShare] = useState(live)
  if (live && live !== share) setShare(live)
  const [read, setRead] = useState(!id)
  const { bots, loaded } = useHubBots()
  const recent = useRecentBots()

  // The site's share target names the share it kept; reading it puts it on screen.
  useEffect(() => {
    if (!id) return
    let cancelled = false
    void readWebShare(id).then(() => !cancelled && setRead(true))
    return () => {
      cancelled = true
    }
  }, [id])

  const shareId = share?.id
  useEffect(() => {
    if (shareId) for (const words of shareNow()?.refused ?? []) tell.error(words)
  }, [shareId])

  if (!read || !loaded) return <Mark />
  const leave = () => {
    clearShare()
    void navigate("/", { replace: true })
  }
  if (!share || empty(share)) return <Redirect to="/" replace />
  const first = openingBot(bots, recent)
  const ordered = first ? [first, ...bots.filter((b) => b.id !== first.id)] : bots
  const pick = (botId: string) => {
    const quote = shareText(share)
    clearShare()
    // The files ride in the address's state, which a browser keeps as they are.
    void navigate(`/bot/${encodeURIComponent(botId)}/threads/new`, {
      replace: true,
      state: { quote, files: share.files },
    })
  }

  return (
    <Responsive className="h-dvh">
      <main className="mx-auto flex h-full w-full max-w-[560px] flex-col gap-5 overflow-y-auto bg-background px-4 pt-[calc(var(--safe-top)+12px)] pb-[calc(var(--safe-bottom)+16px)] text-foreground">
        <div className="flex justify-end">
          <FloatButton aria-label="Cancel" onClick={leave}>
            <XIcon />
          </FloatButton>
        </div>
        <HomeTitle title="Share with">
          <p className="text-[15px] text-muted-foreground">It opens as a new thread to send.</p>
        </HomeTitle>
        <Shared share={share} />
        {first && (
          <SaveToShelf
            bot={first}
            share={share}
            onSaved={() => {
              clearShare()
              void navigate(`/bot/${encodeURIComponent(first.id)}/shelf`, { replace: true })
            }}
          />
        )}
        <section aria-label="Bots" className="flex flex-col gap-1">
          {ordered.map((bot) => (
            <RosterRow key={bot.id} bot={bot} onPick={() => pick(bot.id)} />
          ))}
        </section>
      </main>
    </Responsive>
  )
}

/**
 * Save to Shelf, on the opening bot's host, when it has Shelf: a link, the words, or one file. The
 * host reads it, and every bot on that host can answer from it.
 */
function SaveToShelf({
  bot,
  share,
  onSaved,
}: {
  bot: Bot
  share: IncomingShare
  onSaved: () => void
}) {
  const profile = useLiveQuery(() => db.profiles.get(bot.id), [bot.id])
  const baseUrl = profile?.baseUrl
  const apiKey = profile?.apiKey
  const host = useMemo<HostConnection | undefined>(
    () => (baseUrl !== undefined && apiKey !== undefined ? { baseUrl, apiKey } : undefined),
    [baseUrl, apiKey],
  )
  const info = usePluginInfo(host)
  const [why, setWhy] = useState("")
  const [busy, setBusy] = useState(false)
  // One item a save: a file alone, or links and words with no file. A link and a file together
  // would lose one, so that goes to a chat.
  const file = share.files.length === 1 ? share.files[0] : undefined
  const fits = share.files.length
    ? Boolean(file) && !share.links.length
    : Boolean(share.links.length || share.text)
  if (!host || !info?.features.includes(SHELF_FEATURES.shelf) || !fits) return null
  const save = async () => {
    setBusy(true)
    try {
      if (file) await uploadToShelf(host, file, file.name, why.trim())
      else
        await saveToShelf(host, {
          url: share.links[0],
          text: share.links.length ? undefined : share.text,
          title: share.title,
          why: why.trim(),
          how: "share",
        })
      tell(
        share.links.length > 1
          ? `Saved the first link. ${bot.name} is reading it.`
          : `Saved. ${bot.name} is reading it.`,
        "success",
      )
      onSaved()
    } catch (error) {
      tell.error(said(error, `Couldn’t reach ${bot.host}`))
      setBusy(false)
    }
  }
  return (
    <>
      <section
        aria-label="Save to Shelf"
        className="flex flex-col gap-3 rounded-[22px] bg-muted/60 p-4"
      >
        <p className="flex items-center gap-2 font-semibold">
          <BookmarkPlusIcon aria-hidden className="size-5" />
          Save to Shelf
        </p>
        <input
          aria-label="Why save it?"
          className={`${INPUT} bg-background`}
          placeholder="Why save it? (optional)"
          value={why}
          onChange={(e) => setWhy(e.target.value)}
        />
        <PillButton size={48} wide dark disabled={busy} onClick={() => void save()}>
          Save to Shelf
        </PillButton>
      </section>
      <p className="-mb-3 text-sm font-medium text-muted-foreground">Or send to a chat</p>
    </>
  )
}

function empty(share: IncomingShare) {
  return !share.text && !share.title && !share.links.length && !share.files.length
}

/** What came in: its words, its links and how many files, as one card. */
function Shared({ share }: { share: IncomingShare }) {
  const words = share.text ?? share.title
  return (
    <div className="flex flex-col gap-2 rounded-[20px] bg-card p-4 ring-1 ring-border">
      {words && <p className="line-clamp-4 text-[15px] whitespace-pre-wrap">{words}</p>}
      {share.links.map((link) => (
        <p key={link} className="flex items-center gap-2 text-sm text-muted-foreground">
          <LinkIcon aria-hidden className="size-4 shrink-0" />
          <span className="truncate">{link}</span>
        </p>
      ))}
      {share.files.length > 0 && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <FileIcon aria-hidden className="size-4 shrink-0" />
          {share.files.length === 1 ? share.files[0].name : `${share.files.length} files`}
        </p>
      )}
    </div>
  )
}
