/**
 * The pieces of the Projects board: a project's card on the home, a card in one of the board's lanes,
 * a lane with its head, and a tile in Made lately. A card that needs you wears a blue edge; a working
 * card a spinner; a resting or finished one fades.
 */
import {
  CheckIcon,
  FileTextIcon,
  GitBranchIcon,
  GitPullRequestIcon,
  PinIcon,
  UsersIcon,
  XIcon,
} from "lucide-react"
import { Fragment, useId, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"

import { Switch } from "@/components/ui/switch"
import { momentWords } from "@/lib/format"
import { openLink } from "@/lib/open-link"
import { prLine } from "@/lib/session-work"
import { groupPrs, type PullRequest } from "@/lib/project-board"
import { cn } from "@/lib/utils"
import { botById, type Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { OptionsMenu } from "./options-menu"
import { SectionHead } from "./page-frame"
import { flowWord, flowWords, type LaneCardData, type Project } from "./projects-data"
import { SheetRow } from "./sheets"
import { FlowPill, GREEN_FILL, LetterCoin, StepRing, type Tone } from "./work-marks"

// Every gallery slot uses the same footprint, including the New project tile. The reserved rows
// keep descriptions, up to three wrapping flow pills (or clone progress), and the footer
// in place when host data arrives or work starts and stops.
const PROJECT_CARD_SIZE = "h-[176px] min-w-0 w-full rounded-3xl"

/** One project on the home: its Coin, name and goal, what it is doing, and its latest news. */
export function ProjectCard({
  project,
  pinned,
  face,
  cloning,
  onOpen,
  onCancel,
  agentBots,
}: {
  project: Project
  pinned?: boolean
  /** A super agent's card wears the face of the bot that worked on it last. */
  face?: boolean
  /**
   * While its repositories clone: how far along, the words today's list already shows, and its
   * last line, which says where it is being made.
   */
  cloning?: { part: number; words: string; last?: string }
  onOpen?: () => void
  onCancel?: () => void
  /** Attached bots whose real faces this device knows, in host roster order. */
  agentBots?: readonly Bot[]
}) {
  const p = project
  const detailsId = useId()
  const agents = p.agents?.length ? p.agents : undefined
  const last = cloning
    ? (cloning.last ?? (p.lastTime ? "Made on Home server" : "Made just now on Home server"))
    : p.last
  const stamp = last && p.lastTime
  const fullLast = stamp ? `${last} · ${stamp.full}` : last
  const exactTime = stamp && stamp.at ? momentWords(stamp.at) : ""
  return (
    <div className="relative min-w-0">
      <button
        type="button"
        data-project-card
        onClick={onOpen}
        aria-describedby={detailsId}
        aria-label={`${p.name}: ${flowWord(p, !!cloning)}${agents ? `, agents: ${agents.join(", ")}` : ""}`}
        className={cn(
          PROJECT_CARD_SIZE,
          "grid grid-rows-[52px_48px_36px] gap-2 bg-card px-4 pt-4 pb-2 text-left hover:bg-accent/40",
          p.needs ? "ring-[1.5px] ring-info/40" : "ring-1 ring-border",
          p.archived && "opacity-70",
        )}
      >
        <span className={cn("flex min-w-0 items-center gap-3", cloning && "pr-10")}>
          <span className="relative shrink-0">
            <LetterCoin hue={p.hue} lobes={p.lobes} phase={p.phase} letter={p.name[0]} />
            {face && (
              <CoinFace coin={botById(p.who)} size={24} className="absolute -right-1 -bottom-1" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-lg font-semibold" title={p.name}>
                {p.name}
              </span>
              {pinned && (
                <PinIcon aria-label="Pinned" className="size-4 shrink-0 text-muted-foreground" />
              )}
            </span>
            <span
              className="block h-5 truncate text-sm text-muted-foreground"
              title={p.goal || undefined}
            >
              {p.goal}
            </span>
          </span>
        </span>
        <span
          data-project-activity
          className="flex min-w-0 flex-wrap content-start items-start gap-1"
        >
          {cloning ? (
            <span className="flex w-full min-w-0 flex-col gap-1.5 pt-1">
              <span className="h-1.5 overflow-hidden rounded-full bg-muted">
                <span
                  className={cn("block h-full rounded-full", GREEN_FILL)}
                  style={{ width: `${cloning.part}%` }}
                />
              </span>
              <span className="truncate text-sm text-muted-foreground" title={cloning.words}>
                {cloning.words}
              </span>
            </span>
          ) : p.flow?.length ? (
            p.flow.map(([f, n]) => (
              <FlowPill key={f} flow={f} className="h-[22px] whitespace-nowrap">
                {flowWords(f, n)}
              </FlowPill>
            ))
          ) : (
            !p.archived && (
              <span className="text-sm leading-[22px] whitespace-nowrap text-muted-foreground">
                No active work
              </span>
            )
          )}
        </span>
        <span data-project-footer className="flex min-w-0 items-center justify-center gap-2">
          <span
            data-project-last
            className="flex min-w-0 flex-1 items-baseline gap-1 text-sm text-muted-foreground"
            title={exactTime ? `${fullLast} (${exactTime})` : fullLast || undefined}
          >
            <span className="sr-only whitespace-nowrap" id={detailsId}>
              {exactTime ? `${fullLast} (${exactTime})` : fullLast}
            </span>
            <span aria-hidden data-project-latest className="min-w-0 truncate">
              {last}
            </span>
            {stamp && (
              <time
                data-project-age
                aria-hidden
                dateTime={stamp.at ? new Date(stamp.at).toISOString() : undefined}
                className="shrink-0 whitespace-nowrap"
              >
                · {stamp.short}
              </time>
            )}
          </span>
          {agents && <ProjectAgentCoins bots={agentBots ?? []} agents={agents} />}
        </span>
      </button>
      {cloning && (
        <button
          type="button"
          aria-label={`Stop making ${p.name}`}
          onClick={onCancel}
          className="absolute top-3 right-3 inline-flex size-11 items-center justify-center rounded-full hover:bg-accent"
        >
          <XIcon aria-hidden className="size-5" />
        </button>
      )}
    </div>
  )
}

/** Project faces are decorative inside the card: its accessible name already names the roster. */
function ProjectAgentCoins({ bots, agents }: { bots: readonly Bot[]; agents: string[] }) {
  // A device can know only some of the host's profiles. Count unknown faces, never invent one.
  const visible = bots.slice(0, agents.length > 3 || bots.length < agents.length ? 2 : 3)
  const hidden = agents.length - visible.length
  return (
    <span
      aria-hidden
      title={agents.join(", ")}
      data-project-agent-coins
      className="inline-flex shrink-0 items-center -space-x-1"
    >
      {visible.map((bot) => (
        <CoinFace
          key={bot.id}
          coin={bot}
          size={26}
          cue={false}
          className="rounded-full bg-card ring-2 ring-card"
        />
      ))}
      {hidden > 0 && (
        <span className="inline-flex h-[26px] min-w-[26px] items-center justify-center gap-0.5 rounded-full bg-muted px-1 text-[10px] font-semibold text-muted-foreground ring-2 ring-card">
          {visible.length === 0 && <UsersIcon className="size-3" />}
          {hidden > 99 ? "99+" : visible.length === 0 ? hidden : `+${hidden}`}
        </span>
      )}
    </span>
  )
}

/** The dashed card at the end of a wide home that makes a new project. */
export function NewProjectCard({ onClick }: { onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-project-new-card
      className={cn(
        PROJECT_CARD_SIZE,
        "flex flex-col items-center justify-center gap-2 border-2 border-dashed border-border text-sm font-semibold whitespace-nowrap text-muted-foreground hover:bg-accent",
      )}
    >
      <span
        aria-hidden
        className="inline-flex size-10 items-center justify-center rounded-full bg-muted text-xl"
      >
        +
      </span>
      New project
    </button>
  )
}

/** One card in a lane, row by row: the issue number and bot coin; the status-marked title; the
 * label pills and task progress; and the month-year update beside the PR icon's menu. */
export function LaneCard({
  card,
  ticked,
  face,
  bot,
  fresh,
  onTick,
  onOpen,
}: {
  card: LaneCardData
  ticked?: boolean
  face?: string
  /** The live bot whose session the card is; its face and name draw the coin. */
  bot?: Bot
  /** Just moved here, so it rises in. */
  fresh?: boolean
  onTick?: () => void
  /** Opens what the card stands for: its session, or its issue. */
  onOpen?: () => void
}) {
  const coin = bot ?? (face ? botById(face) : undefined)
  const title = cn("block text-left font-semibold", ticked && "line-through")
  const labels = card.labels ?? []
  const labelColors = card.labelColors
  const shownLabels = labels.slice(0, 3)
  const hiddenLabels = labels.length - shownLabels.length
  const tasks = card.tasks && card.tasks.total > 0 ? card.tasks : undefined
  const prs = card.prs ?? []
  const hasFacts = shownLabels.length > 0 || hiddenLabels > 0 || Boolean(tasks)
  const hasFoot = Boolean(card.stamp) || prs.length > 0
  return (
    <div
      data-lane-card
      className={cn(
        "flex flex-col gap-2.5 rounded-[18px] bg-card p-3.5",
        card.tone === "info" ? "ring-[1.5px] ring-info/35" : "ring-1 ring-border",
        (card.faded || ticked) && "opacity-60",
        card.blocked && "opacity-60",
        fresh && "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2",
      )}
    >
      <div className="flex flex-col gap-1.5">
        <div className="flex min-h-6 items-center justify-between gap-2">
          <span className="min-w-0 truncate text-xs font-medium text-muted-foreground">
            {card.issueNumber ? `#${card.issueNumber}` : "Session"}
          </span>
          {coin && <CoinFace coin={coin} size={24} label={coin.name} className="shrink-0" />}
        </div>
        <div data-card-title className="flex items-start gap-2">
          {card.tick && (
            <button
              type="button"
              role="checkbox"
              aria-checked={!!ticked}
              aria-label={`Done: ${card.title}`}
              onClick={onTick}
              className="-m-1.5 inline-flex size-11 shrink-0 items-center justify-center"
            >
              <span
                aria-hidden
                className={cn(
                  "inline-flex size-5 items-center justify-center rounded-full ring-[1.5px]",
                  ticked
                    ? "bg-primary text-primary-foreground ring-primary"
                    : "ring-muted-foreground/60",
                )}
              >
                {ticked && <CheckIcon className="size-3.5" />}
              </span>
            </button>
          )}
          <span className="min-w-0 flex-1">
            {onOpen ? (
              <button type="button" onClick={onOpen} className={cn(title, "hover:underline")}>
                {card.title}
              </button>
            ) : (
              <span className={title}>{card.title}</span>
            )}
          </span>
        </div>
      </div>
      {hasFacts && (
        <div data-card-facts className="flex flex-wrap items-center gap-1.5">
          {shownLabels.map((label) => (
            <CardPill key={label} dot={labelColorOf(label, labelColors) ?? "grey"}>
              {label}
            </CardPill>
          ))}
          {hiddenLabels > 0 && (
            <CardPill>{`+${hiddenLabels} ${hiddenLabels === 1 ? "label" : "labels"}`}</CardPill>
          )}
          {tasks && (
            <CardPill>
              <StepRing done={tasks.done} total={tasks.total} size={16} bare />
              <span className="tabular-nums">{`${tasks.done}/${tasks.total}`}</span>
            </CardPill>
          )}
        </div>
      )}
      {hasFoot && (
        <div data-card-foot className="flex min-h-6 items-center justify-between gap-2">
          {card.stamp && (
            <span data-card-stamp className="text-xs text-muted-foreground">
              {card.stamp}
            </span>
          )}
          {prs.length > 0 && <PrMenu card={card} prs={prs} />}
        </div>
      )}
    </div>
  )
}

/** A label's dot, using its GitHub colour when it has a valid one. */
function labelColorOf(label: string, colors?: Record<string, string>): string | undefined {
  const raw = colors?.[label]
  if (typeof raw !== "string") return undefined
  const color = raw.trim()
  if (!/^#?[0-9a-fA-F]{3}$|^#?[0-9a-fA-F]{6}$|^#?[0-9a-fA-F]{8}$/.test(color)) return undefined
  return color.startsWith("#") ? color : `#${color}`
}

/** A lane card's small bordered pill: a GitHub label with its colour dot, or task progress. */
function CardPill({ dot, children }: { dot?: string; children: ReactNode }) {
  return (
    <span className="inline-flex min-h-6 max-w-full items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs leading-tight font-medium text-foreground/80 ring-1 ring-border">
      {dot === "grey" ? (
        <span
          aria-hidden
          data-label-dot="grey"
          className="size-2 shrink-0 rounded-full bg-muted-foreground/40"
        />
      ) : dot ? (
        <span
          aria-hidden
          data-label-dot="color"
          data-label-color={dot}
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: dot }}
        />
      ) : null}
      <span className="inline-flex min-w-0 items-center gap-1 whitespace-normal">{children}</span>
    </span>
  )
}

/** The PR icon in a card's foot: a small ghost icon opening grouped PRs in a sheet or dropdown. */
function PrMenu({ card, prs }: { card: LaneCardData; prs: PullRequest[] }) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const label = `Pull requests: ${card.title}`
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-transparent text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <GitPullRequestIcon aria-hidden className="size-4" />
      </button>
      {open &&
        createPortal(
          <OptionsMenu
            label={label}
            title="Pull Requests"
            anchor={anchor}
            onClose={() => setOpen(false)}
          >
            {groupPrs(prs).map((group) => (
              <Fragment key={group.key}>
                <div
                  data-pr-group={group.key}
                  className="px-3 pt-2 pb-1 text-xs font-semibold text-muted-foreground"
                >
                  {group.label}
                </div>
                {group.prs.map((pr) => {
                  const line = prLine(pr)
                  const words = line.words.charAt(0).toUpperCase() + line.words.slice(1)
                  return (
                    <SheetRow
                      key={`${pr.repo}#${pr.number}`}
                      icon={GitPullRequestIcon}
                      title={`#${pr.number} ${pr.title || "Pull request"}`}
                      sub={pr.repo ? `${words} · ${pr.repo}` : words}
                      onClick={() => {
                        setOpen(false)
                        if (pr.url) openLink(pr.url)
                      }}
                    />
                  )
                })}
              </Fragment>
            ))}
          </OptionsMenu>,
          document.body,
        )}
    </>
  )
}

/** A lane of the board: its head, an optional switch, its cards, and what it says when empty. */
export function LaneColumn({
  name,
  dot,
  tone,
  count,
  empty,
  head,
  more,
  scroll,
  className,
  children,
}: {
  name: string
  dot: string
  tone?: Tone
  count: number
  empty?: string
  head?: ReactNode
  more?: ReactNode
  /** On a tablet or desktop each lane scrolls on its own. */
  scroll?: boolean
  /** Its width where lanes sit in a row that scrolls sideways. */
  className?: string
  children?: ReactNode
}) {
  return (
    <section
      aria-label={name}
      className={cn(
        "flex min-w-0 flex-col gap-2.5 rounded-[20px] bg-muted/60 p-3",
        scroll && "min-h-0 overflow-y-auto",
        className,
      )}
    >
      <SectionHead name={name} count={count} dot={dot} tone={tone} className="px-1 pt-1" />
      {head}
      {children}
      {empty && <p className="px-1 text-sm text-muted-foreground">{empty}</p>}
      {more}
    </section>
  )
}

/** A switch at the top of To do, with what it does under its name. */
export function LaneSwitch({
  title,
  sub,
  on,
  onChange,
}: {
  title: string
  sub: string
  on: boolean
  onChange?: (on: boolean) => void
}) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl bg-card px-3 py-2 ring-1 ring-border">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{sub}</span>
      </span>
      <Switch checked={on} onCheckedChange={(next) => onChange?.(next)} aria-label={title} />
    </label>
  )
}

/** A file in Made lately: a picture's thumbnail, or a page for a text file. */
export function MadeTile({
  name,
  image,
  width = 100,
  onOpen,
}: {
  name: string
  image: boolean
  width?: number
  onOpen?: () => void
}) {
  return (
    <button
      type="button"
      aria-label={`Open ${name}`}
      onClick={onOpen}
      className="-m-1 flex shrink-0 flex-col gap-1.5 rounded-[14px] p-1 text-left"
      style={{ width: width + 8 }}
    >
      <span
        aria-hidden
        className={cn(
          "flex h-16 items-center justify-center rounded-xl ring-1 ring-border",
          image ? "bg-linear-to-br from-primary/25 to-info/30" : "bg-muted",
        )}
      >
        {!image && <FileTextIcon className="size-5 text-muted-foreground" />}
      </span>
      <span className="truncate text-xs text-muted-foreground">{name}</span>
    </button>
  )
}

/** A repository chip in a project's hero: the repository and the branch it starts from. */
export function RepoChip({ repo, branch }: { repo: string; branch?: string }) {
  return (
    <span className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-muted px-3 text-sm whitespace-nowrap">
      <GitBranchIcon aria-hidden className="size-3.5 text-muted-foreground" />
      <span className="font-mono text-xs">{repo}</span>
      {branch && <span className="font-mono text-xs text-muted-foreground">{branch}</span>}
    </span>
  )
}
