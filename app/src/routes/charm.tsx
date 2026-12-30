/**
 * `/charm`: the Charm — one day of takes as a timeline, the clock each was spoken at, the gist the bot
 * made of it, the acts it took, and the one it is waiting for the reader to start. A stepper walks a
 * day at a time and stops at today, with Today one press back; a day with nothing says so in one
 * sentence.
 *
 * The day's header is asked for and never drawn unasked: one quiet line above the timeline presses
 * for two sentences the bot wrote over that day's entries, and they are drawn where they land. The
 * host holds them until an entry on the day changes, so the ask costs a call once and not again.
 *
 * Two rules are this screen's and not the host's (`takes.ts`): which day an entry belongs to, and
 * what its clock reads. Both come from the entry's own instant and its own offset, so the timeline
 * cannot draw an entry on a day the entry's own clock would not put it on — the host filters a day
 * too, and this filter is what keeps a stale answer from moving one.
 *
 * The host is read through the one bot Settings → Charm names (`takes-bot.ts`), and the whole page
 * is gated on that host advertising `takes`: a host that cannot take a take draws one refusal rather
 * than an empty Charm (`plugin/takes.py`'s own gate). The reader's word is Charm for the screen and
 * a take for what it holds; the wire, the routes, the tables and `takes.ts` say takes.
 */
import { useEffect, useState } from "react"
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, SparklesIcon, XIcon } from "lucide-react"
import { Link, useSearchParams } from "react-router"

import { Banner } from "@/components/banner"
import { ChatHeader } from "@/components/chat/chat-header"
import { Gated } from "@/components/gated"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { usePluginFeature } from "@/lib/features"
import { MONTHS } from "@/lib/format"
import {
  readTakeDay,
  readTakeHeader,
  tapTakeAct,
  type HermesConfig,
  type TakeTap,
} from "@/lib/hermes"
import { PAGE_BODY } from "@/lib/layout"
import { sessionPath } from "@/lib/session-path"
import {
  clockOf,
  dayOf,
  isDayKey,
  shiftDay,
  todayKey,
  type TakeAct,
  type TakeEntry,
  type TakeReading,
} from "@/lib/takes"
import { useTakeBot } from "@/lib/takes-bot"
import { useCharmEnabled } from "@/lib/charm"
import { failed } from "@/lib/refusal"
import { cn } from "@/lib/utils"

type DayState =
  { kind: "reading" } | { kind: "read"; entries: TakeEntry[] } | { kind: "failed"; said: string }

const NO_FEATURE = "This bot's Gots plugin can't take takes yet."
const NO_BOT = "Link a bot to read your takes."

/** What a host call that failed says: its own sentence where it sent one, the app's line where it didn't. */
function failureWords(error: unknown, alone: string): string {
  // `failed` keeps one sentence and never neither, so the two words are the whole answer: there is
  // no third fallback to write, and none to reach.
  const failure = failed(error, alone)
  return "said" in failure ? failure.said : failure.alone
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

/** The day's own words, from its key alone: Today, Yesterday, else the weekday, and its date. */
function dayWords(key: string, today: string) {
  const moment = new Date(`${key}T00:00:00Z`)
  const date = `${moment.getUTCDate()} ${MONTHS[moment.getUTCMonth()]}`
  if (key === today) return `Today, ${date}`
  if (key === shiftDay(today, -1)) return `Yesterday, ${date}`
  return `${WEEKDAYS[moment.getUTCDay()]}, ${date}`
}

/**
 * `/charm` behind Developer Settings' Charm switch: the Charm is that charm's own timeline, so with
 * the switch off its address is the home screen, as `/canvas` is with its lab switch off. Nothing is
 * drawn until the settings have been read, since a redirect on that first frame would bounce the
 * visit that had just arrived.
 */
export function CharmRoute() {
  return (
    <Gated open={useCharmEnabled()} to="/">
      <CharmPage />
    </Gated>
  )
}

export function CharmPage() {
  const reader = useTakeBot()
  // No store answer yet is a wait; an answer with no bot in it is a device to link one on.
  const bot = reader === undefined ? undefined : (reader.bot ?? null)
  const feature = usePluginFeature(bot, "takes")
  const [params, setParams] = useSearchParams()
  // Today is the phone's own, by the note's own rule: a day turns over at midnight. A day the
  // address names past today is no day the note may open.
  const today = todayKey()
  const asked = params.get("day")
  const day = isDayKey(asked) && asked <= today ? asked : today
  const [revision, setRevision] = useState(0)
  // The day's header is the page's rather than the timeline's: a tap on a card re-reads the day, and
  // the sentences the reader asked for must not go with the timeline that re-mounts around them.
  const [header, setHeader] = useState<HeaderState | null>(null)
  // The day an answer belongs to, so a step never draws the last day's rows under the new date: a
  // state whose day is not the one on screen is the wait for that day's answer.
  const [answer, setAnswer] = useState<{ day: string } & DayState>({ day: "", kind: "reading" })
  const state: DayState = answer.day === day ? answer : { kind: "reading" }
  const ask = () => {
    setAnswer({ day: "", kind: "reading" })
    setRevision((count) => count + 1)
  }

  // The bot's id and its host are what a day is read from. The store hands back a fresh object on
  // every query, so a read keyed on the object itself would re-read the day on any profile or
  // settings write.
  const botId = bot?.id
  const botUrl = bot?.baseUrl

  useEffect(() => {
    if (!bot || feature !== "yes") return
    let live = true
    readTakeDay(bot, day)
      .then((entries) => {
        // The host answered a day; this screen keeps only the entries whose own clock and offset
        // put them on it, so a stored key that disagrees with an entry never draws it elsewhere.
        if (live)
          setAnswer({
            day,
            kind: "read",
            entries: entries.filter((one) => dayOf(one) === day),
          })
      })
      .catch((error) => {
        if (!live) return
        setAnswer({
          day,
          kind: "failed",
          said: failureWords(error, "The day couldn't be read. Try again."),
        })
      })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the bot's id and host name it; its object is new every query
  }, [botId, botUrl, feature, day, revision])

  /** One step of the stepper: a date earlier, or the one after it, never past today. */
  const step = (days: number) => {
    const next = new URLSearchParams(params)
    next.set("day", shiftDay(day, days))
    setParams(next, { replace: true })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <ChatHeader
        pinned
        heading
        title="Charm"
        below={
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-lg"
              className="size-11 shrink-0 rounded-full text-muted-foreground"
              aria-label="Previous day"
              onClick={() => step(-1)}
            >
              <ChevronLeftIcon />
            </Button>
            <span className="flex min-w-0 flex-1 flex-col items-center">
              <span className="truncate text-sm font-medium">{dayWords(day, today)}</span>
            </span>
            {day !== today && (
              <Button
                variant="ghost"
                className="h-11 shrink-0 rounded-full px-3 text-muted-foreground"
                onClick={() => setParams(new URLSearchParams(), { replace: true })}
              >
                Today
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-lg"
              className="size-11 shrink-0 rounded-full text-muted-foreground"
              aria-label="Next day"
              disabled={day >= today}
              onClick={() => step(1)}
            >
              <ChevronRightIcon />
            </Button>
          </div>
        }
      />

      <div
        className={cn(
          PAGE_BODY,
          "flex flex-col gap-4 pt-2 pb-[max(2rem,env(safe-area-inset-bottom))]",
        )}
      >
        <DayBody
          bot={bot}
          feature={feature}
          day={day}
          state={state}
          header={header}
          onHeader={setHeader}
          onRefresh={ask}
        />
      </div>
    </div>
  )
}

/** The Charm under the bar: what the bot is, what the day holds, and the one way to ask again. */
function DayBody({
  bot,
  feature,
  day,
  state,
  header,
  onHeader,
  onRefresh,
}: {
  /** The bot Settings named, `null` for a device with none, and `undefined` before the store reads. */
  bot: HermesConfig | null | undefined
  feature: "unknown" | "yes" | "no"
  day: string
  state: DayState
  /** The header the reader asked for, and the one write the ask makes to it. */
  header: HeaderState | null
  onHeader: (state: HeaderState) => void
  /** Reads the day again: what a failed read and a tap that spent a proposal both ask for. */
  onRefresh: () => void
}) {
  // The store has not answered yet, or the host has not: the bar stands, and the day keeps its
  // shape as the wait rather than saying there is no bot or no day.
  if (bot === undefined || (bot !== null && feature === "unknown")) return <Reading />
  if (bot === null) return <Banner>{NO_BOT}</Banner>
  if (feature === "no") return <Banner>{NO_FEATURE}</Banner>
  if (state.kind === "failed")
    return (
      <div className="flex flex-col items-start gap-3">
        <Banner tone="error">{state.said}</Banner>
        <Button variant="outline" className="h-11 rounded-full" onClick={onRefresh}>
          Try again
        </Button>
      </div>
    )
  if (state.kind === "reading") return <Reading />
  if (state.entries.length === 0)
    return <EmptyDay day={day} host={bot} header={header} onHeader={onHeader} />
  return (
    <DayTimeline
      day={day}
      host={bot}
      entries={state.entries}
      header={header}
      onHeader={onHeader}
      onRefresh={onRefresh}
    />
  )
}

const NO_HEADER = "The bot couldn't write a header for this day."

/**
 * What the note is doing with the day's header: asking for it, holding the sentences it answered, or
 * saying the ask came to nothing. Keyed by the day it was asked of, so a step never draws one day's
 * sentences over another's timeline.
 */
type HeaderState =
  | { day: string; kind: "asking" }
  | { day: string; kind: "held"; said: string }
  | { day: string; kind: "failed"; said: string }

/**
 * A day that has something on it: the header the reader may ask for, above the timeline it heads.
 *
 * The header is never drawn unasked — it is the bot's writing of a whole day, so it costs a call the
 * first time — and the ask is one quiet line rather than a banner, since the day itself is what the
 * screen is for. Once the sentences are on screen the ask is spent: the host writes them again only
 * when an entry on that day has changed since.
 */
function DayTimeline({
  day,
  host,
  entries,
  header,
  onHeader,
  onRefresh,
}: {
  day: string
  host: HermesConfig
  entries: TakeEntry[]
  header: HeaderState | null
  onHeader: (state: HeaderState) => void
  onRefresh: () => void
}) {
  return (
    <>
      <DayHeader day={day} host={host} header={header} onHeader={onHeader} />
      <ul
        data-day-timeline
        aria-label={`Takes on ${day}`}
        className="flex flex-col divide-y divide-border sm:gap-3 sm:divide-y-0"
      >
        {entries.map((entry) => (
          <DayEntry key={entry.id} entry={entry} host={host} onRefresh={onRefresh} />
        ))}
      </ul>
    </>
  )
}

/**
 * The day's header, and the one ask that writes it. Keyed by the day it was asked of, so a step
 * never draws one day's sentences over another's timeline. `centred` is the empty day's: with no
 * timeline under it, the ask stands under the sentence that says what would fill the day.
 */
function DayHeader({
  day,
  host,
  header,
  onHeader,
  centred = false,
}: {
  day: string
  host: HermesConfig
  header: HeaderState | null
  onHeader: (state: HeaderState) => void
  centred?: boolean
}) {
  const mine = header?.day === day ? header : null
  const asking = mine?.kind === "asking"
  const ask = async () => {
    onHeader({ day, kind: "asking" })
    try {
      const said = await readTakeHeader(host, day)
      onHeader(
        said === null ? { day, kind: "failed", said: NO_HEADER } : { day, kind: "held", said },
      )
    } catch (error) {
      onHeader({
        day,
        kind: "failed",
        said: failureWords(error, "The header couldn't be written. Try again."),
      })
    }
  }
  return (
    <>
      {mine?.kind === "held" && (
        <p data-day-header className="text-[15px] leading-relaxed text-foreground">
          {mine.said}
        </p>
      )}
      {mine?.kind === "failed" && <p className="text-xs text-destructive-ink">{mine.said}</p>}
      {/* One ask, spent by the header it draws and unable to fire again while it waits: a second
          press into a call still out would spend the model twice for one answer. */}
      {mine?.kind !== "held" && (
        <Button
          data-day-header-ask
          variant="ghost"
          className={cn(
            "h-11 rounded-full px-3 text-sm text-muted-foreground",
            centred ? "self-center" : "self-start",
          )}
          disabled={asking}
          onClick={() => void ask()}
        >
          <SparklesIcon aria-hidden />
          {asking ? "Writing…" : "Write a header"}
        </Button>
      )}
    </>
  )
}

/** A day with nothing on it: what would fill it, and the one ask the screen can make. */
function EmptyDay({
  day,
  host,
  header,
  onHeader,
}: {
  day: string
  host: HermesConfig
  header: HeaderState | null
  onHeader: (state: HeaderState) => void
}) {
  return (
    <div data-day-empty className="flex flex-col items-center gap-2 py-8">
      <p className="text-center text-sm text-muted-foreground">
        Nothing was said this day. Speak a take on your charm and its reading lands here.
      </p>
      <DayHeader day={day} host={host} header={header} onHeader={onHeader} centred />
    </div>
  )
}

/**
 * The wait for a day, drawn as the shape it is about to fill: two rows of clock, gist and the cards
 * a reading would sit under it, so the timeline lands where the wait stood rather than over one
 * line of text.
 */
function Reading() {
  return (
    <div data-day-loading aria-label="Loading" className="flex flex-col gap-4">
      <span className="sr-only">Reading the day…</span>
      {[0, 1].map((row) => (
        <div key={row} className="flex flex-col gap-2 py-4">
          <Skeleton className="h-3 w-12" />
          <Skeleton className="h-4 w-3/4" />
          <div className="-mx-4 mt-1 flex gap-3 overflow-hidden px-4">
            <Skeleton className="h-24 w-[82%] shrink-0 rounded-2xl" />
            <Skeleton className="h-24 w-[82%] shrink-0 rounded-2xl" />
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * One take on the timeline: the clock it was spoken at, the bot's gist, and a card for each thing
 * the reading named — a user to-do, a bot to-do, a note, a draft, a research mission. The clock is
 * the row's anchor rather than a column of its own: a left gutter costs the text its width on a
 * phone.
 *
 * On a phone the cards are one row that scrolls sideways, the next card peeking in from the right so
 * there is no doubt there is more to see; from `sm` up they stack in the column, where that width
 * has room to spend. The card is the unit of the day, so nothing is a card inside a card.
 */
function DayEntry({
  entry,
  host,
  onRefresh,
}: {
  entry: TakeEntry
  host: HermesConfig
  onRefresh: () => void
}) {
  const reading = entry.reading
  return (
    <li data-day-entry={entry.id} className="bg-background py-4">
      <time
        dateTime={new Date(entry.at * 1000).toISOString()}
        className="font-mono text-xs leading-5 text-muted-foreground tabular-nums"
      >
        {clockOf(entry)}
      </time>
      <EntryBody entry={entry} reading={reading} />
      {reading && reading.acts.length > 0 && (
        <ul
          aria-label="What the bot made of it"
          className="-mx-4 mt-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-col sm:overflow-visible sm:px-0 sm:pb-0"
        >
          {reading.acts.map((act, index) => (
            <ActCard
              key={`${act.kind}-${index}`}
              entry={entry}
              act={act}
              host={host}
              onRefresh={onRefresh}
            />
          ))}
        </ul>
      )}
    </li>
  )
}

/** What the bot made of the words: its gist, or the words while it is still reading. */
function EntryBody({ entry, reading }: { entry: TakeEntry; reading: TakeReading | null }) {
  if (reading)
    return <p className="mt-1 text-[15px] leading-relaxed text-foreground">{reading.gist}</p>
  // Heard but not read yet: the words are the host's, and saying so is better than an empty row.
  if (entry.state === "hearing")
    return (
      <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner className="size-3.5" />
        Reading it…
      </p>
    )
  return (
    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
      {entry.transcript ?? "The host couldn't hear this one."}
    </p>
  )
}

/** What a card says it is, whether the bot made it without asking, and whether it waits on a tap.
 * The two to-dos are named here before anything is done with them, so neither claims to have been
 * made yet. */
const CARDS: Record<TakeAct["kind"], { words: string; auto: boolean; waits: boolean }> = {
  todo: { words: "To-do", auto: false, waits: false },
  user_todo: { words: "User to-do", auto: false, waits: false },
  bot_todo: { words: "Bot to-do", auto: false, waits: true },
  note: { words: "Note", auto: true, waits: false },
  draft: { words: "Draft", auto: true, waits: false },
  mission: { words: "Research mission", auto: false, waits: true },
}

/** The status line where it is a door: one line, underlined as a link is. */
const DOOR = "truncate underline underline-offset-2"

/**
 * What became of one card, said on the card itself: one answer per kind, so the compiler — and not a
 * trailing `return` — decides what a kind this screen doesn't know draws.
 */
const cardStatus: Record<TakeAct["kind"], (act: TakeAct) => string> = {
  // A reading stored before the kinds split names a plain `todo` and keeps no answer, so the true
  // line is that nothing added it: the old card's promise was never so.
  todo: () => "Not added to your list",
  note: () => "Saved to your notes",
  draft: () => "Drafted, not sent",
  mission: (act) => {
    if (act.mission) return "Research started"
    if (act.dismissed) return "Dismissed"
    // A card has a line, not a sentence: the bar and the thread's foot share one wording for this
    // wait, and this strip keeps the phrase it has always drawn.
    return "Waiting for approval"
  },
  // A bot to-do's tap makes a session that does the work, and the card follows it: the host derives
  // one word on every read — working, waiting, done or stopped — and the card draws that word in
  // place of step 4's temporary `Started`. A host that couldn't answer leaves no word, and the card
  // says only what it knows: that the session was started.
  bot_todo: (act) => {
    if (act.state === "working") return "Working"
    if (act.state === "waiting") return "Waiting on you"
    if (act.state === "done") return "Done"
    if (act.state === "stopped") return "Stopped"
    if (act.session) return "Started"
    if (act.dismissed) return "Dismissed"
    return "Not started"
  },
  // The bot's one run adds it: `Adding…` while that run works, the app it went into once the
  // report lands, and the failure's own one line when nothing added it.
  user_todo: (act) => {
    if (act.state === "adding") return "Adding…"
    if (act.state === "failed") return act.error ?? "It couldn't be added."
    if (act.where) return act.where
    return "Not added yet"
  },
}

/**
 * One thing a take's reading named. A note and a draft were done without asking, and the sparkle on
 * the card says so; a mission and a bot to-do wait, and the card's tick starts it and its cross puts
 * it down — the reader's one tap either way. A user to-do is added by the bot as the take is read,
 * so its card says `Adding…` and then where the item went, with a door to it when the app gave one.
 * After a tap the day is read again, so the card says what the host now holds.
 */
function ActCard({
  entry,
  act,
  host,
  onRefresh,
}: {
  entry: TakeEntry
  act: TakeAct
  host: HermesConfig
  onRefresh: () => void
}) {
  const [busy, setBusy] = useState<TakeTap | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  // The kinds a reading holds as a proposal — a mission spends into research, a bot to-do into a
  // session of its own — say so on their own row, and wait until the reader's tap.
  const waiting = CARDS[act.kind].waits && act.waiting === true
  const tap = async (doing: TakeTap) => {
    if (busy) return
    setBusy(doing)
    setSaid(null)
    try {
      await tapTakeAct(host, entry.id, doing)
      onRefresh()
    } catch (error) {
      setSaid(failureWords(error, "It couldn't be done."))
    } finally {
      setBusy(null)
    }
  }
  const status =
    busy === "start" ? "Starting…" : busy === "dismiss" ? "Dismissing…" : cardStatus[act.kind](act)
  // The session a tapped bot to-do made, in the app's own address for one; nothing until it has one.
  const sessionLink = act.session ? sessionPath(act.session) : null
  // The status line's own dressing: one line, in the failure's ink where the act failed.
  const line = cn(
    "min-w-0 text-xs text-muted-foreground",
    act.state === "failed" && "text-destructive-ink",
  )
  // The item is the to-do app's, and its title and description are the card's two lines: the act's
  // own words are what the bot said, not what was added, so a user to-do never falls back to them.
  const item = act.kind === "user_todo"
  const heading = act.title ?? act.text
  const body = item ? act.description : (act.description ?? (act.title ? act.text : undefined))
  return (
    <li
      data-take-card={act.kind}
      data-waiting={waiting ? "" : undefined}
      className="flex w-[82%] shrink-0 snap-start sm:w-full"
    >
      <Card size="sm" className="flex w-full flex-col gap-2 px-3.5 py-3">
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          {CARDS[act.kind].auto && (
            <>
              <SparklesIcon className="size-3.5 shrink-0" aria-hidden />
              <span className="sr-only">Made for you: </span>
            </>
          )}
          {CARDS[act.kind].words}
        </p>
        <div className="min-w-0">
          <p className="text-sm leading-snug font-medium text-foreground">{heading}</p>
          {body && <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{body}</p>}
        </div>
        <div className="mt-auto flex items-end justify-between gap-2 pt-1">
          {/* The status line is the card's one line, and the card's own door: the item in the app it
              went into when the host gave a URL, else the session a tapped bot to-do made. */}
          {act.url ? (
            <a href={act.url} target="_blank" rel="noreferrer" className={cn(line, DOOR)}>
              {status}
            </a>
          ) : sessionLink ? (
            <Link to={sessionLink} className={cn(line, DOOR)}>
              {status}
            </Link>
          ) : (
            <p className={line}>{status}</p>
          )}
          {waiting && (
            <div className="flex shrink-0 items-center gap-1">
              <Button
                size="icon-lg"
                className="size-11"
                variant="secondary"
                aria-label={act.kind === "bot_todo" ? "Start it" : "Start the research"}
                disabled={busy !== null}
                onClick={() => void tap("start")}
              >
                <CheckIcon />
              </Button>
              <Button
                size="icon-lg"
                className="size-11"
                variant="ghost"
                aria-label="Dismiss it"
                disabled={busy !== null}
                onClick={() => void tap("dismiss")}
              >
                <XIcon />
              </Button>
            </div>
          )}
        </div>
        {said && <p className="text-xs text-destructive-ink">{said}</p>}
      </Card>
    </li>
  )
}
