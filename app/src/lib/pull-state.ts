import type { PrState, PullRequestRef } from "@/lib/db"

/**
 * The states a pull request is still live in: open, or a draft waiting for review. Lives apart
 * from the schema so a pure rule (`session-work.ts`) can ask it without pulling the database in;
 * `db.ts` re-exports both, where the rest of the app finds them.
 */

export const LIVE_PR_STATES: PrState[] = ["open", "draft"]

/** Whether a pull request is one of a session's live ones. */
export const prIsLive = (pr: Pick<PullRequestRef, "state">) => LIVE_PR_STATES.includes(pr.state)

/**
 * Whether a pull request is one the reader has to fix: open — never a draft — with failed checks.
 * A draft is the bot's own unfinished work, so its checks ask nobody.
 */
export const prWaitsOnReader = (pr: Pick<PullRequestRef, "state" | "checks">) =>
  pr.state === "open" && pr.checks === "failure"

/**
 * How long a merged pull request stays on a project's Pull requests tab. A project's history is
 * every pull request it ever shipped, which is a screen nobody reads; the week is what a reader
 * still works from, and GitHub keeps the rest.
 */
export const MERGED_WINDOW_MS = 7 * 24 * 60 * 60_000

/**
 * Whether a list still draws a pull request: everything unfinished, and the merges from the last
 * week. A merge's moment is GitHub's; a host too old to report one leaves this device's stamp,
 * which is when its state last moved here — a worse clock, and never a reason to hide a row.
 */
export const prInWindow = (
  pr: Pick<PullRequestRef, "state" | "mergedAt" | "at">,
  now: number,
) => pr.state !== "merged" || (pr.mergedAt ?? pr.at) >= now - MERGED_WINDOW_MS

/**
 * Whether a pull request is an open one — never a draft — whose checks have settled green, or which
 * has none to run: the pull request a session has finished with and the reader has left to review.
 */
export const prIsGreen = (pr: Pick<PullRequestRef, "state" | "checks">) =>
  pr.state === "open" && pr.checks !== "pending" && pr.checks !== "failure"
