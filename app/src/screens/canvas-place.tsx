import {
  placeRoute,
  useLiveStart,
  usePlaceWriter,
  type PlaceStartOptions,
} from "@/components/place-writer"
/**
 * Canvas, with a real bot: its host's canvases (`plugin/canvases.py`, `builds.py`,
 * `canvas_checks.py`). The home lists this bot's canvases, pinned first, each as its card or, where
 * you chose, its widget, drawn on this device. A canvas opens full size: its page drawn in a
 * locked-down frame (`components/canvas-frame.tsx`), and its changes beside it or over it on a
 * phone: the plan waiting for your OK, the build's steps, the versions to go back to and the box.
 *
 * Which canvases show as their widget is kept on this device. The Android app pins a widget to the home screen
 * and hands the launcher's picker each bot's canvases (`lib/canvas-widget-native.ts`).
 */
import { notePlaceCanvases } from "@/lib/place-canvases"
import { FrameIcon, LayoutGridIcon, PlusIcon, RotateCcwIcon, ShapesIcon } from "lucide-react"
import { useTheme } from "next-themes"
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react"

import { useHostList, type ListCache } from "@/screens/host-list"

import type { Bot } from "@/components/bots"
import type { Part } from "@/components/lineup-gather"
import {
  STARTERS,
  hasSettings,
  hueOf,
  type ToolView,
  type WidgetSize,
  leadParts,
  shownCanvases,
  type CanvasView,
  type CanvasSheet,
} from "@/components/canvas-data"
import { CanvasPage } from "@/components/canvas-frame"
import {
  BuildRun,
  EditMorph,
  HistoryHead,
  HistoryList,
  HistoryPane,
  PhaseBars,
  FirstBuild,
  RunHead,
  StopBuild,
  type FabState,
} from "@/components/canvas-history"
import { BoardPicture, HostPicture } from "@/components/canvas-picture"
import {
  CanvasHome,
  CanvasCachedBoard,
  CanvasStartSheet,
  CanvasMenu,
  DeleteSheet,
  SettingsSheet,
  WidgetSheet,
} from "@/components/canvas-pages"
import {
  CanvasCard,
  CanvasGrid,
  CanvasMark,
  ChangeBox,
  PlanCard,
  FaceTile,
  ForeignBand,
  GalleryBand,
  NoPage,
  PageHeader,
  PointBand,
  WidgetFace,
} from "@/components/canvas-parts"
import { PageSheet, PageTitle, PageTopBar, PillButton } from "@/components/page-frame"
import { Presence } from "@/components/presence"
import { useDevice } from "@/components/responsive"
import { StartBox, StartSend, useStartChoice } from "@/components/start-box"
import { EmptyState } from "@/components/work-marks"
import { stage, type Staged } from "@/chat-next/attach"
import { sameTile, setBoard, syncBoard, useBoard } from "@/lib/canvas-board"
import {
  orderKey,
  setCanvasOrder,
  setCardSmall,
  toFront,
  useCanvasOrder,
  useSmallCards,
} from "@/lib/canvas-order"
import {
  CANVAS_READS,
  grantAction,
  grantWords,
  hostGrant,
  type CanvasGrant,
} from "@/lib/canvas-bridge"
import type { CanvasMode } from "@/lib/canvas-document"
import { canvasFileName } from "@/lib/canvas-file"
import { saveToDevice } from "@/lib/device-save"
import {
  CANVAS_FEATURES as F,
  approveBuild,
  askChange,
  changeCanvas,
  deleteCanvas,
  exportCanvas,
  grantTool,
  checkGalleryUpdate,
  updateFromGallery,
  listCanvases,
  makeCanvas,
  readBuilds,
  readCanvas,
  restoreVersion,
  stopBuild,
  type CanvasChanges,
  type GalleryUpdate,
  type HostCanvas,
  type HostLaneRow,
  type HostPage,
} from "@/lib/canvas-host"
import { canvasView, historyOf, isWorking, type HistoryRow } from "@/lib/canvas-view"
import { forgetWidgetSource } from "@/lib/widget-source"
import { forgetAnswer } from "@/lib/host-answers"
import {
  WIDGET_CREATE_PROMPT,
  ADD_WIDGET_ASK,
  WIDGET_DEFAULT_REFRESH_MINUTES,
  WIDGET_DEFAULT_SIZE,
  pictureStamp,
} from "@/lib/canvas-widget"
import {
  canPinCanvasWidget,
  pinCanvasWidget,
  syncCanvasWidgetCatalog,
  syncCanvasWidgetConfig,
  type WidgetBot,
} from "@/lib/canvas-widget-native"
import { GALLERY_CHECK_MS, READ_TIMEOUT_MS } from "@/lib/freshness"
import type { Profile } from "@/lib/db"

/** How long after a change is sent the list is read at a build's pace, before the host names it. */
const HURRY_MS = 30_000
import { usePluginInfo, type HostConnection } from "@/lib/plugin-info"
import { pointText, type CanvasPoint } from "@/lib/point-marker"
import { canPinCanvas, pinCanvasShortcut } from "@/lib/canvas-shortcut"
import { exitOnSecondBack, setBackGuard } from "@/lib/native"
import { words as said } from "@/lib/profile-words"
import { tell } from "@/lib/tell"
import { useMinute } from "@/lib/use-minute"
import { cn } from "@/lib/utils"
import { useProfile } from "@/lib/shared-records"
import { play } from "@/lib/sounds"

/** The canvas surface while its page version reads. */
function CanvasPageSkeleton({ label }: { label: string }) {
  return (
    <div
      role="status"
      data-skeleton="canvas-page"
      className="m-skeleton flex h-full w-full flex-col gap-3 p-4"
    >
      <span className="sr-only">{label}</span>
      <div aria-hidden className="flex items-center gap-2">
        <span className="m-skeleton-block h-4 w-40 rounded-full" />
        <span className="m-skeleton-block ml-auto h-8 w-20 rounded-full" />
      </div>
      <div
        aria-hidden
        className="flex min-h-0 flex-1 flex-col gap-3 rounded-2xl bg-card p-6 ring-1 ring-border/40"
      >
        <span className="m-skeleton-block h-5 w-1/2 rounded-full" />
        <span className="m-skeleton-block h-4 w-full rounded-full" />
        <span className="m-skeleton-block h-4 w-11/12 rounded-full" />
        <span className="m-skeleton-block h-4 w-4/5 rounded-full" />
        <span className="m-skeleton-block mt-2 h-32 w-full rounded-xl" />
      </div>
    </div>
  )
}

export interface CanvasPlaceOptions extends PlaceStartOptions {
  onScreen: boolean
  /** The canvas whose page is open, by its id. */
  open?: string
  /** Opens a canvas's page, or the home with none. */
  onOpen: (id: string | undefined) => void
  /** The page a canvas's Back control names. */
  backTo?: string
  onBack: () => void
  onSearch: () => void
  /** Opens the bot's profile from a detail header's coin. */
  onProfile?: () => void
  /** The home sits in the page row, under the hub's own header on a phone. */
  homeRow?: boolean
  /** A canvas opened from its home-screen shortcut: the page alone, and back arms the exit. */
  standalone?: boolean
  /** Lineup shows this bot's canvases among every bot's, so each card wears its bot's face. */
  lineup?: boolean
  /** Whether a canvas stands in the hub's Places; left out where the hub has no Places to add to. */
  inPlaces?: (id: string) => boolean
  /** Adds a canvas to the hub's Places or takes it out. */
  onPlaces?: (id: string, on: boolean) => void
}

/** This bot's canvases for Lineup's page, which draws every bot's together. */
export interface CanvasBoard {
  able: boolean
  settled: boolean
  views: CanvasView[]
  cards: (Part & { canvas: CanvasView })[]
  make: (words: string, kind: string, files: Staged[], taken: () => void) => void
  over: ReactNode
}

type Sheet = CanvasSheet

/** What the box makes. */
// oxlint-disable-next-line react/only-export-components
export const CANVAS_CHOICES = [
  { id: "page", label: "Page", icon: FrameIcon },
  { id: "widget", label: "Widget", icon: LayoutGridIcon },
]

export function useCanvasPlace(bot: Bot, options: CanvasPlaceOptions) {
  const { onScreen, open, onOpen, backTo, onBack, onSearch, onProfile, homeRow, standalone, lineup } = options
  const { inPlaces, onPlaces } = options
  const startPage = useLiveStart(options)
  const device = useDevice()
  const phone = device === "phone"
  const profile = useProfile(bot.id)
  const baseUrl = profile?.baseUrl
  const apiKey = profile?.apiKey
  const host = useMemo<HostConnection | undefined>(
    () => (baseUrl !== undefined && apiKey !== undefined ? { baseUrl, apiKey } : undefined),
    [baseUrl, apiKey],
  )
  const info = usePluginInfo(onScreen ? host : undefined)
  const has = (feature: string) => Boolean(info?.features.includes(feature))
  const offered = has(F.canvas)
  const widgetsOffered = has(F.widgets)
  const now = useMinute()
  /** Until when the list is read at a build's pace, since a change was just sent. */
  const [hurryUntil, setHurryUntil] = useState(0)
  const read = useCanvases(profile, host, onScreen && offered, open, hurryUntil, {
    id: bot.id,
    name: bot.name,
    baseUrl: baseUrl ?? "",
    apiKey: apiKey ?? "",
  })
  const board = useBoard()
  const order = useCanvasOrder()
  const smallCards = useSmallCards()
  const { resolvedTheme } = useTheme()
  const theme: CanvasMode = resolvedTheme === "dark" ? "dark" : "light"

  const [sheet, setSheet] = useState<Sheet>("")
  /** A phone's box, out from under the edit button. */
  const [composing, setComposing] = useState(false)
  /** The History pane beside the page, where the reader has opened or closed it; else its default. */
  const [paneChoice, setPaneChoice] = useState<boolean>()
  /** History over a phone's page. */
  const [historySheet, setHistorySheet] = useState(false)
  /** The build whose run is open, by its id; empty where the reader closed a first build's run. */
  const [runId, setRunId] = useState<string>()
  /** The edit button steps aside while the page scrolls down. */
  const [fabAway, setFabAway] = useState(false)
  const scrolledTo = useRef(0)
  /** The failed build whose run the reader has seen, so the edit button stops marking it. */
  const [seenFailed, setSeenFailed] = useState<string>()
  const [pointing, setPointing] = useState(false)
  const [point, setPoint] = useState<CanvasPoint>()
  const [ask, setAsk] = useState("")
  const [startFiles, setStartFiles] = useState<Staged[]>([])
  const [startPlus, setStartPlus] = useState(false)
  const startFileInput = useRef<HTMLInputElement>(null)
  const [startChoice, setStartChoice] = useStartChoice(bot.id, "canvas", CANVAS_CHOICES)
  const [change, setChange] = useState("")
  const [changeFiles, setChangeFiles] = useState<Staged[]>([])
  const changeFileInput = useRef<HTMLInputElement>(null)
  /** Asks for the box's words to be focused, at their end: Add widget filled them in. */
  const [boxFocus, setBoxFocus] = useState(0)
  const boxAt = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<WidgetSize | null>(null)
  const [mode, setMode] = useState<CanvasMode>(theme)
  const [stamp, setStamp] = useState(0)
  const [withData, setWithData] = useState(true)
  const [busy, setBusy] = useState(false)
  // Asks wait their turn: a second tool asking while one is on screen is answered after it.
  const [asks, setAsks] = useState<{ tool: string; answer: (yes: boolean) => void }[]>([])
  const consent = asks[0]
  const menuFrom = useRef<HTMLElement | null>(null)

  const list = read.list ?? []
  const record = open ? list.find((c) => c.id === open) : undefined
  const page: HostPage | undefined =
    // The list's build is the fresh one: a page read before a build ended still carries it. The
    // version stays the page's own: a newer one the list names is drawn once its page is read.
    record && read.page?.id === record.id
      ? { ...read.page, ...record, version: read.page.version, build: record.build }
      : undefined
  const current = record ? canvasView(record, bot.id, now) : undefined
  const views = list.map((c) => canvasView(c, bot.id, now))

  // A page whose canvas is gone, deleted here or elsewhere, goes back to the home.
  const gone = Boolean(open && read.list && !record)
  const leave = useEffectEvent(() => onOpen(undefined))
  useEffect(() => {
    if (gone && onScreen) leave()
  }, [gone, onScreen])
  // A standalone canvas's back press is its own: the first arms the exit and the second leaves,
  // never stepping back into the app's list behind it (ADR 0233).
  useEffect(() => {
    if (!standalone) return
    return setBackGuard(exitOnSecondBack)
  }, [standalone])

  const [shownPlan, setShownPlan] = useState<string>()
  // A new page starts with its box and History as their defaults, no run open, nothing pointed at,
  // and its widget at its own size.
  const [was, setWas] = useState(open)
  if (was !== open) {
    setWas(open)
    setComposing(false)
    setPaneChoice(undefined)
    setHistorySheet(false)
    setRunId(undefined)
    setFabAway(false)
    setPointing(false)
    setPoint(undefined)
    setSize(null)
    setChange("")
    setChangeFiles([])
    setShownPlan(undefined)
    // Asks from the page that closed are answered no: their frame is gone.
    if (asks.length) {
      for (const a of asks) a.answer(false)
      setAsks([])
    }
  }

  // A plan that waits for your OK opens its build's run once, so the OK is right there.
  const plan = record?.build?.phase === "waiting" ? record.build.id : undefined
  if (plan && plan !== shownPlan) {
    setShownPlan(plan)
    setRunId(plan)
    if (paneChoice === false) setPaneChoice(true)
  }

  // A build that ends while its canvas is open says how: the version it made, or why it made none.
  const watched = useRef<string | undefined>(undefined)
  const buildId = isWorking(record?.build) ? record.build.id : undefined
  const lane = read.lane
  // A build that ended while its canvas was closed, or another was open, is no news on return.
  useEffect(() => {
    watched.current = undefined
  }, [open])
  useEffect(() => {
    if (buildId) {
      watched.current = buildId
      return
    }
    const ended = watched.current && lane.find((r) => r.id === watched.current)
    if (!ended || isWorking(ended as HostCanvas["build"])) return
    watched.current = undefined
    // A new version shows itself on the page, so only an ending that changed nothing is said.
    if (ended.phase === "failed")
      tell.error(ended.summary ? `Not changed: ${ended.summary}` : "Not changed. The build failed.")
    else if (ended.phase === "stopped") tell("Stopped. Nothing changed.")
    else play("complete")
  }, [buildId, lane])

  // A Gallery canvas is checked against the store as it opens and every few minutes while open.
  const checkKey =
    host && record?.galleryVersion && has(F.galleryUpdates)
      ? `${record.id}@${record.galleryVersion}`
      : ""
  const [checked, setChecked] = useState<{ key: string; answer: GalleryUpdate }>()
  useEffect(() => {
    if (!checkKey || !host || !onScreen) return
    const id = checkKey.slice(0, checkKey.lastIndexOf("@"))
    const stop = new AbortController()
    const ask = () =>
      checkGalleryUpdate(host, id, stop.signal).then(
        (answer) => !stop.signal.aborted && setChecked({ key: checkKey, answer }),
        () => undefined,
      )
    ask()
    const every = setInterval(ask, GALLERY_CHECK_MS)
    return () => {
      stop.abort()
      clearInterval(every)
    }
  }, [checkKey, host, onScreen])
  const galleryUpdate =
    checked?.key === checkKey && (checked.answer.latest || !checked.answer.listed)
      ? checked.answer
      : undefined

  // --- acting on a canvas -------------------------------------------------------------------
  const write = async (go: () => Promise<unknown>, done?: string) => {
    if (busy) return false
    setBusy(true)
    try {
      await go()
      if (done) tell(done, "success")
      read.reread()
      return true
    } catch (error) {
      tell.error(said(error, `Couldn’t reach ${bot.host}`))
      return false
    } finally {
      setBusy(false)
    }
  }

  const addStartFiles = (picked: File[]) => {
    const next = stage(startFiles, picked)
    setStartFiles(next.staged)
    for (const refusal of next.refusals) tell(refusal, "warning")
    if (next.staged.length > startFiles.length) play("add")
  }

  const addChangeFiles = (picked: File[]) => {
    const next = stage(changeFiles, picked)
    setChangeFiles(next.staged)
    for (const refusal of next.refusals) tell(refusal, "warning")
    if (next.staged.length > changeFiles.length) play("add")
  }

  const makeIt = (
    words: string,
    files = startFiles,
    taken = () => {
      setAsk("")
      setStartFiles([])
    },
    /** Asked for as a widget, so it shows as its widget once that lands. */
    asWidget = false,
  ) => {
    const prompt = words.trim()
    if (!host || !prompt) return
    void write(async () => {
      const made = await makeCanvas(host, bot.id, prompt, {
        builds: has(F.builds),
        files,
      })
      read.put(made)
      if (asWidget)
        setBoard((all) => [
          ...all.filter((t) => !sameTile(t, { bot: bot.id, id: made.id })),
          { bot: bot.id, id: made.id, size: WIDGET_DEFAULT_SIZE, title: made.title, pending: true },
        ])
      taken()
      setSheet("")
      setHurryUntil(Date.now() + HURRY_MS)
      // Made from its own page, the canvas opens with the coin flying into its header.
      const now = startPage.current
      if (now.starting && now.onMade) now.onMade(made.id)
      else onOpen(made.id)
    })
  }

  const sendChange = () => {
    const words = change.trim()
    if (!host || !record || !words) return
    void write(async () => {
      await askChange(host, record, pointText(words, point ? [point] : []), changeFiles)
      setChange("")
      setChangeFiles([])
      setPoint(undefined)
      setComposing(false)
      setHurryUntil(Date.now() + HURRY_MS)
    })
  }

  /** Asks again for what a build that failed was asked. */
  const tryAgain = (row: HistoryRow) => {
    if (!host || !record) return
    void write(async () => {
      await askChange(host, record, row.asks.join("\n\n"))
      setHurryUntil(Date.now() + HURRY_MS)
    })
  }

  const patch = (c: HostCanvas, changes: CanvasChanges, done?: string) =>
    host &&
    void write(async () => {
      read.put(await changeCanvas(host, c.id, changes))
    }, done)

  const approve = (c: HostCanvas) =>
    host &&
    void write(async () => {
      await approveBuild(host, c.id)
      setHurryUntil(Date.now() + HURRY_MS)
    })
  const stop = (c: HostCanvas) => host && void write(() => stopBuild(host, c.id))
  const restore = (c: HostCanvas, v: number) =>
    host &&
    void write(async () => {
      const back = await restoreVersion(host, c.id, v)
      read.putPage(back)
      read.put(back)
    })

  /** A canvas with no widget asks for one in its box, the words started for the reader to finish. */
  const addWidget = () => {
    setSheet("")
    setChange((was) => (was.trim() ? `${was.trim()}\n\n${ADD_WIDGET_ASK}` : ADD_WIDGET_ASK))
    if (phone) setComposing(true)
    else {
      setRunId("")
      setPaneChoice(true)
    }
    setBoxFocus((n) => n + 1)
  }
  useEffect(() => {
    if (!boxFocus) return
    const next = requestAnimationFrame(() => {
      const words = boxAt.current?.querySelector("textarea")
      if (!words) return
      words.focus()
      words.setSelectionRange(words.value.length, words.value.length)
    })
    return () => cancelAnimationFrame(next)
  }, [boxFocus])

  const removeIt = (c: HostCanvas) =>
    host &&
    void write(async () => {
      await deleteCanvas(host, c.id)
      await forgetWidgetSource(host, c.id).catch(() => {})
      await Promise.all(
        ["canvas-page", "canvas-builds"].map((kind) => forgetAnswer(host.baseUrl, kind, c.id)),
      ).catch(() => {})
      read.drop(c.id)
      setBoard((all) => all.filter((t) => !sameTile(t, { bot: bot.id, id: c.id })))
      if (inPlaces?.(c.id)) onPlaces?.(c.id, false)
      setSheet("")
      onOpen(undefined)
    })

  const allowTool = (c: HostCanvas, tool: string, allow: boolean) =>
    host && void write(async () => read.setGrants(c.id, await grantTool(host, c.id, tool, allow)))

  const exportIt = (c: HostCanvas) =>
    host &&
    void write(async () => {
      const blob = await exportCanvas(host, c.id, withData)
      await saveToDevice(blob, canvasFileName(c.title))
    })

  const faceOf = (id: string) => board.find((t) => sameTile(t, { bot: bot.id, id }))
  const toggleFace = (c: HostCanvas, on: boolean, at?: WidgetSize) => {
    const w = c.widget
    if (!w) return
    setBoard((all) =>
      on
        ? [
            ...all.filter((t) => !sameTile(t, { bot: bot.id, id: c.id })),
            {
              bot: bot.id,
              id: c.id,
              size: at && w.sizes.includes(at) ? at : w.defaultSize,
              title: c.title,
              sizes: [...w.sizes],
              version: c.version,
              docsAt: c.docsAt,
              at: c.at,
              refresh: w.refreshMinutes,
            },
          ]
        : all.filter((t) => !sameTile(t, { bot: bot.id, id: c.id })),
    )
  }
  /** The widget sheet's size, which a canvas showing as its widget takes on in the list too. */
  const sizeFace = (c: HostCanvas | undefined, at: WidgetSize) => {
    setSize(at)
    if (c && faceOf(c.id) && c.widget?.sizes.includes(at))
      setBoard((all) =>
        all.map((t) => (sameTile(t, { bot: bot.id, id: c.id }) ? { ...t, size: at } : t)),
      )
  }

  const pin = (c: HostCanvas, at: WidgetSize) => {
    if (!profile) return
    pinCanvasWidget(profile, c, { size: at }).catch((error: unknown) =>
      tell.error(said(error, "Couldn’t add it to the home screen")),
    )
  }

  const pinShortcut = (c: HostCanvas) => {
    pinCanvasShortcut(c, bot.id).then(
      () => {},
      (error: unknown) => tell.error(said(error, "Couldn’t add it to the home screen")),
    )
  }

  const askConsent = (tool: string) =>
    new Promise<boolean>((resolve) => setAsks((all) => [...all, { tool, answer: resolve }]))
  const answerConsent = (yes: boolean) => {
    const asked = consent
    if (!asked) return
    // One answer covers every ask for the same tool that's waiting, so it isn't asked twice.
    const same = asks.filter((a) => a.tool === asked.tool)
    setAsks((all) => all.filter((a) => !same.includes(a)))
    const answer = (allowed: boolean) => same.forEach((a) => a.answer(allowed))
    if (!yes || !host || !record) return answer(false)
    grantTool(host, record.id, asked.tool, true).then(
      (grants) => {
        read.setGrants(record.id, grants)
        answer(true)
      },
      (error: unknown) => {
        tell.error(said(error, `Couldn’t reach ${bot.host}`))
        answer(false)
      },
    )
  }

  // --- the home -----------------------------------------------------------------------------
  const mine = views
  const waiting = mine.filter((c) => c.build?.phase === "waiting")
  const building = mine.filter((c) => c.build && c.build.phase !== "waiting")
  const shown = shownCanvases(mine, order)
  const lead = leadParts(mine)

  const missing =
    info === null ? (
      <p className="text-[15px] text-muted-foreground">Couldn’t reach {bot.host}</p>
    ) : info && !offered ? (
      <EmptyState icon={<ShapesIcon aria-hidden className="size-8" />}>
        {bot.name}’s host doesn’t have Canvas yet. Update its Gots plugin to have it make pages and
        widgets for you.
      </EmptyState>
    ) : !read.list && read.failed ? (
      <p className="text-[15px] text-muted-foreground">Couldn’t reach {bot.host}</p>
    ) : undefined
  const loading = missing === undefined && !read.list

  const homeTitle = <PageTitle title="Canvas" />
  const heading =
    phone && !homeRow ? (
      <PageTopBar onBack={onBack} backTo={backTo} onSearch={onSearch}>
        {homeTitle}
      </PageTopBar>
    ) : (
      homeTitle
    )
  const canvasCard = (c: CanvasView) => {
    const h = list.find((x) => x.id === c.id)
    const t = faceOf(c.id)
    if (t && c.widget && !t.pending)
      return (
        <FaceTile
          key={c.id}
          canvas={c}
          size={t.size}
          sizes={c.widget.sizes}
          onResize={(at) =>
            setBoard((all) =>
              all.map((x) => (sameTile(x, { bot: bot.id, id: c.id }) ? { ...x, size: at } : x)),
            )
          }
          coin={lineup ? bot : undefined}
          onOpen={() => onOpen(c.id)}
        >
          <BoardPicture tile={t} mode={theme} title={c.title} />
        </FaceTile>
      )
    return (
      <CanvasCard
        key={c.id}
        canvas={c}
        face={lineup}
        coin={bot}
        small={smallCards.includes(orderKey({ bot: bot.id, id: c.id }))}
        onResize={(at) => setCardSmall(orderKey({ bot: bot.id, id: c.id }), at === "2x2")}
        art={
          h?.image ? (
            <img alt="" src={h.image} className="absolute inset-0 size-full object-cover" />
          ) : (
            <CanvasMark mark={c.mark} hue={c.hue} size={48} className="opacity-80" />
          )
        }
        onOpen={() => onOpen(c.id)}
      />
    )
  }
  // The canvases that show as their widget are kept on this device, so they draw while the list
  // can't be read.
  const saved = board.filter((t) => t.bot === bot.id && !t.pending)
  const savedFaces = saved.length ? (
    <CanvasGrid label="Saved widgets">
      {saved.map((t) => (
        <FaceTile
          key={t.id}
          canvas={{
            id: t.id,
            bot: bot.id,
            title: t.title ?? "Widget",
            hue: hueOf(t.id),
            version: t.version ?? 0,
            age: "",
            widget: null,
          }}
          size={t.size}
          onOpen={() => onOpen(t.id)}
        >
          <BoardPicture tile={t} mode={theme} title={t.title ?? "Widget"} />
        </FaceTile>
      ))}
    </CanvasGrid>
  ) : undefined
  const home =
    missing || (loading && savedFaces) ? (
      <CanvasCachedBoard
        heading={heading}
        faces={savedFaces}
        note={missing ?? "Reading canvases…"}
        inHub
      />
    ) : (
      <CanvasHome
        inHub
        homeRow={homeRow}
        onBack={onBack}
        backTo={backTo}
        onSearch={onSearch}
        title="Canvas"
        loading={loading}
        botName={bot.name}
        lead={lead}
        cards={shown.map(canvasCard)}
        empty={!mine.length}
      />
    )

  // --- one canvas ---------------------------------------------------------------------------
  // History is drawn from what was last read of the builds, whether or not the page has landed.
  const history = record
    ? historyOf(read.lane, record.build, page?.keptFrom ?? 0, now, page?.version ?? record.version)
    : []
  const working = isWorking(record?.build) ? record.build : undefined
  // A first version's run stands open in the pane while it builds, the way it does over a phone.
  const run = runId
    ? history.find((r) => r.id === runId)
    : runId === undefined && !phone && working && !record?.version
      ? history.find((r) => r.id === working.id)
      : undefined
  const connection = host ? { server: host.baseUrl, key: host.apiKey } : undefined
  // The newest build that failed, unless its run has been seen or a newer build stands over it.
  const failedRow = history[0]?.kind === "failed" ? history[0] : undefined
  const fab: FabState = working
    ? working.phase === "waiting"
      ? { kind: "wait" }
      : { kind: "working", phase: working.phase }
    : failedRow && failedRow.id !== seenFailed
      ? { kind: "failed" }
      : { kind: "rest" }
  const wide = !phone
  // The pane stands beside the page on a desktop, and on any wide screen while a canvas has no page
  // yet or a build works, until the reader closes it.
  const paneOpen =
    wide && !standalone && (paneChoice ?? (device === "desktop" || !record?.version || !!working))
  const openRun = (row: HistoryRow) => {
    setRunId(row.id)
    if (row.kind === "failed") setSeenFailed(row.id)
  }
  const onFab = () => {
    if (fab.kind === "rest") return setComposing(true)
    const row = working ? history.find((r) => r.id === working.id) : failedRow
    if (row) openRun(row)
  }
  const goBack = (row: HistoryRow) =>
    record && row.version !== undefined && !row.live && !working
      ? () => {
          restore(record, row.version!)
          setRunId(undefined)
        }
      : undefined

  // A plan that waits is stopped from its card; any other phase of a working build from its run.
  const stopIt = record && working && working.phase !== "waiting" ? () => stop(record) : undefined
  const planCard =
    record && current?.build?.phase === "waiting" ? (
      <PlanCard
        build={current.build}
        onApprove={() => approve(record)}
        onStop={() => stop(record)}
      />
    ) : undefined
  const runBody = (row: HistoryRow) =>
    connection && row.session ? (
      <BuildRun
        bot={bot}
        connection={connection}
        session={row.session}
        working={row.kind === "working"}
      >
        {row.kind === "working" && planCard}
      </BuildRun>
    ) : null
  const runTitle = (row: HistoryRow) =>
    row.kind === "version"
      ? `Version ${row.version}`
      : row.kind === "working"
        ? row.phase === "waiting"
          ? "The plan waits"
          : record?.version
            ? "A change at work"
            : "The first version"
        : row.kind === "failed"
          ? "Not changed"
          : "Stopped"
  const runSub = (row: HistoryRow) => (row.kind === "version" ? row.line : row.asks.at(-1))

  const box = record && (
    <div ref={boxAt} className="contents">
      <ChangeBox
        value={change}
        onChange={setChange}
        onSend={sendChange}
        planning={current?.build?.phase === "waiting"}
        label={
          current?.build?.phase === "waiting"
            ? undefined
            : working
              ? record.version
                ? "Add to this change…"
                : "Add to the ask…"
              : undefined
        }
        pointAt={point?.label}
        onPoint={record.version ? () => setPointing(true) : undefined}
        onUnpoint={() => setPoint(undefined)}
        onAdd={() => changeFileInput.current?.click()}
        onPasteFiles={addChangeFiles}
        files={changeFiles.map(({ id, file }) => ({
          name: file.name,
          onRemove: () => setChangeFiles((all) => all.filter((one) => one.id !== id)),
        }))}
      />
    </div>
  )

  // A first build on a phone: its run where the page will be, the phases over it.
  const firstRun =
    phone && working && !record?.version && connection && working.session ? (
      <div className="flex flex-col gap-4 overflow-y-auto p-4">
        <div className="flex items-center gap-3">
          <PhaseBars phase={working.phase} className="flex-1" />
          {stopIt && <StopBuild onStop={stopIt} busy={busy} />}
        </div>
        <BuildRun bot={bot} connection={connection} session={working.session} working>
          {planCard}
        </BuildRun>
      </div>
    ) : undefined
  const firstFailed =
    !record?.version && !working && failedRow && connection && failedRow.session ? (
      <div className="flex flex-col gap-4 overflow-y-auto p-4">
        <BuildRun bot={bot} connection={connection} session={failedRow.session} working={false} />
        {failedRow.asks.length > 0 && (
          <PillButton size={44} className="self-start" onClick={() => tryAgain(failedRow)}>
            Try again
          </PillButton>
        )}
      </div>
    ) : undefined

  const canvasPage = record && current && host && (
    <div
      className={cn(
        "relative flex min-h-0",
        standalone ? "size-full" : phone ? "-mx-4 -mt-4 -mb-4 h-[calc(100%+2rem)]" : "size-full",
      )}
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {!standalone && (
          <PageHeader
            canvas={current}
            bot={bot}
            historyOpen={phone ? historySheet : paneOpen}
            backLabel={backTo}
            onBack={() => onOpen(undefined)}
            onProfile={onProfile}
            onWidget={widgetsOffered && record.widget ? () => setSheet("widget") : undefined}
            onHistory={() => (phone ? setHistorySheet(true) : setPaneChoice(!paneOpen))}
            onMore={(button) => {
              menuFrom.current = button
              setSheet(sheet === "options" ? "" : "options")
            }}
          />
        )}
        {!standalone && record.foreign && (
          <ForeignBand
            onTrust={() =>
              patch(record, { foreign: false }, `${record.title} can use its tools now`)
            }
          />
        )}
        {!standalone && galleryUpdate && !pointing && (
          <GalleryBand
            latest={galleryUpdate.latest}
            needs={galleryUpdate.needs}
            busy={busy || Boolean(record.build)}
            onUpdate={() => host && write(() => updateFromGallery(host, record.id))}
          />
        )}
        {!standalone && pointing && <PointBand onCancel={() => setPointing(false)} />}
        <div className="relative flex min-h-0 flex-1 flex-col">
          {page?.version ? (
            <CanvasPage
              host={host}
              page={page}
              pointing={pointing}
              onPoint={(p) => {
                setPointing(false)
                setPoint(p)
                if (phone) setComposing(true)
                else setPaneChoice(true)
              }}
              onConsent={askConsent}
              onScroll={(at) => {
                const was = scrolledTo.current
                scrolledTo.current = at
                if (Math.abs(at - was) > 4) setFabAway(at > was && at > 48)
              }}
              className="m-loaded flex-1"
            />
          ) : record.version ? (
            <CanvasPageSkeleton label="Reading the canvas…" />
          ) : (
            (firstRun ??
            firstFailed ??
            (working ? <FirstBuild phase={working.phase} /> : <NoPage build={current.build} />))
          )}
          {phone && !standalone && record.version > 0 && (
            <EditMorph
              state={fab}
              open={composing || pointing}
              hidden={fabAway && fab.kind === "rest"}
              onFab={onFab}
              onOutside={() => {
                if (!pointing && !change.trim() && !changeFiles.length && !point)
                  setComposing(false)
              }}
            >
              {box}
            </EditMorph>
          )}
        </div>
        {phone && !standalone && !record.version && (
          <div className="shrink-0 px-3 pt-2 pb-3">{box}</div>
        )}
      </div>
      {paneOpen && (
        <HistoryPane device={device} box={run && run.kind !== "working" ? undefined : box}>
          {run ? (
            <>
              <RunHead
                title={runTitle(run)}
                sub={runSub(run)}
                onGoBack={goBack(run)}
                onStop={run.kind === "working" ? stopIt : undefined}
                stopping={busy}
                onClose={() => setRunId("")}
              />
              <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">{runBody(run)}</div>
            </>
          ) : (
            <>
              <HistoryHead onClose={() => setPaneChoice(false)} />
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1 pb-4">
                {planCard && <div className="px-3">{planCard}</div>}
                <HistoryList rows={history} onOpen={openRun} />
              </div>
            </>
          )}
        </HistoryPane>
      )}
    </div>
  )
  const body = !host ? null : open && !record && !gone ? null : canvasPage || home

  // --- sheets -------------------------------------------------------------------------------
  const faced = current ? faceOf(current.id) : undefined
  const widgetSize =
    size ??
    (faced && current?.widget?.sizes.includes(faced.size) ? faced.size : undefined) ??
    current?.widget?.size ??
    WIDGET_DEFAULT_SIZE
  // Every tool it declares, every grant given (a read allowed through its ask included) and, for a
  // page that asks before it reads, the four reads: each can be turned off where it was turned on.
  const toolNames = [
    ...new Set([
      ...(page?.tools ?? []),
      ...(page?.grants ?? []).map((g) => g.tool),
      ...(record?.foreign ? CANVAS_READS.map(hostGrant) : []),
    ]),
  ]
  const tools: ToolView[] = toolNames.map((tool) => {
    const allowed = page?.grants.find((g) => g.tool === tool)?.allowed ?? false
    const what = grantAction(tool)
    return {
      id: tool,
      name: grantWords(tool),
      what: what.charAt(0).toUpperCase() + what.slice(1),
      allowed,
    }
  })
  const settingsOf = record &&
    current && {
      canvas: current,
      onRename: host ? (name: string) => patch(record, { title: name }) : undefined,
      onMark: has(F.mark) ? (mark: string) => patch(record, { mark }) : undefined,
      vault: has(F.vault) ? record.vault : undefined,
      onVault: (on: boolean) => patch(record, { vault: on }),
      tools,
      onTool: (tool: string, allowed: boolean) => allowTool(record, tool, allowed),
      withData,
      onWithData: setWithData,
      onExport: has(F.transfer) ? () => exportIt(record) : undefined,
    }

  /**
   * The … menu shuts after a row's own press, which happens after the row's handler ran: on a wide
   * screen Base UI's menu closes on every item, and on a phone its sheet answers a press anywhere.
   * So it puts back only what it opened, and Settings or Delete, set in that same press, stands.
   */
  const closeMenu = () => setSheet((s) => (s === "options" ? "" : s))

  const over = (
    <>
      <Presence>
        {sheet === "widget" && record?.widget && current && host && (
          <WidgetSheet
            key="widget"
            canvas={current}
            preview={
              current.widget
                ? (at) => (
                    <WidgetFace size={at}>
                      <HostPicture
                        host={host}
                        id={record.id}
                        size={at}
                        mode={mode}
                        stamp={`${pictureStamp(record.version, record.widget?.refreshMinutes, now, stamp)}:${record.docsAt}:${record.at}`}
                        title={record.title}
                      />
                    </WidgetFace>
                  )
                : undefined
            }
            size={widgetSize}
            onSize={(at) => sizeFace(record, at)}
            mode={mode}
            onMode={setMode}
            refresh={current.widget?.refresh ?? WIDGET_DEFAULT_REFRESH_MINUTES}
            onRefresh={(minutes) => patch(record, { widget_refresh_minutes: minutes })}
            onHome={canPinCanvasWidget() ? () => pin(record, widgetSize) : undefined}
            onRefreshNow={() =>
              void write(async () => {
                await syncCanvasWidgetConfig(record.id, { refreshNow: true })
                setStamp((n) => n + 1)
              })
            }
            onRemove={() =>
              void write(() => askChange(host, record, "Remove the widget from this canvas.")).then(
                (ok) => ok && setSheet(""),
              )
            }
            onClose={() => {
              setSheet("")
              setSize(null)
            }}
          />
        )}
        {phone && historySheet && record && (
          <PageSheet
            key="history"
            title="History"
            sub={record.version ? `${record.title} · v${record.version} live` : record.title}
            onClose={() => setHistorySheet(false)}
          >
            {planCard}
            <HistoryList
              rows={history}
              onOpen={(row) => {
                setHistorySheet(false)
                openRun(row)
              }}
            />
          </PageSheet>
        )}
        {phone && !historySheet && run && (
          <PageSheet
            key={`run-${run.id}`}
            title={runTitle(run)}
            sub={runSub(run)}
            onClose={() => setRunId(undefined)}
            action={
              run.kind === "working" && stopIt ? (
                <StopBuild onStop={stopIt} busy={busy} />
              ) : undefined
            }
            foot={
              goBack(run) ? (
                <PillButton size={44} onClick={goBack(run)}>
                  <RotateCcwIcon aria-hidden className="size-3.5" />
                  {`Go back to v${run.version}`}
                </PillButton>
              ) : undefined
            }
          >
            {runBody(run)}
          </PageSheet>
        )}
        {sheet === "options" && record && current && (
          <CanvasMenu
            key="options"
            canvas={current}
            anchor={menuFrom}
            settings={Boolean(settingsOf && hasSettings(settingsOf))}
            // A wider screen's header has its own Widget button, so the menu doesn't say it twice.
            onWidget={widgetsOffered && phone ? () => setSheet("widget") : undefined}
            onAddWidget={widgetsOffered && !standalone ? addWidget : undefined}
            face={Boolean(faceOf(record.id))}
            onFace={(on) => {
              setSheet("")
              toggleFace(record, on)
            }}
            onPin={() => {
              setSheet("")
              if (!record.pinned)
                setCanvasOrder((was) =>
                  toFront(was, shownCanvases(mine, was).map(orderKey), orderKey(current)),
                )
              patch(record, { pinned: !record.pinned })
            }}
            inPlaces={inPlaces?.(record.id)}
            onPlaces={
              onPlaces
                ? (on) => {
                    setSheet("")
                    onPlaces(record.id, on)
                  }
                : undefined
            }
            onSettings={() => setSheet("settings")}
            onHomeShortcut={
              canPinCanvas()
                ? () => {
                    setSheet("")
                    pinShortcut(record)
                  }
                : undefined
            }
            onHome={
              record.widget && canPinCanvasWidget()
                ? () => {
                    setSheet("")
                    pin(record, widgetSize)
                  }
                : undefined
            }
            onArchive={() => {
              patch(record, { archived: !record.archived })
              setSheet("")
            }}
            onDelete={() => setSheet("delete")}
            onClose={closeMenu}
          />
        )}
        {sheet === "settings" && settingsOf && (
          <SettingsSheet key="settings" {...settingsOf} onClose={() => setSheet("")} />
        )}
        {sheet === "delete" && record && current && (
          <DeleteSheet
            key="delete"
            canvas={current}
            onDelete={() => removeIt(record)}
            onKeep={() => setSheet("")}
          />
        )}
        {consent && (
          <PageSheet key="consent" title="Allow this tool?" onClose={() => answerConsent(false)}>
            <p className="text-[15px]">
              {record?.title ?? "This page"} wants to {grantAction(consent.tool)}. It keeps this
              until you turn it off in its options.
            </p>
            <div className="flex gap-2">
              <PillButton size={44} dark className="flex-1" onClick={() => answerConsent(true)}>
                Allow
              </PillButton>
              <PillButton size={44} className="flex-1" onClick={() => answerConsent(false)}>
                Not now
              </PillButton>
            </div>
          </PageSheet>
        )}
        {startPlus && (
          <CanvasStartSheet
            key="start"
            ideas={STARTERS}
            onFiles={() => {
              setStartPlus(false)
              startFileInput.current?.click()
            }}
            onIdea={(s) => {
              setAsk(s)
              setStartPlus(false)
            }}
            onClose={() => setStartPlus(false)}
          />
        )}
      </Presence>
      <input
        ref={startFileInput}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const picked = [...(e.target.files ?? [])]
          e.target.value = ""
          if (picked.length) addStartFiles(picked)
        }}
      />
      <input
        ref={changeFileInput}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const picked = [...(e.target.files ?? [])]
          e.target.value = ""
          if (picked.length) addChangeFiles(picked)
        }}
      />
    </>
  )

  const startAs = (words: string, kind: string) =>
    kind === "widget" ? `${words}. ${WIDGET_CREATE_PROMPT}` : words
  const startFromBox = () => {
    const words = ask.trim()
    if (words) makeIt(startAs(words, startChoice), undefined, undefined, startChoice === "widget")
  }
  const handOn = (): CanvasBoard => ({
    able: Boolean(host) && (offered || info === null),
    settled: Boolean(read.list) || missing !== undefined,
    views,
    cards: views.map((c) => ({
      key: c.id,
      at: list.find((x) => x.id === c.id)?.at ?? 0,
      node: canvasCard(c),
      canvas: c,
    })),
    make: (words, kind, files, taken) =>
      makeIt(startAs(words, kind), files, taken, kind === "widget"),
    over,
  })

  const loadingCanvas = host && offered && !read.list && !read.failed
  const writer = usePlaceWriter({ enabled: Boolean(onScreen && !record && host && offered && read.list && !lineup), scope: bot.id, title: "Canvas", bot, route: placeRoute(options) })
  const dock =
    !record && host && offered && (read.list || loadingCanvas) ? (
      <div
        aria-disabled={loadingCanvas || undefined}
        className={loadingCanvas ? "pointer-events-none opacity-55" : undefined}
      >
        <StartBox
          choices={CANVAS_CHOICES}
          value={startChoice}
          onChoice={setStartChoice}
          text={ask}
          onText={setAsk}
          onSend={startFromBox}
          onPasteFiles={addStartFiles}
          placeholder={
            startChoice === "widget" ? "What should the widget show?" : "Make something…"
          }
          label={startChoice === "widget" ? "Start a widget" : "Make something…"}
          files={startFiles.map(({ id, file }) => ({
            name: file.name,
            onRemove: () => setStartFiles((all) => all.filter((one) => one.id !== id)),
          }))}
          before={
            <button
              type="button"
              aria-label="Add files"
              aria-haspopup="dialog"
              aria-expanded={startPlus || undefined}
              onClick={() => setStartPlus(true)}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
            >
              <PlusIcon className="size-5" />
            </button>
          }
          after={(typed) => <StartSend typed={typed} />}
          launcher={writer.launcher}
        />
      </div>
    ) : undefined

  const presented = writer.present(dock, over, body)
  return {
    handOn,
    ...presented,
    wide: (record ? "fill" : "scroll") as "fill" | "scroll",
    /** Canvases whose plan waits on the person, for the sidebar's line. */
    needs: waiting.length,
    /** Canvases being built. */
    working: building.length,
  }
}

// --- reading the host -----------------------------------------------------------------------------

/** The open canvas, read on its own: its page and its builds, newest first. */
interface Opened {
  page?: HostPage
  lane: HostLaneRow[]
}

/** What each host last said, so coming back to Canvas draws at once. */
const heldByHost: ListCache<HostCanvas, Opened> = new Map()

/** What the launcher's picker was last told per bot, and each pinned widget per canvas. */
const toldPicker = new Map<string, string>()
const toldWidget = new Map<string, string>()

/**
 * Hands a bot's canvases to the Android launcher: the picker's list, and each pinned widget's title
 * and refresh, so a change made on another device reaches them too. Only what changed since the
 * last round crosses the bridge.
 */
function tellLauncher(owner: WidgetBot, list: HostCanvas[]) {
  const widgets = list.filter((c) => c.widget)
  const allIds = new Set(widgets.map((c) => c.id))
  for (const key of toldWidget.keys()) {
    if (key.startsWith(`${owner.id}:`) && !allIds.has(key.slice(owner.id.length + 1))) {
      void forgetWidgetSource(owner, key.slice(owner.id.length + 1)).catch(() => {})
      toldWidget.delete(key)
    }
  }
  const picker = JSON.stringify([
    owner,
    widgets.map((c) => [c.id, c.title, c.archived, c.widget]),
    [...allIds],
  ])
  if (toldPicker.get(owner.id) !== picker) {
    toldPicker.set(owner.id, picker)
    void syncCanvasWidgetCatalog(owner, widgets, [...allIds])
  }
  for (const c of widgets) {
    const refreshMinutes = c.widget!.refreshMinutes
    const said = `${c.title}\n${refreshMinutes}\n${c.version}\n${c.docsAt}\n${c.at}`
    const key = `${owner.id}:${c.id}`
    if (toldWidget.get(key) === said) continue
    toldWidget.set(key, said)
    void syncCanvasWidgetConfig(c.id, {
      title: c.title,
      refreshMinutes,
      refreshNow: refreshMinutes > 0,
    })
  }
}

/** How many canvases keep what was last read of them, so one opened again draws at once. */
const OPENED_KEPT = 6

/** What was read of a canvas, kept as the newest of the few held. */
function keepOpened(details: Record<string, Opened>, id: string, opened: Opened) {
  const rest = { ...details }
  delete rest[id]
  const ids = Object.keys(rest)
  for (const old of ids.slice(0, Math.max(0, ids.length - OPENED_KEPT + 1))) delete rest[old]
  return { ...rest, [id]: opened }
}

/**
 * The open canvas's page, read again when its version or trust moved (or `again`, as it opens), and
 * its builds. Each read stands on its own: one that doesn't land leaves what was last read of it, so
 * a host slow to answer while it checks a build never takes the page or its History off the screen.
 */
async function readOpened(
  host: HostConnection,
  record: HostCanvas,
  had: Opened | undefined,
  signal: AbortSignal,
  again = false,
): Promise<Opened> {
  const fresh =
    !again &&
    had?.page &&
    had.page.version === record.version &&
    had.page.foreign === record.foreign
  const [page, lane] = await Promise.allSettled([
    fresh ? had.page : readCanvas(host, record.id, signal),
    readBuilds(host, record.id, signal),
  ])
  if (page.status === "rejected" && lane.status === "rejected" && !had) throw page.reason
  return {
    page: page.status === "fulfilled" ? page.value : had?.page,
    lane: lane.status === "fulfilled" ? lane.value : (had?.lane ?? []),
  }
}

/**
 * The bot's canvases, read while Canvas shows: once a minute, and every few seconds while one is
 * building (`screens/host-list.ts`). The open canvas's page and builds are read with the list, at
 * once when it opens, and on their own: a page that won't read leaves the list as read. Each round
 * also brings the board's tiles and the launcher up to date.
 */
function useCanvases(
  profile: Profile | undefined,
  host: HostConnection | undefined,
  onScreen: boolean,
  open: string | undefined,
  /** Until when to read at a build's pace whatever the list says: a change was just sent. */
  hurryUntil: number,
  owner: WidgetBot,
) {
  const { held, set, reread } = useHostList<HostCanvas, Opened>(host, heldByHost, {
    onScreen,
    open,
    profile,
    kinds: ["canvas", "canvas_docs"],
    // A change just sent is read at a build's pace before the host has opened its build, so the
    // build shows as soon as it starts rather than at the next minute's read.
    busy: (h) => Date.now() < hurryUntil || (h?.items ?? []).some((c) => isWorking(c.build)),
    step: async (h, was, stop) => {
      const signal = AbortSignal.any([stop, AbortSignal.timeout(READ_TIMEOUT_MS)])
      const list = await listCanvases(h, signal)
      syncBoard(owner.id, list)
      notePlaceCanvases(owner.id, list)
      tellLauncher(owner, list)
      const record = open ? list.find((c) => c.id === open) : undefined
      // The open canvas's reads have their own time, not what the list's read left of it.
      const opened = record
        ? await readOpened(
            h,
            record,
            was?.details[record.id],
            AbortSignal.any([stop, AbortSignal.timeout(READ_TIMEOUT_MS)]),
          ).catch(() => undefined)
        : undefined
      return (now) => ({
        ...now,
        items: list,
        failed: false,
        // A few canvases keep what was read of them, so one opened again draws its last version
        // while it is read afresh.
        details: record && opened ? keepOpened(now.details, record.id, opened) : now.details,
        unread: record && !opened && !now.details[record.id] ? [record.id] : [],
      })
    },
    readOne: async (h, id, signal) => {
      const was = heldByHost.get(`${h.baseUrl}\n${h.apiKey}`)
      const record = was?.items?.find((c) => c.id === id)
      // Opened again, its page is read afresh, and what it last showed stands until that lands.
      if (record) return readOpened(h, record, was?.details[id], signal, true)
      // Side by side, so a slow page never eats its builds' time, and a page that fails is no
      // reason to skip them.
      const [page, lane] = await Promise.all([
        readCanvas(h, id, signal),
        readBuilds(h, id, signal).catch(() => []),
      ])
      return { page, lane }
    },
  })
  const opened = open ? held?.details[open] : undefined
  const change = (id: string, f: (o: Opened) => Opened) =>
    set((was) => {
      const o = was.details[id]
      return o ? { ...was, details: { ...was.details, [id]: f(o) } } : was
    })
  return {
    list: held?.items,
    page: opened?.page,
    lane: opened?.lane ?? [],
    failed: Boolean(held?.failed),
    reread,
    /** A record as the host just answered with it. */
    put: (c: HostCanvas) =>
      set((was) => ({
        ...was,
        items: was.items?.some((x) => x.id === c.id)
          ? was.items.map((x) => (x.id === c.id ? { ...x, ...c } : x))
          : [c, ...(was.items ?? [])],
      })),
    /** A page as the host just answered with it, such as a version brought back. */
    putPage: (p: HostPage) =>
      set((was) => ({
        ...was,
        details: { ...was.details, [p.id]: { lane: was.details[p.id]?.lane ?? [], page: p } },
      })),
    setGrants: (id: string, grants: CanvasGrant[]) =>
      change(id, (o) => (o.page ? { ...o, page: { ...o.page, grants } } : o)),
    drop: (id: string) => set((was) => ({ ...was, items: was.items?.filter((c) => c.id !== id) })),
  }
}
