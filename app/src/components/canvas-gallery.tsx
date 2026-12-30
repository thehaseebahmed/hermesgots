/**
 * The Gallery (`gallery.py`, ADR 0180): the canvases the store publishes, as the section's bot reads
 * them from the store's index, each installed on that bot with one press. An installed canvas is a
 * foreign one, like an imported file, so it opens under the banner a foreign page stands under. Its
 * caller mounts it for each opening, so the list is read afresh.
 */
import { CloudOffIcon, LayoutGridIcon } from "lucide-react"
import { useEffect, useState } from "react"

import { Refusal } from "@/components/banner"
import { CanvasMark } from "@/components/canvas-mark"
import { EmptyPane } from "@/components/empty-pane"
import { Popup, PopupContent, PopupHeader, PopupTitle } from "@/components/popup"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { formatBytes } from "@/lib/attachment-caps"
import { installFromGallery, readGallery, type Canvas } from "@/lib/canvases"
import type { Profile } from "@/lib/db"
import type { GalleryEntry } from "@/lib/hermes"
import { useRefusal } from "@/lib/use-refusal"

export function CanvasGallery({
  onClose,
  profile,
  onInstalled,
}: {
  onClose: () => void
  profile: Profile
  onInstalled: (canvas: Canvas) => void
}) {
  const [entries, setEntries] = useState<GalleryEntry[] | null | undefined>(undefined)
  const [installing, setInstalling] = useState<string | null>(null)
  const hold = useRefusal(profile.id)

  const [attempt, setAttempt] = useState(0)
  const profileId = profile.id
  useEffect(() => {
    const abort = new AbortController()
    readGallery(profile, abort.signal).then(
      (found) => !abort.signal.aborted && setEntries(found),
      () => !abort.signal.aborted && setEntries(null),
    )
    return () => abort.abort()
    // The profile object is rebuilt on every emission of its live query; its id is what names the host.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId, attempt])

  const install = async (slug: string) => {
    if (installing) return
    setInstalling(slug)
    let made: Canvas | undefined
    await hold.write("Install the canvas", async () => {
      made = await installFromGallery(profile, slug)
    })
    setInstalling(null)
    if (made) onInstalled(made)
  }

  return (
    <Popup open onOpenChange={(open) => !open && onClose()}>
      <PopupContent size="xl">
        <PopupHeader>
          <PopupTitle>Gallery</PopupTitle>
        </PopupHeader>
        <div data-canvas-gallery className="flex flex-col gap-3 px-4 pb-4">
          <Refusal hold={hold} />
          {entries === undefined && (
            <div className="flex justify-center py-8 text-muted-foreground">
              <Spinner />
            </div>
          )}
          {entries === null && (
            <div className="flex min-h-48 flex-col">
              <EmptyPane icon={CloudOffIcon} slot="canvas-gallery-failed">
                The Gallery couldn't be read.
              </EmptyPane>
              <Button
                variant="outline"
                className="mx-auto mb-3 h-11"
                onClick={() => {
                  setEntries(undefined)
                  setAttempt((n) => n + 1)
                }}
              >
                Try again
              </Button>
            </div>
          )}
          {entries?.length === 0 && (
            <div className="flex min-h-48 flex-col">
              <EmptyPane icon={LayoutGridIcon} slot="canvas-gallery-empty">
                Canvases the store publishes appear here.
              </EmptyPane>
            </div>
          )}
          {entries && entries.length > 0 && (
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {entries.map((entry) => (
                <li
                  key={entry.slug}
                  data-gallery-entry={entry.slug}
                  className="flex flex-col gap-3 rounded-2xl bg-muted/60 p-3"
                >
                  <div className="flex items-start gap-3">
                    <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-card text-muted-foreground">
                      {entry.image ? (
                        <img src={entry.image} alt="" className="size-full object-cover" />
                      ) : (
                        <CanvasMark mark={entry.mark ?? undefined} />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{entry.title}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {[entry.category, `v${entry.version}`, formatBytes(entry.size)]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                  </div>
                  {entry.summary && (
                    <p className="text-sm text-muted-foreground">{entry.summary}</p>
                  )}
                  <Button
                    variant="outline"
                    className="mt-auto h-11"
                    data-gallery-install={entry.slug}
                    disabled={Boolean(entry.needs) || installing !== null}
                    onClick={() => void install(entry.slug)}
                  >
                    {installing === entry.slug
                      ? "Installing…"
                      : entry.needs
                        ? `Needs plugin ${entry.needs}`
                        : "Install"}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </PopupContent>
    </Popup>
  )
}
