import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react"
import { useLiveQuery } from "dexie-react-hooks"
import {
  CrosshairIcon,
  FrameIcon,
  ImportIcon,
  LayoutGridIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  PencilIcon,
} from "lucide-react"
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router"

import { ChatBody } from "@/chat-next/chat-body"
import { callable } from "@/chat-next/route"
import { BackButton } from "@/components/back-button"
import {
  CanvasConsentDialog,
  CanvasOptions,
  ForeignBanner,
  useCanvasConsent,
} from "@/components/canvas-consent"
import { CanvasGallery } from "@/components/canvas-gallery"
import { CanvasMenu } from "@/components/canvas-menu"
import { importNote } from "@/lib/canvas-transfer"
import { CanvasMark } from "@/components/canvas-mark"
import { EmptyPane } from "@/components/empty-pane"
import { Banner, Refusal } from "@/components/banner"
import { CanvasPointsProvider, type CanvasPoints } from "@/components/chat/canvas-points"
import { BarMenu } from "@/components/chat/bar-menu"
import { ChatHeader } from "@/components/chat/chat-header"
import { useChatSurface } from "@/components/chat/chat-actions"
import { BotPicker } from "@/components/chat/bot-picker"
import { ChatComposer } from "@/components/chat/chat-composer"
import { EmptyChatState } from "@/components/chat/empty-states"
import { PreviewerProvider } from "@/components/chat/previewer"
import { UsageSheet } from "@/components/chat/usage-sheet"
import { acknowledgeRead } from "@/lib/read-state"
import { useReadPoint } from "@/lib/read-point"
import { hasNews } from "@/lib/session-work"
import { exitOnSecondBack, setBackGuard } from "@/lib/native"
import { plainPress, depth, useNav } from "@/lib/nav"
import { useListScroll } from "@/lib/list-scroll"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { failed, type RefusalHold } from "@/lib/refusal"
import { GalleryUpdateBanner } from "@/components/canvas-update"
import { quietly } from "@/lib/report"
import { useRefusal, useSaidRefusal } from "@/lib/use-refusal"
import { useSectionBot } from "@/lib/use-section-bot"
import { awayLine } from "@/lib/away"
import { barLine } from "@/lib/bar-line"
import { hostAnswered } from "@/lib/hermes"
import { bridgeHandler, dataChanged, foreignOpen, pointWatch } from "@/lib/canvas-bridge"
import { onSwept } from "@/lib/canvas-sweep"
import { openCanvas, useCanvasOpened } from "@/lib/canvas-open"
import { STANDALONE, standsAlone } from "@/lib/canvas-shortcut"
import { canvasCss, canvasCssKey } from "@/lib/canvas-css"
import { useCanvasChatHidden } from "@/lib/canvas-chat"
import {
  canvasDocument,
  canvasLibraryPlan,
  readScroll,
  themeTokens,
  type CanvasLibrarySource,
  type CanvasMode,
} from "@/lib/canvas-document"
import { librarySource, loadLibraries } from "@/lib/canvas-library-sources"
import { keepPoint, takePoint } from "@/lib/canvas-point-pick"
import { WIDGET_CREATE_PROMPT } from "@/lib/canvas-widget"
import {
  approveBuild,
  callCanvasCall,
  canvasReader,
  deleteCanvas,
  grantCanvasTool,
  hasVersion,
  importCanvasFile,
  refreshCanvas,
  refreshCanvases,
  startCanvas,
  stopBuild,
  updateCanvas,
  useCanvas,
  useCanvasBuilds,
  useCanvasRecord,
  useCanvases,
  writeCanvasData,
  type Canvas,
  type CanvasChanges,
} from "@/lib/canvases"
import {
  db,
  listEnabledProfiles,
  saveChatFilter,
  type Attachment,
  type ModelChoice,
  type Profile,
} from "@/lib/db"
import { usePluginFeature, usePluginFeatureOn, usePluginVersion } from "@/lib/features"
import { BuildPlanCard } from "@/components/chat/session-cards"
import { Chip, ChipRow } from "@/components/chip"
import { ItemRow, ItemSearch, ROW_BOX, RowList, rowLine } from "@/components/item-list"
import { CHATS_SEARCH_FIELD_ID, ListFoot } from "@/components/list-foot"
import { SearchField } from "@/components/search-field"
import { filterByFuzzy } from "@/lib/fuzzy"
import { useXLarge } from "@/lib/media"
import { itemToOpen, useCanvasPane, useSplitWide, type FeaturePane } from "@/lib/pane"
import {
  CANVAS_FILTERS,
  CANVAS_NEW_PATH,
  CANVAS_PATH,
  emptyOf,
  inNameOrder,
  keepsCanvas,
} from "@/lib/canvas-list"
import { useChatFilter } from "@/lib/use-chat-filter"
import { CanvasBuildsLane, CanvasBuildsView } from "@/components/canvas-builds"
import { PAGE_BODY, COLUMN, COMPOSER_SLOT, HEADER_BUTTON } from "@/lib/layout"
import { draftKey } from "@/lib/drafts"
import { chosenOf, storedPick } from "@/lib/model-pick"
import { dictationHint } from "@/lib/dictation-hint"
import { cn } from "@/lib/utils"
import type { CanvasPoint } from "@/lib/point-marker"
import { openExternal } from "@/lib/native"
import { isNative } from "@/lib/platform"
import { useOnline } from "@/lib/online"
import { useDark } from "@/lib/theme"
import { BUILDING_ACTIVITY, formatRelative } from "@/lib/format"
import { tell } from "@/lib/tell"
import { useNow } from "@/lib/threads"

/**
 * The two Canvas routes: `/canvas` lists every bot's pages beside the prompt that makes one, and
 * `/canvas/:id` draws one page in a sandboxed frame (ADR 0114).
 */

/**
 * How many row-shaped skeletons a list on its way is drawn as: enough to fill a phone's screen once,
 * so the shape does not jump when the rows land.
 */
const SKELETONS = 6

/**
 * The chat beside the page at a display's width: the house's 412px lane, so the page keeps at least
 * 400px of the item pane the two share (see `useSplitWide`). It wears no edge of its own — the page's
 * own inset is the seam, and a rule down the lane was a second line around the same gap.
 */
const CHAT_SIDE = "flex min-h-0 w-103 shrink-0 flex-col"

/** `min-h-0` lets the column shrink, so the chat's body scrolls and the column does not. */
const CHAT_LANE = "flex min-h-0 flex-1 flex-col"

/** What a page that asks for no library is drawn with: nothing, and no state to wait for. */
const NO_LIBRARIES: Record<string, CanvasLibrarySource> = {}

/**
 * The flow's own open: the reader picked this canvas on Canvas's own screens. A press meant for a new
 * tab opens nothing here, since this tab stays where it is.
 */
const openedBy = (id: string) => (event: MouseEvent<HTMLAnchorElement>) => {
  if (plainPress(event)) openCanvas(id)
}

/**
 * A canvas in the list: the app's list row, as Code's sessions and the dated lists draw theirs — the
 * canvas's own mark on a 40px disc with its bot's face on the corner, its name, one line saying where
 * it is (the bot that holds it, or what its build is doing) and how long since it moved at the row's
 * end (ADR 0234). A row rather than a tile: a list is scanned by name, and a canvas's picture is a
 * thumbnail on its record that no list draws.
 */
function CanvasRow({
  canvas,
  bot,
  now,
  unread = false,
  replace = false,
}: {
  canvas: Canvas
  /** The bot whose plugin holds it, whose face stands on the row's disc. */
  bot?: Profile
  now: number
  /** Newer than the point this device has read it to: the row wears the app's dot. */
  unread?: boolean
  /**
   * Whether the press takes this canvas's place rather than a step of its own: beside the list lane
   * the item swapped in is the lane's, so back is the list's own and no rung is kept per canvas.
   */
  replace?: boolean
}) {
  // A build the host is running is what the row's line says, whatever page sits under it: the page a
  // reader would open is the one being written. A build whose plan waits for an approval is the one
  // state a reader has to answer, so it is the row's warning.
  const building = Boolean(canvas.build)
  const waiting = Boolean(canvas.build?.wait)
  // The canvas the lane stands beside: the reader picked it here, and the row says which one the
  // item lane is holding (ADR 0130).
  const opened = useCanvasOpened(canvas.id)
  const age = canvas.at ? formatRelative(canvas.at, now) : ""
  const line = waiting ? (
    "Waiting for your OK"
  ) : building ? (
    <>
      Building… <Spinner className="size-3 shrink-0" aria-hidden />
    </>
  ) : canvas.version > 0 ? (
    rowLine(bot?.name)
  ) : (
    BUILDING_ACTIVITY
  )
  return (
    <ItemRow
      icon={<CanvasMark mark={canvas.mark} />}
      tone={waiting ? "warning" : "muted"}
      {...(bot ? { botId: bot.botId, botName: bot.name } : {})}
      title={canvas.title}
      line={line}
      warn={waiting}
      when={age}
      unread={unread}
      pinned={canvas.pinned}
      selected={opened}
      link={{ to: `/canvas/${canvas.id}`, replace, onClick: openedBy(canvas.id) }}
    />
  )
}

/** A row's place, held while the list is read: the disc, the name and the line under it, on the
 * row's own bleed so nothing shifts when the rows land. */
function CanvasRowSkeleton() {
  return (
    <li aria-hidden>
      <div className={ROW_BOX}>
        <Skeleton className="size-10 shrink-0 rounded-full" />
        <div className="flex flex-1 flex-col gap-2 pt-1">
          <Skeleton className="h-3.5 w-1/2" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      </div>
    </li>
  )
}

/**
 * The Canvas route at `/canvas`: the list on a phone, and beside a list lane the item the lane holds —
 * the canvas the reader opened last, or the screen that makes one where there is none (ADR 0130,
 * ADR 0234).
 */
export function CanvasPage() {
  if (!useCanvasPane()) return <CanvasList />
  return <CanvasOpen />
}

/** The list kept on screen beside what it opened (see `useCanvasPane`). */
export function CanvasPane({ pane }: { pane: FeaturePane }) {
  return <CanvasList pane={pane} />
}

/**
 * The item lane's own screen at `/canvas`: the canvas the reader opened last, and where there is none,
 * the screen that makes one — a replacement, so the lane is never blank and back never returns to an
 * address that only asked for an item.
 */
function CanvasOpen() {
  const { canvases, loaded } = useCanvases()
  if (!loaded) return null
  const first = itemToOpen(
    "canvas",
    canvases.map((canvas) => canvas.id),
  )
  return <Navigate to={first ? `/canvas/${first}` : CANVAS_NEW_PATH} replace />
}

/**
 * New canvas, as a screen of its own at `/canvas/new` (ADR 0234): the third of the family New chat
 * and New session belong to, and drawn the same way — the bot's face and its greeting, the bot picked
 * above the composer, and the composer at the foot, which is the one a canvas's own chat wears. A
 * reader who starts a canvas and a reader who edits one press the same field, in the same place. The
 * list's New opens it, and at the split widths it stands in the item lane beside the list whose foot
 * asked for it (ADR 0230).
 *
 * Back is the list: the press a reader makes to think again returns them to where the canvas would
 * have been listed, and never leaves the app from under a field that wrote nothing. Beside the list
 * there is no way back to draw, since the list is already on screen.
 */
export function CanvasNew() {
  const beside = Boolean(useCanvasPane())
  const { up } = useNav()
  const step = useCallback(() => {
    up(CANVAS_PATH)
    return true
  }, [up])
  useEffect(() => setBackGuard(step), [step])
  return (
    <div data-new-canvas className="relative flex min-h-0 flex-1 flex-col">
      <ChatHeader
        title="New canvas"
        // The screen is its list's item rather than a page one rung down: its title is a screen's own
        // heading, at the list's step (ADR 0230).
        heading
        listStep
        leading={
          beside ? undefined : <BackButton label="Back to Canvas" onClick={step} floating />
        }
      />
      <CanvasStart beside={beside} />
    </div>
  )
}

/**
 * The screen's own surface: the bot's face over the composer that starts the canvas, as New chat and
 * New session draw theirs. The composer is the canvas's own (`ChatComposer`) — not the plain one a
 * non-chat surface takes — so the field, its `+` menu, its files, its model pill and its refusals are
 * the ones the canvas's chat has, and a reader moves between starting a canvas and editing it without
 * the field changing under them.
 *
 * A start is the canvas's own send: the words and the files go to `startCanvas`, which mints the
 * canvas and queues its first build on the host. The composer hands both back if the host refuses,
 * so nothing typed or picked is lost before its own sentence has been said.
 */
function CanvasStart({ beside }: { beside: boolean }) {
  const navigate = useNavigate()
  const { unsupported } = useCanvases()
  const { profile, pick } = useSectionBot("canvas")
  // The section's bot is a bot this device holds, so a host that can't hold canvases is the one thing
  // that stops it — said once: beside the list, the list says it (ADR 0234).
  const blocked = profile ? unsupported[profile.id] : undefined
  // The host's answer about its attachments route, which decides whether a staged file is saved on
  // the host or has to ride the first turn inline — the same answer the composer's `+` menu asks
  // before it offers, read from the same cache.
  const filesFeature = usePluginFeature(profile, "attachments")
  const [starting, setStarting] = useState(false)
  const [modelChoice, setModelChoice] = useState<ModelChoice>()

  const create = async (text: string, attachments: Attachment[]) => {
    if (!profile || !text.trim() || starting) return
    setStarting(true)
    try {
      const started = await startCanvas(profile, text.trim(), {
        // The pill's pick where the reader made one, else the bot's own default, which is what a
        // start queued before the pill existed ran with.
        choice: chosenOf(modelChoice) ?? profile.modelChoice,
        attachments,
        uploads: filesFeature === "yes",
      })
      // The canvas's own address, not its chat's: the page's screen decides which screen a canvas
      // opens on (a phone sends a canvas with no page to its chat from there), so only one screen
      // owns that rule (ADR 0130). A start is the flow's open too (ADR 0151), and it replaces this
      // screen's address: back leaves the empty form rather than returning to it.
      openCanvas(started.id)
      navigate(`/canvas/${started.id}`, { replace: true })
    } finally {
      setStarting(false)
    }
  }

  if (!profile) return <EmptyChatState configured={false} />
  const reachable = callable(profile)
  return (
    <>
      <EmptyChatState
        botId={profile.botId}
        configured={reachable}
        {...(!beside && blocked ? { hint: blocked } : {})}
      />
      <div data-slot="composer-slot" data-toast-above className={COMPOSER_SLOT}>
        <div className={cn(COLUMN, "flex flex-nowrap items-center gap-2 pb-2")}>
          <BotPicker profile={profile} onPick={(bot) => pick(bot.id)} />
        </div>
        {reachable && (
          <ChatComposer
            bot={profile}
            mentionable={{ bot: profile }}
            // The device keeps a draft per key, so the canvas start's words are its own: a canvas is
            // started from its list, never from a chat, and `new:canvas:<bot>` is no key a chat uses.
            draftKey={draftKey(undefined, `canvas:${profile.id}`)}
            modelChoice={modelChoice}
            onChooseModel={(choice) => setModelChoice(storedPick(choice))}
            dictationHint={dictationHint({})}
            busy={false}
            disabled={starting}
            canSteer={false}
            subagents={0}
            onSend={create}
            onQueue={create}
            onSteer={create}
            onStop={() => false}
          />
        )}
      </div>
    </>
  )
}

/**
 * Every canvas, as rows: the app's one list anatomy, narrowed by the bar's pills and one search field,
 * and ordered by name (ADR 0234). Beside a list lane this is the list alone; on a phone it is the
 * screen, and its foot opens the screen that makes one.
 */
function CanvasList({ pane }: { pane?: FeaturePane }) {
  const navigate = useNavigate()
  // The list's place, so a canvas opened from it leaves the reader where they were (ADR 0257).
  const scroller = useListScroll("canvas")
  const { canvases, loaded, unsupported } = useCanvases()
  const { profile } = useSectionBot("canvas")
  const now = useNow()
  const readPoint = useReadPoint()
  const [starting, setStarting] = useState(false)
  // Every bot's canvases are one list, so each row names its own bot: the corner's face and the name
  // on its line are the record's, never the section picker's.
  const profiles = useLiveQuery(
    async () => new Map((await listEnabledProfiles()).map((bot) => [bot.id, bot])),
    [],
  )
  // The pill this device keeps for this list, read against the pills it draws (ADR 0193).
  const pill = useChatFilter(CANVAS_PATH, CANVAS_FILTERS)
  const kept = canvases.filter((canvas) => keepsCanvas(pill, canvas))
  // From the laptop width up the list has room for the field in its bar, and the screen draws none of
  // its own above the rows then: one field at each width (ADR 0145). The foot's circle opens the same
  // field, so while it stands the one above the rows is laid down and the two are never both there.
  const wide = useXLarge()
  const [search, setSearch] = useState("")
  const [footSearch, setFootSearch] = useState(false)
  const shown = filterByFuzzy(kept, search, (canvas) => [
    canvas.title,
    profiles?.get(canvas.profileId)?.name,
  ])
  // The pill narrows first and the words narrow what it kept, so a pill that holds nothing says its
  // own sentence and a pill whose rows the words miss says the search's.
  const empty = kept.length === 0 ? emptyOf(pill) : shown.length === 0 ? "No canvases match." : null
  const importable = usePluginFeatureOn(profile, "canvas_transfer")
  const browsable = usePluginFeatureOn(profile, "canvas_gallery")
  const [gallery, setGallery] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const blocked = profile ? unsupported[profile.id] : undefined

  const importHold = useRefusal(profile?.id)

  /** A canvas read from a file the reader picked, made on the section's bot (`canvas_transfer`). */
  const bring = async (file: File | undefined) => {
    if (!profile || !file || starting) return
    setStarting(true)
    let made: Awaited<ReturnType<typeof importCanvasFile>> | undefined
    try {
      await importHold.write("import the canvas", async () => {
        made = await importCanvasFile(profile, file)
      })
    } finally {
      setStarting(false)
      if (picker.current) picker.current.value = ""
    }
    if (!made) return
    const note = importNote(made.unmetTools)
    if (note) tell.info(note)
    arrived(made.canvas.id)
  }

  const arrived = (id: string) => {
    openCanvas(id)
    navigate(`/canvas/${id}`)
  }

  return (
    <div ref={scroller} data-canvas-list className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <ChatHeader
        pinned
        heading
        title="Canvas"
        lab
        below={
          // The pills stand under the title at every width, pinned with it, so a long list is
          // filtered without scrolling back up to reach them (ADR 0145, 0193). From the laptop width
          // up the field stands above them, in the slot a bot's chat list puts it in.
          <div className="flex flex-col gap-2">
            {wide && (
              <SearchField
                id={CHATS_SEARCH_FIELD_ID}
                value={search}
                onChange={setSearch}
                label="Search canvases"
              />
            )}
            <ChipRow label="Filter canvases">
              {CANVAS_FILTERS.map(({ key, label }) => (
                <Chip
                  key={key}
                  active={pill === key}
                  onClick={() =>
                    void saveChatFilter(CANVAS_PATH, key).catch(quietly("Saving the filter"))
                  }
                >
                  {label}
                </Chip>
              ))}
            </ChipRow>
          </div>
        }
        actions={
          <>
            {importable && (
              <input
                ref={picker}
                type="file"
                accept=".json,application/json"
                hidden
                data-canvas-import-file
                onChange={(event) => void bring(event.target.files?.[0])}
              />
            )}
            {/* One door rather than one per action: Gallery and Import are rows of the bar's `…`,
                each offered only where the host advertises the route it takes (ADR 0196). */}
            {(browsable || importable) && (
              <BarMenu
                label="Canvas options"
                above={[
                  ...(browsable
                    ? [
                        {
                          id: "gallery",
                          label: "Gallery",
                          icon: LayoutGridIcon,
                          onSelect: () => setGallery(true),
                        },
                      ]
                    : []),
                  ...(importable
                    ? [
                        {
                          id: "import",
                          label: "Import a canvas",
                          icon: ImportIcon,
                          onSelect: () => picker.current?.click(),
                        },
                      ]
                    : []),
                ]}
              />
            )}
          </>
        }
      />
      {gallery && profile && (
        <CanvasGallery
          onClose={() => setGallery(false)}
          profile={profile}
          onInstalled={(made) => {
            setGallery(false)
            arrived(made.id)
          }}
        />
      )}

      <div
        className={cn(
          PAGE_BODY,
          "flex flex-col gap-4 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))] md:pt-10",
        )}
      >
        <Refusal hold={importHold} />
        {/* What the section's bot said of itself, where it couldn't answer for its canvases or its
            plugin holds none: the list draws the copy this device kept either way, and a reader is
            told why it may be behind rather than reading "No canvases yet" as the truth. */}
        {blocked && <p className="text-center text-sm text-muted-foreground">{blocked}</p>}

        <section className="flex flex-col gap-4">
          {/* Below the laptop width the field stands above the rows: the bar has no room for it
              there, and the foot's circle is the same field one press away. */}
          {!wide && canvases.length > 0 && !footSearch && (
            <ItemSearch value={search} onChange={setSearch} label="Search canvases" />
          )}
          {/* A pill that keeps nothing says its own sentence, so a reader can tell a list that is
              empty from one their filter emptied. A record still on its way says so instead. */}
          {shown.length === 0 &&
            !blocked &&
            (loaded ? (
              <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p>
            ) : (
              // A list still being read is drawn as the rows it will hold rather than as a word: the
              // screen is the same shape a moment later, so nothing jumps when they land.
              <>
                <p className="sr-only">{LOADING}</p>
                <RowList aria-hidden>
                  {Array.from({ length: SKELETONS }, (_, index) => (
                    <CanvasRowSkeleton key={index} />
                  ))}
                </RowList>
              </>
            ))}
          {shown.length > 0 && (
            <RowList data-canvas-rows aria-label="Canvases">
              {inNameOrder(shown).map((canvas) => (
                <li key={canvas.id}>
                  <CanvasRow
                    canvas={canvas}
                    bot={profiles?.get(canvas.profileId)}
                    now={now}
                    unread={hasNews(canvas.at, readPoint(canvas.id))}
                    replace={Boolean(pane)}
                  />
                </li>
              ))}
            </RowList>
          )}
        </section>
      </div>

      <ListFoot
        searchable={!wide}
        query={search}
        onQueryChange={setSearch}
        searchOpen={footSearch}
        onSearchOpenChange={setFootSearch}
        searchLabel="Search canvases"
        onNew={() => navigate(CANVAS_NEW_PATH)}
        newLabel="New canvas"
      />
    </div>
  )
}

/**
 * Where the page was last left: the page is unmounted while the reader is on the edit screen, so the
 * position has to outlive the screen that heard it (ADR 0130). One canvas is on screen at a
 * time, so one slot is the whole of it — the id it belongs to and the position it was left at.
 * Module-level for that reason alone.
 */
let leftAt = { id: "", at: 0 }

/** Where the page of `id` was left, which is no position for a canvas this slot isn't holding. */
const scrollOf = (id: string) => (leftAt.id === id ? leftAt.at : 0)

/** The words both screens use for a canvas no bot holds any more. */
const GONE = "This canvas is gone. Its bot doesn't hold one by that name."

/**
 * What the reader is told when the canvas they were on was named by no one: another device deleted
 * it. It names no canvas, since the record it is about has just left the store.
 */
const ELSEWHERE = "This canvas was deleted on another device."

/** What both screens say of a canvas whose page isn't here and whose bot can't be asked for it. */
const APART = "This canvas isn't on this device, and its bot isn't answering."

/** The line both screens draw while nothing of the canvas can be drawn yet. */
const LOADING = "Loading…"

/**
 * The head's small word for a read that has been out long enough to mean it: a dot and "Syncing", in
 * the line's own way of saying its other facts, and no spinner — the page under it was drawn from
 * this device's copy, so nothing here is busy, and a turning mark over a finished page claims more
 * than it knows. The store keeps the delay and whether it is owed, so mounting this is the whole of
 * the news: a read that answers at once never gets it mounted.
 */
function ReadingMark() {
  return (
    <>
      <span aria-hidden>·</span>
      <span data-canvas-reading role="status" className="shrink-0">
        Syncing
      </span>
    </>
  )
}

/**
 * What both a canvas's screens say of a host this device can't reach, read one way for both: a device
 * with no network can't reach the host either, and is told so in its own words (ADR 0071) rather than
 * being told its bot is down.
 */
function useAway(away: boolean) {
  const online = useOnline()
  const awayNow = away || !online
  return { awayNow, online, words: awayLine(awayNow, online) }
}

/**
 * Leaves a canvas another device deleted, from either screen (G5): a sweep answered without it, the
 * store called it gone and said why, and the screen that had it drawn lands on the Canvas list with
 * one toast. Once per canvas — the sweeps that follow say nothing more — and only for a canvas this
 * screen really drew, so a stale address that never had anything here says its GONE line instead,
 * and a canvas the reader deleted from its own options leaves by that path's own words.
 */
function useLeftElsewhere(id: string, canvas: Canvas | undefined, elsewhere: boolean) {
  const navigate = useNavigate()
  // The canvas this screen was drawing, and the one it has already left: ids rather than flags, so
  // the same screens opening another canvas don't carry this one's departure with them.
  const drawing = useRef("")
  const left = useRef("")
  useEffect(() => {
    if (canvas) drawing.current = id
  }, [canvas, id])
  useEffect(() => {
    if (!elsewhere || drawing.current !== id || left.current === id) return
    left.current = id
    tell.info(ELSEWHERE)
    // A replacement, never a step: back would return to a canvas no bot holds.
    void navigate("/canvas", { replace: true })
  }, [id, elsewhere, navigate])
}

/**
 * What both of a canvas's screens answer through its options: the reader's answers about the tools a
 * page declared, the canvas's own record, and its removal. One home for the three, so the page and
 * the chat that is a phone's only screen of a canvas with no page cannot answer them differently —
 * and one place that says what a refusal looks like and where deleting leaves.
 */
function useCanvasManagement(id: string, hold: RefusalHold) {
  const navigate = useNavigate()

  /**
   * The reader's answer about a tool is kept on the host, and the host's canvas replaces the copy
   * the screen draws. A grant that couldn't be posted answers no — the page's own promise hears the
   * refusal rather than being retried on a permission the host never recorded. A host that answered
   * and refused said why (a version rewritten while the dialog was up no longer declares the tool),
   * and those words are held over the page; only a host that never landed answers no in silence.
   */
  const grant = async (tool: string, allow: boolean) => {
    try {
      await grantCanvasTool(id, tool, allow)
      return allow
    } catch (failure) {
      if (!hostAnswered(failure)) return false
      hold.refuse(failed(failure, "Couldn't allow that tool."))
      throw failure
    }
  }

  const update = async (changes: CanvasChanges) => {
    // A host that never answered already said so in `withHost`'s words; a refusal is this call's.
    // Either way it is thrown on, so the sheet keeps what was typed rather than closing on nothing.
    try {
      await updateCanvas(id, changes)
    } catch (failure) {
      if (hostAnswered(failure)) hold.refuse(failed(failure, "Couldn't change the canvas."))
      throw failure
    }
  }

  const remove = async () => {
    await deleteCanvas(id)
    // The canvas is gone, so the list is where the reader lands — from either screen, and in this
    // entry's place: stepping back would draw the canvas that was just deleted. What the delete says
    // in passing is the menu's, which is the one thing that asks and answers it (ADR 0130).
    void navigate("/canvas", { replace: true })
  }

  return { grant, update, remove }
}

/**
 * The head both canvas screens wear (ADR 0130). A title the record hasn't answered for yet is still
 * "Canvas", since the address may name one this device hasn't read.
 *
 * What leads the row is decided here rather than by either of the screens. Where the Canvas list
 * stands beside the item — the split widths — the list is already the head's left, so nothing leads
 * and a control back to it would be the list answering itself. On a phone the page leads back to the
 * list, which is the rung above it; the chat leads onto the page once it has one, and to the list
 * where it has none. The title is the options door on either screen, and the caller's actions stand
 * at the row's end — the page's Edit, left of the marks (ADR 0234).
 */
function CanvasHead({
  canvas,
  profile,
  away,
  online,
  reading,
  missing,
  optionsOpen,
  onOpenOptions,
  leaveLabel,
  onLeave,
  standalone = false,
  actions,
}: {
  canvas: Canvas | undefined
  profile: Profile | undefined
  /** The host could not be reached: the line is that sentence, and nothing else (G5). */
  away: boolean
  /** The device has a network, which is what tells a dead host from a dead device. */
  online: boolean
  /** Whether a read for this canvas is out, from `useCanvas` or `useCanvasRecord`. */
  reading: boolean
  /** Whether the canvas is one no bot holds, where there is nothing left to read. */
  missing: boolean
  /** Whether the canvas's options are on screen, which the title's control says it opens. */
  optionsOpen: boolean
  /** The title's press: the options' only door, on either screen (ADR 0130). */
  onOpenOptions: () => void
  /**
   * The screen's leading control, where it has one: the words it is called by and the step it takes.
   * A caller that leaves them out leads with nothing where the bar stands whole, and with the drawer
   * where the sidebar is collapsed behind it — the list beside the item is what leads there.
   */
  leaveLabel?: string
  onLeave?: () => void
  /**
   * Whether this screen was opened from the canvas's own home-screen shortcut (ADR 0233): it stands
   * as an app of its own, so the bar leads with nothing — not a back control, and not the drawer's
   * door either.
   */
  standalone?: boolean
  actions: ReactNode
}) {
  const leadsBack = onLeave !== undefined
  // A mark for a read that is genuinely slow: a canvas that is gone has nothing to read, and a bot
  // that is away already says so in its own words.
  const marked = reading && !missing && !away
  const said = profile || marked
  // A build is the one thing a reader of a canvas may be waiting on, and it says itself alone: a plan
  // waiting on their OK in the warning ink, a build that is working with its spinner. The bot's name
  // stands only when nothing of the build is live (ADR 0130). No version is named anywhere: the page
  // is always the latest, and the host's versions are its own record (ADR 0232).
  const waiting = Boolean(canvas?.build?.wait)
  const building = Boolean(canvas?.build)
  const line = barLine({
    away,
    online,
    rest: waiting ? (
      <span data-canvas-waiting className="shrink-0 text-warning-ink">
        Waiting for your OK
      </span>
    ) : building ? (
      <>
        <span className="shrink-0">Building…</span>
        {/* The words are the announcement; the turning mark is the eye's. */}
        <Spinner className="size-3 shrink-0" aria-hidden />
      </>
    ) : said ? (
      <>
        {profile && <span className="truncate">{profile.name}</span>}
        {/* A read over a page this device's copy already drew is no reason to say the canvas is
            loading: it is a quiet mark in the line, shown only once the read has been out long
            enough to mean it. */}
        {marked ? <ReadingMark /> : null}
      </>
    ) : undefined,
  })
  return (
    <ChatHeader
      wide
      className="relative pb-2"
      leading={
        leadsBack ? (
          <BackButton label={leaveLabel ?? "Back to Canvas"} onClick={onLeave} />
        ) : undefined
      }
      leadingDoor={!standalone}
      // The subtitle's away sentence stays outside the control: a live region inside a button
      // becomes part of its name.
      onTitlePress={canvas ? onOpenOptions : undefined}
      title={
        canvas ? (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={optionsOpen}
            data-canvas-options-open
            // The press is the block's (`onTitlePress`), and the block is what a thumb is given; this
            // button is what a reader, a tab stop and a keyboard activate, and its own presses bubble.
            // It hugs its words, so the line under it begins where they end.
            className="flex w-full min-w-0 items-center text-left outline-none"
          >
            <span className="min-w-0 truncate">{canvas.title}</span>
          </button>
        ) : (
          "Canvas"
        )
      }
      // The canvas's line is asked of the bar's one rule (ADR 0196): away first, then the name and
      // quiet read mark this screen says when nothing is live. A node, because words alone cannot
      // carry the parts; the rule's away arm is still the bar's, not a copy.
      line={line}
      heading
      actions={actions}
    />
  )
}

type DrawnPage = { document?: string; error?: string } | null

/** The bar over a canvas's page: what it is drawing apart from the page itself, and its actions. */
function PageBar({ children, ...rest }: ComponentProps<"div">) {
  return (
    <div
      {...rest}
      className="mb-2 flex items-center gap-2 rounded-xl border bg-muted/60 py-1.5 pr-1.5 pl-3 text-sm"
    >
      {children}
    </div>
  )
}

/** A page bar's action, at the 44px a touch target keeps. */
const BAR_BUTTON = "h-11 rounded-lg"

function CanvasPagePane({
  canvas,
  drawn,
  escaped,
  banner,
  missing,
  awayNow,
  loaded,
  html,
  frameKey,
  frameAgain,
  shownDocument,
  frame,
  onFrameLoad,
  onCancelPick,
  onTrust,
  trustHold,
  gallery,
  standalone,
  stale,
  onReload,
}: {
  canvas: Canvas | undefined
  drawn: DrawnPage
  escaped: boolean
  /** The address asked for a point to be picked, and this is the page it can be picked on. */
  banner: boolean
  missing: boolean
  awayNow: boolean
  loaded: boolean
  html: string | undefined
  frameKey: string
  frameAgain: boolean
  shownDocument: string
  frame: RefObject<HTMLIFrameElement | null>
  onFrameLoad: () => void
  onCancelPick: () => void
  onTrust: () => Promise<unknown>
  /** The page's own refusal, which a trust the host refused is held in. */
  trustHold: RefusalHold
  /** Whether this bot advertises Gallery updates, and the plugin version it runs — which a
   * version's need of a newer one is judged by. */
  gallery: { updates: boolean; plugin: string | null }
  /**
   * Whether the screen stands as an app of its own — a canvas opened from its home-screen shortcut.
   * The page is then the whole screen: no inset of the app's, no border and no corner (ADR 0233).
   */
  standalone: boolean
  /** This device's rows moved under a page that doesn't listen for its data changing. */
  stale: boolean
  /** Draws the page again where the reader is, from the rows as they are now. */
  onReload: () => void
}) {
  // The page that isn't there yet says which of the three it is: the bot has not written the first
  // version — the only state in which a canvas has no page at all — this screen is still reading the
  // document of one that has, or the bot holding it isn't answering (ADR 0130).
  const line =
    awayNow && !html ? APART : loaded && canvas && !hasVersion(canvas) ? BUILDING_ACTIVITY : LOADING
  return (
    <div
      data-canvas-page
      className={cn(
        "relative flex min-h-0 flex-1 flex-col",
        // An app of its own takes the whole screen, edge to edge; any other canvas is a page within
        // the app's own gutters.
        !standalone && "px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:pt-2",
      )}
    >
      {banner ? (
        <PageBar data-point-banner>
          <CrosshairIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="flex-1">Tap an element on the page</span>
          <Button variant="ghost" size="sm" className={BAR_BUTTON} onClick={onCancelPick}>
            Cancel
          </Button>
        </PageBar>
      ) : null}
      {stale && !missing && drawn?.document ? (
        <Banner
          tone="info"
          className="mb-2"
          actionKind="button"
          action={
            <Button variant="outline" size="sm" type="button" data-canvas-reload onClick={onReload}>
              Reload
            </Button>
          }
        >
          <span data-canvas-stale>New data</span>
        </Banner>
      ) : null}
      {canvas?.foreign && !missing ? (
        <ForeignBanner canvas={canvas} hold={trustHold} onTrust={onTrust} />
      ) : null}
      {canvas?.source && !missing ? (
        <GalleryUpdateBanner
          canvas={canvas}
          enabled={gallery.updates && !awayNow}
          plugin={gallery.plugin}
          refusal={trustHold}
        />
      ) : null}
      {missing ? (
        <p className={cn(PAGE_BODY, "py-4 text-center text-sm text-muted-foreground")}>{GONE}</p>
      ) : drawn?.error ? (
        <p className={cn(PAGE_BODY, "py-4 text-sm text-muted-foreground")}>{drawn.error}</p>
      ) : escaped ? (
        <p className={cn(PAGE_BODY, "py-4 text-center text-sm text-muted-foreground")}>
          This page keeps trying to leave. Open it again from its chat.
        </p>
      ) : drawn?.document ? (
        <iframe
          ref={frame}
          key={frameAgain ? `${frameKey}:again` : frameKey}
          title={canvas?.title ?? "Canvas"}
          sandbox="allow-scripts"
          srcDoc={shownDocument}
          onLoad={onFrameLoad}
          className={cn(
            "min-h-0 w-full flex-1 bg-background",
            // An app of its own draws the page to the screen's edges, with no border or corner of
            // the app's round it (ADR 0233).
            !standalone && "rounded-2xl border",
          )}
          data-canvas-frame
        />
      ) : (
        <EmptyPane icon={FrameIcon} slot="canvas-empty">
          {line}
        </EmptyPane>
      )}
    </div>
  )
}

/**
 * A canvas address with the flag that says it stands as its own app, where it does: a canvas opened
 * from its home-screen shortcut keeps that standing as it moves between its page and its chat, and
 * as it arms a point on the page (ADR 0233).
 */
function standaloneAddress(path: string, standalone: boolean): string {
  if (!standalone) return path
  return `${path}${path.includes("?") ? "&" : "?"}${STANDALONE}=1`
}

/**
 * One canvas, drawn from its record's page — always the latest the host holds (ADR 0232) — with its
 * chat beside it on a wide screen and the header's Edit for the chat's own page on a phone.
 */
export function CanvasView() {
  const { id = "" } = useParams()
  const { back, up } = useNav()
  const navigate = useNavigate()
  // The address asks for a point to be picked on the page, and whether this page was opened from the
  // canvas's own home-screen shortcut: an app of its own, whose Android press leaves the app rather
  // than stepping into the one behind it (ADR 0233).
  const [params] = useSearchParams()
  const picking = params.get("point") === "1"
  const standalone = standsAlone(params)
  // A canvas opened from its own home-screen shortcut stands as an app of its own, so its press arms
  // the exit and never opens the app's menu; any other canvas steps as it always did (ADR 0233).
  useEffect(() => {
    return setBackGuard(standalone ? exitOnSecondBack : back())
  }, [back, standalone])
  // Whether the Canvas list stands beside this page: where it does, the list is the head's left, and a
  // control back to it would be the list answering itself. On a phone it is the one thing that leads.
  const pane = useCanvasPane()
  const { canvas, profile, missing, elsewhere, loaded, away, reading, sync } = useCanvas(id)
  useLeftElsewhere(id, canvas, elsewhere)
  // The canvas has been read here as of the record's own clock, which is what clears its row's dot —
  // and, through the account's read status, the dot on every other device.
  const seenAt = canvas?.at
  useEffect(() => {
    if (id && seenAt) acknowledgeRead(id, seenAt, profile?.id)
  }, [id, seenAt, profile?.id])
  const { awayNow, online } = useAway(away)
  // Whether this bot's host keeps a vault, which is what its options sheet offers the backup switch
  // on: a host from before it writes no notes, and a switch that writes nothing is a promise broken.
  const vaultable = usePluginFeatureOn(profile, "canvas_vault")
  const exportable = usePluginFeatureOn(profile, "canvas_transfer")
  // The same for the mark a pinned row draws (#1065): a host whose record has no field for one
  // offers no picker, rather than one whose every pick it would refuse.
  const markable = usePluginFeatureOn(profile, "canvas_mark")
  const updatable = usePluginFeatureOn(profile, "canvas_gallery_updates")
  const widgetable = usePluginFeatureOn(profile, "canvas_widgets")
  const hostPlugin = usePluginVersion(profile)?.version ?? null
  const dark = useDark()
  const mode: CanvasMode = dark ? "dark" : "light"
  // The page drawn is always the canvas's latest. The host keeps its versions, and the app shows
  // none of them (ADR 0232).
  const html = canvas?.html
  // A page from outside this bot is drawn under the tighter policy and opens links from a tap alone.
  const foreign = canvas?.foreign === true
  // A canvas opened from its own shortcut stands as an app of its own, so no chat lane stands beside
  // its page whatever the display's width (ADR 0233).
  const wide = useSplitWide() && !standalone
  // The chat beside the page is the third pane, and the reader may fold it away from the head. The
  // choice is this device's (`lib/canvas-chat.ts`), and the control stays either way, since it is the
  // only door back to a lane that is gone.
  const [chatHidden, toggleChat] = useCanvasChatHidden()
  // The first version is what makes there be a page at all, so it is also what there is to point at.
  const versioned = hasVersion(canvas)
  // How many times the frame has been drawn for this version (a document that left is drawn again),
  // and whether that one redraw was already spent.
  const [escapedFor, setEscapedFor] = useState("")
  const [optionsOpen, setOptionsOpen] = useState(false)
  const frame = useRef<HTMLIFrameElement>(null)
  // The page's classes compiled, kept with the version they were compiled for: an answer that lands
  // after the screen has moved to another version is no CSS to draw with, and no CSS at all keeps
  // the frame off the page until there is one.
  const [compiled, setCompiled] = useState<{ key: string; css: string } | null>(null)
  const canvasId = canvas?.id
  const version = canvas?.version
  const cssKey = canvasId && version !== undefined ? canvasCssKey(canvasId, version) : null
  const css = compiled && compiled.key === cssKey ? compiled.css : null
  useEffect(() => {
    if (!canvasId || version === undefined || !html) return
    const key = canvasCssKey(canvasId, version)
    let live = true
    void canvasCss(canvasId, version, html).then(
      (value) => {
        if (live) setCompiled({ key, css: value })
      },
      // A page whose classes couldn't be compiled is still a page: it is drawn with its own
      // `<style>` and the app's tokens, as a canvas was before any of its classes were compiled.
      () => {
        if (live) setCompiled({ key, css: "" })
      },
    )
    return () => {
      live = false
    }
  }, [canvasId, version, html])

  // The sources the page's own asks are answered with, kept with the page they were fetched for: a
  // page drawn from another page's sources would be a page naming a library it never got. The asks
  // are read off the markup, so a page asking for nothing fetches nothing at all, and no library is
  // fetched for a page that never named it.
  const plan = useMemo(() => (html ? canvasLibraryPlan(html) : []), [html])
  const [sources, setSources] = useState<{
    html: string
    libraries: Record<string, CanvasLibrarySource>
  } | null>(null)
  // A page that asks for nothing has its sources already: drawing it must not wait on a fetch that
  // has nothing to fetch, which is the common case and would otherwise paint the placeholder first.
  const libraries =
    sources && sources.html === html
      ? sources.libraries
      : html && plan.length === 0
        ? NO_LIBRARIES
        : null
  useEffect(() => {
    if (!html || plan.length === 0) return
    let live = true
    void loadLibraries(plan, librarySource).then((loaded) => {
      if (live) setSources({ html, libraries: loaded })
    })
    return () => {
      live = false
    }
  }, [html, plan])

  // The document at a position, built once for every draw: the reader's page, and the page drawn
  // again where they left it.
  const documentAt = useCallback(
    (scroll: number) => {
      // Both halves have to be in hand before the frame is given anything: a page drawn with its
      // classes missing, or with an ask still waiting on its source, is a page drawn twice.
      if (!html || css === null || libraries === null) return null
      try {
        return {
          document: canvasDocument(html, {
            mode,
            tokens: themeTokens(readTheme()),
            css,
            libraries,
            scroll,
            foreign,
            native: isNative(),
          }),
        }
      } catch {
        return { error: "This canvas can't be drawn: its document has no head." }
      }
    },
    [html, mode, css, libraries, foreign],
  )
  const drawn: DrawnPage = useMemo(
    // Where this canvas was left, read when the document is built and never per scroll: a scroll is
    // news for the next draw, not a reason to draw again.
    () => documentAt(scrollOf(id)),
    [documentAt, id],
  )

  // The page says where it has been scrolled to, and only this screen's own frame is heard: a message
  // from any other window is not the canvas talking.
  useEffect(() => {
    const hear = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return
      const at = readScroll(event.data)
      if (at === null) return
      leftAt = { id, at }
    }
    window.addEventListener("message", hear)
    return () => window.removeEventListener("message", hear)
  }, [id])

  // The reader's answers about the canvas are the same two on either screen, so they are read from
  // one place: the options sheet and the page's own consent. The marks and the delete are the one
  // menu both heads carry (G9).
  const refusal = useRefusal(id)
  const { grant, update, remove } = useCanvasManagement(id, refusal)
  const consent = useCanvasConsent(grant)
  // The banner is the phone's: a wide screen draws the chat beside the page, so nothing needs
  // pointing here (ADR 0130) — and a canvas with no page has nothing to point at.
  const banner = picking && versioned && !wide && !missing
  // The bridge is registered once per canvas, so the ask is read through a ref: a new ask must not
  // re-register the listener under a running page. The device's copy is read at call time from the
  // store, so a read landing never re-registers it either.
  const askRef = useRef(consent.ask)
  askRef.current = consent.ask

  // Pointing, through the bridge (ADR 0114): the chat's composer arms the page through this, and the
  // element the page answers reaches the composer's chip by the bridge's own listener — so nothing but
  // this screen's frame is heard. The listeners are held for the screen's life rather than a render's,
  // so one press is one arm, and the page is let go only once the last listener has gone.
  const answers = useRef(new Set<(point: CanvasPoint) => void>())
  const tellPage = (watch: boolean) => {
    frame.current?.contentWindow?.postMessage(pointWatch(watch), "*")
  }
  const points = useMemo<CanvasPoints>(
    () => ({
      listen(answer) {
        answers.current.add(answer)
        tellPage(true)
        return () => {
          answers.current.delete(answer)
          if (!answers.current.size) tellPage(false)
        }
      },
      answer(point) {
        for (const answer of [...answers.current]) answer(point)
      },
    }),
    [],
  )
  /**
   * A version or a mode redraws the frame as a whole new document, and one that was never told is not
   * listening: the page says when its own half has run, and an arm still owed — a press waiting for a
   * tap — is told to that page. A message posted at the redraw instead would reach a window whose
   * script had not run yet.
   */
  const ready = () => {
    if (answers.current.size) tellPage(true)
  }

  /** The reader changing their mind: back to the chat they came from, with nothing kept for it. */
  const cancelPick = () =>
    void navigate(standaloneAddress(`/canvas/${id}/edit`, standalone), { replace: true })
  /**
   * A point asked for by the address, picked on the page and carried back to the chat that asked for
   * it. The arm goes through this screen's own `listen` — the same arm the chat beside the page uses —
   * so the page outlines the element under the finger, a tap answers it, and an arm posted before the
   * page's script ran is said again when the page says it is ready. The answer is kept for the chat
   * (one trip only) and the address becomes the chat's own, replacing this one so back never returns
   * to a page that was only ever a visit.
   *
   * A wide screen has the chat beside the page, so nothing needs pointing from here, and a canvas with
   * no page has nothing to point at: both replace the address with what it would have been without the
   * ask, so an old link leaves no banner waiting over a page that isn't there.
   */
  useEffect(() => {
    if (!picking) return
    if (wide) {
      void navigate(standaloneAddress(`/canvas/${id}`, standalone), { replace: true })
      return
    }
    // A canvas with no version is already answered by the edit address below: it has no page to arm.
    if (!versioned) return
    return points.listen((point) => {
      keepPoint(id, point)
      void navigate(standaloneAddress(`/canvas/${id}/edit`, standalone), { replace: true })
    })
  }, [picking, wide, versioned, id, navigate, points, standalone])

  // A page that leaves the document it was drawn from — `location` to an outside URL, or a reload —
  // is refused by the app's own `frame-src 'self'`, and the browser leaves its error page in the
  // frame. The same version is drawn again where the reader is: the refusal is the boundary, and
  // this keeps them on their page inside it. A load of the document already shown is the page's own
  // doing, since React gives each document one load; one redraw per version and then words, so a
  // page that leaves on every load is not redrawn at the frame's pace for ever.
  const frameKey = `${canvas?.id}:${canvas?.version}:${mode}:${foreign}`
  const [redrawn, setRedrawn] = useState<{ key: string; document: string } | null>(null)
  // A reload the reader asked for, or that a first sweep owed a page drawn from no rows: the same
  // version again at their position, its count in the frame's key so an identical document still
  // makes a new frame.
  const [reloaded, setReloaded] = useState<{ key: string; document: string; count: number } | null>(
    null,
  )
  // This device's rows moved under a page that doesn't listen for them (below).
  const [stale, setStale] = useState(false)
  const loads = useRef({ document: "", count: 0 })
  const drawnDocument = drawn?.document ?? ""
  const shownDocument =
    redrawn?.key === frameKey
      ? redrawn.document
      : reloaded?.key === frameKey
        ? reloaded.document
        : drawnDocument
  const drawKey = reloaded?.key === frameKey ? `${frameKey}:${reloaded.count}` : frameKey
  // The document, not the key, is what starts the redraw and the give-up words afresh: a host may
  // reuse a version number, and the same document drawn again is not a page that left.
  useEffect(() => {
    setRedrawn(null)
    setReloaded(null)
    setStale(false)
    setEscapedFor("")
  }, [drawnDocument])
  const escaped = escapedFor === frameKey
  const frameLoaded = () => {
    if (loads.current.document !== shownDocument) {
      loads.current = { document: shownDocument, count: 1 }
      return
    }
    loads.current.count += 1
    if (loads.current.count === 1 || !shownDocument) return
    if (redrawn?.key === frameKey) return setEscapedFor(frameKey)
    // A new frame is what draws the page again — the same version, at the reader's own position.
    const document = documentAt(scrollOf(id))?.document ?? ""
    loads.current = { document, count: 0 }
    setRedrawn({ key: frameKey, document })
  }

  // Whether the page on screen listens for its data changing (`canvas.data.onChange`): the epoch it
  // asked under, held against the frame it was drawn in, so a page drawn since that never asked is not
  // taken for one that did. The frame's token is written as it commits, before its script can run.
  const frameToken = useMemo(() => ({ drawKey, shownDocument }), [drawKey, shownDocument])
  const shownFrame = useRef(frameToken)
  useLayoutEffect(() => {
    shownFrame.current = frameToken
  }, [frameToken])
  const watching = useRef<{ epoch: string; frame: typeof frameToken } | null>(null)
  const reload = () => {
    const document = documentAt(scrollOf(id))?.document ?? ""
    if (!document) return
    loads.current = { document, count: 0 }
    // An escape's redraw would otherwise stay in front of the reload, drawn from where it was taken.
    setRedrawn(null)
    setReloaded((held) => ({ key: frameKey, document, count: (held?.count ?? 0) + 1 }))
    setStale(false)
  }
  const reloadRef = useRef(reload)
  useEffect(() => {
    reloadRef.current = reload
  })
  // A sweep that changed this canvas's rows: a page listening is told which collections, a page drawn
  // before this device held any row is drawn again (it read nothing, so the reader loses nothing), and
  // any other page gets the bar — redrawing it under the reader would throw away what they were doing.
  // Two bots may hold canvases by one id, so the sweep has to be this bot's.
  const profileId = profile?.id
  useEffect(
    () =>
      onSwept((swept) => {
        if (swept.id !== id || swept.profileId !== profileId || !swept.collections.length) return
        const listener = watching.current
        const page = frame.current?.contentWindow
        if (listener && listener.frame === shownFrame.current && page) {
          page.postMessage(dataChanged(listener.epoch, swept.collections), "*")
          return
        }
        if (swept.first) reloadRef.current()
        else setStale(true)
      }),
    [id, profileId],
  )

  // The page's own data and its calls through the app: a data read this device can answer is the
  // reader's, which answers from the copy it holds — a `query` is the one it hands to the host — and a
  // data write goes to the host's one route (ADR 0113); the host's four reads are asked freely, and a
  // declared tool's call waits here while the reader is asked (ADR 0114).
  useEffect(() => {
    const hear = bridgeHandler({
      frame: () => frame.current?.contentWindow ?? null,
      read: canvasReader(id),
      write: (call) => writeCanvasData(id, call),
      call: (call) => callCanvasCall(id, call),
      consent: (tool) => askRef.current(tool),
      // A link the reader tapped opens in the platform's browser, never in this frame.
      open: (url) => openExternal(url),
      // A foreign page's link opens only from the reader's tap in its own frame (ADR 0178).
      mayOpen: foreign ? () => foreignOpen(frame.current) : () => true,
      point: (point) => points.answer(point),
      ready,
      watch: (epoch) => {
        watching.current = { epoch, frame: shownFrame.current }
      },
    })
    window.addEventListener("message", hear)
    return () => window.removeEventListener("message", hear)
  }, [id, points, foreign])

  // A canvas with no page has nothing to draw: on a phone its own address is replaced by the
  // edit one — a replacement, never a push, so back cannot land here and be sent there again
  // (ADR 0130). A wide screen keeps the lane, which is already where a canvas is built, and a
  // redirect there would chase its own address for ever.
  if (canvas && !versioned && !wide)
    return <Navigate to={standaloneAddress(`/canvas/${id}/edit`, standalone)} replace />

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* One head over the item pane, and the page under it: the list lane stands beside this one, so
          a head inside it would be a second bar over the rows. A display wide enough for three draws
          the chat beside the page, whose words are this canvas's own, so there is nothing to flip to
          there (ADR 0130); a canvas no bot holds has no chat to open, and no Edit either. */}
      <div className={standalone ? undefined : cn(COLUMN, "pt-2")}>
        <Refusal hold={refusal} className="mb-2" />
      </div>
      {/* A canvas opened from its own home-screen shortcut is the page alone: no head stands over it,
          and nothing of the app's is drawn round it (ADR 0233). */}
      {standalone ? null : (
        <CanvasHead
          canvas={canvas}
          profile={profile}
          away={awayNow}
          online={online}
          reading={reading}
          missing={missing}
          optionsOpen={optionsOpen}
          onOpenOptions={() => setOptionsOpen(true)}
          // A phone's page is a rung below the list, and its head leads back to it; beside the lane the
          // list already stands there, so the head leads with nothing (ADR 0130, amended 2026-12-08).
          {...(pane ? {} : { leaveLabel: "Back to Canvas", onLeave: () => up("/canvas") })}
          actions={
            // The canvas's chat, where this screen draws none beside it, and then the canvas's marks
            // (G7, G9): the page's head carries Edit to the left of its `…`, because the chat head *is*
            // the chat and has nothing to lead to (ADR 0234). At a display's width the chat already
            // stands beside the page, so that swap has nowhere to lead — and the pane standing there
            // instead is folded by the icon pair the sidebar's own collapse wears, turned inward.
            <>
              {wide ? (
                <Button
                  variant="outline"
                  size="icon-lg"
                  className={HEADER_BUTTON}
                  aria-label={chatHidden ? "Show chat" : "Hide chat"}
                  aria-expanded={!chatHidden}
                  data-canvas-chat-toggle
                  onClick={toggleChat}
                >
                  {chatHidden ? <PanelRightOpenIcon /> : <PanelRightCloseIcon />}
                </Button>
              ) : canvas && !missing ? (
                <Button
                  variant="outline"
                  size="icon-lg"
                  className={HEADER_BUTTON}
                  aria-label="Edit canvas"
                  data-canvas-edit
                  onClick={() =>
                    navigate(standaloneAddress(`/canvas/${id}/edit`, standalone), {
                      state: { pageBehind: true },
                    })
                  }
                >
                  <PencilIcon />
                </Button>
              ) : null}
              {canvas && !missing ? (
                <CanvasMenu
                  canvas={canvas}
                  profile={profile}
                  mode={mode}
                  exportable={exportable}
                  widgetable={widgetable}
                  onUpdate={update}
                  onRemove={remove}
                  onSync={sync}
                />
              ) : null}
            </>
          }
        />
      )}

      <div className="flex min-h-0 flex-1">
        <CanvasPagePane
          canvas={canvas}
          drawn={drawn}
          escaped={escaped}
          banner={banner}
          missing={missing}
          awayNow={awayNow}
          loaded={loaded}
          html={html}
          frameKey={drawKey}
          frameAgain={redrawn?.key === frameKey}
          shownDocument={shownDocument}
          frame={frame}
          onFrameLoad={frameLoaded}
          onCancelPick={cancelPick}
          onTrust={() => updateCanvas(id, { foreign: false })}
          trustHold={refusal}
          gallery={{ updates: updatable, plugin: hostPlugin }}
          standalone={standalone}
          stale={stale}
          onReload={reload}
        />

        {wide && !chatHidden && (
          <aside data-canvas-chat className={CHAT_SIDE}>
            <CanvasChat canvas={canvas} bot={profile} points={points} className={CHAT_LANE} />
          </aside>
        )}
      </div>

      <CanvasConsentDialog
        canvasTitle={canvas?.title ?? "Canvas"}
        ask={consent.current}
        total={consent.total}
        onAnswer={(allow) => void consent.answer(allow)}
      />
      <CanvasOptions
        open={optionsOpen}
        onOpenChange={setOptionsOpen}
        canvas={canvas}
        profile={profile}
        mode={mode}
        vaultable={vaultable}
        markable={markable}
        widgetable={widgetable}
        onGrant={grant}
        onUpdate={update}
        onAddWidget={
          canvas?.chatId
            ? () =>
                void askForWidget(canvas.chatId, () => {
                  if (wide) {
                    if (chatHidden) toggleChat()
                  } else {
                    void navigate(standaloneAddress(`/canvas/${id}/edit`, standalone), {
                      state: { from: "canvas" },
                    })
                  }
                })
            : undefined
        }
      />
    </div>
  )
}

/**
 * A canvas's edit screen, at `/canvas/:id/edit`: its chat, full screen on a phone and in the item pane
 * at the split width, with one leading control and no corner (ADR 0130, amended 2026-12).
 *
 * What the head leads with is whether the canvas has a page. With one to return to it is the page — a
 * step where this screen was pushed from it, and a replacement where it was not, which is a phone sent
 * here by the canvas's own address. Without one there is nothing to return to above the list, so the
 * control is the list's arrow. The back press runs the same function, so the two cannot disagree. A
 * record that hasn't landed yet is reading: the same muted line the page draws, and the same leading
 * control, never a control that a record landing a moment later would move under the reader's thumb.
 *
 * A display wide enough for three panes has the chat beside the page already, so this address folds
 * into the canvas's own there and is never drawn.
 *
 * A canvas with no page opens on this screen on a phone — it is the only screen it has — so this
 * one carries the canvas's marks too, as the page's head does: Pin, Archive and Delete from one
 * `CanvasMenu`, since a canvas is put away or deleted from wherever the reader is (ADR 0130, G9).
 *
 * What this screen says in its body are the sentences about a canvas it cannot draw a chat for: a
 * canvas no bot holds is gone, a record that hasn't landed is being read, and a canvas with no page
 * whose bot isn't answering says so rather than leaving the chat bare. The build is not one of them:
 * the empty page and the line about it are the page screen's, and a phone is sent to this screen
 * before it draws a page (ADR 0130, amended 2026-11-16).
 *
 * A point is a tap on a page, and the page is this screen's other half — so pointing here means going
 * to it: the chat's Point row replaces this address with the page's pointing one, and the element the
 * reader taps there comes back as a chip through `takePoint`. A canvas with no page has nothing to
 * point at, so its chat is given no provider and offers no Point at all.
 */
export function CanvasEdit() {
  const { id = "" } = useParams()
  const { up } = useNav()
  const navigate = useNavigate()
  const behind = Boolean((useLocation().state as { pageBehind?: boolean } | null)?.pageBehind)
  // A canvas opened from its own home-screen shortcut (ADR 0233): this screen stands as its own app
  // too, with no way back into the app.
  const [params] = useSearchParams()
  const standalone = standsAlone(params)
  // The record alone: this screen draws no page, so what keeps it right is the list's sweep.
  const { canvas, profile, missing, elsewhere, away, loaded, reading } = useCanvasRecord(id)
  useLeftElsewhere(id, canvas, elsewhere)
  // Either screen of a canvas is a read of it: the row's dot clears from the chat as it does from
  // the page.
  const seenAt = canvas?.at
  useEffect(() => {
    if (id && seenAt) acknowledgeRead(id, seenAt, profile?.id)
  }, [id, seenAt, profile?.id])
  const { awayNow, online } = useAway(away)
  // The same read the page makes: a canvas's options are the same sheet on both screens.
  const vaultable = usePluginFeatureOn(profile, "canvas_vault")
  const exportable = usePluginFeatureOn(profile, "canvas_transfer")
  const markable = usePluginFeatureOn(profile, "canvas_mark")
  const widgetable = usePluginFeatureOn(profile, "canvas_widgets")
  const dark = useDark()
  const mode: CanvasMode = dark ? "dark" : "light"
  // This screen's chat is the item pane at the split width; a canvas opened from its own shortcut is
  // its chat alone, at any width (ADR 0233).
  const wide = useSplitWide() && !standalone
  const [optionsOpen, setOptionsOpen] = useState(false)
  // This screen draws no notice of its own, so the answers its options give are said in passing.
  const refusal = useSaidRefusal()
  const { grant, update, remove } = useCanvasManagement(id, refusal)
  // The first version is what makes there be a page at all, so it is also what the head leads by.
  const versioned = hasVersion(canvas)
  /**
   * Pointing from a screen that draws no page. `listen` and `answer` are the bridge's, which only runs
   * beside a page, so they have nothing to do here; the row has somewhere else to go instead, and the
   * element picked there is waiting in `takePoint` when this chat is drawn again. It is handed over
   * once, so a chip the reader already sent or took off never comes back.
   */
  const points = useMemo<CanvasPoints>(
    () => ({
      listen: () => () => {},
      answer: () => {},
      onArm: () =>
        void navigate(standaloneAddress(`/canvas/${id}?point=1`, standalone), { replace: true }),
      take: () => takePoint(id),
    }),
    [id, navigate, standalone],
  )
  // A record that hasn't landed yet: nothing of the canvas is known, so the body says Loading… —
  // and it keeps saying so until the store has a record or a verdict, since one sweep that missed the
  // canvas is not yet a bot without it.
  const waiting = !canvas && !missing && !awayNow
  /**
   * The one line this screen says above its chat, if any: a canvas no bot holds is gone, a record that
   * hasn't landed says Loading…, and a canvas with no page whose bot isn't answering says so rather
   * than leaving the chat bare. The build itself is not said here — this screen is the chat, and on a
   * phone it is the only screen a canvas with no page has, so the line about the build sat over the
   * only thing it draws (ADR 0130, amended 2026-11-16).
   */
  const line = missing
    ? GONE
    : waiting
      ? LOADING
      : loaded && !versioned && awayNow
        ? APART
        : undefined
  /**
   * The one move out of this screen, shared by the head's leading control and the back press so the
   * two cannot disagree (ADR 0130). With a page to return to it is the page: a step where this screen
   * was pushed from it, and a replacement where it was not — a phone sent here by the canvas's own
   * address, or an address opened cold. With no page yet, the list is the rung behind.
   */
  const leave = useCallback(() => {
    if (!versioned) return up("/canvas")
    if (behind && depth() > 0) return void window.history.back()
    void navigate(`/canvas/${id}`, { replace: true })
  }, [versioned, behind, up, navigate, id])
  useEffect(() => {
    // An app of its own arms the exit rather than stepping into the app: the first press says so, and
    // the press it promised leaves — with no menu drawn over the chat (ADR 0233).
    if (standalone) return setBackGuard(exitOnSecondBack)
    return setBackGuard(() => {
      leave()
      return true
    })
  }, [leave, standalone])
  // A wide screen's item pane is the page with the chat beside it, so this address has nowhere of its
  // own to be: it is the canvas's address in its place, never a step, and back cannot return here.
  if (wide) return <Navigate to={standaloneAddress(`/canvas/${id}`, standalone)} replace />
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <CanvasHead
        canvas={canvas}
        profile={profile}
        away={awayNow}
        online={online}
        reading={reading}
        missing={missing}
        optionsOpen={optionsOpen}
        onOpenOptions={() => setOptionsOpen(true)}
        standalone={standalone}
        // This screen always leads somewhere: the page when it has one, and the list where it does
        // not — the two rungs of the canvas above it (ADR 0130, amended) — unless the canvas was
        // opened as its own app, where nothing leads out (ADR 0233).
        {...(standalone
          ? {}
          : {
              leaveLabel: versioned ? "Back to the page" : "Back to Canvas",
              onLeave: leave,
            })}
        actions={
          // The canvas's marks (G7, G9), from one component: the page's head draws the same menu,
          // and the question and its sentence travel with it (ADR 0130, amended).
          canvas ? (
            <CanvasMenu
              canvas={canvas}
              profile={profile}
              mode={mode}
              exportable={exportable}
              widgetable={widgetable}
              onUpdate={update}
              onRemove={remove}
            />
          ) : undefined
        }
      />
      {line ? <p className="p-4 text-center text-sm text-muted-foreground">{line}</p> : null}
      {/* The chat's own column, named as the page screen names the one beside it: the item pane holds
          the chat alone here, and the marker is what says which column it is. */}
      <div data-canvas-chat className="flex min-h-0 flex-1 flex-col">
        <CanvasChat
          canvas={canvas}
          bot={profile}
          points={versioned ? points : undefined}
          reread={refreshCanvases}
          className={CHAT_LANE}
        />
      </div>
      <CanvasOptions
        open={optionsOpen}
        onOpenChange={setOptionsOpen}
        canvas={canvas}
        profile={profile}
        mode={mode}
        vaultable={vaultable}
        markable={markable}
        widgetable={widgetable}
        onGrant={grant}
        onUpdate={update}
        onAddWidget={
          canvas?.chatId ? () => void askForWidget(canvas.chatId) : undefined
        }
      />
    </div>
  )
}

async function askForWidget(chatId: string, after?: () => void) {
  try {
    await db.drafts.put({
      id: draftKey(chatId),
      text: WIDGET_CREATE_PROMPT,
      at: Date.now(),
    })
  } catch (failure) {
    quietly("Saving the widget prompt")(failure)
    return
  }
  after?.()
}

/**
 * A canvas's chat, as its screen draws it: the record the canvas names, the providers a canvas's
 * thread asks for, the body itself, and the page re-read at every settled turn (ADR 0113). Where it
 * stands — in the desktop lane, or filling the edit screen — is the screen's, handed in as its own
 * classes; a canvas with no chat or no bot draws nothing at all. A chat handed no provider at all
 * (`points` left out) offers no Point control — a canvas with no page has nothing to point at — while a
 * screen whose page is another address hands one whose `onArm` takes the reader there (ADR 0130).
 *
 * The usage sheet is drawn here, beside the body, because its numbers are this chat's own: the
 * composer's limit line asks for it, and the sheet's portals are where the popup lands whatever it
 * is nested in — so the chat that reads the numbers is the chat that draws them, and no screen has
 * to hand them up to a root it does not own.
 *
 * Where the canvas has a build going, its composer queues sends on that build's own session — a
 * build is a session of its own, seeded with the page, and the queue is what hands a request to it or
 * opens one (ADR 0170) — while the lane draws every build the host lists, the one working now as its
 * last block. The canvas's own session holds nothing while a build runs, so a lane that drew it would
 * draw an empty thread.
 */
function CanvasChat({
  canvas,
  bot,
  points,
  reread = refreshCanvas,
  className,
}: {
  canvas: Canvas | undefined
  bot: Profile | undefined
  /** What this chat can point at; none for a canvas with no page to point at. */
  points?: CanvasPoints
  /** What a settled turn reads again: the page this chat sits beside, or the record of a screen that
   * draws none — so a canvas's chat on the edit screen never asks for a document either. */
  reread?: (id: string) => Promise<unknown>
  className: string
}) {
  const chatId = canvas?.chatId
  const chat = useLiveQuery(() => (chatId ? db.conversations.get(chatId) : undefined), [chatId])
  const builds = Boolean(canvas?.builds)
  const records = useCanvasBuilds(canvas?.id ?? "", bot, builds)
  const buildsShown = useMemo(() => [...records].reverse(), [records])
  const [usageOpen, setUsageOpen] = useState(false)
  const view = useCallback(() => setUsageOpen(true), [])
  const { summaries, usage, providerUsage, limit } = useChatSurface(chat, bot, view)
  const { tracked, tokens, window: windowSize, model } = usage
  if (!canvas || !chat || !bot) return null
  // A build whose plan waits holds the lane's controls: the plan's words with Approve and Stop in
  // the composer's place, the field staying under it so a message revises the plan (G6).
  const waiting = canvas.build?.wait ? canvas.build : undefined
  const body = (
    <PreviewerProvider>
      <CanvasBuildsLane rows={buildsShown} bot={bot} chatId={canvas.chatId}>
        <ChatBody
          chat={chat}
          bot={bot}
          summaries={summaries}
          limit={limit}
          {...(canvas.build ? { session: canvas.build.session } : {})}
          queueSends={Boolean(canvas.builds)}
          {...(builds ? { view: CanvasBuildsView } : {})}
          {...(waiting
            ? {
                composerPlace: (
                  <BuildPlanCard
                    plan={waiting.plan ?? ""}
                    onApprove={() => approveBuild(canvas.id)}
                    onStop={() => stopBuild(canvas.id)}
                  />
                ),
              }
            : {})}
          afterSettled={() => {
            // Every turn's end re-reads what this screen draws: a stream can be open and silent (a
            // buffering proxy), so the event is never the only news. A read already in flight is joined
            // and one more is owed, so the edit's event and this cost one read between them.
            void reread(canvas.id).catch(() => undefined)
          }}
        />
      </CanvasBuildsLane>
    </PreviewerProvider>
  )
  return (
    <div className={className}>
      {points ? <CanvasPointsProvider points={points}>{body}</CanvasPointsProvider> : body}
      <UsageSheet
        open={usageOpen}
        onOpenChange={setUsageOpen}
        usage={{ tracked, tokens, window: windowSize, model }}
        providerUsage={providerUsage}
      />
    </div>
  )
}

/** A reader of the app's own theme, as it has landed on the page for the mode drawn. */
function readTheme() {
  const styles = getComputedStyle(document.documentElement)
  return (name: string) => styles.getPropertyValue(name)
}
