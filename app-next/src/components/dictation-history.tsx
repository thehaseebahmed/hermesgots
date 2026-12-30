/**
 * Settings › Dictation's History section: every bot's dictations on the one page, under the day
 * they were said on (Today, Yesterday, then Dec 15), 25 at a time as the reader scrolls to the
 * bottom. A row opens its sheet — the words heard, the words tidied, Copy and Delete. The app has
 * no mirror of the log yet, so the section reads each enabled bot's host with the host's cursor.
 */
import { CheckIcon, CopyIcon, Trash2Icon } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"

import { Presence } from "@/components/presence"
import { AskOnce, BottomSheet } from "@/components/sheets"
import { Button } from "@/components/ui/button"
import { hasBubbleHost } from "@/lib/bubble-config"
import type { Profile } from "@/lib/db"
import {
  byDay,
  clockOf,
  HISTORY_PAGE,
  orderOf,
  spokenLabel,
  textsOf,
  tidiedLine,
  transcriberOf,
  wordsLabel,
} from "@/lib/dictation-history"
import type { HostDictation } from "@/lib/dictation-take"
import { deleteDictation, listDictations } from "@/lib/dictations-host"
import { tell } from "@/lib/tell"
import { useMinute } from "@/lib/use-minute"
import { useAllProfiles } from "@/lib/shared-records"
import { play } from "@/lib/sounds"

interface HistoryItem {
  bot: Profile
  row: HostDictation
  key: string
}

interface Cursor {
  before: number
  beforeId: string
}

interface LoadedState {
  rows: HistoryItem[]
  cursors: Record<string, Cursor | undefined>
  done: Record<string, boolean>
}

function newerFirst(a: HostDictation, b: HostDictation) {
  const difference = orderOf(b) - orderOf(a)
  if (difference !== 0) return difference
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0
}

/** Whether a host's cursor is at or past the cutoff: no unseen row below it can enter the page. */
function cursorNotNewer(cursor: Cursor, row: HostDictation) {
  const seen = orderOf(row)
  return cursor.before < seen || (cursor.before === seen && cursor.beforeId <= row.id)
}

/** What a row's sheet draws: the bot it belongs to and the row itself. */
export interface DictationSheetItem {
  bot: { name: string }
  row: HostDictation
}

export function DictationHistory() {
  const now = useMinute()
  const profiles = useAllProfiles()
  const bots = (profiles ?? []).filter((bot) => !bot.disabled && hasBubbleHost(bot))
  const botsRef = useRef(bots)
  const key = bots.map((bot) => `${bot.id}\n${bot.baseUrl}\n${bot.apiKey}`).join("\u0000")
  const [stateKey, setStateKey] = useState(key)
  const [rows, setRows] = useState<HistoryItem[]>([])
  const [fold, setFold] = useState<Record<string, boolean>>({})
  const [loaded, setLoaded] = useState(false)
  const [shown, setShown] = useState(HISTORY_PAGE)
  const shownRef = useRef(shown)
  const [open, setOpen] = useState<HistoryItem | null>(null)
  const gen = useRef(0)
  const stateRef = useRef<LoadedState>({ rows: [], cursors: {}, done: {} })
  const busy = useRef(false)
  const queued = useRef(0)
  const lastKey = useRef<string | null>(null)
  const sentinel = useRef<HTMLDivElement>(null)

  if (stateKey !== key) {
    setStateKey(key)
    setRows([])
    setFold({})
    setLoaded(false)
    setOpen(null)
    setShown(HISTORY_PAGE)
  }

  useEffect(() => {
    botsRef.current = bots
  })
  useEffect(() => {
    shownRef.current = shown
  }, [shown])

  /**
   * Loads until the first `need` rows are settled across every host: enough rows are held, and each
   * host that has more has been read down to a cursor no newer than the row at that position. One
   * page of 25 per host per round; a host that refuses is skipped rather than failing the rest.
   */
  const pull = useCallback(async function run(need: number): Promise<void> {
    if (busy.current) {
      queued.current = Math.max(queued.current, need)
      return
    }
    const token = gen.current
    busy.current = true
    try {
      let list = stateRef.current.rows
      const cursors = { ...stateRef.current.cursors }
      const done = { ...stateRef.current.done }
      for (;;) {
        if (token !== gen.current) return
        const sorted = [...list].sort((a, b) => newerFirst(a.row, b.row))
        const cutoff = sorted[need - 1]?.row
        const openBots = botsRef.current.filter((bot) => !done[bot.id])
        const covered =
          sorted.length >= need &&
          openBots.every((bot) => {
            const cursor = cursors[bot.id]
            return Boolean(cursor && cutoff && cursorNotNewer(cursor, cutoff))
          })
        if (!openBots.length || covered) {
          stateRef.current = { rows: sorted, cursors, done }
          setRows(sorted)
          setFold(done)
          setLoaded(true)
          break
        }
        const answers = await Promise.all(
          openBots.map(async (bot) => {
            const cursor = cursors[bot.id]
            try {
              const page = await listDictations(
                { baseUrl: bot.baseUrl, apiKey: bot.apiKey },
                {
                  limit: HISTORY_PAGE,
                  before: cursor?.before,
                  beforeId: cursor?.beforeId,
                },
              )
              return { bot, page }
            } catch {
              return { bot, page: null }
            }
          }),
        )
        if (token !== gen.current) return
        let added = false
        for (const { bot, page } of answers) {
          if (page === null) {
            done[bot.id] = true
            continue
          }
          if (page.length < HISTORY_PAGE) done[bot.id] = true
          if (!page.length) continue
          const known = new Set(list.map((item) => item.key))
          for (const row of page) {
            const itemKey = `${bot.id}:${row.id}`
            if (known.has(itemKey)) continue
            known.add(itemKey)
            list = [...list, { bot, row, key: itemKey }]
            added = true
          }
          const last = page[page.length - 1]
          cursors[bot.id] = { before: orderOf(last), beforeId: last.id }
        }
        if (!added) {
          const settled = [...list].sort((a, b) => newerFirst(a.row, b.row))
          stateRef.current = { rows: settled, cursors, done }
          setRows(settled)
          setFold({ ...done })
          setLoaded(true)
          break
        }
      }
    } finally {
      busy.current = false
      const queuedNeed = queued.current
      queued.current = 0
      if (queuedNeed) void run(Math.max(queuedNeed, shownRef.current))
    }
  }, [])

  useEffect(() => {
    if (lastKey.current !== key) {
      lastKey.current = key
      gen.current++
      stateRef.current = { rows: [], cursors: {}, done: {} }
    }
    void Promise.resolve().then(() => pull(shown))
  }, [key, shown, pull])

  const allDone = bots.length > 0 && bots.every((bot) => fold[bot.id])
  const more = loaded && (rows.length > shown || (rows.length >= shown && !allDone))

  useEffect(() => {
    const node = sentinel.current
    if (!node || !more || typeof IntersectionObserver === "undefined") return
    const watcher = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting))
          setShown((current) => current + HISTORY_PAGE)
      },
      { rootMargin: "200px" },
    )
    watcher.observe(node)
    return () => watcher.disconnect()
  }, [more, rows.length])

  const remove = async (item: HistoryItem) => {
    await deleteDictation({ baseUrl: item.bot.baseUrl, apiKey: item.bot.apiKey }, item.row.id)
    const next = stateRef.current.rows.filter((one) => one.key !== item.key)
    stateRef.current = { ...stateRef.current, rows: next }
    setRows(next)
    setOpen(null)
  }

  if (profiles === undefined || !loaded) return null
  const page = rows.slice(0, shown)
  const groups = byDay(
    page.map((item) => ({ item, at: item.row.at, seenAt: item.row.seenAt })),
    now,
  )
  return (
    <div className="flex flex-col gap-5" data-dictation-history>
      {groups.length ? (
        groups.map((group) => (
          <section key={group.key} className="flex flex-col gap-1.5">
            <h3 className="px-5 text-[13px] font-semibold text-muted-foreground">{group.label}</h3>
            <div className="flex flex-col divide-y divide-border overflow-hidden rounded-[20px] bg-card ring-1 ring-border">
              {group.rows.map(({ item }) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setOpen(item)}
                  data-dictation={item.row.id}
                  className="flex min-h-[60px] flex-col items-start gap-1 bg-transparent px-4 py-3 text-left hover:bg-accent"
                >
                  <span className="line-clamp-2 text-base">{item.row.text}</span>
                  <span className="text-[13px] text-muted-foreground">
                    {[item.bot.name, wordsLabel(item.row.words)].filter(Boolean).join(" · ")}
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))
      ) : (
        <p className="px-5 py-6 text-sm text-muted-foreground">No dictations yet.</p>
      )}
      {more && <div ref={sentinel} aria-hidden className="h-px" />}
      <Presence>
        {open && (
          <DictationEntrySheet
            item={open}
            onClose={() => setOpen(null)}
            onDelete={() => remove(open)}
          />
        )}
      </Presence>
    </div>
  )
}

/**
 * One dictation, whole: **Transcribed** with the bot, word count, spoken length and transcriber
 * (host or Local and its model) as its subtext over the words as heard, **Cleaned up** with the
 * level and provider/model as its subtext over the words that landed when they differ — or, where a
 * cleanup ran and left the words as they were heard, that line saying there was nothing to change —
 * then Copy and Delete. Delete asks first because it goes from the host too.
 */
export function DictationEntrySheet({
  item,
  onClose,
  onDelete,
}: {
  item: DictationSheetItem
  onClose: () => void
  onDelete: () => Promise<void>
}) {
  const { heard, tidied, unchanged } = textsOf(item.row)
  const cleanup = tidiedLine(item.row)
  const meta = [
    item.bot.name,
    wordsLabel(item.row.words),
    spokenLabel(item.row.ms),
    transcriberOf(item.row),
  ]
    .filter(Boolean)
    .join(" · ")
  const time = clockOf(item.row.at)
  const [copied, setCopied] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  const copy = () => {
    void navigator.clipboard
      .writeText(item.row.text)
      .then(() => {
        play("copy")
        setCopied(true)
      })
      .catch(() => tell.error("Couldn’t copy."))
  }

  const remove = async () => {
    if (busy) return
    setBusy(true)
    try {
      await onDelete()
      setConfirming(false)
    } catch {
      tell.error("Couldn’t delete that dictation.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <BottomSheet label={time} onClose={onClose}>
        <p className="px-1 text-lg font-semibold">{time}</p>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-1 pb-1">
          {(heard || tidied) && (
            <>
              <div className="flex flex-col gap-0.5">
                <p className="text-[15px] font-semibold" data-dictation-title>
                  Transcribed
                </p>
                <p className="text-[13px] text-muted-foreground" data-dictation-meta>
                  {meta}
                </p>
              </div>
              <p className="text-base whitespace-pre-wrap" data-dictation-heard>
                {heard ?? tidied}
              </p>
            </>
          )}
          {unchanged && (
            <div className="flex flex-col gap-0.5">
              <p className="text-[15px] font-semibold" data-dictation-title>
                Cleaned up
              </p>
              <p className="text-[13px] text-muted-foreground" data-dictation-tidied>
                {[cleanup, "nothing to change"].filter(Boolean).join(" · ")}
              </p>
            </div>
          )}
          {heard && tidied && (
            <>
              <div className="flex flex-col gap-0.5">
                <p className="text-[15px] font-semibold" data-dictation-title>
                  Cleaned up
                </p>
                {cleanup && (
                  <p className="text-[13px] text-muted-foreground" data-dictation-tidied>
                    {cleanup}
                  </p>
                )}
              </div>
              <p className="text-base whitespace-pre-wrap" data-dictation-text>
                {tidied}
              </p>
            </>
          )}
          <div className="flex gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              className="h-11 flex-1 text-destructive-ink hover:text-destructive-ink"
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              <Trash2Icon className="size-4" aria-hidden />
              Delete
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 flex-1"
              data-sound="none"
              onClick={copy}
            >
              {copied ? (
                <CheckIcon className="size-4" aria-hidden />
              ) : (
                <CopyIcon className="size-4" aria-hidden />
              )}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
      </BottomSheet>
      <Presence>
        {confirming && (
          <AskOnce
            title="Delete this dictation?"
            body="It goes from this device and from its bot's host."
            yes="Delete"
            no="Keep it"
            onYes={() => void remove()}
            onNo={() => setConfirming(false)}
          />
        )}
      </Presence>
    </>
  )
}
