import { useEffect, useMemo, useState } from "react"
import { useLiveQuery } from "dexie-react-hooks"
import { ChevronDownIcon } from "lucide-react"

import { Popup, PopupContent, PopupHeader, PopupTitle } from "@/components/popup"
import { SortMenu } from "@/components/sort-menu"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { db } from "@/lib/db"
import { formatTokens } from "@/lib/format"
import {
  getProjectUsage,
  type HermesConfig,
  type HermesProject,
  type ProjectUsage,
} from "@/lib/hermes"
import { estimateCost, type ModelUsage } from "@/lib/pricing"
import { defaultSort, withDir, type Sort, type SortKey } from "@/lib/sort"
import { cn } from "@/lib/utils"

const SHOWN = 5
// The sheet lists a project's recent work only, so a project with a year of sessions does not draw
// a row and a bar for every one of them. The window is cut before the chosen sort: sorting by
// Tokens must not pull back a session the window left out.
const RECENT = 50

/**
 * The one heading both sections wear. They are the same rank of thing — a caption over a list of
 * numbers — so a class written twice is a class that drifts the first time one of them is touched.
 */
const HEADING = "text-base text-muted-foreground"

const KINDS = [
  { key: "inputTokens", label: "Input", dot: "bg-usage-input" },
  { key: "outputTokens", label: "Output", dot: "bg-usage-output" },
  { key: "cacheWriteTokens", label: "Cache write", dot: "bg-usage-cache-write" },
  { key: "cacheReadTokens", label: "Cache read", dot: "bg-usage-cache-read" },
] as const

/** How the sheet's sessions rank themselves; each key reads largest first. */
type UsageSort = "tokens" | "cost" | "recent"

/**
 * The keys the sessions rank by, each with the way it reads best (ADR 0091): most tokens first,
 * dearest first, newest first. The order is the sheet's own and is not stored — ADR 0091 keeps a
 * sheet's order out of the device's sorts, the model picker's precedent — so every open starts on
 * Tokens descending, which is what the list read before it had a control.
 */
const USAGE_SORTS: readonly SortKey<UsageSort>[] = [
  { key: "tokens", label: "Tokens", dir: "desc" },
  { key: "cost", label: "Cost", dir: "desc" },
  { key: "recent", label: "Recent", dir: "desc" },
]

const total = (usage: Omit<ModelUsage, "model">) =>
  usage.inputTokens + usage.outputTokens + usage.cacheReadTokens + usage.cacheWriteTokens

const usd = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" })
const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 })

/**
 * A session's share of the project's tokens. A share above zero that rounds to nothing reads `<1%`
 * rather than `0%`: a row with a token in it is not a row with none.
 */
function shareWords(tokens: number, of: number) {
  if (!tokens || !of) return percent.format(0)
  const share = tokens / of
  return share < 0.005 ? "<1%" : percent.format(share)
}

function formatCost({ usd: value, partial }: { usd: number; partial: boolean }) {
  return `${usd.format(value)}${partial ? "+" : ""}`
}

/**
 * A project's usage as the "…" menu opens it: a read, not a place, so it is a sheet rather than a
 * tab. The pop-up mounts its body only while it is open, so a closed sheet holds no reading of
 * another project's numbers and every open asks afresh. Gating the view on `open` here as well would
 * take it off the sheet the moment the flag flips, and the sheet would slide away empty.
 */
export function ProjectUsagePopup({
  open,
  onOpenChange,
  config,
  project,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  config: HermesConfig
  project: HermesProject
}) {
  return (
    <Popup open={open} onOpenChange={onOpenChange}>
      <PopupContent className="pb-0">
        <PopupHeader>
          <PopupTitle>Usage</PopupTitle>
        </PopupHeader>
        <ProjectUsageView config={config} project={project} />
      </PopupContent>
    </Popup>
  )
}

/** A project's usage: totals, the split by kind of token and each session's share. */
export function ProjectUsageView({
  config,
  project,
}: {
  config: HermesConfig
  project: HermesProject
}) {
  const [usage, setUsage] = useState<ProjectUsage | null>()
  useEffect(() => {
    let cancelled = false
    getProjectUsage(config, project.id)
      .then((value) => !cancelled && setUsage(value))
      .catch(() => !cancelled && setUsage(null))
    return () => {
      cancelled = true
    }
  }, [config, project.id])
  if (usage === undefined)
    return (
      <div className="flex justify-center px-6 py-10">
        <Spinner className="size-5" />
      </div>
    )
  if (usage === null)
    return <p className="px-6 pb-8 text-sm text-muted-foreground">Couldn't load usage.</p>
  return <UsageDetails usage={usage} projectId={project.id} />
}

function UsageDetails({ usage, projectId }: { usage: ProjectUsage; projectId: string }) {
  const tokens = total(usage)
  const prompt = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens
  // An older plugin sends no sessions, so only Hermes's own total can be shown.
  const cost = usage.threads.length
    ? estimateCost(usage.threads.flatMap((thread) => thread.models))
    : usage.costUsd !== undefined
      ? { usd: usage.costUsd, partial: false }
      : undefined
  const stats: [string, string][] = [
    ["Sessions", String(usage.sessions)],
    ["Tokens", formatTokens(tokens)],
    ["Cache hit", prompt ? percent.format(usage.cacheReadTokens / prompt) : "–"],
    ["Est. cost", cost ? formatCost(cost) : "–"],
  ]
  return (
    <div className="flex flex-col gap-8 px-5 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-7">
      <section className="flex flex-col">
        <dl className="grid grid-cols-2 gap-x-6 sm:gap-x-8">
          {stats.map(([label, value]) => (
            <div key={label} className="flex items-baseline gap-2 border-b border-border py-3.5">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="truncate text-lg font-medium tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="flex flex-col">
        <h3 className={HEADING}>Breakdown</h3>
        {tokens > 0 && (
          <div
            className="my-3 flex h-1.5 overflow-hidden rounded-full"
            role="img"
            aria-label={KINDS.map(
              ({ key, label }) => `${label} ${percent.format(usage[key] / tokens)}`,
            ).join(", ")}
          >
            {KINDS.filter(({ key }) => usage[key] > 0).map(({ key, dot }) => (
              <div
                key={key}
                className={cn("h-full min-w-1", dot)}
                style={{ flexGrow: usage[key] / tokens, flexBasis: 0 }}
              />
            ))}
          </div>
        )}
        <dl>
          {KINDS.map(({ key, label, dot }) => (
            <div key={key} className="flex min-h-12 items-center gap-3">
              <span className={cn("size-2.5 shrink-0 rounded-full", dot)} aria-hidden />
              <dt className="flex-1">{label}</dt>
              <dd className="tabular-nums">{formatTokens(usage[key])}</dd>
            </div>
          ))}
        </dl>
      </section>
      {usage.threads.length > 0 && <SessionList usage={usage} projectId={projectId} />}
    </div>
  )
}

function SessionList({ usage, projectId }: { usage: ProjectUsage; projectId: string }) {
  // The project's total, which is what a row's Share is a share of: read off the same usage the
  // rows come from, so a caller cannot hand the table a total its own rows don't sum to.
  const tokens = total(usage)
  const [sort, setSort] = useState<Sort<UsageSort>>(() => defaultSort(USAGE_SORTS))
  const [expanded, setExpanded] = useState(false)
  // A session's name here is the one the user sees in the app, renames included.
  const names = useLiveQuery(
    async () =>
      new Map(
        (await db.conversations.where("projectId").equals(projectId).toArray()).map((chat) => [
          chat.hermesSessionId,
          chat.title,
        ]),
      ),
    [projectId],
  )
  const rows = useMemo(() => {
    const listed = usage.threads.map((thread) => {
      const sum = thread.models.reduce((all, model) => all + total(model), 0)
      return {
        id: thread.id,
        title: names?.get(thread.id) || thread.title || "Untitled",
        tokens: sum,
        cost: estimateCost(thread.models),
        lastActive: thread.lastActive ?? 0,
      }
    })
    // The two sessions a fact cannot order are ordered by their id — the one tie-break both
    // sorts take, so the window cut below and the list drawn after it agree on which of a pair
    // comes first.
    type Ranked = (typeof listed)[number]
    const byId = (a: Ranked, b: Ranked) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    const recent = listed.sort((a, b) => b.lastActive - a.lastActive || byId(a, b)).slice(0, RECENT)
    // A key's fact read smallest first, and turned round by the arrow — `withDir` negates it for
    // `desc` — so the list ranks by one comparison and says its direction in one place.
    const value = {
      tokens: (row: Ranked) => row.tokens,
      cost: (row: Ranked) => row.cost.usd,
      recent: (row: Ranked) => row.lastActive,
    }[sort.key]
    return recent.sort((a, b) => withDir(value(a) - value(b), sort.dir) || byId(a, b))
  }, [usage.threads, names, sort])
  // The meter reads off the rows the sheet lists, so a session the window dropped cannot draw
  // every bar short. Recent draws each row's cost, so its bars read cost's share of the largest.
  const metered = (row: (typeof rows)[number]) =>
    sort.key === "recent" ? row.cost.usd : row.tokens
  const largest = Math.max(0, ...rows.map(metered))
  const dropped = usage.threads.length > RECENT
  const shown = expanded ? rows : rows.slice(0, SHOWN)
  return (
    <section className="flex flex-col">
      <div className="flex items-center justify-between gap-3">
        <h3 className={HEADING}>Sessions</h3>
        <SortMenu by="the sessions" options={USAGE_SORTS} value={sort} onSort={setSort} />
      </div>
      <table className="w-full table-fixed border-separate border-spacing-0">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th className="font-normal">
              <span className="sr-only">Session</span>
            </th>
            <th className="w-12 font-normal sm:w-24">
              <span className="sr-only">Share of the largest</span>
            </th>
            <th className="w-16 pb-1 text-right font-normal sm:w-20">
              {sort.key === "cost" ? "Cost" : "Tokens"}
            </th>
            {sort.key === "recent" && (
              <th className="w-16 pb-1 text-right font-normal sm:w-20">Cost</th>
            )}
            <th className="w-10 pb-1 text-right font-normal sm:w-12">Share</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((row) => (
            <tr key={row.id} className="h-11">
              <td className="truncate pr-3">{row.title}</td>
              <td className="pr-3">
                <div className="h-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full min-w-1 rounded-full bg-usage-input"
                    style={{ width: `${largest ? (metered(row) / largest) * 100 : 0}%` }}
                  />
                </div>
              </td>
              <td className="truncate text-right tabular-nums">
                {sort.key === "cost" ? formatCost(row.cost) : formatTokens(row.tokens)}
              </td>
              {sort.key === "recent" && (
                <td className="truncate text-right tabular-nums">{formatCost(row.cost)}</td>
              )}
              <td className="text-right text-muted-foreground tabular-nums">
                {shareWords(row.tokens, tokens)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > SHOWN && (
        <div className="mt-2 flex flex-col items-center">
          {expanded && dropped && (
            <p className="pb-1 text-center text-sm text-muted-foreground">
              Only the {RECENT} most recent sessions are listed.
            </p>
          )}
          <Button
            variant="ghost"
            className="h-11 gap-1.5 rounded-full px-3 text-muted-foreground"
            onClick={() => setExpanded((open) => !open)}
            aria-expanded={expanded}
          >
            {expanded ? "Show less" : "Show more"}
            <ChevronDownIcon className={cn("transition-transform", expanded && "rotate-180")} />
          </Button>
        </div>
      )}
    </section>
  )
}
