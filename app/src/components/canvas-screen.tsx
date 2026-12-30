/**
 * Canvas, as the board draws it. The home lists every canvas, each as its card or, where you chose,
 * its widget at the widget's size, with Make something at the foot. A canvas opens full size, its changes beside it on a wide
 * screen and over it on a phone: the plan waiting for your OK, the build's steps, the versions to go
 * back to and the box. A widget's sheet sets its size and refresh, and puts it on the home screen,
 * where the stories draw the Android home screen and its picker.
 */
import { useEffect, useRef, useState } from "react"
import { FrameIcon, LayoutGridIcon, PlusIcon } from "lucide-react"

import {
  ADD_WIDGET_ASK,
  WIDGET_DEFAULT_REFRESH_MINUTES,
  WIDGET_DEFAULT_SIZE,
} from "@/lib/canvas-widget"
import type { CanvasMode } from "@/lib/canvas-document"
import {
  orderKey,
  setCanvasOrder,
  setCardSmall,
  toFront,
  useCanvasOrder,
  useSmallCards,
} from "@/lib/canvas-order"
import { canvasLines, notePlaceCanvases, type PlaceCanvases } from "@/lib/place-canvases"
import {
  DEFAULT_PLACE_ORDER,
  canvasOfPlace,
  canvasPlaceId,
  isCanvasPlace,
  MAX_PLACE_CANVASES,
  withCanvasPlace,
  type PlaceId,
} from "@/lib/place-order"
import { QUICK_PLACES } from "@/lib/places-navigation"
import { cn } from "@/lib/utils"
import { BOTS, botById } from "./bots"
import { Toast } from "./hub"
import { PageTitle, PageFrame } from "./page-frame"
import { useDevice } from "./responsive"
import { StartBox, StartSend, useStartChoice } from "./start-box"
import {
  SEED,
  SEED_FACES,
  STARTERS,
  WIDGET_SIZES,
  type SeedTile,
  type BuildView,
  type CanvasView,
  type Drawn,
  type WidgetSize,
  leadParts,
  shownCanvases,
  type CanvasSheet,
} from "./canvas-data"
import {
  CanvasCard,
  CanvasGrid,
  ChangeBox,
  ChangesPanel,
  DrawnPage,
  DrawnWidget,
  ForeignBand,
  NoPage,
  PageBars,
  PageHeader,
  FaceTile,
  PointBand,
  WidgetFace,
} from "./canvas-parts"
import {
  CanvasHome,
  CanvasCachedBoard,
  CanvasStartSheet,
  HomeScreenMock,
  CanvasMenu,
  DeleteSheet,
  SettingsSheet,
  PickerMock,
  WidgetSheet,
} from "./canvas-pages"

export type CanvasStart =
  | "home"
  | "page"
  | "standalone"
  | "widget"
  | "cachedloading"
  | "cachedaway"
  | "homescreen"
  | "empty"
  | "plan"
  | "point"
  | "options"
  | "settings"
  | "makewidget"
  | "cards"
  | "arrange"
  | "picker"
  | "changes"
  | "building"
  | "loading"
  | "foreign"
  | "everyone"
  | "places"

type Seeded = CanvasView & { drawn: Drawn }
type Sheet = CanvasSheet

/** The canvas each moment opens on. */
const OPEN: Partial<Record<CanvasStart, string>> = {
  page: "energy",
  standalone: "energy",
  widget: "energy",
  plan: "trip",
  point: "energy",
  options: "energy",
  settings: "energy",
  makewidget: "spend",
  changes: "energy",
  building: "energy",
  foreign: "tip",
  places: "energy",
}

const SHEET: Partial<Record<CanvasStart, Sheet>> = {
  widget: "widget",
  options: "options",
  settings: "settings",
  makewidget: "options",
}

/** The seed as a moment starts it: one canvas building a change while it builds or its changes show. */
function seedFor(start: CanvasStart): Seeded[] {
  if (start === "empty") return []
  if (start !== "building" && start !== "changes") return SEED
  return SEED.map((c) =>
    c.id === "energy"
      ? { ...c, build: { phase: "building", ask: "Add this month’s total under the bars" } }
      : c,
  )
}

/** One step of a build, and the version it publishes at the end. */
function stepBuild(c: Seeded): { next: Seeded; say?: string; wait?: number } {
  const b = c.build
  if (!b) return { next: c }
  if (b.phase === "planning")
    return {
      next: { ...c, build: { ...b, phase: "waiting", plan: planFor(b) } },
      say: `${c.title}: the plan is ready`,
    }
  if (b.phase === "building")
    return { next: { ...c, build: { ...b, phase: "checking" } }, wait: 1300 }
  if (b.phase === "checking" || b.phase === "publishing") {
    const version = c.version + 1
    const line = b.widget ? "Added the widget" : (b.ask ?? "A change")
    return {
      next: {
        ...c,
        version,
        age: "Just now",
        build: undefined,
        widget: b.widget ? { sizes: ["2x2", "4x2"], size: "2x2", refresh: 30 } : c.widget,
        drawn: {
          ...c.drawn,
          value: c.drawn.value ?? c.drawn.kpis[0]?.[1],
          sub: c.drawn.sub ?? c.drawn.kpis[0]?.[0],
          history: [{ version, line, when: "Just now", checked: true }, ...c.drawn.history],
        },
      },
      say: `${c.title} is now v${version}`,
    }
  }
  return { next: c }
}

function planFor(b: BuildView) {
  return b.widget
    ? `I’ll add a 2×2 and a 4×2 widget showing ${b.ask?.toLowerCase() ?? "the main number"}, drawn from the page’s own data.`
    : `I’ll ${b.ask?.toLowerCase().replace(/\.$/, "") ?? "make the change"}, keeping the rest of the page as it is.`
}

/** A widget drawn from what this device kept, as `HostPicture` marks it with the host away. */
function SavedWidget({ canvas, size }: { canvas: Seeded; size: WidgetSize }) {
  return (
    <span className="relative block size-full">
      <DrawnWidget
        title={canvas.title}
        mark={canvas.mark}
        hue={canvas.hue}
        size={size}
        drawn={canvas.drawn}
      />
      <span className="pointer-events-none absolute bottom-1 left-2 rounded-full bg-background/95 px-2 py-0.5 text-[10px] text-muted-foreground ring-1 ring-border">
        Saved data
      </span>
    </span>
  )
}

export function CanvasScreen({
  start = "home",
  appearanceMode = "light",
}: {
  start?: CanvasStart
  appearanceMode?: CanvasMode
}) {
  const device = useDevice()
  const phone = device === "phone"
  const everyone = start === "everyone"
  const bot = BOTS[0]
  const [canvases, setCanvases] = useState<Seeded[]>(() => seedFor(start))
  const cached = start === "cachedloading" || start === "cachedaway"
  const loadingBoard = start === "cachedloading" || start === "loading"
  const [faces, setFaces] = useState<SeedTile[]>(() =>
    cached ? SEED_FACES.slice(0, 2) : start === "cards" ? [] : SEED_FACES,
  )
  const [open, setOpen] = useState<string | null>(OPEN[start] ?? null)
  const [sheet, setSheet] = useState<Sheet>(SHEET[start] ?? "")
  /** The … menu shuts after a row's own press, so it puts back only what it opened. */
  const closeMenu = () => setSheet((s) => (s === "options" ? "" : s))
  const [changes, setChanges] = useState(
    start === "plan" || start === "changes" || start === "building",
  )
  const [pointing, setPointing] = useState(start === "point")
  const [pointAt, setPointAt] = useState("")
  const order = useCanvasOrder()
  const smallCards = useSmallCards()
  /** This screen's own Places, which a canvas joins from its menu; the sample keeps them in memory. */
  const [places, setPlaces] = useState<{ order: PlaceId[]; pinCount: number }>(() =>
    withCanvasPlace(
      [...DEFAULT_PLACE_ORDER],
      QUICK_PLACES,
      canvasPlaceId("hermes", "energy"),
      start === "places",
    ),
  )
  const [ask, setAsk] = useState("")
  const [startFiles, setStartFiles] = useState<string[]>([])
  const [startPlus, setStartPlus] = useState(false)
  const startChoices = [
    { id: "page", label: "Page", icon: FrameIcon },
    { id: "widget", label: "Widget", icon: LayoutGridIcon },
  ]
  const [startChoice, setStartChoice] = useStartChoice("hermes", "canvas", startChoices)
  const [change, setChange] = useState("")
  const [size, setSize] = useState<WidgetSize | null>(null)
  const [mode, setMode] = useState<CanvasMode>(appearanceMode)
  const [withData, setWithData] = useState(true)
  const [vault, setVault] = useState<Record<string, boolean>>({})
  const [toast, setToast] = useState("")
  const say = setToast
  const count = useRef(0)
  const menuFrom = useRef<HTMLElement | null>(null)

  // Builds walk on timers, which read the canvases as they are when they fire.
  const live = useRef(canvases)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  useEffect(() => {
    live.current = canvases
  }, [canvases])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(""), 2400)
    return () => clearTimeout(t)
  }, [toast])
  const later = (fn: () => void, ms: number) => {
    timers.current.push(setTimeout(fn, ms))
  }
  const advance = (id: string) => {
    const c = live.current.find((x) => x.id === id)
    if (!c) return
    const s = stepBuild(c)
    setCanvases((all) => all.map((x) => (x.id === id ? s.next : x)))
    if (s.say) say(s.say)
    if (s.wait) later(() => advance(id), s.wait)
  }
  // The building moment carries on as if the host were building.
  useEffect(() => {
    if (start === "building") later(() => advance("energy"), 1800)
    // Only once, as the moment opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const byId = (id: string) => canvases.find((c) => c.id === id)
  const patch = (id: string, more: Partial<Seeded>) =>
    setCanvases((all) => all.map((c) => (c.id === id ? { ...c, ...more } : c)))
  const botName = (c: CanvasView) => botById(c.bot).name
  const current = open ? byId(open) : undefined
  const go = (id: string) => {
    setOpen(id)
    setSheet("")
    setChanges(false)
    setPointing(false)
    setPointAt("")
    setSize(null)
  }

  /** A change asked for: the bot plans first, and the plan waits for your OK. */
  const askChange = (id: string, words: string, widget?: boolean) => {
    patch(id, { build: { phase: "planning", ask: words, widget } })
    later(() => advance(id), 1200)
  }
  const approve = (c: Seeded) => {
    if (!c.build) return
    patch(c.id, { build: { ...c.build, phase: "building" } })
    say("Building. It goes live once it passes its checks.")
    later(() => advance(c.id), 1400)
  }
  const stop = (c: Seeded) => {
    patch(c.id, { build: undefined })
    say("Stopped. Nothing changed.")
  }
  const sendChange = () => {
    if (!current) return
    const words = change.trim()
    if (!words) return
    const at = pointAt ? `${pointAt}: ` : ""
    if (current.build?.phase === "waiting") {
      patch(current.id, { build: { ...current.build, phase: "planning", ask: at + words } })
      later(() => advance(current.id), 1000)
      say("Changing the plan")
    } else if (current.build) {
      say("Wait for this build to finish")
      return
    } else {
      askChange(current.id, at + words)
      say(`${botName(current)} is planning it`)
    }
    setChange("")
    setPointAt("")
  }
  const restore = (c: Seeded, v: number) => {
    const version = c.version + 1
    patch(c.id, {
      version,
      age: "Just now",
      drawn: {
        ...c.drawn,
        history: [
          { version, line: `Back to v${v}`, when: "Just now", checked: true },
          ...c.drawn.history,
        ],
      },
    })
    say(`Went back to v${v}, as v${version}`)
  }
  const makeCanvas = (words: string) => {
    count.current += 1
    const id = `new${count.current}`
    const title = words.length > 32 ? `${words.slice(0, 30).replace(/\s+\S*$/, "")}…` : words
    const c: Seeded = {
      id,
      bot: bot.id,
      title,
      hue: (count.current * 70) % 360,
      version: 0,
      age: "Just now",
      widget: null,
      build: { phase: "planning", ask: words },
      drawn: { kpis: [], bars: [], rows: [], history: [], tools: [] },
    }
    setCanvases((all) => [c, ...all])
    go(id)
    setChanges(true)
    later(() => advance(id), 1200)
  }
  const faceOf = (id: string) => faces.find((t) => t.id === id)
  const toggleFace = (c: Seeded, on: boolean) => {
    const w = c.widget
    if (!w) return
    setFaces((all) =>
      on
        ? [...all.filter((t) => t.id !== c.id), { id: c.id, size: size ?? w.size }]
        : all.filter((t) => t.id !== c.id),
    )
  }
  const sizeFace = (s: WidgetSize) => {
    setSize(s)
    const c = sheet === "widget" ? (current ?? byId("energy")) : undefined
    if (c && faceOf(c.id))
      setFaces((all) => all.map((t) => (t.id === c.id ? { ...t, size: s } : t)))
  }

  // the home
  const mine = everyone ? canvases : canvases.filter((c) => c.bot === bot.id)
  /** What Places draws for each canvas, as the live place notes it when its list is read. */
  const placeLabels: PlaceCanvases = {}
  for (const c of canvases)
    (placeLabels[c.bot] ??= {})[c.id] = c.mark
      ? { title: c.title, mark: c.mark }
      : { title: c.title }
  const labelsKey = JSON.stringify(placeLabels)
  useEffect(() => {
    for (const [owner, list] of Object.entries(JSON.parse(labelsKey) as PlaceCanvases))
      notePlaceCanvases(
        owner,
        Object.entries(list).map(([id, c]) => ({ id, ...c })),
      )
  }, [labelsKey])
  const building = mine.filter((c) => c.build && c.build.phase !== "waiting")
  const waiting = mine.filter((c) => c.build?.phase === "waiting")
  const shown = shownCanvases(mine, order)
  const lead = leadParts(mine)
  const face = (c: Seeded, size: WidgetSize, saved?: boolean) =>
    saved ? (
      <SavedWidget canvas={c} size={size} />
    ) : (
      <DrawnWidget title={c.title} mark={c.mark} hue={c.hue} size={size} drawn={c.drawn} />
    )
  const tileOf = (c: Seeded, saved?: boolean) => {
    const t = faceOf(c.id)
    return t && c.widget ? (
      <FaceTile
        key={c.id}
        canvas={c}
        size={t.size}
        sizes={c.widget.sizes}
        onResize={(at) =>
          setFaces((all) => all.map((x) => (x.id === c.id ? { ...x, size: at } : x)))
        }
        coin={everyone ? botById(c.bot) : undefined}
        onOpen={() => go(c.id)}
      >
        {face(c, t.size, saved)}
      </FaceTile>
    ) : (
      <CanvasCard
        key={c.id}
        canvas={c}
        face={everyone}
        small={smallCards.includes(orderKey(c))}
        onResize={(at) => setCardSmall(orderKey(c), at === "2x2")}
        art={
          <PageBars
            bars={c.drawn.bars.length ? c.drawn.bars : [2, 3, 2, 4, 3]}
            hue={c.hue}
            className="h-14"
          />
        }
        onOpen={() => go(c.id)}
      />
    )
  }
  const home = cached ? (
    <CanvasCachedBoard
      heading={<PageTitle title="Canvas" />}
      faces={
        <CanvasGrid label="Saved widgets">
          {faces.flatMap((t) => {
            const c = byId(t.id)
            return c ? [tileOf(c, true)] : []
          })}
        </CanvasGrid>
      }
      note={start === "cachedaway" ? "Couldn’t reach Hermes’s host" : "Reading canvases…"}
    />
  ) : (
    <CanvasHome
      title="Canvas"
      arranging={start === "arrange"}
      loading={start === "loading"}
      lead={lead}
      cards={shown.map((c) => tileOf(c))}
      empty={!mine.length}
    />
  )

  // a canvas
  const page = current && (
    <div className="flex size-full min-h-0">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <PageHeader
          canvas={current}
          historyOpen={changes}
          onBack={() => {
            setOpen(null)
            setChanges(false)
          }}
          onWidget={current.widget ? () => setSheet("widget") : undefined}
          onHistory={() => setChanges((o) => !o)}
          onMore={(button) => {
            menuFrom.current = button
            setSheet(sheet === "options" ? "" : "options")
          }}
        />
        {current.foreign && (
          <ForeignBand
            onTrust={() => {
              patch(current.id, { foreign: false })
              say(`${current.title} can use its tools now`)
            }}
          />
        )}
        {pointing && (
          <PointBand
            onCancel={() => {
              setPointing(false)
            }}
          />
        )}
        <div
          className={cn("relative min-h-0 flex-1 overflow-y-auto", pointing && "cursor-crosshair")}
          onClickCapture={(e) => {
            if (!pointing) return
            e.preventDefault()
            setPointing(false)
            setPointAt("The week’s bars")
            setChanges(true)
          }}
        >
          {current.version ? (
            <div
              className={cn(
                pointing && "[&_[data-part=bars]]:ring-2 [&_[data-part=bars]]:ring-info",
              )}
            >
              <DrawnPage title={current.title} hue={current.hue} drawn={current.drawn} />
            </div>
          ) : (
            <NoPage build={current.build} />
          )}
        </div>
      </div>
      {changes && (
        <ChangesPanel
          canvas={current}
          botName={botName(current)}
          versions={current.drawn.history}
          onClose={() => setChanges(false)}
          onApprove={() => approve(current)}
          onStop={() => stop(current)}
          onRestore={(v) => restore(current, v)}
          box={
            <ChangeBox
              value={change}
              onChange={setChange}
              onSend={sendChange}
              planning={current.build?.phase === "waiting"}
              pointAt={pointAt || undefined}
              onPoint={
                current.version
                  ? () => {
                      setPointing(true)
                      if (phone) setChanges(false)
                    }
                  : undefined
              }
              onUnpoint={() => setPointAt("")}
            />
          }
        />
      )}
    </div>
  )

  // the sheets
  const sheetC = current ?? (sheet === "widget" ? byId("energy") : undefined)
  const widgetSize =
    size ?? (sheetC && faceOf(sheetC.id)?.size) ?? sheetC?.widget?.size ?? WIDGET_DEFAULT_SIZE
  const over = (
    <>
      {startPlus && (
        <CanvasStartSheet
          ideas={STARTERS}
          onFiles={() => {
            setStartPlus(false)
            setStartFiles((all) => [...all, `photo-${all.length + 1}.jpg`])
          }}
          onIdea={(s) => {
            setAsk(s)
            setStartPlus(false)
          }}
          onClose={() => setStartPlus(false)}
        />
      )}
      {sheet === "widget" && sheetC && (
        <WidgetSheet
          canvas={sheetC}
          preview={
            sheetC.widget
              ? (at) => (
                  <div className={cn(mode === "dark" && "dark")}>
                    <WidgetFace size={at}>
                      <DrawnWidget
                        title={sheetC.title}
                        mark={sheetC.mark}
                        hue={sheetC.hue}
                        size={at}
                        drawn={sheetC.drawn}
                      />
                    </WidgetFace>
                  </div>
                )
              : undefined
          }
          size={widgetSize}
          onSize={sizeFace}
          mode={mode}
          onMode={setMode}
          refresh={sheetC.widget?.refresh ?? WIDGET_DEFAULT_REFRESH_MINUTES}
          onRefresh={(minutes) => {
            const w = sheetC.widget
            if (w) patch(sheetC.id, { widget: { ...w, refresh: minutes } })
          }}
          onHome={start === "widget" ? () => say("Added to home screen") : undefined}
          onRefreshNow={() => say("Drawing it again")}
          onRemove={() => {
            askChange(sheetC.id, "Remove the widget")
            setSheet("")
            say("Removing the widget is a change. The plan waits for your OK.")
          }}
          onClose={() => {
            setSheet("")
            setSize(null)
          }}
        />
      )}
      {sheet === "options" && current && (
        <CanvasMenu
          canvas={current}
          anchor={menuFrom}
          settings
          onWidget={phone ? () => setSheet("widget") : undefined}
          onAddWidget={() => {
            setSheet("")
            setChange(ADD_WIDGET_ASK)
            setChanges(true)
          }}
          face={Boolean(faceOf(current.id))}
          onFace={(on) => {
            setSheet("")
            toggleFace(current, on)
            say(on ? "Shows as its widget" : "Shows as its card")
          }}
          onPin={() => {
            setSheet("")
            if (!current.pinned)
              setCanvasOrder((was) =>
                toFront(was, shownCanvases(mine, was).map(orderKey), orderKey(current)),
              )
            patch(current.id, { pinned: !current.pinned })
          }}
          inPlaces={places.order.includes(canvasPlaceId(current.bot, current.id))}
          onPlaces={(on) => {
            setSheet("")
            const next = withCanvasPlace(
              places.order,
              places.pinCount,
              canvasPlaceId(current.bot, current.id),
              on,
            )
            if (next.full) return say(`The sidebar holds ${MAX_PLACE_CANVASES} canvases at most.`)
            setPlaces(next)
            say(on ? "Added to sidebar" : "Removed from sidebar")
          }}
          onSettings={() => setSheet("settings")}
          onArchive={() => {
            setSheet("")
            patch(current.id, { archived: !current.archived })
            say(current.archived ? "Put back" : "Archived")
          }}
          onDelete={() => setSheet("delete")}
          onClose={closeMenu}
        />
      )}
      {sheet === "settings" && current && (
        <SettingsSheet
          canvas={current}
          onRename={(name) => patch(current.id, { title: name })}
          onMark={(mark) => patch(current.id, { mark })}
          vault={vault[current.id] ?? false}
          onVault={(on) => setVault((v) => ({ ...v, [current.id]: on }))}
          tools={current.drawn.tools}
          onTool={(id, allowed) =>
            patch(current.id, {
              drawn: {
                ...current.drawn,
                tools: current.drawn.tools.map((t) => (t.id === id ? { ...t, allowed } : t)),
              },
            })
          }
          withData={withData}
          onWithData={setWithData}
          onExport={() => say(withData ? "Exported with its data" : "Exported without its data")}
          onClose={() => setSheet("")}
        />
      )}
      {sheet === "delete" && current && (
        <DeleteSheet
          canvas={current}
          onDelete={() => {
            setCanvases((all) => all.filter((c) => c.id !== current.id))
            setFaces((all) => all.filter((t) => t.id !== current.id))
            setOpen(null)
            setSheet("")
            say(`${current.title} deleted`)
          }}
          onKeep={() => setSheet("")}
        />
      )}
      {toast && <Toast>{toast}</Toast>}
    </>
  )

  // Android's own screens, as the stories show them
  if (start === "homescreen" || start === "picker") {
    const on = (id: string, s: WidgetSize) => {
      const c = byId(id)
      if (!c) return null
      return (
        <WidgetFace size={s}>
          <DrawnWidget title={c.title} mark={c.mark} hue={c.hue} size={s} drawn={c.drawn} />
        </WidgetFace>
      )
    }
    return (
      <div className="relative size-full overflow-hidden">
        <HomeScreenMock
          tiles={
            <>
              {on("energy", "4x2")}
              <div className="flex gap-4">
                {on("plants", "2x2")}
                {on("bins", "2x2")}
              </div>
            </>
          }
        />
        {start === "picker" && (
          <PickerMock
            rows={canvases
              .filter((c) => c.widget && !c.archived)
              .map((c) => ({
                title: c.title,
                bot: botName(c),
                sizes: c.widget?.sizes ?? [...WIDGET_SIZES],
                mark: c.mark,
                hue: c.hue,
              }))}
          />
        )}
      </div>
    )
  }

  // A standalone canvas: opened from its home-screen shortcut, the page is the whole screen.
  if (start === "standalone" && current) {
    return (
      <div className="flex size-full min-h-0 flex-col bg-background">
        <div className="relative min-h-0 flex-1 overflow-y-auto">
          <DrawnPage title={current.title} hue={current.hue} drawn={current.drawn} />
        </div>
        {over}
      </div>
    )
  }

  const openPlace = current ? canvasPlaceId(current.bot, current.id) : undefined
  return (
    <PageFrame
      place="canvas"
      current={openPlace && places.order.includes(openPlace) ? openPlace : undefined}
      order={places.order}
      pinCount={places.pinCount}
      onOrder={(next, pinCount) => setPlaces({ order: next, pinCount })}
      onGo={(next) => {
        const of = isCanvasPlace(next) ? canvasOfPlace(next) : undefined
        if (of) setOpen(of.id)
        else if (next === "canvas") setOpen(null)
      }}
      lines={canvasLines(places.order, placeLabels)}
      bot={bot}
      superAgent={everyone}
      placeLines={{
        canvas: waiting.length
          ? {
              line: `${waiting.length} ${waiting.length === 1 ? "needs" : "need"} you`,
              tone: "info",
              dot: true,
            }
          : {
              line: building.length
                ? `${building.length} building`
                : String(mine.filter((c) => !c.archived).length),
            },
      }}
      foot={
        !current && start !== "cachedaway" ? (
          <div
            aria-disabled={loadingBoard || undefined}
            inert={loadingBoard || undefined}
            className={loadingBoard ? "pointer-events-none opacity-55" : undefined}
          >
            <StartBox
              choices={startChoices}
              value={startChoice}
              onChoice={setStartChoice}
              text={ask}
              onText={setAsk}
              onSend={() => {
                const words = ask.trim()
                if (!words) return
                makeCanvas(words)
                setAsk("")
                setStartFiles([])
              }}
              placeholder={
                startChoice === "widget" ? "What should the widget show?" : "Make something…"
              }
              label={startChoice === "widget" ? "Start a widget" : "Make something…"}
              files={startFiles.map((name, i) => ({
                name,
                onRemove: () => setStartFiles((all) => all.filter((_, j) => j !== i)),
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
            />
          </div>
        ) : undefined
      }
      over={over}
    >
      {page ?? home}
    </PageFrame>
  )
}
