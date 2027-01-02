/**
 * The marketplace's pages as every way in draws them: Storybook's over mock listings
 * (`market-screen.tsx`), a real bot's (`screens/market-place.tsx`) and Lineup's. It holds nothing of
 * its own but the layout, so what is read, added and asked for is the caller's.
 */
import { CheckIcon, UsersIcon } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"

import { Banner, Retry } from "./banner"
import type { Bot } from "./bots"
import { DownloadList, DownloadsButton, type DownloadRow } from "./market-downloads"
import { CoinFace } from "./coin-face"
import type { MarketItem, MarketTab, Shelf } from "./market-item"
import {
  AddedList,
  ItemPage,
  MarketBar,
  ImportCanvas,
  OwnServer,
  type AddedRow,
  type Side,
  type WaitingRow,
} from "./market-pages"
import {
  BotFilter,
  CoverPicks,
  InstalledStrip,
  KindTabs,
  MarketRow,
  RowGrid,
  ShelfBlock,
  type AddState,
  type InstalledTile,
} from "./market-parts"
import { OptionsMenu } from "./options-menu"
import { BackButton, HomeTitle } from "./page-frame"
import { Presence } from "./presence"
import { useDevice } from "./responsive"
import { SearchField } from "./search-field"
import { SheetRow } from "./sheets"
import { Skeleton } from "./skeleton"

const SEARCH_WORDS: Record<MarketTab, string> = {
  discover: "Search the marketplace",
  skills: "Search skills",
  mcp: "Search MCP servers",
  plugins: "Search plugins",
  canvases: "Search canvases",
}

export type MarketPage =
  | { on: "home" }
  | { on: "shelf"; title: string; items?: MarketItem[] }
  /** `whole` once the listing itself is read; until then the page has only what a row had. */
  | { on: "item"; item?: MarketItem; whole: boolean }
  | { on: "yours"; tab?: MarketTab; bot?: string }
  | { on: "downloads" }

/** Why nothing is drawn, in the host's words, and another go at it. */
export interface MarketFailure {
  said: string
  again: () => void
}

export interface MarketViewProps {
  /** The bots it adds to: one in Spotlight, every one in Lineup. */
  bots: Bot[]
  page: MarketPage
  tabs: readonly MarketTab[]
  tab: MarketTab
  onTab: (tab: MarketTab) => void
  query: string
  onQuery: (query: string) => void
  /** The tab's shelves, or nothing while they are read. */
  home?: { covers: MarketItem[]; shelves: Shelf[] }
  /** What the words found, or nothing while they are looked for. */
  found?: MarketItem[]
  failed?: MarketFailure
  /** What the bots have, or nothing until a host has said. */
  added?: AddedRow[]
  waiting: WaitingRow[]
  /** The host can take a server no source lists. */
  own: boolean
  /** A host can take a canvas file. */
  imports: boolean
  onImport: () => void
  stateOf: (item: MarketItem) => AddState
  onOpen: (item: MarketItem) => void
  onAdd: (item: MarketItem) => void
  onShelf: (shelf: Shelf) => void
  onYours: () => void
  downloads?: DownloadRow[]
  downloadsLoading?: boolean
  downloadsUnavailable?: boolean
  onDownloads?: () => void
  onSwitch: (item: MarketItem, side: Side, on: boolean) => void
  /** Takes something off one bot. */
  onRemove: (item: MarketItem, side: Side) => void
  onOwn: () => void
  onBack: () => void
  /** A phone's bar: the menu and the title. */
  top?: (title: ReactNode, end: ReactNode) => ReactNode
}

/** A title over a page the host can't fill: the host's reason, or that it has no marketplace. */
export function MarketNote({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <Frame width="max-w-[1080px]">
      {title}
      <p className="text-muted-foreground">{children}</p>
    </Frame>
  )
}

function Frame({ width, children }: { width: string; children: ReactNode }) {
  const phone = useDevice() === "phone"
  return (
    <div className={phone ? "" : "px-8 pt-6 pb-12"}>
      <div className={`@container mx-auto w-full ${width}`}>
        <div className="flex flex-col gap-5">{children}</div>
      </div>
    </div>
  )
}

// oxlint-disable-next-line react/only-export-components
export function useMarketView(props: MarketViewProps) {
  const { bots, page, tab, query, added, waiting, own, stateOf, onAdd, onBack } = props
  const phone = useDevice() === "phone"
  const several = bots.length > 1
  // What Installed is narrowed to, kept while a listing opened from it is read.
  const askedKind = page.on === "yours" ? page.tab : undefined
  const askedBot = page.on === "yours" ? page.bot : undefined
  const [kind, setKind] = useState<MarketTab>(askedKind ?? "discover")
  const [who, setWho] = useState<string | undefined>(askedBot)
  useEffect(() => {
    if (askedKind) setKind(askedKind)
  }, [askedKind])
  useEffect(() => {
    if (askedBot) setWho(askedBot)
  }, [askedBot])
  const only = several ? bots.find((bot) => bot.id === who) : undefined
  const [choosing, setChoosing] = useState(false)
  const botButton = useRef<HTMLButtonElement>(null)
  const sidesOf = (id: string) => added?.find((row) => row.item.id === id)?.sides ?? []
  const ownersOf = (id: string) => {
    const has = new Set(sidesOf(id).map((side) => side.bot.id))
    return bots.filter((bot) => has.has(bot.id))
  }

  const rows = (mixed: boolean, covered?: boolean) => (item: MarketItem) => (
    <MarketRow
      key={item.id}
      item={item}
      mixed={mixed}
      covered={covered}
      state={stateOf(item)}
      owners={several ? ownersOf(item.id) : undefined}
      onOpen={() => props.onOpen(item)}
      onAdd={() => onAdd(item)}
    />
  )
  const search = (
    <SearchField
      value={query}
      onChange={props.onQuery}
      label={SEARCH_WORDS[tab]}
      className={
        phone
          ? "h-12 border-transparent bg-popover shadow-lg ring-1 ring-border dark:bg-popover"
          : "w-[min(380px,45%)] border-transparent bg-muted dark:bg-muted"
      }
    />
  )
  const downloads = props.downloads ?? []
  const active = downloads.filter(
    ({ job, unavailable }) => job.state === "adding" && !unavailable,
  ).length
  const failed = downloads.filter(({ job }) => job.state === "failed").length
  const downloadButton = props.onDownloads && (
    <DownloadsButton active={active} failed={failed} onOpen={props.onDownloads} />
  )
  const ownServer = own && <OwnServer onClick={props.onOwn} />
  const importer = props.imports && <ImportCanvas onClick={props.onImport} />
  const failure = props.failed && (
    <Banner action={<Retry onRetry={async () => props.failed?.again()} />}>
      {props.failed.said}
    </Banner>
  )
  const reading = <Skeleton count={6} label="Reading the marketplace" />

  const tiles = (): InstalledTile[] => {
    const waits = new Map(waiting.map((row) => [row.item.id, row.item]))
    const has = (added ?? []).map((row) => row.item)
    const items = [...waits.values(), ...has.filter((item) => !waits.has(item.id))]
    return items.map((item) => ({
      item,
      waits: waits.has(item.id),
      owners: several ? ownersOf(item.id) : undefined,
    }))
  }

  const browse = () => {
    const words = query.trim()
    if (words) {
      if (!props.found) return failure ?? reading
      if (props.found.length) return <RowGrid>{props.found.map(rows(tab === "discover"))}</RowGrid>
      return (
        <div className="flex flex-col gap-4">
          <p className="py-6 text-muted-foreground">Nothing matches “{words}”.</p>
          {(tab === "mcp" || tab === "discover") && ownServer}
          {tab === "canvases" && importer}
        </div>
      )
    }
    const { home } = props
    const installed = tab === "discover" ? tiles() : []
    return (
      <>
        {tab === "mcp" && ownServer}
        {tab === "canvases" && importer}
        {installed.length > 0 && (
          <InstalledStrip tiles={installed} onOpen={props.onOpen} onAll={props.onYours} />
        )}
        {home ? (
          <>
            {home.covers.length > 0 && (
              <CoverPicks items={home.covers} onOpen={props.onOpen} row={rows(true, true)} />
            )}
            {home.shelves.map((shelf) => (
              <ShelfBlock
                key={shelf.id}
                shelf={shelf}
                onOpen={() => props.onShelf(shelf)}
                row={rows(tab === "discover")}
              />
            ))}
          </>
        ) : (
          (failure ?? reading)
        )}
      </>
    )
  }

  const kinds = (at: MarketTab, onTab: (tab: MarketTab) => void) =>
    props.tabs.length > 2 && <KindTabs tabs={props.tabs} tab={at} onTab={onTab} />

  const home = () => {
    const { top } = props
    const title = <HomeTitle title="Marketplace" />
    return (
      <>
        {top ? (
          top(title, null)
        ) : (
          <div className="flex items-center gap-3">
            {title}
            <div className="flex min-w-0 flex-1 justify-end">{search}</div>
            {downloadButton}
          </div>
        )}
        {kinds(tab, props.onTab)}
        <div key={tab} className="m-loaded flex flex-col gap-6">
          {browse()}
        </div>
      </>
    )
  }

  /** A page past the home: its Back beside its title on a wide screen, over it on a phone. */
  const titled = (title: string, children: ReactNode, end?: ReactNode) => (
    <>
      <div className={phone ? "flex items-center gap-3 pt-3" : "-ml-3 flex items-center gap-1"}>
        {!phone && <BackButton to="Marketplace" onClick={onBack} />}
        <div className="min-w-0 flex-1">
          <HomeTitle title={title} />
        </div>
        {end}
      </div>
      {children}
    </>
  )

  const content = () => {
    if (page.on === "item") {
      const { item } = page
      if (!item) return titled("", failure ?? <Skeleton count={3} label="Reading it" />)
      return (
        <ItemPage
          key={item.id}
          item={item}
          reading={!page.whole && !failure}
          failure={failure}
          sides={sidesOf(item.id)}
          add={several ? `Add ${item.name} to your bots` : `Add to ${bots[0].name}`}
          state={stateOf(item)}
          onBack={onBack}
          onAdd={() => onAdd(item)}
          onSwitch={(side, on) => props.onSwitch(item, side, on)}
          onRemove={(side) => props.onRemove(item, side)}
        />
      )
    }
    if (page.on === "shelf")
      return titled(
        page.title,
        page.items ? <RowGrid>{page.items.map(rows(false))}</RowGrid> : (failure ?? reading),
      )
    if (page.on === "downloads")
      return titled(
        "Downloads",
        <DownloadList
          rows={downloads}
          loading={props.downloadsLoading}
          unavailable={props.downloadsUnavailable}
        />,
      )
    if (page.on === "yours")
      return titled(
        "Installed",
        <>
          {kinds(kind, setKind)}
          {!added && !waiting.length ? (
            <>
              {failure ?? <Skeleton count={4} label="Reading what is installed" />}
              {ownServer}
            </>
          ) : (
            <AddedList
              rows={added ?? []}
              waiting={waiting}
              tab={kind}
              bots={bots}
              only={only}
              own={ownServer}
              onOpen={props.onOpen}
              onSwitch={props.onSwitch}
            />
          )}
        </>,
        several && <BotFilter ref={botButton} bot={only} onClick={() => setChoosing(!choosing)} />,
      )
    return home()
  }

  // A page read as a column stays one; a page of rows takes the width there is.
  const width =
    page.on === "yours" || (page.on === "item" && phone)
      ? "max-w-[672px]"
      : page.on === "item"
        ? "max-w-[960px]"
        : "max-w-[1080px]"
  const dock =
    page.on === "home" && phone ? (
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">{search}</div>
        {downloadButton}
      </div>
    ) : page.on !== "downloads" && page.on !== "home" && active > 0 ? (
      <div className="flex justify-end">{downloadButton}</div>
    ) : undefined

  return {
    head: phone && page.on !== "home" ? <MarketBar onBack={onBack} /> : undefined,
    body: (
      <Frame key={page.on} width={width}>
        {content()}
      </Frame>
    ),
    over: (
      <Presence>
        {choosing && page.on === "yours" && (
          <OptionsMenu
            label="Installed on"
            title="Installed on"
            anchor={botButton}
            onClose={() => setChoosing(false)}
          >
            {[undefined, ...bots].map((bot) => (
              <SheetRow
                key={bot?.id ?? ""}
                {...(bot
                  ? { lead: <CoinFace coin={bot} size={36} cue={false} />, title: bot.name }
                  : { icon: UsersIcon, title: "All bots" })}
                end={bot === only && <CheckIcon className="size-4.5" aria-label="Shown now" />}
                onClick={() => {
                  setChoosing(false)
                  setWho(bot?.id)
                }}
              />
            ))}
          </OptionsMenu>
        )}
      </Presence>
    ),
    dock: dock ? <div className="mx-auto max-w-[672px] px-4 pb-3">{dock}</div> : undefined,
  }
}
