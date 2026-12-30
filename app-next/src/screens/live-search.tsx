/**
 * Search over the app's own things: what this device holds by name, and what each bot's host finds
 * inside. In Lineup it covers every bot; in Spotlight, the bot whose hub is open. What it opens goes
 * on top of the page it lay over, so Back returns to that page with Search up as it was left.
 */
import { useMemo, useState, useSyncExternalStore } from "react"
import { useLocation, useNavigate } from "react-router"

import type { Bot } from "@/components/bots"
import { HUB_PLACES } from "@/components/places"
import { Search, SearchLayer } from "@/components/search-panel"
import { bubbleAvailable } from "@/lib/bubble"
import type { Conversation } from "@/lib/db"
import { isDesktop } from "@/lib/desktop"
import { openingBot, useHubBots, useRecentBots } from "@/lib/hub-bots"
import { lineupPath, useLineup } from "@/lib/layout-choice"
import { changePage, type PagePattern } from "@/lib/motion"
import { leaveOverlays } from "@/lib/overlay-back"
import { pushAvailable } from "@/lib/push"
import { look, type Destination, type Findable } from "@/lib/search"
import {
  askedBefore,
  closeSearch,
  noteAsked,
  noteLeft,
  openedLast,
  searchNow,
  setSearchNarrowing,
  setSearchQuery,
  subscribeSearch,
} from "@/lib/search-open"
import { useAllChats } from "@/lib/shared-records"
import { markRead } from "@/lib/thread-marks"
import { useMinute } from "@/lib/use-minute"
import { useOnline } from "@/lib/use-reach"
import { useSearch } from "@/lib/use-search"

const NO_CHATS: Conversation[] = []
/** How many of what was open last stand before anything is typed. */
const LAST = 4

const botPath = (id: string, page = "chat") => `/bot/${encodeURIComponent(id)}/${page}`

export function LiveSearch() {
  const location = useLocation()
  const navigate = useNavigate()
  const { bots, profiles } = useHubBots()
  const recent = useRecentBots()
  const lineup = useLineup(bots.length)
  const chats = useAllChats(true) ?? NO_CHATS
  const now = useMinute()
  const online = useOnline()
  const { query, narrowing } = useSyncExternalStore(subscribeSearch, searchNow)
  const [asked] = useState(askedBefore)
  const [opened] = useState(openedLast)

  const here = /^\/bot\/([^/]+)/.exec(location.pathname)?.[1]
  const own = bots.find((b) => encodeURIComponent(b.id) === here) ?? openingBot(bots, recent)
  const searched = useMemo(() => (lineup ? bots : own ? [own] : []), [lineup, bots, own])
  const { things, answers, inside, cut } = useSearch(query, searched, profiles, chats, now)

  const go = useMemo<Destination[]>(
    () => [
      ...HUB_PLACES.map((place): Destination => ({
        id: place.id,
        name: place.id === "chat" && lineup ? "Bots" : place.name,
        what: "Place",
      })),
      ...bots.map((bot): Destination => ({ id: bot.id, name: bot.name, what: "Bot", bot })),
      { id: "appearance", name: "Appearance", what: "Setting" },
      { id: "hosts", name: "Hosts", what: "Setting" },
      ...(pushAvailable()
        ? [{ id: "notifications", name: "Notifications", what: "Setting" } as const]
        : []),
      ...(bubbleAvailable() || isDesktop()
        ? [{ id: "dictation", name: "Dictation", what: "Setting" } as const]
        : []),
    ],
    [bots, lineup],
  )
  const found = useMemo(() => look(query, { go, things, inside }), [query, go, things, inside])
  const last = useMemo(() => {
    const byId = new Map(things.map((thing) => [thing.id, thing]))
    return opened.flatMap((id) => byId.get(id) ?? []).slice(0, LAST)
  }, [things, opened])

  /** Goes to a page over the one search lies on, once its own history entry is stepped off. */
  const leaveFor = (to: string, extra?: object, pattern: PagePattern = "forward") => {
    noteAsked(query.trim())
    const same = to === location.pathname
    if (!same) noteLeft(to, location.key)
    const state = same
      ? { ...(location.state as object | null), ...extra }
      : { ...extra, fromSearch: true }
    const move = () =>
      changePage(
        () =>
          navigate(to, {
            replace: same,
            state,
          }),
        pattern,
      )
    const leaving = leaveOverlays()
    if (leaving) void leaving.then(move)
    else {
      closeSearch()
      move()
    }
  }
  const openThing = (thing: Findable, inIt: boolean) => {
    const chat = thing.kind === "chat" || thing.kind === "code" || thing.kind === "room"
    if (chat && !thing.main) void markRead(decodeURIComponent(thing.to.split("/").at(-1)!))
    leaveFor(thing.to, chat && inIt ? { find: query.trim() } : undefined)
  }
  const goTo = (to: Destination) => {
    if (to.bot) return leaveFor(botPath(to.bot.id))
    const page = to.what === "Setting" ? `settings/${to.id}` : to.id
    if (lineup || own)
      leaveFor(lineup ? lineupPath(page) : botPath(own!.id, page), undefined, "top")
  }
  const askBot = (bot: Bot) =>
    leaveFor(botPath(bot.id, "threads/new"), {
      send: `Look through our earlier chats for “${query.trim()}”, and try other words for it too.`,
    })

  if (!searched.length) return null
  return (
    <SearchLayer onClose={closeSearch}>
      <Search
        bots={searched}
        found={found}
        answers={answers}
        cut={cut}
        offline={!online}
        last={last}
        asked={asked}
        query={query}
        onQuery={setSearchQuery}
        narrowing={narrowing}
        onNarrow={setSearchNarrowing}
        onClose={closeSearch}
        onOpen={openThing}
        onGo={goTo}
        onAsk={askBot}
      />
    </SearchLayer>
  )
}
