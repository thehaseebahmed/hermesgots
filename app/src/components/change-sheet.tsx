/**
 * A changed file's viewer: every edit the session made to it, oldest first, drawn together as one
 * diff. It shows when a row under a session's Changes is pressed, embedded in the work pane on a
 * tablet or desktop and as a sheet on a phone. The header is the frame's own, as the Previewer's
 * is, and only the code is a block of its own, square and full width. Only the edits the chat holds:
 * a file changed by a command, or the branch's whole diff, is the host's to show.
 */
import { XIcon } from "lucide-react"

import { editDiffOf, type DiffLine } from "@/chat-next/steps"
import { cn } from "@/lib/utils"
import type { ToolCall } from "@/chat-next/fold"
import type { FileChange } from "@/lib/session-work"
import { fileIconOf } from "./code-parts"
import { PanelFrame, RoundButton } from "./previewer"
import { useDevice } from "./responsive"
import { LineDiff } from "./work-marks"

/** Each edit's lines, numbered where its diff gave the file's own line numbers. */
const editsOf = (change: FileChange): DiffLine[][] =>
  change.calls.map((call) => editDiffOf(call as ToolCall))

/** Every edit's lines as one sequence, with a gap row where one edit calls for another. */
function combined(edits: DiffLine[][]): DiffLine[] {
  const out: DiffLine[] = []
  for (const lines of edits) {
    if (!lines.length) continue
    if (out.length) out.push({ k: "gap", t: "" })
    out.push(...lines)
  }
  return out
}

export function ChangeSheet({
  changes,
  path,
  onClose,
  embedded,
}: {
  changes: FileChange[]
  path: string
  onClose: () => void
  /** Drawn inside a pane it already fills (the work pane), never as a panel or sheet of its own. */
  embedded?: boolean
}) {
  const device = useDevice()
  const at = changes.findIndex((c) => c.path === path)
  const change = changes[at]
  if (!change) return null
  const lines = combined(editsOf(change))
  const parts = change.path.split("/").filter(Boolean)
  const name = parts.at(-1) ?? change.path
  const folder = parts.slice(0, -1).join("/")
  const Icon = fileIconOf(change.path)
  // A phone sheet is dismissed by its scrim, Escape or back, so it leaves the cross off its head.
  const sheet = device === "phone" && !embedded
  return (
    <PanelFrame label={name} embedded={embedded} onClose={onClose}>
      <header className="flex shrink-0 items-center gap-3 px-4 pt-3 pb-3">
        <span
          aria-hidden
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted"
        >
          {/* oxlint-disable-next-line react/static-components -- fileIconOf returns a static icon reference from FILE_ICON */}
          <Icon className="size-5 text-muted-foreground" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold" title={change.path}>
            {name}
          </p>
          <div className="flex min-w-0 items-center gap-2">
            {folder && (
              <p className="min-w-0 truncate font-mono text-xs text-muted-foreground">{folder}</p>
            )}
            {folder && (
              <span aria-hidden className="text-xs text-muted-foreground/60">
                ·
              </span>
            )}
            <LineDiff add={change.add} rem={change.rem} className="shrink-0" />
          </div>
        </div>
        {!sheet && <RoundButton label="Close" onClick={onClose} icon={XIcon} />}
      </header>
      {lines.length ? (
        <ChangeLines lines={lines} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center border-y border-border bg-muted p-6">
          <p className="text-center text-sm text-muted-foreground">
            The host kept no diff for this file.
          </p>
        </div>
      )}
    </PanelFrame>
  )
}

const LINE: Record<DiffLine["k"], string> = {
  add: "bg-success/12 text-success-ink",
  del: "bg-destructive/10 text-destructive-ink",
  ctx: "text-foreground/80",
  gap: "text-muted-foreground",
}
const BAR: Record<DiffLine["k"], string> = {
  add: "border-l-success",
  del: "border-l-destructive",
  ctx: "border-l-transparent",
  gap: "border-l-transparent",
}
const NUM: Record<DiffLine["k"], string> = {
  add: "text-success-ink/70",
  del: "text-destructive-ink/70",
  ctx: "text-muted-foreground/70",
  gap: "text-muted-foreground/70",
}

/** The file's changed lines: one number column, rows tinted and edged for added and removed. */
function ChangeLines({ lines }: { lines: DiffLine[] }) {
  const numbered = lines.some((line) => line.n !== undefined)
  return (
    <div
      role="group"
      aria-label="Changes"
      tabIndex={0}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-y border-border bg-muted py-2 font-mono text-xs leading-5"
    >
      {lines.map((line, i) => (
        <span key={i} className={cn("flex gap-2.5 border-l-2 px-3.5", LINE[line.k], BAR[line.k])}>
          {numbered && (
            <span
              aria-hidden
              className={cn("w-9 shrink-0 text-right tabular-nums select-none", NUM[line.k])}
            >
              {line.n ?? ""}
            </span>
          )}
          <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">
            {line.k === "gap" ? "⋯" : line.t || " "}
          </span>
        </span>
      ))}
    </div>
  )
}
