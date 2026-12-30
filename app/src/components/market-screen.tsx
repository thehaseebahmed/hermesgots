/**
 * The Marketplace, as its spec draws it (`docs/specs/marketplace.md`): the place skills, MCP servers
 * and Hermes plugins are found, read and added to a bot. Browsing and
 * reading are pages; only a short step (a key, a sign-in, a server of your own) is a sheet. The pages
 * are the real screen's own (`market-view.tsx`), over mock listings.
 */
import { KeyRoundIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { botById, type Bot } from "./bots"
import { Hub, Toast } from "./hub"
import {
  ADDED,
  COVER_PICKS,
  CREATIVE,
  M,
  REFUSED,
  SCAN_FINDINGS,
  SHELVES,
  searchMarket,
} from "./market-data"
import type { DownloadRow } from "./market-downloads"
import type { MarketItem, MarketTab } from "./market-item"
import {
  AsksSheet,
  BotsSheet,
  NeedsSheet,
  OwnServerSheet,
  ScanSheet,
  SignInSheet,
} from "./market-sheets"
import { MarketNote, useMarketView, type MarketPage } from "./market-view"
import { HomeTitle, PhoneTop } from "./page-frame"
import { Presence } from "./presence"
import { useDevice } from "./responsive"
import { BottomSheet } from "./sheets"

export type MarketStart =
  | "discover"
  | "skills"
  | "mcp"
  | "plugins"
  | "canvases"
  | "shelf"
  | "search"
  | "nomatch"
  | "loading"
  | "nohost"
  | "skill"
  | "server"
  | "plugin"
  | "canvas"
  | "adding"
  | "added"
  | "key"
  | "signin"
  | "scan"
  | "refused"
  | "asks"
  | "custom"
  | "command"
  | "yours"
  | "empty"
  | "lineup"
  | "bots"
  | "everywhere"
  | "installed"
  | "failed"
  | "downloads"
  | "download-empty"
  | "download-active"

type Sheet =
  | { on: "bots"; item?: MarketItem }
  | { on: "needs" | "signin" | "scan" | "refused" | "asks"; item: MarketItem }
  | { on: "own"; first: string }

const hermes = botById("hermes")
const scout = botById("scout")
const courier = botById("courier")
const LINEUP: readonly MarketStart[] = [
  "lineup",
  "bots",
  "everywhere",
  "installed",
  "failed",
  "downloads",
]
const HOME: MarketPage = { on: "home" }
const TABS: MarketTab[] = ["discover", "skills", "mcp", "plugins", "canvases"]

const FIRST_TAB: Partial<Record<MarketStart, MarketTab>> = {
  skills: "skills",
  mcp: "mcp",
  plugins: "plugins",
  canvases: "canvases",
  "download-active": "canvases",
  nomatch: "mcp",
  custom: "mcp",
  command: "mcp",
}

const listing = (item: MarketItem): MarketPage => ({ on: "item", item, whole: true })
const FIRST_PAGE: Partial<Record<MarketStart, MarketPage>> = {
  shelf: { on: "shelf", title: CREATIVE.title, items: CREATIVE.items },
  skill: listing(M.brainstorming),
  server: listing(M.linear),
  plugin: listing(M.homeassistant),
  canvas: listing(M.habits),
  adding: listing(M.flashcards),
  added: listing(M.flashcards),
  key: listing(M.homeassistant),
  signin: listing(M.linear),
  scan: listing(M.scanned),
  refused: listing(M.scanned),
  asks: listing(M.security),
  yours: { on: "yours" },
  empty: { on: "yours" },
  everywhere: listing(M.todoist),
  installed: { on: "yours" },
  failed: listing(M.todoist),
  downloads: { on: "downloads" },
  "download-empty": { on: "downloads" },
}

const FIRST_SHEET: Partial<Record<MarketStart, Sheet>> = {
  key: { on: "needs", item: M.homeassistant },
  signin: { on: "signin", item: M.linear },
  scan: { on: "scan", item: M.scanned },
  refused: { on: "refused", item: M.scanned },
  asks: { on: "asks", item: M.security },
  custom: { on: "own", first: "https://mcp.granola.ai/mcp" },
  bots: { on: "bots", item: M.linear },
  command: { on: "own", first: "npx -y @modelcontextprotocol/server-memory" },
}

interface Has {
  item: MarketItem
  bot: Bot
}

/** A server's failure, as long as Hermes gives them. */
const DIDNT_START =
  "Couldn’t connect: 502 Bad Gateway from https://mcp.todoist.example/mcp after 3 tries. The server closed the connection before it answered."

/** How long the mock's host takes to add something. */
const ADDING_MS = 1200

export function MarketScreen({ start = "discover" }: { start?: MarketStart }) {
  const several = LINEUP.includes(start)
  const bots = several ? [hermes, scout, courier] : [hermes]
  const bot = bots[0]
  const [tab, setTab] = useState<MarketTab>(FIRST_TAB[start] ?? "discover")
  const [query, setQuery] = useState(
    start === "search" ? "github" : start === "nomatch" ? "mainframe" : "",
  )
  // The pages opened over the marketplace's home, so Back returns to the one before.
  const [pages, setPages] = useState<MarketPage[]>(FIRST_PAGE[start] ? [FIRST_PAGE[start]] : [])
  const [sheet, setSheet] = useState<Sheet | undefined>(FIRST_SHEET[start])
  const [has, setHas] = useState<Has[]>(() =>
    (start === "empty" ? [] : start === "added" ? [M.flashcards, ...ADDED] : ADDED).flatMap(
      // In Lineup some are on one bot, some on two and some on all three.
      (item, at) => bots.slice(0, (at % 3) + 1).map((one) => ({ item, bot: one })),
    ),
  )
  const [waiting, setWaiting] = useState(
    start === "yours" || start === "installed" ? M.notion : undefined,
  )
  const [off, setOff] = useState<string[]>([M.reddit.id])
  const [adding, setAdding] = useState(start === "adding" ? M.flashcards.id : "")
  const [toast, setToast] = useState(start === "added" ? `Added to ${bot.name}` : "")

  const page = pages.at(-1) ?? HOME
  const open = (next: MarketPage) => setPages((now) => [...now, next])
  const close = () => setSheet(undefined)

  const finish = (item: MarketItem, to: Bot[] = bots.slice(0, 1)) => {
    close()
    setAdding(item.id)
    setTimeout(() => {
      setHas((now) => [...to.map((one) => ({ item, bot: one })), ...now])
      setWaiting((now) => (now?.id === item.id ? undefined : now))
      setAdding("")
      setToast(`Added to ${to.map((one) => one.name).join(" and ")}`)
    }, ADDING_MS)
  }
  const add = (item: MarketItem) => {
    if (several) return setSheet({ on: "bots", item })
    if (item === M.scanned) return setSheet({ on: "scan", item })
    if (item.needs) return setSheet({ on: "needs", item })
    if (item.signIn) return setSheet({ on: "signin", item })
    finish(item)
  }

  const phone = useDevice() === "phone"
  const title = <HomeTitle title="Marketplace" />
  const top = phone
    ? (words: ReactNode, end: ReactNode) => <PhoneTop end={end}>{words}</PhoneTop>
    : undefined
  const rows = [...new Set(has.map((one) => one.item))].map((item) => ({
    item,
    sides: has
      .filter((one) => one.item === item)
      .map((one) => ({
        key: item.id,
        bot: one.bot,
        on: !off.includes(item.id),
        ...(start === "failed" && item === M.todoist ? { trouble: DIDNT_START } : {}),
      })),
  }))
  const sample = (
    item: MarketItem,
    owner: Bot,
    state: "adding" | "added" | "failed",
    facts: DownloadRow["job"]["download"],
    reason?: string,
  ): DownloadRow => ({
    key: `${owner.id}:${item.id}`,
    item,
    bot: owner,
    job: { id: item.id, state, findings: [], asks: [], restart: false, download: facts, reason },
    retry: state === "failed" ? () => setToast("Retry requested") : undefined,
  })
  const canvas = (id: string, name: string, canvasMark: string): MarketItem => ({
    id: `canvas:${id}`,
    name,
    canvasMark,
    kind: "canvas",
    does: "",
    by: "Gots Gallery",
  })
  const downloads =
    start === "downloads" || start === "download-active"
      ? [
          sample(canvas("roam", "Roam", "🌍"), bots[0], "adding", {
            phase: "downloading",
            total: 8 * 1024 * 1024,
            received: 5 * 1024 * 1024,
          }),
          sample(canvas("kitchen-studio", "Kitchen Studio", "🍋"), bots.at(-1)!, "adding", {
            phase: "verifying",
          }),
          ...(start === "downloads"
            ? [
                sample(canvas("recall", "Recall", "⚡"), scout, "adding", {
                  phase: "downloading",
                  total: 4 * 1024 * 1024,
                  received: 1024 * 1024,
                }),
                sample(
                  canvas("time-capsule", "Time Capsule", "⌛"),
                  scout,
                  "failed",
                  undefined,
                  "The Gallery couldn’t be reached.",
                ),
                sample(M.habits, bots[0], "added", undefined),
                sample(canvas("balloon-pop", "Balloon Pop", "🎈"), scout, "added", undefined),
                sample(
                  canvas("bubble-orchestra", "Bubble Orchestra", "🫧"),
                  courier,
                  "added",
                  undefined,
                ),
              ]
            : []),
        ]
      : []
  const view = useMarketView({
    bots,
    page,
    tabs: TABS,
    tab,
    onTab: setTab,
    query,
    onQuery: setQuery,
    home:
      start === "loading"
        ? undefined
        : { covers: tab === "discover" ? COVER_PICKS : [], shelves: SHELVES[tab] },
    found: searchMarket(query, tab),
    added: rows,
    waiting: waiting
      ? [
          {
            key: waiting.id,
            item: waiting,
            bot: bots.at(-1)!,
            icon: KeyRoundIcon,
            line: "Waiting for you to sign in",
            action: "Sign in",
            onAct: () => setSheet({ on: "signin", item: waiting }),
          },
        ]
      : [],
    own: true,
    imports: true,
    onImport: () => setToast("Imported. It runs locked down until you trust it."),
    stateOf: (item) =>
      adding === item.id ||
      downloads.some((row) => row.item.id === item.id && row.job.state === "adding")
        ? "adding"
        : has.filter((one) => one.item.id === item.id).length === bots.length
          ? "added"
          : "open",
    onOpen: (item) => open(listing(item)),
    onAdd: add,
    onShelf: (shelf) => open({ on: "shelf", title: shelf.title, items: shelf.items }),
    onYours: () => open({ on: "yours" }),
    downloads,
    onDownloads: () => open({ on: "downloads" }),
    onSwitch: (_item, { key }, on) =>
      setOff((now) => (on ? now.filter((id) => id !== key) : [...now, key])),
    onOwn: () => setSheet(several ? { on: "bots" } : { on: "own", first: "" }),
    onRemove: (item, side) =>
      setHas((now) => now.filter((one) => one.item.id !== item.id || one.bot !== side.bot)),
    onBack: () => setPages((now) => now.slice(0, -1)),
    top,
  })
  const nohost = start === "nohost"

  return (
    <Hub
      bot={bot}
      lineup={several}
      place={null}
      noRow
      bare={phone}
      wide="scroll"
      head={view.head}
      dock={nohost ? undefined : view.dock}
      over={
        <>
          {view.over}
          <Presence>
            {sheet && (
              <BottomSheet
                label={"item" in sheet && sheet.item ? `Add ${sheet.item.name}` : "Your own server"}
                onClose={close}
              >
                {sheet.on === "bots" ? (
                  <BotsSheet
                    title={sheet.item ? `Add ${sheet.item.name}` : "Your own server"}
                    choices={bots.map((one) => ({
                      bot: one,
                      ...(has.some((had) => had.item === sheet.item && had.bot === one)
                        ? { why: "Has it" }
                        : {}),
                    }))}
                    onClose={close}
                    onPick={(to) =>
                      sheet.item ? finish(sheet.item, to) : setSheet({ on: "own", first: "" })
                    }
                  />
                ) : sheet.on === "own" ? (
                  <OwnServerSheet
                    first={sheet.first}
                    onClose={close}
                    onAdd={() => {
                      close()
                      setToast(`Added to ${bot.name}`)
                    }}
                  />
                ) : sheet.on === "needs" ? (
                  <NeedsSheet item={sheet.item} onClose={close} onAdd={() => finish(sheet.item)} />
                ) : sheet.on === "signin" ? (
                  <SignInSheet
                    item={sheet.item}
                    site={sheet.item.signIn ?? ""}
                    onClose={close}
                    onGo={() => finish(sheet.item)}
                  />
                ) : sheet.on === "asks" ? (
                  <AsksSheet
                    item={sheet.item}
                    asks={["Take the place of a tool Hermes has"]}
                    onAnswer={() => finish(sheet.item)}
                  />
                ) : (
                  <ScanSheet
                    item={sheet.item}
                    findings={sheet.on === "scan" ? SCAN_FINDINGS : REFUSED}
                    refused={sheet.on === "refused"}
                    onClose={close}
                    onAnyway={() => finish(sheet.item)}
                  />
                )}
              </BottomSheet>
            )}
          </Presence>
          {toast && <Toast>{toast}</Toast>}
        </>
      }
    >
      {nohost ? (
        <MarketNote title={top ? top(title, null) : title}>
          {bot.name}’s host can’t add from the marketplace yet.
        </MarketNote>
      ) : (
        view.body
      )}
    </Hub>
  )
}
