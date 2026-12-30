import { useEffect, useState } from "react"
import {
  CheckIcon,
  ChevronRightIcon,
  ClipboardCheckIcon,
  ClipboardXIcon,
  XIcon,
} from "lucide-react"

import { MediaTag } from "@/components/chat/media-image"
import { WORK_ROW_CLASS, WorkLabel, WorkRow } from "@/components/chat/work-row"
import { checkVerdict, isConsoleError, type CheckReport } from "@/lib/check-report"
import { REPLY_EDGE } from "@/lib/layout"
import { cn } from "@/lib/utils"

/**
 * A canvas build's check report, drawn inline in the run where the host's turn would otherwise draw
 * as the reader's own message: one line saying what the check came to, the tests and what the page
 * logged under it — open where a test failed or the page logged an error, folded otherwise — and the screenshots as a
 * Gallery of named cells, the size a message's own media draws at, which open in the Previewer.
 */
export function CheckReportView({
  report,
  conversationId,
}: {
  report: CheckReport
  conversationId: string
}) {
  const { words, failed, errors } = checkVerdict(report)
  const [open, setOpen] = useState(failed || errors > 0)
  const detail = report.tests.length > 0 || report.console.length > 0
  const Mark = failed ? ClipboardXIcon : ClipboardCheckIcon
  const [watch, near] = useNear(report.shots.length > 0)
  const line = (
    <>
      <Mark className={cn("size-4 shrink-0", failed && "text-destructive-ink")} aria-hidden />
      <WorkLabel data-check-verdict className={cn(failed && "text-destructive-ink")}>
        {words}
      </WorkLabel>
    </>
  )
  return (
    <div
      ref={watch}
      data-check-report={failed ? "failing" : "passing"}
      className={cn(REPLY_EDGE, "flex flex-col gap-1 pb-2")}
    >
      {detail ? (
        <WorkRow
          aria-expanded={open}
          onClick={() => setOpen((was) => !was)}
          after={
            <ChevronRightIcon
              className={cn("size-4 shrink-0 transition-transform", open && "rotate-90")}
              aria-hidden
            />
          }
        >
          {line}
        </WorkRow>
      ) : (
        <div className={WORK_ROW_CLASS}>{line}</div>
      )}
      {open && detail ? (
        <div className="flex flex-col gap-2 pb-1 pl-6">
          {report.tests.length ? (
            <ul className="space-y-1 text-sm">
              {report.tests.map((one, at) => (
                <li key={at} data-check-test={one.ok ? "passed" : "failed"} className="flex gap-2">
                  {one.ok ? (
                    <CheckIcon
                      className="mt-0.5 size-4 shrink-0 text-success"
                      aria-label="Passed"
                    />
                  ) : (
                    <XIcon
                      className="mt-0.5 size-4 shrink-0 text-destructive-ink"
                      aria-label="Failed"
                    />
                  )}
                  <span className={cn("min-w-0", one.ok && "text-muted-foreground")}>
                    {one.name}
                    {one.error ? (
                      <span className="block text-muted-foreground">{one.error}</span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {report.console.length ? (
            <ul data-check-console className="space-y-1" aria-label="The page's console">
              {report.console.map((entry, at) => (
                <li key={at} className="flex items-baseline gap-2">
                  <span
                    className={cn(
                      "size-1.5 shrink-0 -translate-y-0.5 rounded-full",
                      isConsoleError(entry) ? "bg-destructive" : "bg-warning",
                    )}
                    aria-hidden
                  />
                  <span className="min-w-0 font-code text-[13px] break-words text-muted-foreground">
                    {entry}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {report.shots.length ? (
        <MediaTag
          conversationId={conversationId}
          hold={!near}
          paths={report.shots.map((shot) => ({ path: shot.path, caption: shot.label }))}
        />
      ) : null}
    </div>
  )
}

/**
 * Whether the report has come near the reader, latched once it has: a build's run checks the page
 * many times, and every report asking its screenshots' URLs as the thread opens is a mint for each of the
 * pictures nobody has scrolled to. Where the browser can't watch, it is near at once.
 */
function useNear(wanted: boolean) {
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const [seen, setSeen] = useState(() => !wanted || typeof IntersectionObserver === "undefined")
  useEffect(() => {
    if (seen || !element) return
    const watcher = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true)
      },
      { rootMargin: "200px" },
    )
    watcher.observe(element)
    return () => watcher.disconnect()
  }, [element, seen])
  return [setElement, seen] as const
}
