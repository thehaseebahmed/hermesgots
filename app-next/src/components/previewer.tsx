/**
 * The Previewer, as Panel draws it: a file opens beside what you were doing rather than over it. On
 * a phone it is a sheet that leaves the top of the screen showing; from 1024 px it is a panel at the
 * right edge, with the screen still there to its left. A picture is drawn whole, double tap to zoom,
 * with the files it came with in a strip under it. A note reads as the chat draws a reply, and
 * where the host can save it, Write edits its markdown, beside a live preview on a desktop. Any file
 * can be quoted into the chat or saved to this device under its own name.
 */
import {
  AtSignIcon,
  DownloadIcon,
  FileIcon,
  FileTextIcon,
  GlobeIcon,
  ImageIcon,
  MusicIcon,
  VideoIcon,
  WorkflowIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react"
import {
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react"

import { Dialog } from "@base-ui/react/dialog"
import { Drawer } from "@base-ui/react/drawer"
import { swapTabsAcross, useClosing } from "@/lib/motion"
import { canDownload, saveFile } from "@/lib/preview-download"
import {
  changedLines,
  changedWords,
  NOTE_DRAWN_MAX,
  previewSub,
  shapeOf,
  stepTo,
  viewOf,
  type PreviewFile,
  type PreviewView,
} from "@/lib/preview-file"
import { words as saidBy } from "@/lib/profile-words"
import { previewerPage } from "@/lib/sandboxed-document"
import { tell } from "@/lib/tell"
import { cn } from "@/lib/utils"
import { DocumentFrame } from "./document-frame"
import { Markdown } from "./markdown"
import { OverlayFrameContext, STILL_LAYER, useOverlayLayer } from "./overlay"
import { Presence } from "./presence"
import { useDevice } from "./responsive"
import { AskOnce } from "./sheets"
import { play } from "@/lib/sounds"

export type { PreviewFile } from "@/lib/preview-file"

/** A note's two tabs. Write shows only where the host can save the note. */
export type NoteTab = "read" | "write"

const NOTE_TABS: readonly NoteTab[] = ["read", "write"]

const VIEW_ICON: Record<PreviewView, LucideIcon> = {
  image: ImageIcon,
  video: VideoIcon,
  audio: MusicIcon,
  note: FileTextIcon,
  page: GlobeIcon,
  diagram: WorkflowIcon,
  file: FileIcon,
}

export interface PreviewerProps {
  files: PreviewFile[]
  index: number
  onIndex: (index: number) => void
  onClose: () => void
  /** The files around a picture, listed under it: Same chat, Same folder. */
  others?: string
  /** Drawn inside a pane it already fills (the work pane), never as a panel or sheet of its own. */
  embedded?: boolean
  /** Puts the file in the chat's composer as an attachment. No quote button where absent. */
  onQuote?: () => void
  /** Saves a note's new words. Write shows only where this is given. */
  onSave?: (text: string) => Promise<void>
  /** Deletes a note the host can save, as a bot's own files can be. */
  onRemove?: () => Promise<void>
  /** Reads a file again that couldn't be read. */
  onRetry?: () => void
  /** A picture has painted, so the screen can keep a copy of it on this device. */
  onPainted?: (file: PreviewFile) => void
  /** Where a moment opens: Write, its words typed, and Discard changes asked. */
  start?: { note?: NoteTab; draft?: string; leaving?: boolean }
}

/** The file body while it opens: a page of lines, or the room a picture takes. */
function PreviewSkeleton({ name, view }: { name: string; view: PreviewView }) {
  if (view === "image" || view === "diagram") {
    return (
      <div role="status" data-skeleton="preview" className="m-skeleton w-full max-w-[640px] px-6">
        <span className="sr-only">{`Opening ${name}…`}</span>
        <span aria-hidden className="m-skeleton-block block h-64 w-full rounded-2xl" />
      </div>
    )
  }
  return (
    <div
      role="status"
      data-skeleton="preview"
      className="m-skeleton flex min-h-0 w-full flex-1 flex-col p-6"
    >
      <span className="sr-only">{`Opening ${name}…`}</span>
      <div aria-hidden className="flex w-full max-w-[720px] flex-col gap-3">
        <span className="m-skeleton-block h-5 w-1/2 rounded-full" />
        <span className="m-skeleton-block h-3.5 w-full rounded-full" />
        <span className="m-skeleton-block h-3.5 w-11/12 rounded-full" />
        <span className="m-skeleton-block h-3.5 w-4/5 rounded-full" />
        <span className="m-skeleton-block h-3.5 w-full rounded-full" />
        <span className="m-skeleton-block h-3.5 w-3/4 rounded-full" />
      </div>
    </div>
  )
}

export function Previewer(props: PreviewerProps) {
  const { files, index, onClose } = props
  const file = files[index]
  const device = useDevice()
  const view = file ? viewOf(file) : "file"
  const [note, setNote] = useState<NoteTab>(props.start?.note ?? "read")
  const writing = view === "note" && note === "write" && Boolean(props.onSave)
  const [draft, setDraft] = useState<string | undefined>(props.start?.draft)
  // What the host holds once a save is through, ahead of the caller reading it back.
  const [saved, setSaved] = useState<string>()
  const base = saved ?? file?.text ?? ""
  const words = draft ?? base
  const edited = draft !== undefined && draft !== base
  // Discard changes asked, and what it leaves for: closing, or the file a step goes to.
  const [leaving, setLeaving] = useState<"close" | number | undefined>(
    props.start?.leaving ? "close" : undefined,
  )
  const leave = () => (edited ? setLeaving("close") : onClose())

  // Another file drops what was typed in the last one, and opens on Read.
  const key = file?.key
  const [shown, setShown] = useState(key)
  if (shown !== key) {
    setShown(key)
    setDraft(undefined)
    setSaved(undefined)
    setNote("read")
  }

  // A picture's measured shape, for a file whose place knew none, so the line under the name can
  // still say it once the picture has loaded.
  const [measured, setMeasured] = useState<{ key: string; w: number; h: number }>()

  if (!file) return null
  const shape =
    file.width && file.height
      ? shapeOf(file.width, file.height)
      : measured?.key === file.key
        ? shapeOf(measured.w, measured.h)
        : undefined
  const step = (by: -1 | 1) => {
    const next = stepTo(index, files.length, by)
    if (next === undefined) return
    if (edited) setLeaving(next)
    else props.onIndex(next)
  }

  // A phone sheet is dismissed by its scrim, Escape or back, so it leaves the cross off its head
  // and keeps that room for the quote and download buttons. A panel beside the screen keeps Close.
  const sheet = device === "phone" && !props.embedded

  return (
    <PanelFrame
      label={file.name}
      embedded={props.embedded}
      onClose={leave}
      onKeyDown={(e) => {
        if (writing || (e.target as HTMLElement).closest("input, textarea")) return
        if (e.key === "ArrowLeft") step(-1)
        if (e.key === "ArrowRight") step(1)
      }}
      width={
        writing && device === "desktop"
          ? "w-[min(880px,72%)]"
          : view === "image" || view === "diagram"
            ? // A drawing wants the room a picture gets: a diagram is read, not skimmed.
              "w-[min(720px,56%)]"
            : undefined
      }
    >
      <PanelHead
        file={file}
        view={view}
        sub={edited ? "Edited · not saved" : previewSub(file, shape)}
        onQuote={props.onQuote && !file.loading && !file.failed ? props.onQuote : undefined}
        onDownload={
          !file.loading && !file.failed && canDownload(file) ? () => void saveFile(file) : undefined
        }
        onClose={sheet ? undefined : leave}
      />
      <div
        // The sheet's downward swipe belongs to the header and handle: a drag in the body scrolls
        // or pans the file, and Base UI would otherwise read it as a sheet swipe on a short picture.
        data-base-ui-swipe-ignore=""
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className={cn("flex min-h-0 flex-1 flex-col", !file.loading && "m-loaded")}>
      {file.loading ? (
        view === "image" || view === "diagram" ? (
          <Middle>
            <PreviewSkeleton name={file.name} view={view} />
          </Middle>
        ) : (
          <PreviewSkeleton name={file.name} view={view} />
        )
      ) : file.failed ? (
        <Middle>
          <p className="max-w-72 text-center text-[15px] text-muted-foreground">{file.failed}</p>
          {props.onRetry && (
            <button
              type="button"
              onClick={props.onRetry}
              className="h-11 rounded-full bg-muted px-5 font-medium whitespace-nowrap hover:bg-accent"
            >
              Try again
            </button>
          )}
        </Middle>
      ) : view === "image" ? (
        <Picture
          file={file}
          files={files}
          index={index}
          others={props.others}
          onIndex={(next) => next !== index && props.onIndex(next)}
          onPainted={props.onPainted}
          onShape={(w, h) => setMeasured({ key: file.key, w, h })}
        />
      ) : view === "diagram" ? (
        <DiagramBody file={file} />
      ) : view === "note" ? (
        <NoteBody
          file={file}
          tab={writing ? "write" : "read"}
          onTab={props.onSave ? setNote : undefined}
          words={words}
          onWords={setDraft}
          split={writing && device === "desktop"}
        />
      ) : view === "video" ? (
        <Middle>
          <video
            controls
            playsInline
            src={file.src}
            aria-label={file.name}
            className="max-h-full max-w-full rounded-[18px] bg-muted"
          />
        </Middle>
      ) : view === "audio" ? (
        <Middle>
          <span className="inline-flex size-20 items-center justify-center rounded-3xl bg-muted">
            <MusicIcon aria-hidden className="size-8 text-muted-foreground" />
          </span>
          <audio controls src={file.src} aria-label={file.name} className="w-full max-w-80" />
        </Middle>
      ) : view === "page" ? (
        <div className="min-h-0 flex-1 px-4 pb-3">
          <DocumentFrame
            title={file.name}
            sandbox="allow-scripts"
            doc={previewerPage(file.text ?? "", file.folder)}
            className="size-full rounded-[18px] bg-background ring-1 ring-border"
          />
        </div>
      ) : (
        <Middle>
          <span className="inline-flex size-20 items-center justify-center rounded-3xl bg-muted">
            <FileIcon aria-hidden className="size-8 text-muted-foreground" />
          </span>
          <p className="text-center text-[15px] text-muted-foreground">
            The app can’t show this kind of file.
          </p>
        </Middle>
      )}
        </div>
      </div>
      {writing ? (
        <WriteFoot
          lines={edited ? changedLines(base, words) : 0}
          onUndo={() => setDraft(undefined)}
          onSave={async () => {
            try {
              await props.onSave!(words)
              play("success")
              setSaved(words)
              setDraft(undefined)
            } catch (error) {
              tell.error(saidBy(error, "Couldn’t save it."))
            }
          }}
          onRemove={props.onRemove}
          name={file.name}
        />
      ) : null}
      <Presence>
        {leaving !== undefined && (
          <AskOnce
            title="Discard changes?"
            body={`What you typed in ${file.name} isn’t saved.`}
            yes="Discard"
            no="Keep editing"
            onYes={() => {
              setLeaving(undefined)
              setDraft(undefined)
              if (leaving === "close") onClose()
              else props.onIndex(leaving)
            }}
            onNo={() => setLeaving(undefined)}
          />
        )}
      </Presence>
    </PanelFrame>
  )
}

/**
 * The Previewer's frame, for anything opened beside a screen rather than over it: a sheet on a phone
 * that leaves the top of the screen showing, a panel at the right edge from 1024 px. Escape closes it.
 */
export function PanelFrame({
  label,
  embedded,
  onClose,
  onKeyDown,
  width,
  children,
}: {
  label: string
  /** Drawn inside a pane it already fills, with no panel or sheet around it. */
  embedded?: boolean
  onClose: () => void
  onKeyDown?: (e: KeyboardEvent<HTMLElement>) => void
  /** The panel's width from 1024 px, 460 px unless given. */
  width?: string
  children: ReactNode
}) {
  const wide = useDevice() !== "phone"
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const embeddedFrame = useRef<HTMLElement>(null)
  const outerFrame = useContext(OverlayFrameContext)
  const frameHost = outerFrame ?? host
  const closing = useClosing()
  const open = !closing
  // Escape asks to close; a guarded close (an edited note) keeps the frame open for its question.
  const onOpenChange = (next: boolean) => {
    if (!next) onClose()
  }
  // The frame takes a history entry like a sheet: browser and Android back ask its own close first.
  useOverlayLayer(open && !embedded, onClose)

  // Keys reach an embedded pane only from inside it, so it takes focus as it opens and gives it
  // back to what had it as it goes. This runs before Write's box takes focus, so the box keeps it.
  useLayoutEffect(() => {
    if (!embedded) return
    const before = document.activeElement as HTMLElement | null
    embeddedFrame.current?.focus({ preventScroll: true })
    return () => {
      if (before?.isConnected) before.focus({ preventScroll: true })
    }
  }, [embedded])

  if (embedded)
    return (
      <section
        ref={embeddedFrame}
        role="dialog"
        aria-label={label}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose()
          else onKeyDown?.(e)
        }}
        className="relative flex h-full min-h-0 w-full flex-col bg-popover text-popover-foreground outline-none"
      >
        <OverlayFrameContext.Provider value={outerFrame}>{children}</OverlayFrameContext.Provider>
      </section>
    )

  const surface = cn(
    "relative flex min-h-0 flex-col bg-popover text-popover-foreground outline-none",
    wide
      ? "m-panel pointer-events-auto h-full shadow-xl ring-1 ring-border"
      : "m-sheet h-[calc(100%-var(--safe-top)-4.5rem)] w-full rounded-t-[28px] shadow-xl",
    wide && (width ?? "w-[460px]"),
  )
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape") return
    onKeyDown?.(e)
  }
  const content = (
    <>
      {!wide && (
        <span aria-hidden className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-border" />
      )}
      <OverlayFrameContext.Provider value={frameHost}>{children}</OverlayFrameContext.Provider>
    </>
  )
  return wide ? (
    <div
      ref={setHost}
      data-closing={closing || undefined}
      className="pointer-events-none absolute inset-0 z-30 flex justify-end overflow-clip pt-[var(--safe-top)]"
    >
      <Dialog.Root
        open={open}
        modal={false}
        disablePointerDismissal
        onOpenChange={onOpenChange}
      >
        <Dialog.Portal
          container={frameHost}
          keepMounted
          data-closing={closing || undefined}
          className="contents"
        >
          <Dialog.Popup
            ref={panel}
            aria-label={label}
            aria-modal="true"
            initialFocus={panel}
            onKeyDown={keys}
            className={surface}
          >
            {content}
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  ) : (
    <div ref={setHost} data-closing={closing || undefined} className="contents">
      <Drawer.Root open={open} swipeDirection="down" onOpenChange={onOpenChange}>
        <Drawer.Portal
          container={frameHost}
          keepMounted
          data-closing={closing || undefined}
          className="contents"
        >
          <Drawer.Backdrop
            forceRender
            className="m-scrim absolute inset-0 z-30 overflow-hidden overscroll-contain bg-black/32"
          />
          <Drawer.Viewport
            {...STILL_LAYER}
            className="absolute inset-0 z-30 flex flex-col justify-end overflow-hidden overscroll-contain"
          >
            <Drawer.Popup
              ref={panel}
              aria-label={label}
              aria-modal="true"
              initialFocus={panel}
              onKeyDown={keys}
              className={cn(
                surface,
                "transition-transform duration-[var(--dur-short4)] ease-[var(--ease-emphasized-decelerate)] data-swiping:transition-none",
                "[transform:translateY(var(--drawer-swipe-movement-y))]",
              )}
            >
              {content}
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.Root>
    </div>
  )
}

/** The panel's head: what the file is, its name, the line under it, the actions. */
function PanelHead({
  file,
  view,
  sub,
  onQuote,
  onDownload,
  onClose,
}: {
  file: PreviewFile
  view: PreviewView
  sub: string
  onQuote?: () => void
  onDownload?: () => void
  /** Left out on a phone sheet, which dismisses by scrim, Escape or back. */
  onClose?: () => void
}) {
  const Icon = VIEW_ICON[view]
  return (
    <header className="flex shrink-0 items-center gap-3 px-4 pt-3 pb-3">
      <span
        aria-hidden
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted"
      >
        <Icon className="size-5 text-muted-foreground" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{file.name}</p>
        {sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
      </div>
      {onQuote && <RoundButton label="Quote in chat" onClick={onQuote} icon={AtSignIcon} />}
      {onDownload && <RoundButton label="Download" onClick={onDownload} icon={DownloadIcon} />}
      {onClose && <RoundButton label="Close" onClick={onClose} icon={XIcon} />}
    </header>
  )
}

export function RoundButton({
  label,
  icon: Icon,
  onClick,
}: {
  label: string
  icon: LucideIcon
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-accent"
    >
      <Icon aria-hidden className="size-5" />
    </button>
  )
}

/** What fills the panel when it isn't a picture or a note: one thing, centred. */
function Middle({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-6 pb-4">
      {children}
    </div>
  )
}

/** A note's two tabs in one pill: Read and Write. */
function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string
  tabs: { id: T; label: string }[]
  value: T
  onChange: (id: T) => void
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="flex shrink-0 gap-1 rounded-full bg-muted p-1"
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={value === tab.id}
          onClick={() => onChange(tab.id)}
          className={cn(
            "h-9 flex-1 rounded-full px-4 text-sm font-medium whitespace-nowrap",
            value === tab.id
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

const ZOOM_MAX = 6

interface View {
  scale: number
  x: number
  y: number
}

/**
 * What a drawing stands in: a box that takes the room the files leave, never less than half the
 * screen. Ctrl and scroll, or a trackpad pinch, zooms at the pointer; two fingers pinch on a touch
 * screen, a zoomed drawing drags around, and a double tap or double click goes in or back to whole.
 * A plain scroll is left to the panel. A picture and a diagram zoom the same way, so the diagram is
 * a child here rather than a second copy of this.
 */
function ZoomBox({
  label,
  plate = "bg-muted",
  children,
}: {
  label: string
  /** What the drawing is laid on. */
  plate?: string
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 })
  const now = useRef(view)
  const pointers = useRef(new Map<number, { x: number; y: number }>())

  // Zooms by `by` with the point (x, y), from the box's centre, staying where it is.
  const zoomAt = (by: number, x: number, y: number) => {
    const el = box.current
    const was = now.current
    const scale = Math.min(ZOOM_MAX, Math.max(1, was.scale * by))
    const k = scale / was.scale
    set(el, { scale, x: x - (x - was.x) * k, y: y - (y - was.y) * k })
  }
  const set = (el: HTMLElement | null, next: View) => {
    // A picture never leaves the box: at whole size it sits centred, zoomed it pans to its edges.
    const w = el ? ((next.scale - 1) * el.clientWidth) / 2 : 0
    const h = el ? ((next.scale - 1) * el.clientHeight) / 2 : 0
    const view =
      next.scale <= 1
        ? { scale: 1, x: 0, y: 0 }
        : {
            scale: next.scale,
            x: Math.min(w, Math.max(-w, next.x)),
            y: Math.min(h, Math.max(-h, next.y)),
          }
    now.current = view
    setView(view)
  }
  const fromCentre = (clientX: number, clientY: number) => {
    const rect = box.current!.getBoundingClientRect()
    return { x: clientX - rect.left - rect.width / 2, y: clientY - rect.top - rect.height / 2 }
  }

  // The wheel has to be held from the page, which React's own listener can't do.
  const wheel = useEffectEvent((e: WheelEvent) => {
    // A plain wheel scrolls the panel. Ctrl + wheel (and a trackpad pinch, which arrives as a
    // wheel with Ctrl held) zooms at the pointer.
    if (!e.ctrlKey) return
    const by = Math.exp(-e.deltaY * 0.01)
    e.preventDefault()
    const at = fromCentre(e.clientX, e.clientY)
    zoomAt(by, at.x, at.y)
  })
  useEffect(() => {
    const el = box.current
    if (!el) return
    const listen = (e: WheelEvent) => wheel(e)
    el.addEventListener("wheel", listen, { passive: false })
    return () => el.removeEventListener("wheel", listen)
  }, [])

  const zoomed = view.scale > 1
  return (
    <div
      ref={box}
      role="group"
      aria-label={label}
      className={cn(
        "relative min-h-[clamp(240px,50dvh,640px)] flex-1 overflow-hidden rounded-[18px]",
        plate,
        // Whole, a drag scrolls the panel; zoomed, it moves the drawing.
        zoomed ? "cursor-grab touch-none active:cursor-grabbing" : "touch-pan-y",
      )}
      onDoubleClick={(e) => {
        const at = fromCentre(e.clientX, e.clientY)
        if (zoomed) set(box.current, { scale: 1, x: 0, y: 0 })
        else zoomAt(2.5, at.x, at.y)
      }}
      onPointerDown={(e) => {
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const all = pointers.current
        const last = all.get(e.pointerId)
        if (!last) return
        const before = [...all.values()]
        all.set(e.pointerId, { x: e.clientX, y: e.clientY })
        if (all.size === 2) {
          const after = [...all.values()]
          const gap = (p: { x: number; y: number }[]) =>
            Math.hypot(p[0]!.x - p[1]!.x, p[0]!.y - p[1]!.y)
          const mid = fromCentre((after[0]!.x + after[1]!.x) / 2, (after[0]!.y + after[1]!.y) / 2)
          if (gap(before) > 0) zoomAt(gap(after) / gap(before), mid.x, mid.y)
        } else if (all.size === 1 && now.current.scale > 1) {
          const was = now.current
          set(box.current, { ...was, x: was.x + e.clientX - last.x, y: was.y + e.clientY - last.y })
        }
      }}
      onPointerUp={(e) => pointers.current.delete(e.pointerId)}
      onPointerCancel={(e) => pointers.current.delete(e.pointerId)}
    >
      <div
        className="absolute inset-0 flex items-center justify-center"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
      >
        {children}
      </div>
    </div>
  )
}

/**
 * A picture, whole, with the files it came with in a snap-scrolling strip under it. The strip
 * always moves a whole file at a time and opens on the one being drawn. Double tap zooms in, or
 * back to whole.
 */
function Picture({
  file,
  files,
  index,
  others = "Same chat",
  onIndex,
  onPainted,
  onShape,
}: {
  file: PreviewFile
  files: PreviewFile[]
  index: number
  others?: string
  onIndex: (index: number) => void
  onPainted?: (file: PreviewFile) => void
  onShape: (w: number, h: number) => void
}) {
  const strip = useRef<HTMLUListElement>(null)

  // The gallery opens scrolled to the file being drawn, and follows it as the arrows step along.
  useLayoutEffect(() => {
    const el = strip.current
    const item = el?.children[index] as HTMLElement | undefined
    if (!el || !item) return
    el.scrollLeft = item.offsetLeft
  }, [index, files.length])
  useEffect(() => {
    const el = strip.current
    if (!el || typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(() => {
      const item = el.children[index] as HTMLElement | undefined
      if (item) el.scrollLeft = item.offsetLeft
    })
    watch.observe(el)
    return () => watch.disconnect()
  }, [index, files.length])

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 pb-3">
      {file.src ? (
        <ZoomBox
          // Zoom belongs to the picture it was set on: the next one opens whole.
          key={file.key}
          label={file.name}
        >
          <img
            src={file.src}
            alt={file.name}
            draggable={false}
            onLoad={(e) => {
              onShape(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)
              onPainted?.(file)
            }}
            className="max-h-full max-w-full object-contain select-none"
          />
        </ZoomBox>
      ) : (
        <div className="flex min-h-[clamp(240px,50dvh,640px)] flex-1 items-center justify-center rounded-[18px] bg-muted">
          <ImageIcon aria-hidden className="size-10 text-muted-foreground" />
        </div>
      )}
      <ul
        ref={strip}
        aria-label={others}
        className="relative flex shrink-0 snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {files.map((one, at) => {
          const view = viewOf(one)
          const Icon = VIEW_ICON[view]
          return (
            <li key={one.key} className="shrink-0 snap-start snap-always">
              <button
                type="button"
                aria-label={one.name}
                aria-current={at === index || undefined}
                onClick={() => onIndex(at)}
                className={cn(
                  "flex size-28 flex-col items-center justify-center gap-1.5 overflow-hidden rounded-2xl bg-muted p-2",
                  at === index && "ring-2 ring-(--hub) ring-inset",
                )}
              >
                {view === "image" && one.src ? (
                  <img
                    src={one.src}
                    alt=""
                    onLoad={() => onPainted?.(one)}
                    className="size-full rounded-xl object-cover"
                  />
                ) : (
                  <>
                    <Icon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                    <span className="w-full truncate text-center text-xs">{one.name}</span>
                  </>
                )}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/**
 * A diagram a reply drew, larger: the svg it already had, in the box a picture is drawn in — so a tap
 * and two fingers do here what they do to a picture, and a phone and a panel both give it far more
 * room than the reply did. It is laid on the panel's own card, the colour the drawing's boxes and
 * words were worked out against.
 */
function DiagramBody({ file }: { file: PreviewFile }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 pb-3">
      <ZoomBox label="The drawing" plate="bg-card ring-1 ring-border">
        <div
          className="size-full [&>svg]:block [&>svg]:h-full [&>svg]:w-full"
          dangerouslySetInnerHTML={{ __html: file.svg ?? "" }}
        />
      </ZoomBox>
    </div>
  )
}

/** A note: Read draws it as a reply is drawn; Write is its markdown, with a preview on a desktop. */
function NoteBody({
  file,
  tab,
  onTab,
  words,
  onWords,
  split,
}: {
  file: PreviewFile
  tab: NoteTab
  onTab?: (tab: NoteTab) => void
  words: string
  onWords: (words: string) => void
  split: boolean
}) {
  const phone = useDevice() === "phone"
  const body = useRef<HTMLDivElement>(null)
  const pickTab = (next: NoteTab) => {
    if (!onTab || next === tab) return
    swapTabsAcross(NOTE_TABS, tab, next, () => onTab(next), body.current)
  }
  const read =
    words.length > NOTE_DRAWN_MAX ? (
      <pre className="font-sans text-base whitespace-pre-wrap">{words}</pre>
    ) : words.trim() ? (
      <Markdown text={words} className="text-base" />
    ) : (
      <p className="text-[15px] text-muted-foreground">Nothing written yet</p>
    )
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-3">
      {onTab && (
        <Tabs
          label={file.name}
          value={tab}
          onChange={pickTab}
          tabs={[
            { id: "read", label: "Read" },
            { id: "write", label: "Write" },
          ]}
        />
      )}
      <div ref={body} className="flex min-h-0 flex-1 flex-col gap-3">
        {tab === "read" ? (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">{read}</div>
        ) : (
          <div className={cn("flex min-h-0 flex-1 gap-4", split && "grid grid-cols-2")}>
            <Source label={file.name} words={words} onWords={onWords} wrap={phone} />
            {split && (
              <div
                aria-label="Preview"
                className="min-h-0 overflow-y-auto overscroll-contain rounded-2xl px-4 py-3 ring-1 ring-border"
              >
                {read}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * A note's markdown. On a tablet or a desktop, line numbers run down its side and a long line
 * scrolls rather than wraps; a phone wraps it, since nothing there scrolls sideways, and leaves the
 * numbers out, which would no longer sit beside their lines.
 */
function Source({
  label,
  words,
  onWords,
  wrap,
}: {
  label: string
  words: string
  onWords: (words: string) => void
  wrap: boolean
}) {
  const lines = words.split("\n").length
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    box.current?.focus({ preventScroll: true })
  }, [])
  // A wrapped line takes rows the count of lines doesn't know, so the box grows to its words.
  useLayoutEffect(() => {
    const el = box.current
    if (!wrap || !el) return
    el.style.height = "auto"
    el.style.height = `${el.scrollHeight}px`
  }, [wrap, words])
  return (
    <div
      className={cn(
        "flex min-h-0 min-w-0 flex-1 rounded-2xl bg-muted font-code leading-6",
        wrap ? "overflow-x-hidden overflow-y-auto overscroll-contain" : "overflow-auto overscroll-contain",
      )}
    >
      {!wrap && (
        <div
          aria-hidden
          className="sticky left-0 shrink-0 bg-muted py-3 pr-3 pl-3 text-right text-[13px] text-muted-foreground/70 select-none"
        >
          {Array.from({ length: lines }, (_, at) => (
            <div key={at}>{at + 1}</div>
          ))}
        </div>
      )}
      <textarea
        ref={box}
        aria-label={label}
        value={words}
        onChange={(e) => onWords(e.target.value)}
        rows={lines}
        wrap={wrap ? "soft" : "off"}
        spellCheck={false}
        className={cn(
          "min-w-0 flex-1 resize-none overflow-hidden bg-transparent py-3 pr-4 text-base leading-6 outline-none",
          wrap ? "pl-4 break-words whitespace-pre-wrap" : "whitespace-pre",
        )}
      />
    </div>
  )
}

/** Under Write: how much changed, Undo and Save; with nothing changed, Delete file where it can be. */
function WriteFoot({
  lines,
  name,
  onUndo,
  onSave,
  onRemove,
}: {
  lines: number
  name: string
  onUndo: () => void
  onSave: () => Promise<void>
  onRemove?: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  return (
    <div className="flex shrink-0 items-center gap-2 border-t border-border px-4 pt-3 pb-[max(1rem,var(--safe-bottom))]">
      {lines > 0 ? (
        <>
          <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
            {changedWords(lines)}
          </span>
          <button
            type="button"
            data-sound="undo"
            onClick={onUndo}
            className="h-11 rounded-full px-4 font-medium whitespace-nowrap hover:bg-accent"
          >
            Undo
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await onSave()
              } finally {
                setBusy(false)
              }
            }}
            className="h-11 rounded-full bg-(--hub) px-5 font-semibold whitespace-nowrap text-primary-foreground disabled:opacity-50"
          >
            Save
          </button>
        </>
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">No changes</span>
          {onRemove && (
            <button
              type="button"
              onClick={() => setAsking(true)}
              className="h-11 rounded-full px-4 font-medium whitespace-nowrap text-destructive-ink hover:bg-destructive/10"
            >
              Delete file
            </button>
          )}
        </>
      )}
      <Presence>
        {asking && onRemove && (
          <AskOnce
            title={`Delete ${name}?`}
            body="The bot starts it again from nothing."
            yes="Delete"
            no="Cancel"
            onYes={async () => {
              setAsking(false)
              try {
                await onRemove()
              } catch (error) {
                tell.error(saidBy(error, `Couldn’t delete ${name}.`))
              }
            }}
            onNo={() => setAsking(false)}
          />
        )}
      </Presence>
    </div>
  )
}
