/**
 * Canvas's home and sheets, as the board draws them and the live place reuses them: the home with
 * every canvas, each as its card or its widget, a widget's own sheet, a canvas's options, and the
 * Android home screen and picker the stories show.
 */
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  BookmarkMinusIcon,
  BookmarkPlusIcon,
  DownloadIcon,
  FrameIcon,
  HousePlusIcon,
  MoonIcon,
  LayoutGridIcon,
  PanelTopIcon,
  PaperclipIcon,
  PinIcon,
  PinOffIcon,
  RefreshCwIcon,
  SlidersHorizontalIcon,
  SmartphoneIcon,
  SunIcon,
  Trash2Icon,
} from "lucide-react"
import { useEffect, useState, type ReactNode, type RefObject } from "react"

import { cn } from "@/lib/utils"
import { moveIn, setCanvasOrder } from "@/lib/canvas-order"
import { Switch } from "@/components/ui/switch"
import type { CanvasMode } from "@/lib/canvas-document"
import {
  MARKS,
  refreshWords,
  sizeWords,
  type CanvasView,
  type ToolView,
  type WidgetSize,
} from "./canvas-data"
import { CanvasGrid, CanvasMark } from "./canvas-parts"
import { OptionsMenu } from "./options-menu"
import { PageSheet, PageTitle, PageTopBar, PhoneTop, PillButton } from "./page-frame"
import { useDevice } from "./responsive"
import { BottomSheet, SheetRow } from "./sheets"
import { RefreshStepper } from "./refresh-stepper"
import { WidgetResizeGrid } from "./widget-resize-grid"
import { LeadParts, type Tone } from "./work-marks"

/**
 * Canvas while its list can't be read: the title, the canvases that show their widget as kept on
 * this device, drawn from saved data, and a line saying why the rest are missing.
 */
export function CanvasCachedBoard({
  heading,
  faces,
  note,
  inHub = false,
}: {
  heading: ReactNode
  /** The saved faces, in their grid. */
  faces?: ReactNode
  note: ReactNode
  inHub?: boolean
}) {
  const phone = useDevice() === "phone"
  return (
    <div
      className={cn(
        "flex flex-col gap-6",
        phone ? (inHub ? "pb-6" : "px-4 pb-6") : "mx-auto w-full max-w-[1120px] px-7 pt-7 pb-8",
      )}
    >
      {heading}
      {faces}
      {typeof note === "string" ? (
        <p className="text-[15px] text-muted-foreground">{note}</p>
      ) : (
        note
      )}
    </div>
  )
}

/**
 * Canvas's home: the title and what needs you, then every canvas in one grid, each as
 * its card or, where you chose, its widget, archived ones faded at the end. Holding a tile arranges
 * it on a phone, and every tile wider, until a tap elsewhere. With nothing made yet the grid's place
 * holds one line.
 */
export function CanvasHome({
  title,
  lead,
  cards,
  empty,
  botName = "Hermes",
  inHub,
  loading,
  homeRow,
  onBack,
  backTo,
  onSearch,
  top,
  arranging = false,
}: {
  title: string
  /** Puts the title in a bar of the page's own, as Lineup does. */
  top?: (title: ReactNode) => ReactNode
  lead: { t: string; tone?: Tone }[]
  cards: ReactNode[]
  /** Nothing made at all. */
  empty: boolean
  botName?: string
  /** Drawn in the app's hub, which brings its own phone header and gutters. */
  inHub?: boolean
  /** The list is still on its way: draw the title and skeleton cards in the home's shape. */
  loading?: boolean
  /** The home sits in the page row, under the hub's own header on a phone. */
  homeRow?: boolean
  onBack?: () => void
  backTo?: string
  onSearch?: () => void
  /** Opens already arranging, as a story shows it. */
  arranging?: boolean
}) {
  const device = useDevice()
  const phone = device === "phone"
  const bar = phone && inHub && !homeRow
  const [editing, setEditing] = useState(arranging)
  const arrange = (from: string, to: string, shown: string[]) =>
    setCanvasOrder((was) => moveIn(was, shown, from, to))
  const heading = (
    <PageTitle title={title} sub={loading || !empty ? <LeadParts parts={lead} /> : undefined} />
  )
  return (
    <div
      className={cn(
        "m-loaded mx-auto flex w-full max-w-[1120px] flex-col gap-6",
        phone ? (inHub ? "pb-10" : "px-4 pb-10") : "px-7 pt-7 pb-10",
      )}
    >
      {phone && !inHub && <PhoneTop search="Search canvases" />}
      {top ? (
        top(heading)
      ) : bar ? (
        <PageTopBar onBack={onBack} backTo={backTo} onSearch={onSearch}>
          {heading}
        </PageTopBar>
      ) : (
        heading
      )}
      {loading ? (
        <CanvasLoading />
      ) : (
        <>
          <section aria-label="Canvases" className="flex flex-col gap-3">
            {empty ? (
              <EmptySlot tall>No canvases yet. Ask {botName} for a page below.</EmptySlot>
            ) : (
              <CanvasGrid editing={editing} onEditing={setEditing} onMove={arrange}>
                {cards}
              </CanvasGrid>
            )}
          </section>
        </>
      )}
    </div>
  )
}

/** An empty section's one line, in the place its tiles or cards would take. */
export function EmptySlot({ children, tall }: { children: ReactNode; tall?: boolean }) {
  return (
    <p
      className={cn(
        "flex items-center justify-center rounded-3xl border border-dashed border-border px-6 text-center text-sm text-muted-foreground",
        tall ? "h-40" : "h-24",
      )}
    >
      {children}
    </p>
  )
}

export function CanvasLoading() {
  return (
    <div role="status" data-skeleton="canvas" className="m-skeleton flex flex-col gap-6">
      <span className="sr-only">Reading your canvases…</span>
      <section aria-label="Canvases" className="flex flex-col gap-3">
        <div aria-hidden>
          <CanvasGrid>
            {[0, 1, 2].map((card) => (
              <div
                key={card}
                className="flex flex-col overflow-hidden rounded-3xl bg-card ring-1 ring-border/40"
                style={{ gridColumn: "span 2" }}
              >
                <div className="m-skeleton-block min-h-0 flex-1" />
                <div className="flex items-center gap-2.5 p-3.5">
                  <span className="m-skeleton-block size-8 shrink-0 rounded-lg" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="m-skeleton-block h-4 w-2/3 rounded-full" />
                    <span className="m-skeleton-block h-3 w-1/2 rounded-full" />
                  </span>
                </div>
              </div>
            ))}
          </CanvasGrid>
        </div>
      </section>
    </div>
  )
}

/** A switch row in a sheet: its words, then the switch. */
export function SwitchRow({
  title,
  sub,
  on,
  onChange,
}: {
  title: string
  sub?: string
  on: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center gap-3">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{title}</span>
        {sub && <span className="block text-xs text-muted-foreground">{sub}</span>}
      </span>
      <Switch checked={on} onCheckedChange={(next) => onChange(next)} aria-label={title} />
    </label>
  )
}

/** The Canvas + sheet: add files, or pick an idea to put in the box. */
export function CanvasStartSheet({
  ideas,
  onFiles,
  onIdea,
  onClose,
}: {
  ideas: string[]
  onFiles: () => void
  onIdea: (words: string) => void
  onClose: () => void
}) {
  return (
    <BottomSheet label="Add to your canvas" onClose={onClose}>
      <SheetRow
        icon={PaperclipIcon}
        title="Add files"
        sub="Photos, a PDF or a note"
        onClick={onFiles}
      />
      <p className="px-2 pt-1 pb-1 text-sm font-semibold">Ideas</p>
      {ideas.map((s) => (
        <SheetRow key={s} icon={FrameIcon} title={s} onClick={() => onIdea(s)} />
      ))}
    </BottomSheet>
  )
}

/**
 * A canvas's widget: the widget on a home screen's grid, sized by dragging its corner, a light or
 * dark switch over it, then how often it's drawn on a stepper, and its actions as list rows. A canvas
 * with no widget asks for one from its … menu instead (`CanvasMenu`).
 */
export function WidgetSheet({
  canvas,
  preview,
  size,
  onSize,
  mode,
  onMode,
  refresh,
  onRefresh,
  onHome,
  onRefreshNow,
  onRemove,
  onClose,
}: {
  canvas: CanvasView
  /** The widget drawn at a size, in the mode picked. */
  preview?: (size: WidgetSize) => ReactNode
  size: WidgetSize
  onSize: (s: WidgetSize) => void
  mode: CanvasMode
  onMode: (m: CanvasMode) => void
  refresh: number
  onRefresh: (minutes: number) => void
  /** Pins it to the home screen; absent outside the Android app. */
  onHome?: () => void
  onRefreshNow: () => void
  onRemove: () => void
  onClose: () => void
}) {
  const w = canvas.widget
  if (!w) return null
  const missing = !w.sizes.includes(size)
  const dark = mode === "dark"
  return (
    <PageSheet title="Widget" sub={canvas.title} narrow onClose={onClose}>
      <div className="flex items-center gap-2">
        <span className="flex-1 text-sm text-muted-foreground" aria-live="polite">
          {missing && "Not made yet"}
        </span>
        <button
          type="button"
          aria-label={dark ? "Preview in light" : "Preview in dark"}
          onClick={() => onMode(dark ? "light" : "dark")}
          className="inline-flex size-11 items-center justify-center rounded-full hover:bg-accent"
        >
          {dark ? (
            <SunIcon aria-hidden className="size-5" />
          ) : (
            <MoonIcon aria-hidden className="size-5" />
          )}
        </button>
      </div>
      <WidgetResizeGrid size={size} made={w.sizes} onSize={onSize}>
        {(at) => preview?.(at)}
      </WidgetResizeGrid>
      {missing && (
        <p className="text-sm text-muted-foreground">Ask for {sizeWords(size)} in Change it.</p>
      )}
      <div className="border-t pt-4">
        <RefreshStepper minutes={refresh} onChange={onRefresh} />
      </div>
      <div className="-mx-2 flex flex-col border-t pt-2">
        {onHome ? (
          <SheetRow icon={SmartphoneIcon} title="Add to home screen" onClick={onHome} />
        ) : (
          <p className="px-2 py-2 text-sm text-muted-foreground">
            Home screen widgets are in the Android app.
          </p>
        )}
        <SheetRow icon={RefreshCwIcon} title="Refresh now" onClick={onRefreshNow} />
        <SheetRow icon={Trash2Icon} title="Remove widget" danger onClick={onRemove} />
      </div>
    </PageSheet>
  )
}

/**
 * A canvas's … menu: its widget, pin, Places, its settings, the home screen, archive and delete.
 * Each row shows only where the host can do it.
 */
export function CanvasMenu({
  canvas,
  anchor,
  settings,
  onWidget,
  onAddWidget,
  face,
  onFace,
  onPin,
  inPlaces,
  onPlaces,
  onSettings,
  onHome,
  onHomeShortcut,
  onArchive,
  onDelete,
  onClose,
}: {
  canvas: CanvasView
  /** The … button it opened from. */
  anchor?: RefObject<HTMLElement | null>
  /** Whether the host offers any of what Settings holds. */
  settings: boolean
  /** Each is left out where the host doesn't offer it, and its row goes with it. */
  onWidget?: () => void
  /** Where the canvas has no widget: starts the ask for one in its box. */
  onAddWidget?: () => void
  /** Whether Canvas's list shows its widget in place of its card; the row needs a widget. */
  face?: boolean
  onFace?: (on: boolean) => void
  onPin: () => void
  /** Whether it stands in Places, the sidebar's and the dock's shortcuts. */
  inPlaces?: boolean
  /** Left out where there are no Places to add it to, and its row goes with it. */
  onPlaces?: (on: boolean) => void
  onSettings: () => void
  onHome?: () => void
  onHomeShortcut?: () => void
  onArchive: () => void
  onDelete: () => void
  onClose: () => void
}) {
  const w = canvas.widget
  return (
    <OptionsMenu label="Canvas options" title={canvas.title} anchor={anchor} onClose={onClose}>
      {w
        ? onWidget && (
            <SheetRow
              icon={FrameIcon}
              title="Widget"
              sub={`${sizeWords(w.size)} · ${refreshWords(w.refresh)}`}
              onClick={onWidget}
            />
          )
        : onAddWidget && <SheetRow icon={FrameIcon} title="Add widget" onClick={onAddWidget} />}
      {w && onFace && (
        <SheetRow
          icon={face ? PanelTopIcon : LayoutGridIcon}
          title={face ? "Show as card" : "Show as widget"}
          onClick={() => onFace(!face)}
        />
      )}
      <SheetRow
        icon={canvas.pinned ? PinOffIcon : PinIcon}
        title={canvas.pinned ? "Unpin from top" : "Pin to the top"}
        onClick={onPin}
      />
      {onPlaces && (
        <SheetRow
          icon={inPlaces ? BookmarkMinusIcon : BookmarkPlusIcon}
          title={inPlaces ? "Remove from sidebar" : "Add to sidebar"}
          onClick={() => onPlaces(!inPlaces)}
        />
      )}
      {settings && <SheetRow icon={SlidersHorizontalIcon} title="Settings" onClick={onSettings} />}
      {onHomeShortcut && (
        <SheetRow icon={HousePlusIcon} title="Add to Home" onClick={onHomeShortcut} />
      )}
      {w && onHome && (
        <SheetRow icon={SmartphoneIcon} title="Add Widget to Home" onClick={onHome} />
      )}
      <SheetRow
        icon={canvas.archived ? ArchiveRestoreIcon : ArchiveIcon}
        title={canvas.archived ? "Put it back" : "Archive"}
        onClick={onArchive}
      />
      <SheetRow icon={Trash2Icon} title="Delete" danger onClick={onDelete} />
    </OptionsMenu>
  )
}

/**
 * A canvas's settings, from its menu: its name, its mark, wiki backup, the tools it may use and
 * export. Each part shows only where the host can do it.
 */
export function SettingsSheet({
  canvas,
  onRename,
  onMark,
  vault,
  onVault,
  tools,
  onTool,
  withData,
  onWithData,
  onExport,
  onClose,
}: {
  canvas: CanvasView
  /** Writes the name once the box is left or Enter is pressed. Left out where the host can't. */
  onRename?: (name: string) => void
  onMark?: (mark: string) => void
  /** Whether it's backed up to a wiki, where the host can; undefined where it can't. */
  vault?: boolean
  onVault?: (on: boolean) => void
  tools: ToolView[]
  onTool: (id: string, allowed: boolean) => void
  withData: boolean
  onWithData: (on: boolean) => void
  onExport?: () => void
  onClose: () => void
}) {
  // The name is the record's, so a read that lands while the sheet is open fills the box again.
  const [name, setName] = useState(canvas.title)
  useEffect(() => setName(canvas.title), [canvas.title])
  const commitName = () => {
    const next = name.trim()
    if (next && next !== canvas.title) onRename?.(next)
    else setName(canvas.title)
  }
  return (
    <PageSheet title="Settings" onClose={onClose}>
      {onRename && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">Name</span>
          <input
            value={name}
            aria-label="Canvas name"
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur()
            }}
            className="h-12 rounded-full bg-muted px-4 text-base outline-none"
          />
        </div>
      )}
      {onMark && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">Mark</span>
          <div role="radiogroup" aria-label="Mark" className="flex flex-wrap gap-1.5">
            {Object.keys(MARKS).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-label={m.replace("-", " ")}
                aria-checked={canvas.mark === m}
                onClick={() => onMark(m)}
                className={cn(
                  "rounded-[30%] p-0.5",
                  canvas.mark === m ? "ring-2 ring-foreground" : "ring-1 ring-transparent",
                )}
              >
                <CanvasMark mark={m} hue={canvas.hue} size={34} />
              </button>
            ))}
          </div>
        </div>
      )}
      {vault !== undefined && onVault && (
        <SwitchRow
          title="Back up to a wiki"
          sub="Its page and data, as notes"
          on={vault}
          onChange={onVault}
        />
      )}
      {tools.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium">Tools it may use</span>
          {tools.map((t) => (
            <SwitchRow
              key={t.id}
              title={t.name}
              sub={`${t.what} · ${t.allowed ? "Allowed" : "Not allowed"}`}
              on={t.allowed}
              onChange={(on) => onTool(t.id, on)}
            />
          ))}
        </div>
      )}
      {onExport && canvas.version > 0 && (
        <div className="flex items-center gap-2">
          <label className="flex flex-1 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={withData}
              onChange={(e) => onWithData(e.target.checked)}
              className="size-4 accent-foreground"
            />
            Include data
          </label>
          <PillButton size={44} onClick={onExport}>
            <DownloadIcon aria-hidden className="size-4" />
            Export
          </PillButton>
        </div>
      )}
    </PageSheet>
  )
}

/** Deleting a canvas asks once: its page, data, widget and chat go with it. */
export function DeleteSheet({
  canvas,
  onDelete,
  onKeep,
}: {
  canvas: CanvasView
  onDelete: () => void
  onKeep: () => void
}) {
  return (
    <PageSheet title={`Delete ${canvas.title}?`} onClose={onKeep}>
      <p className="text-muted-foreground">
        Its page, data, widget and chat go with it. This can’t be undone.
      </p>
      <div className="flex gap-2">
        <PillButton size={44} danger className="flex-1" onClick={onDelete}>
          Delete
        </PillButton>
        <PillButton size={44} className="flex-1" onClick={onKeep}>
          Keep it
        </PillButton>
      </div>
    </PageSheet>
  )
}

/** The Android home screen with Gots widgets on it, as a story shows it. */
export function HomeScreenMock({ tiles }: { tiles: ReactNode }) {
  return (
    <div
      className="relative flex size-full flex-col gap-6 overflow-hidden p-5 pt-12"
      style={{ background: "linear-gradient(160deg, oklch(0.55 0.1 250), oklch(0.4 0.12 300))" }}
    >
      <p className="text-center text-5xl font-light text-white tabular-nums">09:41</p>
      <p className="-mt-4 text-center text-sm text-white/80">Wednesday 16 December</p>
      <div className="mx-auto flex flex-col gap-4">{tiles}</div>
      <p className="mt-auto text-center text-xs text-white/70">Tap a widget to open its canvas</p>
    </div>
  )
}

/** Android's picker when you add a Gots Canvas widget: each canvas with a widget, its bot and sizes. */
export function PickerMock({
  rows,
}: {
  rows: { title: string; bot: string; sizes: WidgetSize[]; mark?: string; hue: number }[]
}) {
  return (
    <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col gap-3 rounded-t-[28px] bg-background p-5 shadow-2xl">
      <div>
        <p className="text-lg font-semibold">Choose a widget</p>
        <p className="text-sm text-muted-foreground">Gots Canvas</p>
      </div>
      <ul className="flex flex-col divide-y divide-border">
        {rows.map((r) => (
          <li key={r.title} className="flex items-center gap-3 py-2.5">
            <CanvasMark mark={r.mark} hue={r.hue} size={36} />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium">{r.title}</span>
              <span className="block text-sm text-muted-foreground">
                {r.bot} · {r.sizes.map(sizeWords).join(", ")}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
