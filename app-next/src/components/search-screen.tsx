/**
 * Search's stories, as its spec lists them (`docs/specs/search.md`): the app's own panel over
 * made-up things, with hosts that take a moment to look inside. Nothing here asks a host.
 */
import { useEffect, useMemo, useState, type ComponentProps, type ReactNode } from "react"

import { matches, wordsOf, type Answer, type Narrowing, type SearchKind } from "@/lib/search"
import { BOTS, botById, type Bot } from "./bots"
import { ChatLog } from "./chat-screen"
import type { ChatItem } from "./chat-seed"
import { Composer } from "./composer"
import { FoundBar } from "./found-bar"
import { Hub, Toast } from "./hub"
import { LINEUP } from "./lineup-seed"
import { PLACE_LINES } from "./menu-data"
import { PageTitle, PhoneTop } from "./page-frame"
import { Presence } from "./presence"
import { useDevice } from "./responsive"
import { LAST_OPEN, RECENT_WORDS, SEARCHED, lookThrough, thingById } from "./search-data"
import { SEARCH_KINDS } from "./search-kinds"
import { Search, SearchLayer } from "./search-panel"
import { LitPage } from "./search-parts"
import { ThreadBar } from "./thread-bar"
import { ThreadRow } from "./thread-row"
import { THREADS } from "./threads-data"

export type SearchStart =
  | "closed"
  | "before"
  | "found"
  | "names"
  | "go"
  | "partial"
  | "bot"
  | "kind"
  | "keys"
  | "none"
  | "none-narrowed"
  | "host-away"
  | "all-away"
  | "old-plugin"
  | "one-bot"
  | "many-bots"
  | "opened"

const WORDS = "heat pump"

interface Seed {
  query?: string
  narrowing?: Narrowing
  answers?: Record<string, Answer>
  bots?: Bot[]
  /** The row the arrow keys start on. */
  row?: number
  offline?: boolean
}

/** Every bot on a host in one state, the rest as they were. */
const hostIs = (host: string, answer: Answer) =>
  Object.fromEntries(SEARCHED.filter((b) => b.host === host).map((b) => [b.id, answer]))
const all = (answer: Answer) => Object.fromEntries(SEARCHED.map((b) => [b.id, answer]))

const SEEDS: Record<SearchStart, Seed> = {
  closed: {},
  before: {},
  found: { query: WORDS },
  names: { query: WORDS, answers: all("asking") },
  go: { query: "res" },
  partial: { query: WORDS, answers: hostIs("Laptop", "asking") },
  bot: { query: WORDS, narrowing: { bot: "ledger" } },
  kind: { query: WORDS, narrowing: { kind: "chat" } },
  keys: { query: WORDS, row: 6 },
  none: { query: "solar tiles" },
  "none-narrowed": { query: "porto", narrowing: { bot: "ledger" } },
  "host-away": { query: WORDS, answers: hostIs("Laptop", "away") },
  "all-away": { query: WORDS, answers: all("away"), offline: true },
  "old-plugin": { query: WORDS, answers: hostIs("Laptop", "old") },
  "one-bot": { query: WORDS, bots: [botById("hermes")] },
  "many-bots": { query: WORDS, bots: BOTS },
  opened: { query: WORDS },
}

/** How long each host takes to look inside, once you type in a story. */
const TAKES_MS: Record<string, number> = { "Home server": 350, Laptop: 900 }

/** Lineup calls the first place by what it holds: every bot's chat. */
const LINES = { ...PLACE_LINES, chat: { ...PLACE_LINES.chat, name: "Bots" } }

/** What the field covers: every bot's threads, with search where the app has it today. */
function Under({ onSearch, over }: { onSearch: () => void; over: ReactNode }) {
  const phone = useDevice() === "phone"
  const rows = (
    <div className="flex flex-col gap-0.5">
      {THREADS.filter((t) => t.kind !== "room" && !t.archived)
        .slice(0, 9)
        .map((t, i) => (
          <ThreadRow key={t.id} thread={t} bot={SEARCHED[i % SEARCHED.length]} />
        ))}
    </div>
  )
  const title = <PageTitle title="Threads" sub="1 needs you, 2 working" />
  return (
    <Hub bot={LINEUP} place="threads" lines={LINES} lineup bare onSearch={onSearch} over={over}>
      <div className="mx-auto flex max-w-[672px] flex-col gap-3">
        {phone ? (
          <PhoneTop search="Search" onSearch={onSearch}>
            {title}
          </PhoneTop>
        ) : (
          <div className="pt-3">{title}</div>
        )}
        {rows}
      </div>
    </Hub>
  )
}

/** Each bot's answer: as the moment sets it, and looked for afresh, host by host, once you type. */
function useAnswers(seed: Record<string, Answer>, bots: Bot[], query: string) {
  const [first] = useState(query)
  const [heard, setHeard] = useState<{ query: string; hosts: string[] }>({ query, hosts: [] })
  const typed = query !== first
  useEffect(() => {
    if (!typed || !query.trim()) return
    const timers = Object.entries(TAKES_MS).map(([host, ms]) =>
      window.setTimeout(
        () =>
          setHeard((h) => ({
            query,
            hosts: h.query === query ? [...h.hosts, host] : [host],
          })),
        ms,
      ),
    )
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [query, typed])
  return useMemo(() => {
    const now = (b: Bot): Answer => {
      const set = b.presence === "offline" ? "away" : (seed[b.id] ?? "in")
      if (!typed || set === "away" || set === "old") return set
      return heard.query === query && heard.hosts.includes(b.host) ? "in" : "asking"
    }
    return Object.fromEntries(bots.map((b) => [b.id, now(b)]))
  }, [seed, bots, typed, query, heard])
}

/** The panel over the made-up things, as the hosts' answers come in. */
function MadeUpSearch({
  seed,
  ...props
}: { seed: Seed } & Omit<
  ComponentProps<typeof Search>,
  "bots" | "found" | "answers" | "offline" | "last" | "asked" | "startRow"
>) {
  const { query } = props
  const bots = seed.bots ?? SEARCHED
  const answers = useAnswers(seed.answers ?? {}, bots, query)
  const found = useMemo(() => lookThrough(query, { answers, bots }), [query, answers, bots])
  return (
    <Search
      {...props}
      bots={bots}
      found={found}
      answers={answers}
      offline={seed.offline}
      last={LAST_OPEN.filter((thing) => bots.some((b) => b.id === thing.bot.id))}
      asked={RECENT_WORDS}
      startRow={seed.row}
    />
  )
}

const itemsOf = (thing: (typeof LAST_OPEN)[number]): ChatItem[] =>
  (thing.said ?? []).map((s, i, every) =>
    s.mine
      ? { k: "me", t: s.text, ago: (every.length - i) * 4 * 60_000 }
      : { k: "bot", t: s.text, by: thing.kind === "room" ? s.by : undefined },
  )

/** A chat opened from search: at the message found, its words lit, with the way to the next one. */
function Opened({
  thing,
  query,
  over,
  onBack,
}: {
  thing: (typeof LAST_OPEN)[number]
  query: string
  over?: ReactNode
  onBack: () => void
}) {
  const phone = useDevice() === "phone"
  const { bot } = thing
  const [finding, setFinding] = useState(query.trim())
  const words = useMemo(() => wordsOf(finding), [finding])
  const items = itemsOf(thing)
  const places = items.flatMap((x, i) => ("t" in x && matches(x.t, words) ? [i] : []))
  // The newest is where a chat is picked up, so it is where finding starts.
  const [step, setStep] = useState(Math.max(0, places.length - 1))
  return (
    <Hub
      bot={bot}
      place="threads"
      lineup
      noRow
      head={
        <ThreadBar bot={bot} title={thing.title} backTo="Search" onBack={onBack} phone={phone} />
      }
      dock={
        <div className="flex flex-col gap-2">
          {places.length > 0 && (
            <div className="px-4">
              <FoundBar
                words={finding}
                at={step}
                of={places.length}
                onStep={(by) => setStep((step + by + places.length) % places.length)}
                onClose={() => setFinding("")}
              />
            </div>
          )}
          <Composer botName={bot.name} value="" />
        </div>
      }
      over={over}
    >
      <LitPage words={words} at={places[step]}>
        <ChatLog items={items} botName={bot.name} bot={bot} />
      </LitPage>
    </Hub>
  )
}

const CHATS: SearchKind[] = ["chat", "code", "room"]

export function SearchScreen({ start = "found" }: { start?: SearchStart }) {
  const seed = SEEDS[start]
  const [shown, setShown] = useState(start !== "closed")
  const [query, setQuery] = useState(seed.query ?? "")
  const [narrowing, setNarrowing] = useState<Narrowing>(seed.narrowing ?? {})
  const [open, setOpen] = useState<string | undefined>(start === "opened" ? "quotes" : undefined)
  const [toast, setToast] = useState("")

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.ctrlKey || e.metaKey)) return
      e.preventDefault()
      setOpen(undefined)
      setShown((now) => !now)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const say = (words: string) => {
    setShown(false)
    setToast(words)
  }
  const note = toast && <Toast>{toast}</Toast>
  if (open)
    return (
      <Opened
        thing={thingById(open)}
        query={query}
        over={note}
        // Back is to the search it was opened from, its words and picks as they were.
        onBack={() => {
          setOpen(undefined)
          setShown(true)
        }}
      />
    )
  return (
    <Under
      onSearch={() => {
        setToast("")
        setShown(true)
      }}
      over={
        <>
          <Presence>
            {shown && (
              <SearchLayer onClose={() => setShown(false)}>
                <MadeUpSearch
                  seed={seed}
                  query={query}
                  onQuery={setQuery}
                  narrowing={narrowing}
                  onNarrow={setNarrowing}
                  onClose={() => setShown(false)}
                  onOpen={(thing) =>
                    CHATS.includes(thing.kind)
                      ? setOpen(thing.id)
                      : say(`Opens ${thing.title} in ${SEARCH_KINDS[thing.kind].name}`)
                  }
                  onGo={(to) => say(`Goes to ${to.name}`)}
                  onAsk={(bot) => say(`Starts a thread with ${bot.name}`)}
                />
              </SearchLayer>
            )}
          </Presence>
          {note}
        </>
      }
    />
  )
}
