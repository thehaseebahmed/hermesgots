import {
  placeRoute,
  useLiveStart,
  usePlaceWriter,
  type PlaceStartOptions,
} from "@/components/place-writer"
/**
 * Shelf, with a real bot: its host's shelf (`plugin/shelf.py`), which every bot on the host saves to
 * and answers from. The home opens on one pick for the time you have, the box that asks the shelf,
 * what was just saved, then everything by kind and by who saved it. An item's page shows why it was
 * saved and what the host read: its take, summary, points and parts, or the steps while it reads, or
 * three fixes when it couldn't. An answer shows the items it used, and carries on in a chat or as
 * research.
 *
 * What the host can't do stays hidden: the place needs `shelf`, Ask needs `shelf_ask`. The shapes and
 * routes are `lib/shelf-host.ts`'s; the pieces are the board's (`components/shelf-parts.tsx`).
 */
import { useLiveQuery } from "dexie-react-hooks"
import { BookmarkIcon, LibraryBigIcon, MessageCircleIcon, Trash2Icon, UploadIcon } from "lucide-react"
import { useEffect, useEffectEvent, useMemo, useState } from "react"

import { BOTS, type Bot } from "@/components/bots"
import { HeadAction, INPUT, PageSheet, PageTitle, PageTopBar, PillButton } from "@/components/page-frame"
import { useDevice } from "@/components/responsive"
import {
  fits,
  filtered,
  type ShelfAnswer,
  type ShelfFilter,
  type ShelfItem,
  saversOf,
  shelfCounts,
} from "@/components/shelf-data"
import {
  AnswerActs,
  AnswerPage,
  ItemActs,
  ItemPage,
  JustSaved,
  PickCard,
  ShelfCard,
  ShelfHome,
  ShelfPageHead,
  ShelfFilters,
} from "@/components/shelf-parts"
import { StartBox, StartButton, useStartChoice } from "@/components/start-box"
import { EmptyState } from "@/components/work-marks"
import { Presence } from "@/components/presence"
import { Previewer, type PreviewFile } from "@/components/previewer"
import { db } from "@/lib/db"
import { saveToDevice } from "@/lib/device-save"
import { profileSlugOf } from "@/lib/hermes"
import { HOST_WORK_MS, READ_TIMEOUT_MS } from "@/lib/freshness"
import { safeInlineBlobType } from "@/lib/media-kind"
import { openLink } from "@/lib/open-link"
import { pickFile } from "@/lib/pick-file"
import { PluginRefused, usePluginInfo, type HostConnection } from "@/lib/plugin-info"
import { previewView, readsText } from "@/lib/preview-file"
import { words as said } from "@/lib/profile-words"
import {
  SHELF_FEATURES as F,
  askShelf,
  changeShelfItem,
  keepShelfLink,
  listShelf,
  pasteShelfText,
  readShelfAsk,
  readShelfFile,
  readShelfItem,
  removeShelfItem,
  retryShelfItem,
  saveToShelf,
  uploadToShelf,
  saverName,
  shelfItem,
  type HostShelfAsk,
  type HostShelfItem,
} from "@/lib/shelf-host"
import { tell } from "@/lib/tell"
import { useMinute } from "@/lib/use-minute"
import { cn } from "@/lib/utils"
import { useProfile } from "@/lib/shared-records"
import { useHostList, type ListCache } from "@/screens/host-list"

export interface ShelfPlaceOptions extends PlaceStartOptions {
  /** Opens an answer asked from the start page, the coin flying into its header. */
  onAnswerMade?: (id: string) => void
  onScreen: boolean
  /** The item whose page is open, by its id. */
  open?: string
  /** The page an item's or answer's Back control names. */
  backTo?: string
  answerId?: string
  onAnswer: (id: string) => void
  /** Opens an item's page, or the home with none. */
  onOpen: (id: string | undefined) => void
  /** Opens a new chat with its box filled in: an answer to carry on, or an ask to use Chrome. */
  onChat: (words: string) => void
  /**
   * Opens a chat the host remembers, where an item was saved or used: under the bot it's with, when
   * that's another bot on the same host.
   */
  onThread: (sessionId: string, botId?: string) => void
  /** Opens Research with its box filled in. */
  onResearch: (words: string) => void
  onBack: () => void
  onSearch: () => void
  /** Opens the bot's profile from an item or answer header's coin. */
  onProfile?: () => void
  /** The home sits in the page row, under the hub's own header on a phone. */
  homeRow?: boolean
  /**
   * Lineup shows every host's shelf as one. A host has one shelf for all its bots, so only its first
   * reads it, and the rest just save to it and ask it.
   */
  lineup?: { reads: boolean }
}

/** This bot's shelf for Lineup's page, which draws every host's together. */
export interface ShelfBoard {
  able: boolean
  asks: boolean
  settled: boolean
  /** Why the host can't read new items, in its own words. */
  note?: string
  items: { item: ShelfItem; at: number; saver: string; later: boolean; notNow: () => void }[]
  ask: (words: string, taken: () => void) => void
  save: (words: string, taken: () => void) => void
  upload: (file: File, taken: () => void) => void
  reread: () => void
}

// oxlint-disable-next-line react/only-export-components
export const DAY_MS = 24 * 3_600_000
/** The most a file can be: the host keeps up to 10 MB. */
const FILE_MOST = 10 * 1024 * 1024
/** Reads of an answer that fail in a row before the wait ends. */
const ASK_MISSES = 10
const WEEK_MS = 7 * DAY_MS

export function useShelfPlace(bot: Bot, options: ShelfPlaceOptions) {
  const { onScreen, open, answerId, onAnswer, onOpen, onChat, onThread, onResearch, onProfile, backTo, onBack, onSearch, homeRow, lineup } = options
  const device = useDevice()
  const phone = device === "phone"
  const profile = useProfile(bot.id)
  const startPage = useLiveStart(options)
  const baseUrl = profile?.baseUrl
  const apiKey = profile?.apiKey
  const host = useMemo<HostConnection | undefined>(
    () => (baseUrl !== undefined && apiKey !== undefined ? { baseUrl, apiKey } : undefined),
    [baseUrl, apiKey],
  )
  // The bots on the same host, so a chat with another of them opens under that bot.
  const hostId = profile?.hostId
  const siblings = useLiveQuery(
    () => (hostId ? db.profiles.where("hostId").equals(hostId).toArray() : []),
    [hostId],
  )
  const ownerOf = (hostBot: string | undefined) => {
    const slug = (hostBot || "default").toLowerCase()
    return siblings?.find((p) => profileSlugOf(p).toLowerCase() === slug)?.id
  }
  const openChat = (session: string, hostBot?: string) => {
    const owner = ownerOf(hostBot)
    onThread(session, owner && owner !== bot.id ? owner : undefined)
  }
  const info = usePluginInfo(onScreen ? host : undefined)
  const has = (feature: string) => Boolean(info?.features.includes(feature))
  const offered = has(F.shelf)
  const now = useMinute()
  const read = useShelf(host, onScreen && offered && lineup?.reads !== false, open)

  const [time, setTime] = useState<number | null>(null)
  const [turn, setTurn] = useState(0)
  const [filter, setFilter] = useState<ShelfFilter>("all")
  const [who, setWho] = useState("all")
  // A saved file the app can draw, open in the Previewer: a picture, a note, a page, a clip.
  const [file, setFile] = useState<PreviewFile>()
  // The saved file's link lives as long as it is shown: closing, another file and leaving Shelf
  // each let it go.
  const src = file?.src
  useEffect(() => {
    if (src) return () => URL.revokeObjectURL(src)
  }, [src])
  const [startText, setStartText] = useState("")
  const [why, setWhy] = useState<string | null>(null)
  const [sheet, setSheet] = useState<"" | "paste" | "summary" | "remove">("")
  const [draft, setDraft] = useState("")
  const [asking, setAsking] = useState<HostShelfAsk>()
  const [busy, setBusy] = useState(false)
  // What's drafted for one item stays with it: another item opens with none.
  const [draftFor, setDraftFor] = useState(open)
  if (draftFor !== open) {
    setDraftFor(open)
    setWhy(null)
    if (sheet === "paste" || sheet === "summary" || sheet === "remove") setSheet("")
  }

  // --- what the host has --------------------------------------------------------------------
  const nameOf = (x: { bot: string }) => saverName(x.bot, bot.name)
  const raw = read.items ?? []
  const items = raw.map((x) => shelfItem(read.details[x.id] ?? x, now, bot.name))
  const later = raw.filter((x) => x.later_until && x.later_until > now).map((x) => x.id)
  const current = open ? items.find((x) => x.id === open) : undefined
  const gone = Boolean(open && read.items && !current)
  const leave = useEffectEvent(() => onOpen(undefined))
  useEffect(() => {
    if (gone && onScreen) leave()
  }, [gone, onScreen])
  // An item opened unread is read now, on the host too.
  const unreadOpen = current?.unread ? current.id : undefined
  const markOpened = useEffectEvent((id: string) => {
    if (!host) return
    void changeShelfItem(host, id, { opened: true })
      .then(read.put)
      .catch((error) => tell.error(said(error, "Couldn’t mark it read")))
  })
  useEffect(() => {
    if (unreadOpen && onScreen) markOpened(unreadOpen)
  }, [unreadOpen, onScreen])

  // --- asking ---------------------------------------------------------------------------------
  const askingId = onScreen && answerId && (asking?.id !== answerId || asking.state === "asking")
    ? answerId : undefined
  useEffect(() => {
    if (!host || !askingId) return
    let gone = false
    let timer: number | undefined
    let misses = 0
    const tick = async () => {
      try {
        const next = await readShelfAsk(host, askingId, AbortSignal.timeout(READ_TIMEOUT_MS))
        if (gone) return
        setAsking(next)
        if (next.state !== "asking") return
        misses = 0
      } catch (error) {
        if (gone) return
        // A question the host doesn't know, or a host gone for a while, ends the wait.
        if ((error instanceof PluginRefused && error.status === 404) || ++misses >= ASK_MISSES) {
          return setAsking((was) =>
            ({
              ...(was?.id === askingId ? was : { id: askingId, question: "", answer: null }),
              state: "failed",
              error: said(error, `${bot.host} couldn’t be reached`),
            }),
          )
        }
      }
      if (!gone) timer = window.setTimeout(() => void tick(), HOST_WORK_MS)
    }
    void tick()
    return () => {
      gone = true
      window.clearTimeout(timer)
    }
  }, [host, askingId, bot.host])
  const ask = async (q: string, taken = () => setStartText("")) => {
    if (!host) return
    if (!has(F.ask)) return tell(`${bot.name}’s host can’t answer from the shelf yet.`, "warning")
    taken()
    try {
      const next = await askShelf(host, q)
      setAsking(next)
      const now = startPage.current
      if (now.starting && now.onAnswerMade) now.onAnswerMade(next.id)
      else onAnswer(next.id)
    } catch (error) {
      tell.error(said(error, `Couldn’t reach ${bot.host}`))
    }
  }
  const answer: ShelfAnswer | undefined = asking?.id === answerId && asking ? {
    question: asking.question,
    text:
      asking.state === "failed"
        ? `Couldn’t answer: ${asking.error ?? "something went wrong"}`
        : (asking.answer?.text ?? ""),
    used: asking.answer?.used ?? [],
    searched: asking.answer?.searched ?? 0,
  } : undefined

  // --- changes --------------------------------------------------------------------------------
  const write = async (job: () => Promise<HostShelfItem | void>, done?: string) => {
    if (!host || busy) return false
    setBusy(true)
    // The host answers with the item as it now is; only without one is the shelf read again.
    let fresh = false
    try {
      const item = await job()
      if (item) {
        read.put(item)
        fresh = true
      }
      if (done) tell(done, "success")
      return true
    } catch (error) {
      tell.error(said(error, `Couldn’t reach ${bot.host}`))
      return false
    } finally {
      setBusy(false)
      if (!fresh) read.reread()
    }
  }
  const sessionOf = (id: string) => raw.find((r) => r.id === id)?.session_id ?? undefined
  /** Whether there's a page, a file or a chat to open: saved words alone have none. */
  const opens = (x: ShelfItem) => Boolean(x.url || x.file || sessionOf(x.id))
  const openOriginal = async (x: ShelfItem) => {
    if (x.url) return openLink(x.url)
    if (x.file && host) {
      try {
        const blob = await readShelfFile(host, x.id)
        const view = previewView(blob.type || undefined, x.file)
        if (view === "file") {
          const safe = safeInlineBlobType(blob.type)
          if (safe) {
            const safeBlob = new Blob([blob], { type: safe })
            window.open(URL.createObjectURL(safeBlob), "_blank", "noopener,noreferrer")
          } else {
            await saveToDevice(new Blob([blob], { type: "application/octet-stream" }), x.file)
          }
          return
        }
        const text = readsText(view) ? await blob.text() : undefined
        setFile({
          key: x.id,
          name: x.file,
          ...(blob.type ? { type: blob.type } : {}),
          size: blob.size,
          from: nameOf(x),
          src: URL.createObjectURL(blob),
          ...(text !== undefined ? { text } : {}),
        })
      } catch (error) {
        tell.error(said(error, "Couldn’t open the file"))
      }
      return
    }
    const session = sessionOf(x.id)
    if (session) openChat(session, x.bot)
  }

  // --- the home -------------------------------------------------------------------------------
  const { ready, unread } = shelfCounts(items)
  const fit = time === null ? [] : fits(items, time, later)
  const picked = fit.length ? fit[turn % fit.length] : undefined
  // Still reading, couldn't be read, or saved in the last day: the newest three.
  const just = items
    .filter(
      (x, i) => x.state === "reading" || x.state === "failed" || now - raw[i].created_at < DAY_MS,
    )
    .slice(0, 3)
  const savers = saversOf(items)
  const faces = savers.length > 1
  const coinOf = (x: ShelfItem) =>
    faces ? (BOTS.find((b) => b.name === nameOf(x)) ?? bot) : undefined

  const missing =
    info === null ? (
      <p className="text-[15px] text-muted-foreground">Couldn’t reach {bot.host}</p>
    ) : info && !offered ? (
      <EmptyState icon={<LibraryBigIcon aria-hidden className="size-8" />}>
        {bot.name}’s host doesn’t have Shelf yet. Update its Gots plugin to save things for later
        and ask about them.
      </EmptyState>
    ) : !read.items && read.failed ? (
      <p className="text-[15px] text-muted-foreground">Couldn’t reach {bot.host}</p>
    ) : undefined
  const loading = missing === undefined && !read.items

  const startChoices = [
    ...(has(F.ask)
      ? [{ id: "ask" as const, label: "Ask", icon: MessageCircleIcon }]
      : []),
    { id: "save" as const, label: "Save", icon: BookmarkIcon },
    { id: "upload" as const, label: "Upload", icon: UploadIcon },
  ]
  const [choice, setChoice] = useStartChoice(bot.id, "shelf", startChoices)
  /** Saved from the start page: the item opens, the coin flying into its header. */
  const madeHere = (made: HostShelfItem | undefined) => {
    const now = startPage.current
    if (!now.starting) return
    if (made && now.onMade) now.onMade(made.id)
    else now.onStarted?.()
  }
  const saveText = (typed: string, taken: () => void) => {
    const words = typed.trim()
    if (!host || !words || busy) return
    let made: HostShelfItem | undefined
    void write(
      async () =>
        (made = await saveToShelf(
          host,
          /^https?:\/\/\S+$/i.test(words)
            ? { url: words, why: "", how: "app" }
            : { text: words, why: "", how: "app" },
        )),
      `Saved. ${bot.name} is reading it.`,
    ).then((ok) => {
      if (ok) taken()
      if (ok) madeHere(made)
    })
  }
  const uploadFile = (picked: File | undefined, taken = () => {}) => {
    if (!picked || !host) return
    if (picked.size > FILE_MOST) return tell.error("Files up to 10 MB", "warning")
    let made: HostShelfItem | undefined
    void write(
      async () => (made = await uploadToShelf(host, picked, picked.name)),
      `Saved. ${bot.name} is reading it.`,
    ).then((ok) => {
      if (!ok) return
      taken()
      madeHere(made)
    })
  }
  const startPlaceholder =
    choice === "ask"
      ? "Ask what you saved…"
      : choice === "upload"
        ? "A file, up to 10 MB"
        : "Paste a link or some words"
  const startLabel =
    choice === "ask" ? "Ask your shelf" : choice === "upload" ? "Upload to Shelf" : "Save to Shelf"

  const homeTitle = <PageTitle title="Shelf" />
  const heading =
    phone && !homeRow ? (
      <PageTopBar onBack={onBack} backTo={backTo} onSearch={onSearch}>
        {homeTitle}
      </PageTopBar>
    ) : (
      homeTitle
    )
  const home = missing ? (
    <div
      className={cn(
        "flex flex-col gap-6",
        phone ? "pb-6" : "mx-auto w-full max-w-[1120px] px-7 pt-7 pb-8",
      )}
    >
      {heading}
      {missing}
    </div>
  ) : (
    <ShelfHome
      inHub
      homeRow={homeRow}
      onBack={onBack}
      backTo={backTo}
      onSearch={onSearch}
      title="Shelf"
      loading={loading}
      botName={bot.name}
      empty={!items.length}
      note={read.unavailable || undefined}
      lead={[
        { t: `${ready.length} saved · ` },
        { t: `${unread} unread`, tone: unread ? "info" : undefined },
      ]}
      pick={
        <PickCard
          time={time}
          onTime={(t) => {
            setTime(t)
            setTurn(0)
          }}
          item={picked}
          onStart={() => {
            if (!picked) return
            onOpen(picked.id)
          }}
          onAnother={fit.length > 1 ? () => setTurn((n) => n + 1) : undefined}
          onNotNow={() => {
            if (!picked || !host) return
            void write(() =>
              changeShelfItem(host, picked.id, { later_until: Date.now() + WEEK_MS }),
            )
          }}
        />
      }
      just={<JustSaved items={just} onOpen={(id) => onOpen(id)} />}
      filters={
        <ShelfFilters
          items={items}
          phone={phone}
          filter={filter}
          onFilter={setFilter}
          who={who}
          onWho={setWho}
          nameOf={(id) => nameOf({ bot: id })}
        />
      }
      cards={filtered(items, filter, who).map((x) => (
        <ShelfCard
          key={x.id}
          item={x}
          saver={nameOf(x)}
          coin={coinOf(x)}
          onOpen={() => onOpen(x.id)}
        />
      ))}
    />
  )

  const itemPage = current && host && (
    <>
      <ShelfPageHead onBack={() => onOpen(undefined)} backTo={backTo} coin={bot} onProfile={onProfile}>
        <HeadAction icon={Trash2Icon} danger onClick={() => setSheet("remove")}>
          Remove
        </HeadAction>
      </ShelfPageHead>
      <ItemPage
        item={current}
        saver={nameOf(current)}
        coin={coinOf(current)}
        why={why}
        onWhy={(v, save) => {
          if (!save) return setWhy(v)
          setWhy(null)
          void write(() => changeShelfItem(host, current.id, { why: (v ?? "").trim() }))
        }}
        onUse={(i) => {
          const use = current.used[i]
          if (use?.session) openChat(use.session, use.bot)
        }}
        onEditSummary={() => {
          setDraft(current.summary)
          setSheet("summary")
        }}
        onPaste={() => {
          setDraft("")
          setSheet("paste")
        }}
        onChrome={() =>
          onChat(
            `Open ${current.url ?? current.title} in my Chrome, read it, and save the text to my shelf as “${current.title}”.`,
          )
        }
        onKeepLink={() => void write(() => keepShelfLink(host, current.id))}
        onRetry={() =>
          void write(() => retryShelfItem(host, current.id))
        }
      />
    </>
  )

  const answerPage = answer && (
    <>
      <ShelfPageHead onBack={() => onOpen(undefined)} backTo={backTo} coin={bot} onProfile={onProfile} />
      <AnswerPage
        answer={answer}
        waiting={asking?.state === "asking"}
        onSource={(id) => {
          onOpen(id)
        }}
      />
    </>
  )

  const loadingShelf = info !== null && offered && !read.items && !read.failed
  const body =
    itemPage ||
    answerPage ||
    (answerId ? <ShelfPageHead onBack={() => onOpen(undefined)} backTo={backTo} coin={bot} onProfile={onProfile} /> : home)

  const writer = usePlaceWriter({ enabled: Boolean(onScreen && body === home && host && offered && !missing && !loadingShelf && !lineup), scope: bot.id, title: "Shelf", bot, focus: choice !== "upload", route: placeRoute(options) })
  const startBox =
    host && offered && (!missing || loadingShelf) ? (
      <div
        aria-disabled={loadingShelf || undefined}
        className={loadingShelf ? "pointer-events-none opacity-55" : undefined}
      >
        <StartBox
          launcher={writer.launcher}
          choices={startChoices}
          value={choice}
          onChoice={setChoice}
          text={startText}
          onText={setStartText}
          onSend={
            choice === "ask"
              ? () => void ask(startText.trim())
              : choice === "save"
                ? () => saveText(startText, () => setStartText(""))
                : undefined
          }
          placeholder={startPlaceholder}
          label={startLabel}
          after={(typed) => {
            if (choice === "upload")
              return (
                <StartButton tone="foreground" now onClick={() => pickFile(uploadFile)}>
                  Choose
                </StartButton>
              )
            if (choice === "ask")
              return typed && has(F.ask) ? (
                <StartButton type="submit">Ask</StartButton>
              ) : null
            return typed ? (
              <StartButton type="submit" disabled={busy}>
                {busy ? "Saving" : "Save"}
              </StartButton>
            ) : null
          }}
        />
      </div>
    ) : undefined

  const acts =
    current && host ? (
      <ItemActs
        item={current}
        onOpen={opens(current) ? () => void openOriginal(current) : undefined}
        onAsk={() => void ask(`What does “${current.title}” say?`)}
        onDone={() => void write(() => changeShelfItem(host, current.id, { done: !current.done }))}
      />
    ) : answer && asking?.state !== "asking" ? (
      <AnswerActs
        onChat={() =>
          onChat(
            [
              answer.question,
              answer.text,
              answer.used.length
                ? `From my shelf: ${answer.used.map((u) => u.title).join("; ")}`
                : "",
            ]
              .filter(Boolean)
              .join("\n\n"),
          )
        }
        onResearch={() => onResearch(answer.question)}
      />
    ) : undefined

  const dock =
    body === home && startBox ? (
      startBox
    ) : acts ? (
      <div className={phone ? "px-4" : "mx-auto w-full max-w-[720px]"}>{acts}</div>
    ) : undefined

  const over = (
    <>
      {(sheet === "paste" || sheet === "summary") && current && host && (
        <PageSheet
          title={sheet === "paste" ? "Paste the text" : "Edit the summary"}
          sub={sheet === "paste" ? `${nameOf(current)} reads what you paste` : current.title}
          onClose={() => setSheet("")}
        >
          <textarea
            aria-label={sheet === "paste" ? "The text" : "Summary"}
            className={`${INPUT} h-48 resize-none py-3`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <PillButton
            wide
            dark
            disabled={!draft.trim() || busy}
            onClick={() => {
              const text = draft.trim()
              void write(
                () =>
                  sheet === "paste"
                    ? pasteShelfText(host, current.id, text)
                    : changeShelfItem(host, current.id, { summary: text }),
                sheet === "paste" ? `${nameOf(current)} is reading the text` : undefined,
              ).then((ok) => ok && setSheet(""))
            }}
          >
            {sheet === "paste" ? "Read it" : "Save"}
          </PillButton>
        </PageSheet>
      )}
      {sheet === "remove" && current && host && (
        <PageSheet
          title={`Remove “${current.title}”?`}
          sub="It leaves the shelf, and your bots can’t answer from it."
          onClose={() => setSheet("")}
        >
          <PillButton
            wide
            danger
            disabled={busy}
            onClick={() =>
              void write(() => removeShelfItem(host, current.id)).then((ok) => {
                if (!ok) return
                setSheet("")
                read.drop(current.id)
                onOpen(undefined)
              })
            }
          >
            Remove
          </PillButton>
        </PageSheet>
      )}
      <Presence>
        {file && (
          <Previewer
            key={file.key}
            files={[file]}
            index={0}
            onIndex={() => undefined}
            onClose={() => setFile(undefined)}
          />
        )}
      </Presence>
    </>
  )

  const board = (): ShelfBoard => ({
    able: Boolean(host) && (offered || info === null),
    asks: has(F.ask),
    settled: lineup?.reads === false || Boolean(read.items) || missing !== undefined,
    note: read.unavailable || undefined,
    // A bot that visited its shelf before has a copy in memory; the bot that reads it lists it.
    items: (lineup?.reads === false ? [] : items).map((item, i) => ({
      item,
      at: raw[i].created_at,
      saver: nameOf(item),
      later: later.includes(item.id),
      notNow: () =>
        host &&
        void write(() => changeShelfItem(host, item.id, { later_until: Date.now() + WEEK_MS })),
    })),
    ask: (words, taken) => void ask(words, taken),
    save: saveText,
    upload: uploadFile,
    reread: read.reread,
  })

  const presented = writer.present(dock, over, body)
  return {
    board,
    ...presented,
    wide: "scroll" as const,
    /** What hasn't been read, for the sidebar's line. */
    unread,
  }
}

// --- reading the host -----------------------------------------------------------------------------

/** What the last two hosts said, so coming back to Shelf draws at once. */
const heldByHost: ListCache<HostShelfItem, HostShelfItem> = new Map()

/**
 * The host's shelf, read while Shelf shows: once a minute, and every few seconds while something is
 * being read. The open item is read on its own for its outline and where it was used.
 */
function useShelf(host: HostConnection | undefined, onScreen: boolean, open: string | undefined) {
  const {
    held: mine,
    set: setHeld,
    reread,
  } = useHostList(host, heldByHost, {
    onScreen,
    open,
    readOne: readShelfItem,
    busy: (held) => (held?.items ?? []).some((x) => x.state === "reading"),
    step: async (host, _held, stop) => {
      const signal = () => AbortSignal.any([stop, AbortSignal.timeout(READ_TIMEOUT_MS)])
      const { items, unavailable } = await listShelf(host, signal())
      // The open item is read every round: where it was used, and a bot's edits, don't move it in
      // the list.
      const listed = open ? items.find((x) => x.id === open) : undefined
      const detail = listed
        ? await readShelfItem(host, listed.id, signal()).catch(() => undefined)
        : undefined
      return (was) => ({
        ...was,
        items,
        unavailable: unavailable ?? "",
        details: detail ? { ...was.details, [detail.id]: detail } : was.details,
        failed: false,
      })
    },
  })
  return {
    items: mine?.items,
    details: mine?.details ?? {},
    unavailable: mine?.unavailable ?? "",
    failed: Boolean(mine?.failed),
    reread,
    /** An item as the host just answered with it. */
    put: (x: HostShelfItem) =>
      setHeld((was) => ({
        ...was,
        items: was.items?.some((z) => z.id === x.id)
          ? was.items.map((z) => (z.id === x.id ? { ...z, ...x, parts: z.parts } : z))
          : [x, ...(was.items ?? [])],
        details: Array.isArray(x.parts)
          ? { ...was.details, [x.id]: x }
          : was.details[x.id]
            ? {
                ...was.details,
                [x.id]: { ...was.details[x.id], ...x, parts: was.details[x.id].parts },
              }
            : was.details,
      })),
    drop: (id: string) =>
      setHeld((was) => {
        const { [id]: _gone, ...details } = was.details
        return { ...was, items: was.items?.filter((x) => x.id !== id), details }
      }),
  }
}
