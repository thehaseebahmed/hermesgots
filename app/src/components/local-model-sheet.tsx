/**
 * The model picker sheet: the transcription models this phone can download, then how a local
 * take's words are cleaned up — Normal as heard, or Smart with its own downloaded model. Pressing a
 * row that isn't downloaded chooses it and downloads it; until it lands it wears the chosen tint
 * and its percent (`pending`), and the device keeps using what it had. Each row owns its delete.
 */
import { CheckIcon, DownloadIcon, SquareIcon, Trash2Icon } from "lucide-react"
import type { ReactNode } from "react"

import { BottomSheet } from "@/components/sheets"
import {
  APPLE_MODEL,
  SMART_MODEL_ID,
  chosenCleanup,
  chosenModelId,
  pickerDetail,
  selectableModel,
  smartModelFor,
  speechModelsFor,
  statusOf,
  type CleanupMode,
  type LocalModelId,
  type LocalModelsState,
  type PendingModels,
} from "@/lib/local-model"
import { cn } from "@/lib/utils"
import { useClosing } from "@/lib/motion"

type LocalModelSheetProps = Parameters<typeof LocalModelChoices>[0] & { onClose: () => void }

export function LocalModelSheet({ onClose, ...props }: LocalModelSheetProps) {
  return (
    <BottomSheet label="Model" onClose={onClose}>
      <p className="px-1 pb-2 text-lg font-semibold">Model</p>
      <LocalModelChoices {...props} />
    </BottomSheet>
  )
}

function LocalModelChoices({
  state,
  pending,
  smartCleanup = false,
  busy = false,
  onPick,
  onCleanup,
  onDownload,
  onDelete,
  onStop = onDelete,
}: {
  state?: LocalModelsState
  /** Choices made before their download landed, drawn as chosen. */
  pending?: PendingModels
  /** Whether Developer's Smart Cleanup switch is on; off hides the Cleanup section. */
  smartCleanup?: boolean
  busy?: boolean
  onPick: (id: LocalModelId) => void
  onCleanup: (mode: CleanupMode) => void
  onDownload: (id: LocalModelId) => void
  onDelete: (id: LocalModelId) => void
  /** Stops a download in flight; its partial files go, as a delete's do. Unset, a delete stops it. */
  onStop?: (id: LocalModelId) => void
}) {
  // Presence keeps the exiting sheet mounted for its animation. Ignore any
  // stale click on it; it no longer owns a model-choice intent.
  const closing = useClosing()
  const selectedId = pending?.speech ?? chosenModelId(state)
  const cleanup = pending?.smart && smartCleanup ? "smart" : chosenCleanup(state, smartCleanup)
  const smart = smartModelFor(state)
  const smartStatus = statusOf(state, SMART_MODEL_ID)
  const smartChosen = cleanup === "smart"
  const anyDownloading = state?.models.some((one) => one.phase === "downloading") ?? false
  return (
    <>
      <div data-setup-anchor="ai-dictation-picker">
        {speechModelsFor(state).map((model) => {
          const id = model.id
          const chosen = id === selectedId
          const status = statusOf(state, id)
          const downloading = status?.phase === "downloading"
          const ready = selectableModel(state, id)
          const words = (
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[15px] font-medium">{model.title}</span>
              <span className="text-[13px] text-muted-foreground">{pickerDetail(model)}</span>
            </span>
          )
          return (
            <div
              key={id}
              className={cn(
                "flex min-h-[60px] items-center gap-2 rounded-[14px] pr-1",
                chosen ? "bg-success/10" : "hover:bg-accent",
              )}
            >
              {ready ? (
                <>
                  <button
                    type="button"
                    aria-pressed={chosen}
                    data-sound="select"
                    aria-label={`Choose ${model.title}`}
                    disabled={closing}
                    onClick={() => {
                      if (!closing) onPick(id)
                    }}
                    className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 bg-transparent py-0 pr-1 pl-2.5 text-left"
                  >
                    {words}
                    {chosen && (
                      <CheckIcon aria-label="Chosen" className="size-5 shrink-0 text-success-ink" />
                    )}
                  </button>
                  {/* macOS keeps Apple's model, so there is nothing of ours to delete. */}
                  {id !== APPLE_MODEL.id && (
                    <button
                      type="button"
                      aria-label={`Delete ${model.title}`}
                      disabled={busy}
                      onClick={() => {
                        if (!closing) onDelete(id)
                      }}
                      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-muted p-0 disabled:opacity-60"
                    >
                      <Trash2Icon aria-hidden className="size-4" />
                    </button>
                  )}
                </>
              ) : downloading ? (
                <Downloading
                  title={model.title}
                  progress={status?.progress}
                  // macOS downloads Apple's model itself and offers no way to stop it.
                  onStop={
                    id === APPLE_MODEL.id
                      ? undefined
                      : () => {
                          if (!closing) onStop(id)
                        }
                  }
                >
                  {words}
                </Downloading>
              ) : (
                <button
                  type="button"
                  aria-label={`Download ${model.title}`}
                  disabled={busy || anyDownloading || !state}
                  onClick={() => {
                    if (!closing) onDownload(id)
                  }}
                  className="group flex min-h-[60px] min-w-0 flex-1 items-center gap-3 rounded-[14px] bg-transparent py-0 pr-1 pl-2.5 text-left disabled:opacity-60"
                >
                  {words}
                  <DownloadMark />
                </button>
              )}
            </div>
          )
        })}
      </div>
      <div data-setup-tip-slot="ai-dictation-picker" />
      {smartCleanup && (
        <>
          <p className="border-t border-border px-1 pt-3 pb-1 text-xs font-semibold text-muted-foreground">
            Cleanup
          </p>
          <div
            className={cn(
              "flex min-h-[60px] items-center gap-2 rounded-[14px] pr-1",
              cleanup === "normal" ? "bg-success/10" : "hover:bg-accent",
            )}
          >
            <button
              type="button"
              aria-pressed={cleanup === "normal"}
              data-sound="select"
              aria-label="Choose Normal"
              disabled={closing}
              onClick={() => {
                if (!closing) onCleanup("normal")
              }}
              className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 bg-transparent py-0 pr-1 pl-2.5 text-left"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[15px] font-medium">Normal</span>
                <span className="text-[13px] text-muted-foreground">
                  Transcribe your recordings as spoken
                </span>
              </span>
              {cleanup === "normal" && (
                <CheckIcon aria-label="Chosen" className="size-5 shrink-0 text-success-ink" />
              )}
            </button>
          </div>
          {smart && (
            <div
              className={cn(
                "flex min-h-[60px] items-center gap-2 rounded-[14px] pr-1",
                smartChosen ? "bg-success/10" : "hover:bg-accent",
              )}
            >
              {selectableModel(state, SMART_MODEL_ID) ? (
                <>
                  <button
                    type="button"
                    aria-pressed={smartChosen}
                    data-sound="select"
                    aria-label="Choose Smart"
                    disabled={closing}
                    onClick={() => {
                      if (!closing) onCleanup("smart")
                    }}
                    className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 bg-transparent py-0 pr-1 pl-2.5 text-left"
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-[15px] font-medium">{smart.title}</span>
                      <span className="text-[13px] text-muted-foreground">
                        {pickerDetail(smart)}
                      </span>
                    </span>
                    {smartChosen && (
                      <CheckIcon aria-label="Chosen" className="size-5 shrink-0 text-success-ink" />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${smart.title}`}
                    disabled={busy}
                    onClick={() => {
                      if (!closing) onDelete(SMART_MODEL_ID)
                    }}
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-muted p-0 disabled:opacity-60"
                  >
                    <Trash2Icon aria-hidden className="size-4" />
                  </button>
                </>
              ) : smartStatus?.phase === "downloading" ? (
                <Downloading
                  title={smart.title}
                  progress={smartStatus.progress}
                  onStop={() => {
                    if (!closing) onStop(SMART_MODEL_ID)
                  }}
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[15px] font-medium">{smart.title}</span>
                    <span className="text-[13px] text-muted-foreground">{pickerDetail(smart)}</span>
                  </span>
                </Downloading>
              ) : (
                <button
                  type="button"
                  aria-label={`Download ${smart.title}`}
                  disabled={busy || anyDownloading || !state}
                  onClick={() => {
                    if (!closing) onDownload(SMART_MODEL_ID)
                  }}
                  className="group flex min-h-[60px] min-w-0 flex-1 items-center gap-3 rounded-[14px] bg-transparent py-0 pr-1 pl-2.5 text-left disabled:opacity-60"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[15px] font-medium">{smart.title}</span>
                    <span className="text-[13px] text-muted-foreground">{pickerDetail(smart)}</span>
                  </span>
                  <DownloadMark />
                </button>
              )}
            </div>
          )}
        </>
      )}
    </>
  )
}

function DownloadMark() {
  return (
    <span
      aria-hidden
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full p-0 text-muted-foreground group-hover:bg-muted group-hover:text-foreground dark:group-hover:bg-muted/50"
    >
      <DownloadIcon className="size-4" />
    </span>
  )
}

/** A row whose download is running: its words, how far it has got, and Stop where it can stop. */
function Downloading({
  title,
  progress,
  onStop,
  children,
}: {
  title: string
  progress?: number
  onStop?: () => void
  children: ReactNode
}) {
  return (
    <div className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 py-0 pr-1 pl-2.5">
      {children}
      <span className="shrink-0 text-[12px] whitespace-nowrap text-muted-foreground tabular-nums">
        {progress ?? 0}%
      </span>
      {onStop && (
        <button
          type="button"
          aria-label={`Stop downloading ${title}`}
          onClick={onStop}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-muted p-0"
        >
          <SquareIcon aria-hidden className="size-3.5 fill-current" />
        </button>
      )}
    </div>
  )
}
