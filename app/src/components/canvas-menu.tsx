/**
 * A canvas's actions, drawn once for every head that carries them (ADR 0130, ADR 0234): Sync now on
 * the page's head, Add to Home where the phone can pin one, Add Widget to Home where the canvas has a
 * widget, and Export where the host saves one, over Pin and Archive, and Delete under a rule — with
 * the question the delete opens and the sentence its answer leaves.
 *
 * The title beside it stays the canvas's options door, so a head holds one door to the sheet and one
 * to the actions rather than two of either. Both of the canvas's screens draw this — the page's head
 * and the edit chat's — since a canvas is saved, put away or deleted from wherever the reader is, and
 * the question and the toast travel with the row that opens them so neither screen can word them its
 * own.
 *
 * What a press writes is the caller's: `onUpdate` writes the mark and `onRemove` deletes the canvas
 * and leaves for the list. A mark the host refuses leaves the record it holds, and the delete's
 * sentence is said only once the write landed. Export is offered only where the host advertises
 * `canvas_transfer` and the canvas has a page to save, since a file of nothing is no file.
 */
import {
  DownloadIcon,
  HousePlusIcon,
  LayoutGridIcon,
  RefreshCwIcon,
  Trash2Icon,
} from "lucide-react"
import { useState } from "react"

import { CanvasExport } from "@/components/canvas-export"
import { CanvasWidgetPinSheet } from "@/components/canvas-widget-pin-sheet"
import { BarMenu, archiveItem, pinItem, type BarMenuItem } from "@/components/chat/bar-menu"
import { ConfirmDestructive } from "@/components/confirm-destructive"
import type { CanvasMode } from "@/lib/canvas-document"
import type { Canvas, CanvasChanges } from "@/lib/canvases"
import { canPinCanvas, pinCanvasShortcut } from "@/lib/canvas-shortcut"
import { canPinCanvasWidget } from "@/lib/canvas-widget-native"
import type { Profile } from "@/lib/db"
import { quietly } from "@/lib/report"
import { tell } from "@/lib/tell"

export function CanvasMenu({
  canvas,
  profile,
  mode = "light",
  exportable = false,
  widgetable = false,
  onUpdate,
  onRemove,
  onSync,
}: {
  canvas: Canvas
  /** Bot profile owning this canvas, needed when pinning a live Android widget. */
  profile?: Profile
  /** Current colour mode for rendering the widget pin preview. */
  mode?: CanvasMode
  /** Whether this bot's host saves a canvas as a file (`canvas_transfer`), which offers Export. */
  exportable?: boolean
  /** Whether this bot's host advertises `canvas_widgets`, which offers widget pinning on Android. */
  widgetable?: boolean
  /** Writes the canvas's record; the host's answer is what the screens redraw from. */
  onUpdate: (changes: CanvasChanges) => Promise<void>
  /** Deletes the canvas and takes the reader to the list. */
  onRemove: () => Promise<unknown>
  /**
   * Reads the canvas and its data from the host now: the page's head offers it, where the rows a page
   * draws from are what the reader is looking at. The edit chat's head draws no page, so has none.
   */
  onSync?: () => void
}) {
  const [deleting, setDeleting] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [pinning, setPinning] = useState(false)
  const [pinningWidget, setPinningWidget] = useState(false)
  const mark = (changes: CanvasChanges) => void onUpdate(changes).catch(quietly("Marking a canvas"))
  const remove = async () => {
    await onRemove()
    tell.success("Canvas deleted.")
  }
  // The phone's own dialog is the confirmation, so the app says nothing when the request is sent; a
  // launcher that won't pin, or a build too old to, is what it can honestly report.
  const pin = async () => {
    if (pinning) return
    setPinning(true)
    try {
      await pinCanvasShortcut(canvas)
    } catch (error) {
      const reason = error instanceof Error ? error.message : ""
      tell.error(reason || "Couldn't add this canvas to your home screen.")
    } finally {
      setPinning(false)
    }
  }
  const canWidget = canPinCanvasWidget() && widgetable && Boolean(canvas.widget && profile)
  const above: BarMenuItem[] = [
    ...(onSync ? [{ id: "sync", label: "Sync now", icon: RefreshCwIcon, onSelect: onSync }] : []),
    ...(canPinCanvas()
      ? [
          {
            id: "home",
            label: "Add to Home",
            icon: HousePlusIcon,
            onSelect: () => void pin(),
          },
        ]
      : []),
    ...(canWidget
      ? [
          {
            id: "widget",
            label: "Add Widget to Home",
            icon: LayoutGridIcon,
            onSelect: () => setPinningWidget(true),
          },
        ]
      : []),
    ...(exportable && canvas.version > 0
      ? [
          {
            id: "export",
            label: "Export",
            icon: DownloadIcon,
            onSelect: () => setExporting(true),
          },
        ]
      : []),
  ]
  return (
    <>
      <BarMenu
        label="Canvas options"
        above={above}
        marks={[
          pinItem(canvas.pinned, () => mark({ pinned: !canvas.pinned })),
          archiveItem(canvas.archived, () => mark({ archived: !canvas.archived })),
        ]}
        danger={[
          {
            id: "delete",
            label: "Delete",
            icon: Trash2Icon,
            onSelect: () => setDeleting(true),
          },
        ]}
      />
      {exporting && (
        <CanvasExport
          onClose={() => setExporting(false)}
          canvasId={canvas.id}
          title={canvas.title}
        />
      )}
      {canWidget && canvas.widget && profile && (
        <CanvasWidgetPinSheet
          open={pinningWidget}
          onOpenChange={setPinningWidget}
          canvas={canvas}
          widget={canvas.widget}
          profile={profile}
          mode={mode}
        />
      )}
      <ConfirmDestructive
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${canvas.title}?`}
        description="Its page, data and chat go with it. This can't be undone."
        confirmLabel="Delete"
        cancelLabel="Keep it"
        onConfirm={remove}
      />
    </>
  )
}
