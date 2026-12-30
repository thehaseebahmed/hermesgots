/**
 * A canvas saved as one file (`canvas_transfer.py`), opened from its Options: the page, its memory
 * and its tests always, its data only where the reader switches it on. What the data weighs is read
 * as the sheet opens, so the reader knows what they are handing over before they hand it. Its
 * caller mounts it for each opening, so the switch starts off and the summary is read afresh.
 */
import { useEffect, useState } from "react"

import { Popup, PopupContent, PopupHeader, PopupTitle } from "@/components/popup"
import { Refusal } from "@/components/banner"
import { Group, SwitchRow } from "@/components/settings-chrome"
import { Button } from "@/components/ui/button"
import { dataLine } from "@/lib/canvas-transfer"
import { exportCanvasFile, exportSummary } from "@/lib/canvases"
import type { CanvasExportSummary } from "@/lib/hermes"
import { useRefusal } from "@/lib/use-refusal"

export function CanvasExport({
  onClose,
  canvasId,
  title,
}: {
  onClose: () => void
  canvasId: string
  /** The canvas's title, which the file is named from. */
  title: string
}) {
  const [data, setData] = useState(false)
  const [summary, setSummary] = useState<CanvasExportSummary | null | undefined>(undefined)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let live = true
    exportSummary(canvasId).then(
      (found) => live && setSummary(found),
      () => live && setSummary(null),
    )
    return () => {
      live = false
    }
  }, [canvasId])

  const hold = useRefusal(canvasId)

  const save = async () => {
    setSaving(true)
    let ok = false
    try {
      ok = await hold.write("export the canvas", () => exportCanvasFile(canvasId, title, data))
    } finally {
      setSaving(false)
    }
    if (ok) onClose()
  }

  return (
    <Popup open onOpenChange={(open) => !open && onClose()}>
      <PopupContent size="md">
        <PopupHeader>
          <PopupTitle>Export</PopupTitle>
        </PopupHeader>
        <div data-canvas-export className="flex flex-col gap-4 px-4 pb-4">
          <Group>
            <SwitchRow
              id="canvas-export-data"
              title="Include data"
              subtitle={dataLine(summary)}
              checked={data}
              disabled={saving || !summary || summary.documents === 0}
              onCheckedChange={setData}
            />
          </Group>
          <Refusal hold={hold} />
          <Button data-canvas-export-save disabled={saving} onClick={() => void save()}>
            {saving ? "Exporting…" : "Export"}
          </Button>
        </div>
      </PopupContent>
    </Popup>
  )
}
