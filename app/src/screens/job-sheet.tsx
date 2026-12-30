/**
 * A running background job's last output, read again while it runs. The same body fills the work
 * panel's pane in a coding session and the sheet the phone opens.
 */
import { useEffect, useState } from "react"
import { XIcon } from "lucide-react"

import type { Connection } from "@/chat-next/api"
import { DayLine } from "@/components/chat-parts"
import { PanelFrame, RoundButton } from "@/components/previewer"
import { readJobOutput, type JobOutput } from "@/lib/job-output"
import type { BackgroundJob } from "@/lib/live-runs"

/** How often a running job's output is read again. */
const AGAIN_MS = 2_000

export function JobView({
  connection,
  session,
  job,
  start,
}: {
  connection: Connection
  session: string
  job: BackgroundJob
  /** Storybook's loading frame: the output stays pending. */
  start?: "reading"
}) {
  const [read, setRead] = useState<JobOutput | "failed">()
  const { server, key } = connection
  useEffect(() => {
    if (start === "reading") return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const once = async () => {
      const next = await readJobOutput({ server, key }, session, job.id, controller.signal)
      if (controller.signal.aborted) return
      setRead(next ?? "failed")
      // The job is still listed, so keep asking: a transient miss or an older host that cannot read
      // it must not freeze the view, and the view unmounts once the job leaves the list.
      timer = setTimeout(() => void once(), AGAIN_MS)
    }
    void once()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [server, key, session, job.id, start])

  if (read === undefined)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Reading the job…
      </p>
    )
  if (read === "failed")
    return <p className="text-sm text-muted-foreground">Couldn’t read this job.</p>
  return (
    <div role="log" className="m-loaded flex min-h-0 flex-1 flex-col gap-2">
      {read.truncated && <DayLine label="Earlier output is cut" />}
      {read.output.trim() ? (
        <pre className="font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
          {read.output}
        </pre>
      ) : (
        <p className="text-sm text-muted-foreground">Nothing printed yet.</p>
      )}
    </div>
  )
}

/** A running job's output in the work panel's pane, with a close cross back to the list. */
export function JobPane({
  connection,
  session,
  job,
  start,
  onBack,
}: {
  connection: Connection
  session: string
  job: BackgroundJob
  /** Storybook's loading frame: the output stays pending. */
  start?: "reading"
  onBack: () => void
}) {
  return (
    <PanelFrame label={`Job: ${job.description}`} embedded onClose={onBack}>
      <header className="flex shrink-0 items-center gap-3 px-4 pt-3 pb-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold" title={job.description}>
            {job.description}
          </p>
          <p className="truncate text-xs text-muted-foreground">Running</p>
        </div>
        <RoundButton label="Close" onClick={onBack} icon={XIcon} />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <JobView connection={connection} session={session} job={job} start={start} />
      </div>
    </PanelFrame>
  )
}
