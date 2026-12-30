import {
  CircleAlertIcon,
  GitMergeIcon,
  GitPullRequestClosedIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
  Loader2Icon,
} from "lucide-react"

import { LIVE_PR_STATES, type PrState, type PullRequestRef } from "@/lib/db"
import type { RowTone } from "@/lib/session-work"

interface PrLook {
  label: string
  icon: typeof GitPullRequestIcon
  /** The state's text colour on its own. */
  text: string
  /** The mark's colours, for a pick row that draws the state's disc whole. */
  className: string
  /** The disc's tone on a list row, which names the colour rather than the disc's classes. */
  tone: RowTone
  /** The icon spins: the checks are still running. */
  spin?: boolean
}

const PR_LOOKS: Record<PrState, PrLook> = {
  open: {
    label: "open",
    icon: GitPullRequestIcon,
    text: "text-success",
    className: "bg-success/15 text-success hover:bg-success/25",
    tone: "success",
  },
  draft: {
    label: "draft",
    icon: GitPullRequestDraftIcon,
    text: "text-muted-foreground",
    className: "bg-muted text-muted-foreground hover:bg-muted/70",
    tone: "muted",
  },
  merged: {
    label: "merged",
    icon: GitMergeIcon,
    text: "text-merged",
    className: "bg-merged/15 text-merged hover:bg-merged/25",
    tone: "merged",
  },
  closed: {
    label: "closed",
    icon: GitPullRequestClosedIcon,
    text: "text-destructive",
    className: "bg-destructive/15 text-destructive hover:bg-destructive/25",
    tone: "destructive",
  },
}

const PR_CHECKING: PrLook = {
  label: "checks running",
  icon: Loader2Icon,
  text: "text-warning",
  className: "bg-warning/15 text-warning hover:bg-warning/25",
  tone: "warning",
  spin: true,
}

const PR_FAILING: PrLook = {
  label: "checks failing",
  icon: CircleAlertIcon,
  text: "text-warning",
  className: "bg-warning/15 text-warning hover:bg-warning/25",
  tone: "warning",
}

/** The look a pull request wears: its state's, unless its checks are running or have failed. */
export function prLook(pr: PullRequestRef): PrLook {
  if (pr.state === "merged") return PR_LOOKS.merged
  if (pr.checks === "pending") return PR_CHECKING
  if (pr.checks === "failure") return PR_FAILING
  return PR_LOOKS[pr.state]
}

/** How a session's pull requests are grouped in a list: the live ones first, the finished folded. */
export const PR_GROUPS: { label: string; states: PrState[]; fold?: boolean }[] = [
  { label: "Open", states: LIVE_PR_STATES },
  { label: "Done", states: ["merged", "closed"], fold: true },
]

/**
 * What a project's tab says where it hid a merge: the tab keeps the week, and every older one is
 * GitHub's to show. It stands under the last group — or alone, where the week hid everything.
 */
export const OLDER_MERGES_NOTE = "Merged over a week ago? They're on GitHub."

/**
 * A pull request's name among a session's: "PR #142" when it's the only one, "repo #142" when they
 * all share an owner, else "owner/repo #142".
 */
export function prLabel(pr: PullRequestRef, all: PullRequestRef[]) {
  if (all.length === 1) return `PR #${pr.number}`
  const [owner, name] = pr.repo.split("/")
  return all.every((p) => p.repo.startsWith(`${owner}/`))
    ? `${name} #${pr.number}`
    : `${pr.repo} #${pr.number}`
}
