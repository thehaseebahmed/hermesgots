/**
 * The reader's own samples for Settings › Developer › Dictation test: the list, the ways to make one
 * (a recording, a sound file, a recent dictation or typed words) and the form that turns the words
 * heard into an answer to mark models by. Samples stay on this device.
 */
import { AudioLinesIcon, FileAudioIcon, HistoryIcon, MicIcon, PencilIcon } from "lucide-react"
import { useEffect, useState } from "react"

import { INPUT, PageSheet, SheetField } from "@/components/page-frame"
import { SheetRow } from "@/components/sheets"
import { Elapsed, Meter } from "@/components/take-meter"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { elapsedClock } from "@/lib/clock"
import type { OwnSample } from "@/lib/dictation-test"
import { cn } from "@/lib/utils"

const detail = (sample: OwnSample) =>
  [
    sample.audioMs === undefined ? "Text" : elapsedClock(sample.audioMs),
    sample.country,
    sample.language,
  ]
    .filter(Boolean)
    .join(" · ")

export function SamplesSheet({
  samples,
  noModel,
  onOpen,
  onRecord,
  onFile,
  onTakes,
  onWrite,
  onClose,
}: {
  samples: OwnSample[]
  /** No transcription model is on the device, so sound can't be turned into words. */
  noModel?: boolean
  onOpen: (sample: OwnSample) => void
  onRecord: () => void
  onFile: () => void
  onTakes: () => void
  onWrite: () => void
  onClose: () => void
}) {
  const needs = noModel ? "Download a transcription model first" : undefined
  return (
    <PageSheet title="My samples" onClose={onClose}>
      <div className="-mx-2 flex flex-col">
        <SheetRow
          icon={MicIcon}
          title="Record"
          sub={needs}
          onClick={needs ? undefined : onRecord}
        />
        <SheetRow
          icon={FileAudioIcon}
          title="Choose a sound file"
          sub={needs}
          onClick={needs ? undefined : onFile}
        />
        <SheetRow icon={HistoryIcon} title="Use a recent dictation" onClick={onTakes} />
        <SheetRow icon={PencilIcon} title="Write one" onClick={onWrite} />
      </div>
      {samples.length > 0 && (
        <div className="-mx-2 flex flex-col border-t border-border pt-3">
          {samples.map((sample) => (
            <SheetRow
              key={sample.id}
              title={sample.wanted}
              sub={detail(sample)}
              onClick={() => onOpen(sample)}
            />
          ))}
        </div>
      )}
    </PageSheet>
  )
}

/** The mic open for a sample: how loud, how long, and Stop. */
export function RecordSheet({
  levels,
  since,
  hearing,
  onStop,
  onClose,
}: {
  levels?: number[]
  /** When the mic opened; unset until it has. */
  since?: number
  /** The recording is over and its words are being written down. */
  hearing?: boolean
  onStop: () => void
  onClose: () => void
}) {
  return (
    <PageSheet
      title="Record a sample"
      onClose={onClose}
      foot={
        <Button
          className="h-12 flex-1 rounded-full text-base"
          disabled={!since || hearing}
          onClick={onStop}
        >
          {hearing && <Spinner />}
          {hearing ? "Writing it down" : "Stop"}
        </Button>
      }
    >
      <div className="flex h-24 items-center justify-center gap-3 rounded-2xl bg-muted px-4">
        <span className="flex h-6 items-center gap-[3px]" aria-hidden>
          <Meter levels={levels} />
        </span>
        {since !== undefined && !hearing && <Elapsed since={since} />}
      </div>
    </PageSheet>
  )
}

export interface TakeChoice {
  key: string
  heard: string
  when: string
}

/** The latest dictations whose words were kept as they were heard. */
export function TakesSheet({
  takes,
  onPick,
  onClose,
}: {
  /** Unset while the hosts are asked. */
  takes?: TakeChoice[]
  onPick: (take: TakeChoice) => void
  onClose: () => void
}) {
  return (
    <PageSheet title="Recent dictations" onClose={onClose}>
      {!takes ? (
        <div className="flex h-24 items-center justify-center">
          <Spinner className="size-5" aria-label="Loading" />
        </div>
      ) : takes.length ? (
        <div className="-mx-2 flex flex-col">
          {takes.map((take) => (
            <SheetRow
              key={take.key}
              title={take.heard}
              sub={take.when}
              onClick={() => onPick(take)}
            />
          ))}
        </div>
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">
          Dictations you make show here.
        </p>
      )}
    </PageSheet>
  )
}

/** What the form holds; `said` only where there is sound. */
export interface SampleDraft {
  heard: string
  wanted: string
  said?: string
  country: string
  language: string
}

const AREA = cn(INPUT, "field-sizing-content h-auto min-h-20 resize-none py-3 leading-snug")

/** The answer a sample is marked by. The first answer is a model's own try, there to be corrected. */
export function SampleForm({
  draft,
  editing,
  sound,
  suggesting,
  onDraft,
  onSave,
  onDelete,
  onClose,
}: {
  draft: SampleDraft
  /** A sample already kept, which can be deleted. */
  editing?: boolean
  sound?: Uint8Array
  /** A model is writing the first answer. */
  suggesting?: boolean
  onDraft: (change: Partial<SampleDraft>) => void
  onSave: () => void
  onDelete?: () => void
  onClose: () => void
}) {
  const typed = sound === undefined
  const ready = Boolean(draft.heard.trim() && draft.wanted.trim() && (typed || draft.said?.trim()))
  return (
    <PageSheet
      title={editing ? "Edit sample" : "New sample"}
      onClose={onClose}
      foot={
        <>
          {onDelete && (
            <Button
              variant="secondary"
              className="h-12 rounded-full px-6 text-base text-destructive-ink"
              onClick={onDelete}
            >
              Delete
            </Button>
          )}
          <Button
            className="h-12 flex-1 rounded-full text-base"
            disabled={!ready || suggesting}
            onClick={onSave}
          >
            Save
          </Button>
        </>
      }
    >
      {sound && <Player sound={sound} />}
      {typed ? (
        <SheetField label="Heard">
          <textarea
            className={AREA}
            value={draft.heard}
            placeholder="um send it to Maya no wait to Tom"
            onChange={(event) => onDraft({ heard: event.target.value })}
          />
        </SheetField>
      ) : (
        <SheetField label="Said" note="word for word">
          <textarea
            className={AREA}
            value={draft.said ?? ""}
            onChange={(event) => onDraft({ said: event.target.value })}
          />
        </SheetField>
      )}
      <SheetField label="Should be typed">
        <span className="relative flex">
          <textarea
            className={AREA}
            value={draft.wanted}
            disabled={suggesting}
            placeholder={suggesting ? undefined : "Send it to Tom."}
            onChange={(event) => onDraft({ wanted: event.target.value })}
          />
          {suggesting && (
            <Spinner className="absolute top-4 left-4" aria-label="Writing a first answer" />
          )}
        </span>
      </SheetField>
      <div className="grid grid-cols-2 gap-3">
        <SheetField label="Country" note="optional">
          <input
            className={INPUT}
            value={draft.country}
            maxLength={60}
            onChange={(event) => onDraft({ country: event.target.value })}
          />
        </SheetField>
        <SheetField label="First language" note="optional">
          <input
            className={INPUT}
            value={draft.language}
            maxLength={60}
            onChange={(event) => onDraft({ language: event.target.value })}
          />
        </SheetField>
      </div>
    </PageSheet>
  )
}

function Player({ sound }: { sound: Uint8Array }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const made = URL.createObjectURL(new Blob([new Uint8Array(sound)], { type: "audio/wav" }))
    // oxlint-disable-next-line react/set-state-in-effect -- the address has to be given back when the sheet goes
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [sound])
  return (
    <div className="flex items-center gap-3">
      <AudioLinesIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      <audio
        controls
        src={url}
        aria-label="Recording"
        className="h-11 min-w-0 flex-1 dark:[color-scheme:dark]"
      />
    </div>
  )
}
