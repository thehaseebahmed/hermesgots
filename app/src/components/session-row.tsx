/**
 * One session's row: the Code screen's own list draws it, and so does any screen that lists a
 * project's sessions. It draws what the row knows and nothing about the list it stands in — the
 * screen passes whether the project's name belongs on the line, which pane it selects by, and the
 * read mark — so one row reads the same wherever it is drawn.
 *
 * The row's link is Code's own (`/c/<id>`), whichever screen drew it: a session opened from another
 * screen's list still opens its chat — beside the lane that screen stands in, which the screen hands
 * over as `lane` (Code's own by default).
 */
import {
  ArchiveIcon,
  CheckIcon,
  CircleAlertIcon,
  CodeXmlIcon,
  GitPullRequestArrowIcon,
  LockIcon,
} from "lucide-react"

import { ItemRow, rowLine } from "@/components/item-list"
import { Badge } from "@/components/ui/badge"
import { Spinner } from "@/components/ui/spinner"
import type { SessionRow } from "@/lib/code"
import { closedAs } from "@/lib/code-filter"
import type { Conversation } from "@/lib/db"
import { useDraft } from "@/lib/drafts"
import { formatWhen, joinWords } from "@/lib/format"
import type { HermesProject } from "@/lib/hermes"
import type { Lane } from "@/lib/lane"
import type { FeaturePane } from "@/lib/pane"
import { folderName } from "@/lib/project-list"
import { hasNews, lastActivityAt, rowTone, workLine, type SessionState } from "@/lib/session-work"
import { reasonText, type WaitingReason } from "@/lib/waiting"

function StateIcon({ state }: { state: SessionState }) {
  if (state === "working") return <Spinner />
  if (state === "waiting") return <CircleAlertIcon />
  if (state === "resolved") return <CheckIcon />
  if (state === "archived") return <ArchiveIcon />
  return <CodeXmlIcon />
}

/** The repos a session works in that were removed from its project, which makes it read-only. */
function removedRepos(c: Conversation, project: HermesProject | undefined) {
  if (project?.status !== "ready") return []
  const current = new Set(project.folders.filter((f) => f.git).map(folderName))
  return (c.worktree?.repos ?? []).map((r) => r.name).filter((name) => !current.has(name))
}

/** One Code row's body, exported so a component test can draw it over a seeded device. */
export function SessionItem({
  row,
  botId,
  showProject,
  pane,
  lane,
  now,
  waiting,
  readPoint,
  selecting,
  picked,
  onPick,
  onHold,
}: {
  row: SessionRow
  botId?: string
  /** Every project's sessions are listed, so each says which it belongs to. */
  showProject: boolean
  pane?: FeaturePane
  /**
   * The lane the press keeps, as the state its link carries: Code's own by default, and the screen's
   * where a session stands beside another list — a row of a project Home's tree opened carries the
   * tree's tag, so the session opens beside the tree rather than the Code list whose record holds it
   * (ADR 0236).
   */
  lane?: Lane
  now: number
  /** The row's wait's reason, as its claim carries it: set only while that claim waits. */
  waiting?: WaitingReason
  /**
   * The item's read point: newer activity dots the row, and one read nowhere
   * shows no dot.
   */
  readPoint?: number
  /** The list is selecting: the row is a pick (`ItemRow`). */
  selecting?: boolean
  /** Whether this session is one of the picks. */
  picked?: boolean
  /** The press while selecting. */
  onPick?: () => void
  /** A finger held on the row starts a selection with it picked. */
  onHold?: () => void
}) {
  const { c: session, state, prTick, project } = row
  const activity = lastActivityAt(session)
  const removed = removedRepos(session, project)
  const draft = useDraft(session.id)
  const wait = waiting ? reasonText(waiting) : undefined
  const detail = removed.length
    ? `${joinWords(removed)} removed`
    : (wait ?? workLine(session) ?? draft)
  const line = [showProject ? project?.name : undefined, detail].filter(Boolean).join(" · ")
  return (
    <ItemRow
      icon={
        removed.length && state !== "working" ? (
          <LockIcon />
        ) : prTick ? (
          <GitPullRequestArrowIcon />
        ) : (
          <StateIcon state={state} />
        )
      }
      tone={rowTone(session, row)}
      unread={!closedAs(session) && hasNews(activity, readPoint)}
      botId={botId}
      title={session.title}
      badge={
        session.afk ? (
          <Badge data-afk className="bg-primary/10 text-primary">
            AFK
          </Badge>
        ) : undefined
      }
      when={formatWhen(activity, now)}
      line={rowLine(line)}
      pinned={Boolean(session.pinned)}
      muted={Boolean(session.muted)}
      selected={session.id === pane?.selected}
      selecting={selecting}
      picked={picked}
      onPick={onPick}
      onHold={onHold}
      link={{
        to: `/c/${session.id}`,
        replace: Boolean(pane?.open),
        state: lane ?? { code: true },
      }}
    />
  )
}
