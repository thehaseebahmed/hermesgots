import { useRef, useState, type ChangeEvent } from "react"
import {
  CameraIcon,
  CrosshairIcon,
  FileUpIcon,
  ImageIcon,
  PlusIcon,
  type LucideIcon,
} from "lucide-react"

import { Refusal } from "@/components/banner"
import { ModeIcon, ModeOptions, type ModeSettings } from "@/components/chat/mode-menu"
import { PickGroup, PickRow } from "@/components/pick-row"
import { Popup, PopupContent, PopupHeader, PopupTitle } from "@/components/popup"
import { Button } from "@/components/ui/button"
import { pickRoad } from "@/lib/attachment-caps"
import { DEFAULT_MODE, shownMode, type SessionMode } from "@/lib/db"
import type { PluginFeatureAnswer } from "@/lib/features"
import { useRefusal } from "@/lib/use-refusal"
import { cn } from "@/lib/utils"
import { MODE_LABELS } from "@/lib/workspace"

type Source = "camera" | "photos" | "files"

const SOURCES: { id: Source; label: string; icon: LucideIcon }[] = [
  { id: "camera", label: "Camera", icon: CameraIcon },
  { id: "photos", label: "Photos", icon: ImageIcon },
  { id: "files", label: "Files", icon: FileUpIcon },
]

/**
 * The composer's `+` button: photos, clips and files to add to the message, a session's mode, and —
 * on a canvas's screen — pointing at an element of the page. Pointing is a way to add context, as a
 * picture is, so it is asked for where the other ways are: the toolbar has room for the field, the
 * model and the send, and a fourth control beside them crowded all three.
 */
export function AttachMenu({
  disabled,
  filesFeature,
  imagesAvailable,
  onAdd,
  session,
  point,
}: {
  disabled?: boolean
  /** A project session's permission mode, picked in the same sheet. */
  session?: ModeSettings
  filesFeature: PluginFeatureAnswer
  /** Whether the model takes images, which decides whether a picture rides inline or as a file. */
  imagesAvailable: boolean
  onAdd: (files: File[]) => void
  /** A canvas's page: arming it waits for one tap on an element, which rides the next message. */
  point?: { armed: boolean; onArm: () => void }
}) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  // A source nothing can carry says why in the sheet, beside the source that was tapped: the sheet
  // stays open, and the words are the rule's own.
  const refusal = useRefusal()
  const inputs = useRef<Record<Source, HTMLInputElement | null>>({
    camera: null,
    photos: null,
    files: null,
  })

  /** Which road one source's pick takes: the bytes the model reads, the host's file, or nowhere. */
  const roadOf = (source: Source) =>
    pickRoad({ picture: source !== "files", readsImages: imagesAvailable, route: filesFeature })

  const pick = (source: Source) => {
    // A pick is the same control writing again, so the last refusal goes with it.
    refusal.clear()
    const road = roadOf(source)
    // A source nothing can carry stays tappable and says why, so the sheet never leaves a dead
    // button to guess at. The rule's sentence is the app's own, so it is said in passing rather than
    // held in the sheet as though the host had written it.
    if (road.road === "none") return refusal.refuse({ ok: false, alone: road.message })
    setOpen(false)
    inputs.current[source]?.click()
  }

  const picked = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])]
    // So picking the same file again still fires a change.
    event.target.value = ""
    if (files.length) onAdd(files)
  }

  // The mode this sheet shows, and the one a session on this bot opens in.
  const displayMode = session ? shownMode(session.mode, session.autoAvailable) : undefined
  const sessionDefault = session ? shownMode(DEFAULT_MODE, session.autoAvailable) : undefined

  const pickMode = (mode: SessionMode) => {
    // Against the record's mode, not the one shown: on a bot that cannot run Auto, tapping the Accept
    // edits the sheet displays is a real choice and the record should keep it.
    if (!session || mode === session.mode) return setOpen(false)
    setOpen(false)
    session.onMode(mode)
  }

  const pickPoint = () => {
    setOpen(false)
    point?.onArm()
  }

  const mark = displayMode && displayMode !== sessionDefault ? displayMode : undefined

  return (
    <>
      <Button
        ref={button}
        type="button"
        variant="ghost"
        size="icon-lg"
        className="relative size-11 shrink-0 rounded-full text-muted-foreground"
        aria-label={
          point?.armed
            ? "Add context, pointing at the page"
            : mark
              ? `Add context, mode: ${MODE_LABELS[mark]}`
              : "Add context"
        }
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <PlusIcon />
        {mark || point?.armed ? (
          <span className="absolute top-0.5 right-0.5 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-background">
            {mark ? (
              <ModeIcon mode={mark} className="size-2.5!" />
            ) : (
              <CrosshairIcon className="size-2.5!" />
            )}
          </span>
        ) : null}
      </Button>
      <input
        ref={(el) => void (inputs.current.camera = el)}
        name="camera"
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={picked}
      />
      {/* The gallery takes clips as well as photos: the Camera is the one that stays a still. */}
      <input
        ref={(el) => void (inputs.current.photos = el)}
        name="photos"
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={picked}
      />
      <input
        ref={(el) => void (inputs.current.files = el)}
        name="files"
        type="file"
        multiple
        className="hidden"
        onChange={picked}
      />
      <Popup open={open} onOpenChange={setOpen} anchor={button}>
        <PopupContent toastAbove>
          <PopupHeader className="pb-2">
            {/* This heading stands alone in its header, so it keeps the centre a menu's would move. */}
            <PopupTitle className="justify-center text-center">Add context</PopupTitle>
          </PopupHeader>
          <Refusal hold={refusal} className="mx-4 mb-2 sm:mx-6" />
          <div
            className={cn(
              "grid grid-cols-3 gap-4 px-4 sm:gap-5 sm:px-6",
              session || point ? "pb-2" : "pb-24 md:pb-2",
            )}
          >
            {SOURCES.map(({ id, label, icon: Icon }) => {
              // A refused source stays pressable — `disabled` would eat the tap that says why.
              const shut = roadOf(id).road === "none"
              return (
                <Button
                  key={id}
                  type="button"
                  variant="outline"
                  aria-disabled={shut || undefined}
                  className={cn(
                    "h-auto min-h-24 flex-col gap-2 rounded-2xl py-5 text-[15px] font-normal",
                    shut && "border-dashed text-muted-foreground",
                  )}
                  onClick={() => pick(id)}
                >
                  <Icon className="size-6!" />
                  {label}
                </Button>
              )
            })}
          </div>
          {point && (
            <section
              className={cn(
                "flex flex-col gap-2 px-4 pt-2 sm:px-6",
                session ? "pb-2" : "pb-24 md:pb-2",
              )}
            >
              {/* Named for what the rows are rather than for this one: the page is the first tool a
                  canvas's composer offers, and the group is where the next ones go. */}
              <h3 className="px-1 text-sm text-muted-foreground">Tools</h3>
              <PickGroup mode="toggle" surface="plate" label="Tools">
                <PickRow
                  leading={<CrosshairIcon className="size-4 text-muted-foreground" aria-hidden />}
                  title={point.armed ? "Tap an element on the page" : "Point at the page"}
                  line={
                    point.armed
                      ? "Waiting for your tap."
                      : "Adds the element you tap to your message."
                  }
                  selected={point.armed}
                  label={point.armed ? "Tap an element on the page" : "Point at the page"}
                  onPick={pickPoint}
                />
              </PickGroup>
            </section>
          )}
          {session && displayMode && (
            <section className="flex flex-col gap-2 px-4 pt-2 pb-24 sm:px-6 md:pb-2">
              <h3 className="px-1 text-sm text-muted-foreground">Mode</h3>
              <ModeOptions
                mode={displayMode}
                autoAvailable={session.autoAvailable}
                onPick={pickMode}
              />
            </section>
          )}
        </PopupContent>
      </Popup>
    </>
  )
}
