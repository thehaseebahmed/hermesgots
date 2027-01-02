/**
 * The Marketplace, with real bots: skills, MCP servers and Hermes plugins read, searched and added
 * through their hosts (`plugin/market.py`). Spotlight hands it one bot; Lineup hands it every one, so
 * what any of them has is shown together and an add asks which of them it is for.
 *
 * The host does the adding, so an add started here finishes with the app closed; what it stopped on
 * (a scan's warning, a sign-in, a plugin's asks) opens as a sheet when it happens on screen, and
 * otherwise waits under Needs you among what's installed.
 *
 * The pages are `components/market-view.tsx`'s and the sheets `components/market-sheets.tsx`'s, the
 * same ones Storybook draws. The hub loads this only when the marketplace is opened.
 */
import { KeyRoundIcon, ShieldAlertIcon } from "lucide-react"
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"

import type { Bot } from "@/components/bots"
import type { DownloadRow } from "@/components/market-downloads"
import { InSlot, type Slots } from "@/components/lineup-gather"
import type { MarketItem, MarketTab, Need } from "@/components/market-item"
import { MarketPictures, type PictureOf, type ScreenOf } from "@/components/market-picture"
import type { AddedRow, Side, Step, WaitingRow } from "@/components/market-pages"
import {
  AsksSheet,
  BotsSheet,
  NeedsSheet,
  OwnServerSheet,
  ScanSheet,
  type Choice,
  type TypedServer,
} from "@/components/market-sheets"
import { McpSignIn } from "@/components/mcp-sign-in"
import { MarketNote, useMarketView, type MarketPage } from "@/components/market-view"
import { HomeTitle } from "@/components/page-frame"
import { Presence } from "@/components/presence"
import { AskOnce, BottomSheet } from "@/components/sheets"
import { MARKET_JOB_MS, MARKET_TYPING_MS } from "@/lib/freshness"
import { MARKET_FEATURES, marketTabs, type MarketAt } from "@/lib/market-features"
import {
  addFromMarket,
  addOwnServer,
  allowInMarket,
  marketPicture,
  marketScreen,
  readMarketAdded,
  readMarketHome,
  readMarketItem,
  readMarketJobs,
  readMarketShelf,
  removeFromMarket,
  searchMarket,
  switchInMarket,
  type AddedItem,
  type MarketAdded,
  type MarketJob,
} from "@/lib/market-host"
import {
  keepMarket,
  listingIn,
  marketHeld,
  marketKey,
  marketSnapshot,
  nextMarketRead,
  useAsk,
  useMarkets,
  type MarketHeld,
} from "@/lib/market-store"
import { importCanvas } from "@/lib/canvas-host"
import { IMPORT_MAX_BYTES } from "@/lib/canvas-file"
import { usePluginInfo, type HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"
import { tell } from "@/lib/tell"
import { onWake } from "@/lib/wake"
import { useAllProfiles } from "@/lib/shared-records"

interface MarketPlaceProps {
  /** The bots things are added to: one in Spotlight, every one in Lineup. */
  bots: Bot[]
  at: MarketAt
  /** Opens one of its pages: the address after `market`. */
  onVisit: (path: string) => void
  onTab: (tab: MarketTab) => void
  onBack: () => void
  slots: Slots
  /** Told whether the page has something for the hub's foot. */
  onFoot?: (has: boolean) => void
  /** A phone's bar round the title, with what it is given at its end. */
  top?: (title: ReactNode, end: ReactNode) => ReactNode
}

/** A bot, its host, and what that host has answered. */
interface Mate {
  bot: Bot
  host: HostConnection
  held: MarketHeld
}
type Values = Record<string, string>

/** The sheets; `for` is the bots one is about, and a bot of its own where it can only be one. */
type Sheet =
  /** Which bots get a listing, a server of the reader's own (no item), or a canvas file. */
  | { on: "bots"; item?: MarketItem; file?: boolean }
  | { on: "needs"; item: MarketItem; for: Bot[]; asked: Record<string, Need[]> }
  | { on: "asks"; item: MarketItem; for: Bot[]; asks: string[] }
  | { on: "scan"; item: MarketItem; for: Bot[]; job: MarketJob }
  | { on: "signin"; item: MarketItem; bot: Bot; server: string }
  | { on: "remove"; item: AddedItem; bot: Bot }
  | { on: "own"; for: Bot[] }

/** What a server that waits for a sign-in is asking for, said the same on its row and its page. */
const WAITS = "Waiting for you to sign in"
const PICTURES_AT_ONCE = 4
const TAB_OF = { skill: "skills", mcp: "mcp", plugin: "plugins", canvas: "canvases" } as const

const named = (bots: Bot[]) =>
  new Intl.ListFormat("en", { type: "conjunction" }).format(bots.map((bot) => bot.name))
const isOwn = (id: string) => id.startsWith("own:")
const canFill = ({ held }: Mate, tab: MarketTab) =>
  Array.isArray(held.can) && held.can.includes(tab)

function downloadItem(mate: Mate, job: MarketJob): MarketItem {
  return (
    mate.held.pages[job.id] ??
    listingIn(mate.held, job.id) ?? {
      id: job.id,
      kind: "canvas",
      name:
        job.download?.title ??
        job.id
          .slice(7)
          .replaceAll("-", " ")
          .replace(/^./, (c) => c.toUpperCase()),
      canvasMark: job.download?.mark,
      does: "",
      by: "Gots Gallery",
    }
  )
}

/** Reads what a bot has into the store, or why it couldn't be read. */
async function readAdded(host: HostConnection) {
  const key = marketKey(host)
  const at = nextMarketRead()
  try {
    const added = await readMarketAdded(host)
    keepMarket(key, (was) => marketSnapshot(was, at, added.jobs, added.items))
    return true
  } catch (error) {
    keepMarket(key, (was) => ({
      ...(at >= (was.itemsAt ?? 0) && {
        itemsAt: at,
        missed: words(error, "Couldn’t read what is installed."),
      }),
      ...(at >= (was.jobsAt ?? 0) && { jobsMissed: true }),
    }))
    return false
  }
}

export function MarketPlace(props: MarketPlaceProps) {
  const { bots, top } = props
  const profiles = useAllProfiles()
  const heldOf = useMarkets()
  // The connections keep their identity while what they say is the same, so nothing reads twice.
  const said = JSON.stringify(
    (profiles ?? []).map(({ id, baseUrl, apiKey }) => [id, { baseUrl, apiKey }]),
  )
  const hosts = useMemo(() => new Map(JSON.parse(said) as [string, HostConnection][]), [said])
  const mates = bots.flatMap((bot): Mate[] => {
    const host = hosts.get(bot.id)
    return host ? [{ bot, host, held: heldOf(marketKey(host)) }] : []
  })
  const ready = mates.filter((mate) => Array.isArray(mate.held.can))
  const settled = mates.length > 0 && mates.every((mate) => mate.held.can !== undefined)
  const title = <HomeTitle title="Marketplace" />
  const why =
    bots.length > 1
      ? "None of your bots’ hosts can add from the marketplace right now."
      : mates[0]?.held.can === "away"
        ? `Couldn’t reach ${bots[0].host}`
        : `${bots[0].name}’s host can’t add from the marketplace yet.`
  return (
    <>
      {mates.map(({ bot, host }) => (
        <Follow key={bot.id} host={host} />
      ))}
      {ready.length > 0 || (props.at.on === "downloads" && mates.length > 0) ? (
        <Market {...props} mates={mates} />
      ) : (
        settled && <MarketNote title={top ? top(title, null) : title}>{why}</MarketNote>
      )}
    </>
  )
}

/** Asks one host what it can add and what its bot has, and again when the app is come back to. */
function Follow({ host }: { host: HostConnection }) {
  const info = usePluginInfo(host)
  const key = marketKey(host)
  const can =
    info === undefined
      ? undefined
      : info === null
        ? "away"
        : info.features.includes(MARKET_FEATURES.market)
          ? marketTabs((feature) => info.features.includes(feature)).join()
          : "old"
  useEffect(() => {
    if (can === undefined) return
    const ready = can !== "away" && can !== "old"
    keepMarket(key, () => ({ can: ready ? (can.split(",") as MarketTab[]) : can }))
    if (!ready) return
    void readAdded(host)
    // Back from a sign-in's page in the browser, or from another app: what it changed is on the host.
    return onWake(() => void readAdded(host))
  }, [can, key, host])
  return null
}

function Market({
  bots,
  mates,
  at,
  onVisit,
  onTab,
  onBack,
  slots,
  onFoot,
  top,
}: MarketPlaceProps & { mates: Mate[] }) {
  const several = bots.length > 1
  const ready = mates.filter((mate) => Array.isArray(mate.held.can))
  const mateOf = (bot: Bot) => ready.find((mate) => mate.bot.id === bot.id)
  // The first is what the reader is being asked; the rest wait behind it.
  const [sheets, setSheets] = useState<Sheet[]>([])
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState<string>()
  const sheet = sheets[0]
  const close = () => setSheets((now) => now.slice(1))
  const show = (next: Sheet) =>
    setSheets((now) => {
      // Two bots stopped by the same finding are asked about once.
      const same = now.findIndex(
        (one) =>
          (one.on === "scan" &&
            next.on === "scan" &&
            one.item.id === next.item.id &&
            one.job.state === next.job.state &&
            JSON.stringify(one.job.findings) === JSON.stringify(next.job.findings)) ||
          (one.on === "asks" &&
            next.on === "asks" &&
            one.item.id === next.item.id &&
            one.asks.join("\n") === next.asks.join("\n")),
      )
      if (same < 0) return [...now, next]
      return now.map((one, i) =>
        i === same && "for" in one && "for" in next
          ? { ...one, for: [...one.for, ...next.for.filter((bot) => !one.for.includes(bot))] }
          : one,
      )
    })

  // --- reading ---------------------------------------------------------------------------------
  const tabs = (["discover", "skills", "mcp", "plugins", "canvases"] as const).filter((tab) =>
    ready.some((mate) => canFill(mate, tab)),
  )
  /** The host asked for a tab's listings: one that already answered, else the one that fills most. */
  const readerOf = (tab: MarketTab, has: (held: MarketHeld) => unknown) => {
    const able = ready.filter((mate) => canFill(mate, tab))
    const most = (mate: Mate) => mate.held.can?.length ?? 0
    return (
      able.find((mate) => has(mate.held)) ??
      able.toSorted((a, b) => most(b) - most(a))[0] ??
      ready[0] ??
      mates[0]
    )
  }
  const tab =
    (at.on === "home" || at.on === "shelf") && tabs.includes(at.tab) ? at.tab : "discover"
  const [query, setQuery] = useState("")
  const typed = query.trim().toLowerCase()
  const asked = useSettled(typed)
  const looked = `${tab}\n${asked}`
  const homeAt = readerOf(tab, (held) => held.homes[tab])
  const home = useAsk(
    at.on === "home" ? `${marketKey(homeAt.host)} ${tab}` : undefined,
    async (signal) => {
      const answer = await readMarketHome(homeAt.host, tab, signal)
      keepMarket(marketKey(homeAt.host), (was) => ({ homes: { ...was.homes, [tab]: answer } }))
    },
    "Couldn’t read the marketplace.",
  )
  const search = useAsk(
    at.on === "home" && asked ? `${marketKey(homeAt.host)} ${looked}` : undefined,
    async (signal) => {
      const found = await searchMarket(homeAt.host, tab, asked, signal)
      keepMarket(marketKey(homeAt.host), (was) => ({ found: { ...was.found, [looked]: found } }))
    },
    "Couldn’t search the marketplace.",
  )
  const shelfKey = at.on === "shelf" ? `${at.tab}\n${at.shelf}` : ""
  const shelfAt = readerOf(tab, (held) => held.shelves[shelfKey])
  const shelf = useAsk(
    shelfKey ? `${marketKey(shelfAt.host)} ${shelfKey}` : undefined,
    async (signal) => {
      if (at.on !== "shelf") return
      const answer = await readMarketShelf(shelfAt.host, at.tab, at.shelf, signal)
      keepMarket(marketKey(shelfAt.host), (was) => ({
        shelves: { ...was.shelves, [shelfKey]: answer },
      }))
    },
    "Couldn’t read that shelf.",
  )
  // A server of the reader's own has no listing anywhere, so its page is what its bot says of it.
  const listed = at.on === "item" && !isOwn(at.id) ? at.id : undefined
  const itemAt = readerOf(tabOfId(listed ?? ""), (held) => held.pages[listed ?? ""])
  const listing = useAsk(
    listed && `${marketKey(itemAt.host)} ${listed}`,
    async (signal) => {
      if (listed) await readPage(itemAt.host, listed, signal)
    },
    "Couldn’t read that listing.",
  )
  /** A listing as any bot's host has it. */
  const known = (id: string) => {
    for (const { held } of ready) {
      const item = held.pages[id] ?? listingIn(held, id)
      if (item) return item
    }
    return undefined
  }
  const { pictureOf, screenOf } = usePictures((id) =>
    isOwn(id)
      ? ready.find((mate) => mate.held.added?.items.some((item) => item.id === id))?.host
      : readerOf(tabOfId(id), () => false).host,
  )

  // --- what the bots have, and the adds on their way ---------------------------------------------
  const jobOf = (mate: Mate, id: string) => mate.held.added?.jobs.find((job) => job.id === id)
  const has = (mate: Mate, id: string) =>
    Boolean(mate.held.added?.items.some((item) => item.id === id))
  const ableTo = (item: MarketItem) => ready.filter((mate) => canFill(mate, TAB_OF[item.kind]))
  const stateOf = (item: MarketItem) =>
    ready.some((mate) => jobOf(mate, item.id)?.state === "adding")
      ? "adding"
      : ready.some((mate) => has(mate, item.id)) && ableTo(item).every((mate) => has(mate, item.id))
        ? "added"
        : "open"
  /** The adds started on this screen, whose ends it says, together where there is more than one. */
  const mine = useRef(new Map<string, { left: Set<string>; done: Bot[]; restart: boolean }>())

  const landed = (item: MarketItem, bot: Bot, how?: { restart: boolean }) => {
    const batch = mine.current.get(item.id)
    if (!batch?.left.delete(bot.id)) return false
    if (how) {
      batch.done.push(bot)
      batch.restart ||= how.restart
    }
    if (batch.left.size) return true
    mine.current.delete(item.id)
    if (batch.done.length)
      tell(
        batch.restart
          ? `Added. ${named(batch.done)} can use it once Hermes restarts.`
          : item.kind === "canvas"
            ? `Added to ${named(batch.done)}. It runs locked down until you trust it.`
            : `Added to ${named(batch.done)}`,
        "add",
      )
    return true
  }
  const settle = (mate: Mate, job: MarketJob) => {
    if (job.state === "adding") return
    const item =
      known(job.id) ?? (job.id.startsWith("canvas:") ? downloadItem(mate, job) : undefined)
    const { bot } = mate
    if (!item || !landed(item, bot, job.state === "added" ? job : undefined)) return
    if (job.state === "failed") {
      const said = job.reason ?? `Couldn’t add ${item.name}.`
      tell.error(several ? `${bot.name}: ${said}` : said)
    } else if (job.state === "scan" || job.state === "refused")
      show({ on: "scan", item, for: [bot], job })
    else if (job.state === "signin" && job.server)
      show({ on: "signin", item, bot, server: job.server })
    else if (job.state === "asks") show({ on: "asks", item, for: [bot], asks: job.asks })
  }
  const heard = async (mate: Mate, now: MarketJob[], at: number) => {
    const key = marketKey(mate.host)
    if (at < (marketHeld(key).jobsAt ?? 0)) return
    const done = now.some(
      (job) =>
        (job.state !== "adding" && jobOf(mate, job.id)?.state === "adding") ||
        (job.state === "added" && !jobOf(mate, job.id)),
    )
    // What was added is read before its spinner goes, so a row turns straight into a tick.
    if (done) await readAdded(mate.host)
    keepMarket(key, (was) => marketSnapshot(was, at, now))
    for (const job of marketHeld(key).added?.jobs ?? []) settle(mate, job)
  }

  // --- adding ------------------------------------------------------------------------------------
  const putJob = ({ host }: Mate, job: MarketJob, reserve = false) =>
    keepMarket(marketKey(host), (was) => ({
      jobsAt: nextMarketRead(),
      starting: reserve
        ? [...(was.starting ?? []), job.id]
        : was.starting?.filter((id) => id !== job.id),
      added: {
        items: was.added?.items ?? [],
        jobs: [job, ...(was.added?.jobs ?? []).filter((one) => one.id !== job.id)],
      },
    }))
  const dropJob = ({ host }: Mate, id: string) =>
    keepMarket(marketKey(host), (was) => ({
      added: was.added && { ...was.added, jobs: was.added.jobs.filter((one) => one.id !== id) },
    }))
  const refused = (bot: Bot, error: unknown, fallback: string) => {
    const said = words(error, fallback)
    tell.error(several ? `${bot.name}: ${said}` : said)
  }
  /** Starts the add on each of these bots' hosts, side by side. */
  const start = async (
    item: MarketItem,
    to: Bot[],
    how: { values?: (bot: Bot) => Values; anyway?: boolean } = {},
  ) => {
    to = to.filter((bot) => {
      const mate = mateOf(bot)
      if (!mate) return false
      if (item.kind !== "canvas") return true
      const held = marketHeld(marketKey(mate.host))
      return (
        !held.starting?.includes(item.id) &&
        !held.added?.jobs.some((job) => job.id === item.id && job.state === "adding") &&
        !held.added?.items.some((one) => one.id === item.id)
      )
    })
    if (!to.length) return
    const batch = mine.current.get(item.id) ?? { left: new Set(), done: [], restart: false }
    for (const bot of to) batch.left.add(bot.id)
    mine.current.set(item.id, batch)
    await Promise.all(
      to.map(async (bot) => {
        const mate = mateOf(bot)
        if (!mate) return
        try {
          if (item.kind === "canvas") {
            putJob(
              mate,
              {
                id: item.id,
                state: "adding",
                findings: [],
                asks: [],
                restart: false,
                download: { phase: "checking", title: item.name, mark: item.canvasMark },
              },
              true,
            )
          }
          const job = await addFromMarket(mate.host, item.id, {
            values: how.values?.(bot),
            anyway: how.anyway,
            bot: bot.id,
          })
          putJob(mate, job)
          settle(mate, job)
        } catch (error) {
          if (item.kind === "canvas") {
            // The request may have landed even if its answer did not. Read the host before
            // offering another install, and never invent a terminal result on a lost response.
            const key = marketKey(mate.host)
            keepMarket(key, (was) => ({
              jobsAt: nextMarketRead(),
              starting: was.starting?.filter((id) => id !== item.id),
            }))
            if (!(await readAdded(mate.host))) {
              landed(item, bot)
              tell.error(`Couldn’t confirm the download for ${bot.name}.`)
              return
            }
            const result = marketHeld(key).added?.jobs.find((job) => job.id === item.id)
            if (result?.state === "adding") return
            if (result?.state === "added") {
              landed(item, bot, result)
              return
            }
          } else dropJob(mate, item.id)
          landed(item, bot)
          refused(bot, error, `Couldn’t add ${item.name}.`)
        }
      }),
    )
  }
  /** Asks for what the listing needs on each bot first, once for all of them. */
  const begin = async (item: MarketItem, to: Bot[]) => {
    // A scan these bots' last try stopped on is answered before it is tried again.
    const stopped = to.filter((bot) => {
      const mate = mateOf(bot)
      const job = mate && jobOf(mate, item.id)
      if (job?.state !== "scan") return false
      show({ on: "scan", item, for: [bot], job })
      return true
    })
    const going = to.filter((bot) => !stopped.includes(bot))
    if (!going.length) return
    // A skill or a canvas asks for nothing. What a server or a plugin asks for is on its page, read
    // or not, and a plugin asks only for what that bot hasn't got already.
    if (item.kind === "skill" || item.kind === "canvas") return start(item, going)
    const asked: Record<string, Need[]> = {}
    const free: Bot[] = []
    await Promise.all(
      going.map(async (bot) => {
        const mate = mateOf(bot)
        if (!mate) return
        let whole = mate.held.pages[item.id]
        if (!whole) {
          putJob(mate, { id: item.id, state: "adding", findings: [], asks: [], restart: false })
          try {
            whole = await readPage(mate.host, item.id)
          } catch (error) {
            return refused(bot, error, `Couldn’t add ${item.name}.`)
          } finally {
            dropJob(mate, item.id)
          }
        }
        if (whole.needs) asked[bot.id] = whole.needs
        else free.push(bot)
      }),
    )
    const asking = going.filter((bot) => asked[bot.id])
    if (asking.length) show({ on: "needs", item, for: asking, asked })
    if (free.length) await start(item, free)
  }
  const add = (item: MarketItem) => {
    if (stateOf(item) === "adding") return
    if (several) show({ on: "bots", item })
    else void begin(item, bots)
  }
  /** Who a listing, a server or a canvas file of the reader's own, can go to, and why not. */
  const choicesFor = (item?: MarketItem, file?: boolean): Choice[] =>
    bots.map((bot) => {
      const mate = mates.find((one) => one.bot.id === bot.id)
      const can = mate?.held.can
      const why =
        !mate || can === "away"
          ? `Couldn’t reach ${bot.host}`
          : can === undefined || !(mate.held.added || mate.held.missed)
            ? "Checking what it has"
            : !canFill(mate, item ? TAB_OF[item.kind] : file ? "canvases" : "mcp")
              ? "Its host can’t add this yet"
              : item && has(mate, item.id)
                ? "Has it"
                : item && jobOf(mate, item.id)?.state === "adding"
                  ? "Adding"
                  : undefined
      return why ? { bot, why } : { bot }
    })

  /** A change a host answers with everything its bot now has. */
  const change = async (
    bot: Bot,
    run: (host: HostConnection) => Promise<MarketAdded>,
    fallback: string,
  ) => {
    const host = mateOf(bot)?.host
    if (!host) return false
    setBusy(true)
    try {
      const at = nextMarketRead()
      const now = await run(host)
      keepMarket(marketKey(host), (was) => marketSnapshot(was, at, now.jobs, now.items))
      return true
    } catch (error) {
      refused(bot, error, fallback)
      return false
    } finally {
      setBusy(false)
    }
  }
  const allow = async (item: MarketItem, to: Bot[], yes: boolean) => {
    const done = await Promise.all(
      to.map((bot) =>
        change(bot, (host) => allowInMarket(host, item.id, yes), "Couldn’t save that."),
      ),
    )
    const good = to.filter((_, i) => done[i])
    if (good.length) tell(`Added to ${named(good)}`, "add")
  }
  const addOwn = async (server: TypedServer, to: Bot[]) => {
    setBusy(true)
    const done: Bot[] = []
    await Promise.all(
      to.map(async (bot) => {
        const host = mateOf(bot)?.host
        if (!host) return
        try {
          await addOwnServer(host, server)
          await readAdded(host)
          done.push(bot)
        } catch (error) {
          refused(bot, error, "Couldn’t add that server.")
        }
      }),
    )
    setBusy(false)
    const left = to.filter((bot) => !done.includes(bot))
    // The form stays with what was typed while a bot is still without it.
    setSheets((now) => {
      const [first, ...rest] = now
      if (first?.on !== "own") return now
      return left.length ? [{ ...first, for: left }, ...rest] : rest
    })
    if (!done.length) return
    if ("url" in server && server.auth === "oauth") {
      const item = {
        id: `own:${server.name}`,
        kind: "mcp" as const,
        name: server.name,
        does: "",
        by: "",
      }
      for (const bot of done) show({ on: "signin", item, bot, server: server.name })
    } else tell(`Added to ${named(done)}`, "add")
  }

  /** A canvas file brought in on each of these bots, read once. */
  const importer = useRef<HTMLInputElement>(null)
  const [importTo, setImportTo] = useState<Bot[]>([])
  const importFile = async (file: File, to: Bot[]) => {
    if (file.size > IMPORT_MAX_BYTES)
      return tell.error("A canvas file can be at most 9 MB.", "warning")
    let pkg: unknown
    try {
      pkg = JSON.parse(await file.text())
    } catch {
      return tell.error("This file isn’t a Gots canvas.")
    }
    setBusy(true)
    const done: Bot[] = []
    const lacks: string[] = []
    await Promise.all(
      to.map(async (bot) => {
        const host = mateOf(bot)?.host
        if (!host) return
        try {
          const { unmet } = await importCanvas(host, bot.id, pkg)
          done.push(bot)
          if (unmet?.length) lacks.push(`${bot.name} has no server for ${unmet.join(", ")}.`)
        } catch (error) {
          refused(bot, error, "Couldn’t import it.")
        }
      }),
    )
    setBusy(false)
    if (!done.length) return
    tell(
      lacks.length
        ? `Imported. ${lacks.join(" ")}`
        : `Imported${several ? ` to ${named(done)}` : ""}. It runs locked down until you trust it.`,
      lacks.length ? "warning" : "add",
    )
  }
  const pickFile = (to: Bot[]) => {
    setImportTo(to)
    importer.current?.click()
  }

  // --- the page ------------------------------------------------------------------------------------
  const sideKey = (bot: Bot, item: AddedItem) => `${bot.id}\n${item.id}\n${item.local}`
  const all = ready.flatMap(({ bot, held }) =>
    (held.added?.items ?? []).map((item) => ({ bot, item, key: sideKey(bot, item) })),
  )
  const signIn = (bot: Bot, item: AddedItem): Step => ({
    line: WAITS,
    action: "Sign in",
    icon: KeyRoundIcon,
    onAct: () => show({ on: "signin", item, bot, server: item.local }),
  })
  const shut = (item: AddedItem) => item.on && item.state === "needs_access"
  /** The host can start this sign-in. Some finish only in a browser on the host itself. */
  const waitsToSignIn = (item: AddedItem) => shut(item) && item.access === true
  const waiting: WaitingRow[] = [
    ...ready.flatMap(({ bot, held }) =>
      (held.added?.jobs ?? []).flatMap((job): WaitingRow[] => {
        const item = known(job.id)
        if (!item || (job.state !== "scan" && job.state !== "asks")) return []
        return [
          {
            key: `${bot.id} ${job.id}`,
            item,
            bot,
            line: job.state === "scan" ? "Hermes’s scan found something" : "Asks for more",
            action: "Look",
            icon: ShieldAlertIcon,
            onAct: () =>
              show(
                job.state === "scan"
                  ? { on: "scan", item, for: [bot], job }
                  : { on: "asks", item, for: [bot], asks: job.asks },
              ),
          },
        ]
      }),
    ),
    ...all
      .filter(({ item }) => waitsToSignIn(item))
      .map(({ bot, item, key }) => ({ key, item, bot, ...signIn(bot, item) })),
  ]
  const rows = new Map<string, AddedRow>()
  for (const { bot, item, key } of all) {
    const side: Side = {
      key,
      bot,
      on: item.on,
      switchable: item.switchable,
      removable: item.removable,
      saving: saving === key,
      ...(waitsToSignIn(item) ? { waits: signIn(bot, item) } : {}),
      ...(item.on && item.state === "failed" ? { trouble: item.reason ?? "Didn’t start" } : {}),
      ...(shut(item) && !waitsToSignIn(item) ? { trouble: "Needs a sign-in on its host" } : {}),
    }
    const row = rows.get(item.id)
    if (row) row.sides.push(side)
    else rows.set(item.id, { item, sides: [side] })
  }
  const missed = ready.find((mate) => mate.held.missed)?.held.missed
  const heardAll = ready.every((mate) => mate.held.added && !mate.held.missed)

  const downloads: DownloadRow[] = mates.flatMap((mate) =>
    (mate.held.added?.jobs ?? [])
      .filter(
        (job) => job.id.startsWith("canvas:") && ["adding", "added", "failed"].includes(job.state),
      )
      .map((job) => {
        const item = downloadItem(mate, job)
        const unavailable = !Array.isArray(mate.held.can) || Boolean(mate.held.jobsMissed)
        return {
          key: `${mate.bot.id}:${job.id}`,
          item,
          bot: mate.bot,
          job,
          unavailable,
          retry:
            job.state === "failed" && !unavailable && !mate.held.missed && !has(mate, job.id)
              ? () => void start(item, [mate.bot])
              : undefined,
        }
      }),
  )

  const pageItem = at.on === "item" ? (itemAt.held.pages[at.id] ?? known(at.id)) : undefined
  const shelfHeld = shelfAt.held.shelves[shelfKey]
  const shelfTitle =
    at.on === "shelf"
      ? (shelfHeld?.title ??
        shelfAt.held.homes[at.tab]?.shelves.find((one) => one.id === at.shelf)?.title ??
        "")
      : ""
  const page: MarketPage =
    at.on === "item"
      ? { on: "item", item: pageItem, whole: !listed || Boolean(itemAt.held.pages[at.id]) }
      : at.on === "shelf"
        ? { on: "shelf", title: shelfTitle, items: shelfHeld?.items }
        : at
  const again = () => {
    for (const { host } of ready) void readAdded(host)
  }
  const asking =
    at.on === "item"
      ? listing
      : at.on === "shelf"
        ? shelf
        : at.on === "yours"
          ? { failed: missed, again }
          : typed
            ? search
            : home
  const sideOf = (side: Side) => all.find((one) => one.key === side.key)
  const view = useMarketView({
    bots,
    page,
    tabs,
    tab,
    onTab,
    query,
    onQuery: setQuery,
    home: homeAt.held.homes[tab],
    // Until the typing stops the last words' answer isn't these words'.
    found: asked === typed ? homeAt.held.found[looked] : undefined,
    failed: asking.failed ? { said: asking.failed, again: asking.again } : undefined,
    added: rows.size || heardAll ? [...rows.values()] : undefined,
    waiting,
    own: tabs.includes("mcp"),
    imports: tabs.includes("canvases"),
    onImport: () => (several ? show({ on: "bots", file: true }) : pickFile(bots)),
    stateOf,
    onOpen: (item) => onVisit(`item?${new URLSearchParams({ id: item.id })}`),
    onAdd: add,
    onShelf: (one) => onVisit(`shelf?${new URLSearchParams({ tab, shelf: one.id })}`),
    onYours: () => onVisit("added"),
    downloads,
    downloadsLoading: !mates.every(
      (mate) =>
        mate.held.can !== undefined &&
        (!Array.isArray(mate.held.can) || mate.held.added !== undefined),
    ),
    downloadsUnavailable: mates.some((mate) => mate.held.can === "away" || mate.held.jobsMissed),
    onDownloads:
      tabs.includes("canvases") || downloads.length > 0 ? () => onVisit("downloads") : undefined,
    onSwitch: (_item, side, on) => {
      const one = sideOf(side)
      if (!one || busy) return
      setSaving(side.key)
      void change(
        side.bot,
        (host) => switchInMarket(host, one.item, on),
        "Couldn’t switch that.",
      ).finally(() => setSaving(undefined))
    },
    onRemove: (_item, side) => {
      const one = sideOf(side)
      if (one) show({ on: "remove", item: one.item, bot: side.bot })
    },
    onOwn: () => show(several ? { on: "bots" } : { on: "own", for: bots }),
    onBack,
    top,
  })
  const mark = useKeptScroll(JSON.stringify(at))
  const hasFoot = view.dock !== undefined
  useLayoutEffect(() => onFoot?.(hasFoot), [hasFoot, onFoot])
  const who = (to: Bot[]) => (several ? `For ${named(to)}` : undefined)

  return (
    <MarketPictures value={pictureOf} screens={screenOf}>
      <span ref={mark} hidden />
      {ready
        .filter(
          (mate) =>
            mate.held.added?.jobs.some((job) => job.state === "adding") ||
            (at.on === "downloads" && canFill(mate, "canvases")),
        )
        .map((mate) => (
          <JobWatch
            key={mate.bot.id}
            host={mate.host}
            interval={
              mate.held.added?.jobs.some((job) => job.state === "adding") ? MARKET_JOB_MS : 5_000
            }
            onHeard={(now, at) => heard(mate, now, at)}
            onMissed={(at) =>
              keepMarket(marketKey(mate.host), (was) =>
                at >= (was.jobsAt ?? 0) ? { jobsAt: at, jobsMissed: true } : {},
              )
            }
          />
        ))}
      {view.body}
      <input
        ref={importer}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ""
          if (file) void importFile(file, importTo)
        }}
      />
      <InSlot slot={slots.dock}>{view.dock}</InSlot>
      <InSlot slot={slots.over}>
        {view.over}
        <Presence>
          {sheet && sheet.on !== "remove" && (
            <BottomSheet
              key={`${sheet.on} ${sheet.on === "signin" ? sheet.bot.id : ""} ${"item" in sheet ? sheet.item?.id : ""}`}
              label={
                "item" in sheet && sheet.item
                  ? sheet.item.name
                  : sheet.on === "bots" && sheet.file
                    ? "Import a canvas file"
                    : "Your own server"
              }
              onClose={close}
            >
              {sheet.on === "bots" ? (
                <BotsSheet
                  title={
                    sheet.item
                      ? `Add ${sheet.item.name}`
                      : sheet.file
                        ? "Import a canvas file"
                        : "Your own server"
                  }
                  choices={choicesFor(sheet.item, sheet.file)}
                  onClose={close}
                  onPick={(to) => {
                    close()
                    if (sheet.item) void begin(sheet.item, to)
                    else if (sheet.file) pickFile(to)
                    else show({ on: "own", for: to })
                  }}
                />
              ) : sheet.on === "own" ? (
                <OwnServerSheet
                  first=""
                  who={who(sheet.for)}
                  busy={busy}
                  onClose={close}
                  onAdd={(server) => void addOwn(server, sheet.for)}
                />
              ) : sheet.on === "needs" ? (
                <NeedsSheet
                  item={{ ...sheet.item, needs: allNeeds(Object.values(sheet.asked)) }}
                  who={who(sheet.for)}
                  onClose={close}
                  onAdd={(values) => {
                    close()
                    void start(sheet.item, sheet.for, {
                      values: (bot) =>
                        Object.fromEntries(
                          sheet.asked[bot.id].flatMap(({ name }) =>
                            values[name] === undefined ? [] : [[name, values[name]]],
                          ),
                        ),
                    })
                  }}
                />
              ) : sheet.on === "asks" ? (
                <AsksSheet
                  item={sheet.item}
                  who={who(sheet.for)}
                  asks={sheet.asks}
                  onAnswer={(yes) => {
                    close()
                    void allow(sheet.item, sheet.for, yes)
                  }}
                />
              ) : sheet.on === "scan" ? (
                <ScanSheet
                  item={sheet.item}
                  who={who(sheet.for)}
                  findings={sheet.job.findings}
                  refused={sheet.job.state === "refused"}
                  onClose={close}
                  onAnyway={() => {
                    close()
                    void start(sheet.item, sheet.for, { anyway: true })
                  }}
                />
              ) : (
                <SignIn
                  mate={mateOf(sheet.bot)}
                  item={sheet.item}
                  server={sheet.server}
                  who={who([sheet.bot])}
                  onClose={close}
                />
              )}
            </BottomSheet>
          )}
        </Presence>
        <Presence>
          {sheet?.on === "remove" && (
            <AskOnce
              title={
                several
                  ? `Remove ${sheet.item.name} from ${sheet.bot.name}?`
                  : `Remove ${sheet.item.name}?`
              }
              body={
                sheet.item.kind === "skill"
                  ? sheet.item.id.startsWith("own:skill/")
                    ? "It’s deleted from the bot’s host."
                    : `${sheet.bot.name} stops knowing it. You can add it again.`
                  : "Keys it was given stay on the host."
              }
              yes="Remove"
              no="Keep it"
              onYes={() => {
                close()
                const { item, bot } = sheet
                const last = all.filter((one) => one.item.id === item.id).length === 1
                void change(
                  bot,
                  (host) => removeFromMarket(host, item),
                  `Couldn’t remove ${item.name}.`,
                ).then((ok) => ok && last && isOwn(item.id) && at.on === "item" && onBack())
              }}
              onNo={close}
            />
          )}
        </Presence>
      </InSlot>
    </MarketPictures>
  )
}

/** Asks how one host's adds stand until none is under way, each host on a beat of its own. */
function JobWatch({
  host,
  interval,
  onHeard,
  onMissed,
}: {
  host: HostConnection
  interval: number
  onHeard: (jobs: MarketJob[], at: number) => Promise<void>
  onMissed: (at: number) => void
}) {
  const heard = useEffectEvent(onHeard)
  const missed = useEffectEvent(onMissed)
  useEffect(() => {
    let timer: number | undefined
    const stop = new AbortController()
    const tick = async () => {
      const at = nextMarketRead()
      try {
        const jobs = await readMarketJobs(host, stop.signal)
        if (!stop.signal.aborted) await heard(jobs, at)
      } catch {
        // Retain the last-known rows without claiming the progress is current.
        if (!stop.signal.aborted) missed(at)
      }
      if (!stop.signal.aborted) timer = window.setTimeout(() => void tick(), interval)
    }
    timer = window.setTimeout(() => void tick(), interval)
    return () => {
      stop.abort()
      window.clearTimeout(timer)
    }
  }, [host, interval])
  return null
}

/** One bot's sign-in to a server. */
function SignIn({
  mate,
  item,
  server,
  who,
  onClose,
}: {
  mate?: Mate
  item: MarketItem
  server: string
  who?: string
  onClose: () => void
}) {
  if (!mate) return null
  return (
    <McpSignIn
      botId={mate.bot.id}
      host={mate.host}
      item={item}
      server={server}
      who={who}
      onClose={onClose}
      onSignedIn={() => {
        onClose()
        void readAdded(mate.host)
        tell(`Signed in to ${item.name}`, "unlock")
      }}
    />
  )
}

/** The tab a listing's id belongs under, which says which hosts know it. */
function tabOfId(id: string): MarketTab {
  const kind = id.split(":")[0]
  return kind === "skill" || kind === "mcp" || kind === "plugin" || kind === "canvas"
    ? TAB_OF[kind]
    : "discover"
}

/** What several bots are asked for, each value once; one any of them must have is needed. */
function allNeeds(asked: Need[][]): Need[] {
  const all = new Map<string, Need>()
  for (const need of asked.flat()) {
    const was = all.get(need.name)
    if (!was || (was.optional && !need.optional)) all.set(need.name, need)
  }
  return [...all.values()]
}

/** Reads a listing in full and keeps it. */
async function readPage(host: HostConnection, id: string, signal?: AbortSignal) {
  const page = await readMarketItem(host, id, signal)
  keepMarket(marketKey(host), (was) => ({ pages: { ...was.pages, [id]: page } }))
  return page
}

/** The words once the typing has stopped. */
function useSettled(typed: string) {
  const [settled, setSettled] = useState(typed)
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(typed), typed ? MARKET_TYPING_MS : 0)
    return () => window.clearTimeout(timer)
  }, [typed])
  return settled
}

/**
 * The listings' pictures and a canvas's screenshots, a few at a time so a shelf of them never holds
 * up what is being read, each asked for once and let go with the place.
 */
function usePictures(hostFor: (id: string) => HostConnection | undefined): {
  pictureOf: PictureOf
  screenOf: ScreenOf
} {
  const askedOf = useRef(hostFor)
  useLayoutEffect(() => {
    askedOf.current = hostFor
  })
  const kept = useRef(new Map<string, Promise<string | undefined>>())
  useEffect(() => {
    const pictures = kept.current
    return () => {
      for (const one of pictures.values()) void one.then((src) => src && URL.revokeObjectURL(src))
      pictures.clear()
    }
  }, [])
  const queueRef = useRef({ running: 0, waiting: [] as (() => void)[] })
  const held = useCallback(
    (key: string, id: string, load: (host: HostConnection) => Promise<Blob>) => {
      const before = kept.current.get(key)
      if (before) return before
      const queue = queueRef.current
      const read = async () => {
        if (queue.running >= PICTURES_AT_ONCE)
          await new Promise<void>((go) => queue.waiting.push(go))
        queue.running += 1
        try {
          const host = askedOf.current(id)
          return host && URL.createObjectURL(await load(host))
        } catch {
          // No picture, or a host that couldn't get it: the listing keeps its glyph.
          return undefined
        } finally {
          queue.running -= 1
          queue.waiting.shift()?.()
        }
      }
      const picture = read()
      kept.current.set(key, picture)
      return picture
    },
    [],
  )
  return useMemo(
    () => ({
      pictureOf: (id, cover) =>
        held(`${cover ? "cover" : "icon"} ${id}`, id, (host) => marketPicture(host, id, cover)),
      screenOf: (id, number, theme) =>
        held(`screen ${number} ${theme} ${id}`, id, (host) =>
          marketScreen(host, id, number, theme),
        ),
    }),
    [held],
  )
}

/**
 * Puts each page back where it was left, so coming back from a listing lands on its row. The hub
 * opens every new address at its top first.
 */
function useKeptScroll(page: string) {
  const mark = useRef<HTMLSpanElement>(null)
  const kept = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    const scroller = mark.current?.closest("main")
    if (!scroller) return
    const places = kept.current
    scroller.scrollTop = places.get(page) ?? 0
    const note = () => places.set(page, scroller.scrollTop)
    scroller.addEventListener("scroll", note, { passive: true })
    return () => scroller.removeEventListener("scroll", note)
  }, [page])
  return mark
}
