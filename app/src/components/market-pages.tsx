/**
 * The marketplace's pages past its home: one listing, read in full, and what the bot has added. A
 * listing's own words are the page; its facts stand in a strip on a phone and beside the words on a
 * wide screen, where there is room for both.
 */
import { Popover } from "@base-ui/react/popover"
import {
  ArrowLeftIcon,
  CircleAlertIcon,
  FileCodeIcon,
  FileTextIcon,
  ImportIcon,
  PlusIcon,
  Trash2Icon,
  type LucideIcon,
} from "lucide-react"
import { useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { CoinFace } from "./coin-face"
import { FloatButton } from "./float-button"
import {
  KIND_NAME,
  type Audit,
  type MarketItem,
  type MarketKind,
  type MarketTab,
} from "./market-item"
import {
  Coins,
  Cover,
  ItemIcon,
  RoundButton,
  Screens,
  Vouched,
  type AddState,
} from "./market-parts"
import { Markdown } from "./markdown"
import { useOverlayLayer } from "./overlay"
import { BackButton } from "./page-frame"
import { useDevice } from "./responsive"
import { Skeleton } from "./skeleton"
import { Spinner } from "./ui/spinner"
import { Switch } from "./ui/switch"

/** A phone page's floating Back. */
export function MarketBar({ onBack }: { onBack: () => void }) {
  return (
    <div className="flex px-3 pt-[calc(var(--safe-top)+0.5rem)]">
      <FloatButton aria-label="Back" onClick={onBack} className="pointer-events-auto">
        <ArrowLeftIcon />
      </FloatButton>
    </div>
  )
}

/** One bot that has a listing, and how it stands there. */
export interface Side {
  /** Two of one listing can stand on one bot, so a side is known by what the bot calls it too. */
  key: string
  bot: Bot
  on: boolean
  /** Whether the host can switch this side on and off. Absent reads as yes. */
  switchable?: boolean
  /** Whether the host can take this side off the bot. Absent reads as yes. */
  removable?: boolean
  /** What is wrong with it there. */
  trouble?: string
  /** A step only the reader can take. */
  waits?: Step
  saving?: boolean
}

/** What something waits for: a line, and the button that goes on with it. */
export interface Step {
  line: string
  action: string
  icon: LucideIcon
  onAct: () => void
}

/** The page's one action, beside the name: a plus, or a spinner while the host works. */
function AddAction({ label, state, onAdd }: { label: string; state: AddState; onAdd: () => void }) {
  if (state === "added") return null
  return (
    <button
      type="button"
      aria-label={state === "adding" ? "Adding" : label}
      title={label}
      disabled={state === "adding"}
      onClick={onAdd}
      className="inline-flex size-13 shrink-0 items-center justify-center rounded-full bg-(--hub) text-primary-foreground"
    >
      {state === "adding" ? (
        <Spinner className="size-6" />
      ) : (
        <PlusIcon className="size-6.5" aria-hidden />
      )}
    </button>
  )
}

/** What went wrong on one bot, in full: its row has room for the first words of it. */
function Trouble({ bot, said }: { bot: Bot; said: string }) {
  const [open, setOpen] = useState(false)
  useOverlayLayer(open, () => setOpen(false))
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label={`What went wrong on ${bot.name}`}
        title="What went wrong"
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-destructive-ink hover:bg-destructive/10"
      >
        <CircleAlertIcon className="size-5" aria-hidden />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={6} collisionPadding={16} className="z-50">
          <Popover.Popup
            aria-label={`What went wrong on ${bot.name}`}
            data-closing={!open || undefined}
            className="m-card max-h-[min(320px,var(--available-height))] w-[360px] max-w-[calc(100vw-32px)] overflow-y-auto overscroll-contain rounded-2xl bg-popover px-4 py-3 text-[15px] leading-snug break-words whitespace-pre-wrap text-popover-foreground shadow-xl ring-1 ring-border outline-none select-text"
          >
            {said}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** The bots that have it: each with its switch, what it waits for, and a way to take it off. */
function Sides({
  item,
  sides,
  onSwitch,
  onRemove,
}: {
  item: MarketItem
  sides: Side[]
  onSwitch: (side: Side, on: boolean) => void
  onRemove: (side: Side) => void
}) {
  return (
    <section>
      <h2 className="text-sm font-semibold text-muted-foreground">Installed on</h2>
      <ul>
        {sides.map((side) => {
          const line = side.trouble ?? side.waits?.line
          return (
            <li key={`${side.bot.id} ${side.key}`} className="flex min-h-14 items-center gap-3">
              <CoinFace coin={side.bot} size={36} cue={false} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{side.bot.name}</span>
                {line && (
                  <span
                    className={cn(
                      "block truncate text-sm",
                      side.trouble ? "text-destructive-ink" : "text-muted-foreground",
                    )}
                  >
                    {line}
                  </span>
                )}
              </span>
              {side.trouble && <Trouble bot={side.bot} said={side.trouble} />}
              {side.waits && (
                <RoundButton
                  icon={side.waits.icon}
                  label={`${side.waits.action} for ${side.bot.name}`}
                  onClick={side.waits.onAct}
                />
              )}
              {/* A canvas is always on, and deleting one is Canvas's own Delete. */}
              {item.kind !== "canvas" && (
                <>
                  {side.switchable !== false && (
                    <Switch
                      checked={side.on}
                      disabled={side.saving}
                      onCheckedChange={(on) => onSwitch(side, on)}
                      aria-label={`Use ${item.name} on ${side.bot.name}`}
                      className="data-checked:bg-(--hub)"
                    />
                  )}
                  {side.removable !== false && (
                    <span className="-mr-2">
                      <RoundButton
                        tone="danger"
                        icon={Trash2Icon}
                        label={`Remove from ${side.bot.name}`}
                        onClick={() => onRemove(side)}
                      />
                    </span>
                  )}
                </>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

const passed = (audits: Audit[]) => audits.filter((a) => a.status === "pass").length

/** The facts a listing leads with, as many as its source gives: a big word over a small one. */
function leadFacts(item: MarketItem): { value: string; label: string }[] {
  const facts: { value: string; label: string }[] = []
  if (item.installs) facts.push({ value: item.installs, label: "installs" })
  if (item.audits)
    facts.push({ value: `${passed(item.audits)} of ${item.audits.length}`, label: "audits passed" })
  if (item.tools)
    facts.push({
      value: String(item.tools.length),
      label: item.tools.length === 1 ? "tool" : "tools",
    })
  if (item.files)
    facts.push({
      value: String(item.files.length),
      label: item.files.length === 1 ? "file" : "files",
    })
  if (item.vouched && facts.length < 3) facts.push({ value: item.vouched, label: "by Hermes" })
  return facts.slice(0, 3)
}

function FactStrip({ item }: { item: MarketItem }) {
  return (
    <dl className="flex divide-x divide-border">
      {leadFacts(item).map((fact) => (
        <div
          key={fact.label}
          className="flex min-w-0 flex-1 flex-col-reverse items-center px-2 text-center"
        >
          <dt className="w-full truncate text-xs text-muted-foreground">{fact.label}</dt>
          <dd className="w-full truncate text-[17px] font-semibold">{fact.value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h2 className="text-sm font-semibold text-muted-foreground">{title}</h2>
      {children}
    </section>
  )
}

const DOT = { pass: "bg-success", warn: "bg-warning", fail: "bg-destructive" } as const
const SAID = { pass: "Pass", warn: "Warning", fail: "Fail" } as const

/** Everything a listing says about itself besides its words. */
function Details({ item }: { item: MarketItem }) {
  const lines: [string, string][] = []
  if (item.address) lines.push(["Address", item.address])
  if (item.runs) lines.push(["Runs", item.runs])
  if (item.signIn) lines.push(["Auth", `OAuth (${item.signIn})`])
  if (item.brings) lines.push(["Brings", item.brings])
  if (item.needs) lines.push(["Asks for", item.needs.map((need) => need.label).join(", ")])
  if (item.version) lines.push(["Version", item.version])
  if (item.requires) lines.push(["Needs", `Hermes ${item.requires} or newer`])
  return (
    <div className="flex flex-col gap-6">
      {item.issues && (
        <Part title="Known problems">
          <ul className="flex flex-col gap-1.5 text-[15px]">
            {item.issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </Part>
      )}
      {lines.length > 0 && (
        <dl className="flex flex-col gap-3">
          {lines.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-[13px] text-muted-foreground">{label}</dt>
              <dd className="text-[15px] break-words">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {item.tools && (
        <Part title="Tools">
          <ul className="flex flex-col gap-1.5 font-code text-[13px]">
            {item.tools.map((tool) => (
              <li key={tool} className="truncate">
                {tool}
              </li>
            ))}
          </ul>
        </Part>
      )}
      {item.audits && (
        <Part title="Audits">
          <ul className="flex flex-col">
            {item.audits.map((audit) => (
              <li key={audit.provider} className="flex min-h-9 items-center gap-2.5 text-[15px]">
                <span aria-hidden className={cn("size-2 rounded-full", DOT[audit.status])} />
                <span className="min-w-0 flex-1 truncate">{audit.provider}</span>
                <span className="text-[13px] text-muted-foreground">{SAID[audit.status]}</span>
              </li>
            ))}
          </ul>
        </Part>
      )}
      {item.files && (
        <Part title="Files">
          <ul className="flex flex-col">
            {item.files.map((file) => {
              const Icon = file.endsWith(".md") ? FileTextIcon : FileCodeIcon
              return (
                <li key={file} className="flex min-h-9 items-center gap-2.5">
                  <Icon className="size-4.5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate font-code text-[13px]">{file}</span>
                </li>
              )
            })}
          </ul>
        </Part>
      )}
    </div>
  )
}

/** What it does as a sentence of its own; one cut short ends in its own dots. */
const sentence = (does: string) => (/[.!?…]$/.test(does) ? does : `${does}.`)

/** One listing in full. */
export function ItemPage({
  item,
  reading,
  failure,
  sides,
  add,
  state,
  onBack,
  onAdd,
  onSwitch,
  onRemove,
}: {
  item: MarketItem
  /** Its words are still on the way; the rest is what its row had. */
  reading?: boolean
  /** Why its words couldn't be read. */
  failure?: ReactNode
  /** The bots that have it. */
  sides: Side[]
  /** What the plus does, in words. */
  add: string
  state: AddState
  onBack: () => void
  onAdd: () => void
  onSwitch: (side: Side, on: boolean) => void
  onRemove: (side: Side) => void
}) {
  const wide = useDevice() !== "phone"
  const by = item.by ? `${KIND_NAME[item.kind]} by ${item.by}` : KIND_NAME[item.kind]
  const name = (
    <div className="min-w-0 flex-1">
      <h1 className="flex min-w-0 items-center gap-2 text-[26px] leading-tight font-semibold tracking-tight">
        <span className="min-w-0 text-balance break-words">{item.name}</span>
        <Vouched item={item} className="size-5" />
      </h1>
      <p className="truncate text-sm text-muted-foreground">{by}</p>
    </div>
  )
  // A listing with no file of its own to read has its publisher's description instead.
  const said = item.text ?? item.about
  // The file is wrapped where its author's editor wrapped it, so a line's end is only a space here.
  const words = said ? (
    <Markdown text={said} className="text-base leading-[1.65] [&_:is(p,li)]:whitespace-normal" />
  ) : reading ? (
    <Skeleton count={3} label="Reading it" />
  ) : null
  const action = <AddAction label={add} state={state} onAdd={onAdd} />
  const has = sides.length > 0 && (
    <Sides item={item} sides={sides} onSwitch={onSwitch} onRemove={onRemove} />
  )
  if (!wide)
    return (
      <article className="flex flex-col gap-6 pt-3">
        {item.cover && <Cover item={item} />}
        <header className="flex items-center gap-4">
          {!item.cover && <ItemIcon item={item} size={64} />}
          {name}
          {action}
        </header>
        {has}
        <Screens item={item} />
        {item.does && <p className="text-[17px] leading-snug">{sentence(item.does)}</p>}
        {leadFacts(item).length > 0 && <FactStrip item={item} />}
        {failure}
        {words}
        <Details item={item} />
      </article>
    )
  return (
    <article className="flex flex-col gap-8">
      <div className="-mb-4 -ml-3">
        <BackButton to="Marketplace" onClick={onBack} />
      </div>
      <header className="flex items-center gap-5">
        {!item.cover && <ItemIcon item={item} size={80} />}
        {name}
        {action}
      </header>
      <div className="grid grid-cols-[minmax(0,1fr)_280px] items-start gap-12">
        <div className="flex max-w-[672px] flex-col gap-6">
          {item.cover && <Cover item={item} />}
          {has}
          <Screens item={item} />
          {item.does && <p className="text-xl leading-snug">{sentence(item.does)}</p>}
          {failure}
          {words}
        </div>
        <aside className="sticky top-8 flex flex-col gap-6">
          {item.installs && (
            <p>
              <span className="block text-2xl font-semibold">{item.installs}</span>
              <span className="text-[13px] text-muted-foreground">installs on skills.sh</span>
            </p>
          )}
          <Details item={item} />
        </aside>
      </div>
    </article>
  )
}

const KINDS: { kind: MarketKind; tab: MarketTab; title: string; none: string }[] = [
  { kind: "skill", tab: "skills", title: "Skills", none: "No skills" },
  { kind: "mcp", tab: "mcp", title: "MCP servers", none: "No MCP servers" },
  { kind: "plugin", tab: "plugins", title: "Plugins", none: "No plugins" },
  { kind: "canvas", tab: "canvases", title: "Canvases", none: "No canvases" },
]

/** Something installed, and every bot that has it. */
export interface AddedRow {
  item: MarketItem
  sides: Side[]
}

/** Something that stopped on a step only the reader can take. */
export interface WaitingRow extends Step {
  key: string
  item: MarketItem
  bot: Bot
}

/**
 * What is installed, what waits on the reader first. One bot's have a switch each; every bot's are a
 * row for each thing however many bots have it, with their faces, and its page has their switches.
 */
export function AddedList({
  rows: all,
  waiting: everyWait,
  tab,
  bots,
  only,
  own,
  onOpen,
  onSwitch,
}: {
  rows: AddedRow[]
  waiting: WaitingRow[]
  /** The kind shown, or all of them. */
  tab: MarketTab
  bots: Bot[]
  /** The one bot whose things are shown, where there are several. */
  only?: Bot
  /** The way to add a server no source lists, last among the servers. */
  own?: ReactNode
  onOpen: (item: MarketItem) => void
  onSwitch: (item: MarketItem, side: Side, on: boolean) => void
}) {
  const several = bots.length > 1 && !only
  const shown = KINDS.filter((one) => tab === "discover" || one.tab === tab)
  const mine = (item: MarketItem, bot: Bot) =>
    (!only || bot.id === only.id) && shown.some((one) => one.kind === item.kind)
  const waiting = everyWait.filter((row) => mine(row.item, row.bot))
  const rows = all.flatMap((row) => {
    const sides = row.sides.filter((side) => mine(row.item, side.bot))
    return sides.length ? [{ ...row, sides }] : []
  })
  const whose = only ?? (bots.length === 1 ? bots[0] : undefined)
  const open = (item: MarketItem, sub: string, trouble?: boolean) => (
    <button
      type="button"
      onClick={() => onOpen(item)}
      className="flex min-h-15 min-w-0 flex-1 items-center gap-3.5 rounded-2xl px-2 py-2 text-left hover:bg-accent"
    >
      <ItemIcon item={item} size={44} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{item.name}</span>
        <span
          className={cn(
            "block truncate text-sm",
            trouble ? "text-destructive-ink" : "text-muted-foreground",
          )}
        >
          {sub}
        </span>
      </span>
    </button>
  )
  // A side that waits is in Needs you, so it isn't listed twice.
  const settled = rows.flatMap((row) => {
    const sides = row.sides.filter((side) => !side.waits)
    return sides.length ? [{ ...row, sides }] : []
  })
  return (
    <div className="flex flex-col gap-7">
      {!rows.length && !waiting.length && (
        <p className="text-muted-foreground">
          {tab === "discover" ? "Nothing" : shown[0].none} installed
          {whose ? ` on ${whose.name}` : ""} yet.
        </p>
      )}
      {waiting.length > 0 && (
        <section>
          <h2 className="flex min-h-11 items-center text-lg font-semibold">Needs you</h2>
          {waiting.map((row) => (
            <div key={row.key} className="-ml-2 flex items-center gap-3">
              {open(row.item, row.line)}
              {several && <Coins bots={[row.bot]} />}
              <RoundButton
                icon={row.icon}
                label={
                  several
                    ? `${row.action}: ${row.item.name} for ${row.bot.name}`
                    : `${row.action}: ${row.item.name}`
                }
                onClick={row.onAct}
              />
            </div>
          ))}
        </section>
      )}
      {shown.map(({ kind, title }) => {
        const some = settled.filter((row) => row.item.kind === kind)
        const last = kind === "mcp" && own
        if (!some.length && !last) return null
        return (
          <section key={kind}>
            {tab === "discover" && (
              <h2 className="flex min-h-11 items-center text-lg font-semibold">{title}</h2>
            )}
            {some.map(({ item, sides }) => {
              const trouble = sides.find((side) => side.trouble)?.trouble
              return several ? (
                <div key={item.id} className="-ml-2 flex items-center gap-3">
                  {open(item, trouble ?? item.does, Boolean(trouble))}
                  <Coins bots={[...new Map(sides.map((one) => [one.bot.id, one.bot])).values()]} />
                </div>
              ) : (
                sides.map((side) => (
                  <div key={side.key} className="-ml-2 flex items-center gap-3">
                    {open(item, side.trouble ?? item.does, Boolean(side.trouble))}
                    {item.kind !== "canvas" && side.switchable !== false && (
                      <Switch
                        checked={side.on}
                        disabled={side.saving}
                        onCheckedChange={(on) => onSwitch(item, side, on)}
                        aria-label={`Use ${item.name}`}
                        className="data-checked:bg-(--hub)"
                      />
                    )}
                  </div>
                ))
              )
            })}
            {last}
          </section>
        )
      })}
    </div>
  )
}

/** The way to a server no source lists. */
export function OwnServer({ onClick }: { onClick: () => void }) {
  return (
    <DashedRow
      icon={PlusIcon}
      title="Add your own server"
      sub="An address or a command"
      onClick={onClick}
    />
  )
}

/** The way to a canvas no store lists: a file exported from Canvas. */
export function ImportCanvas({ onClick }: { onClick: () => void }) {
  return (
    <DashedRow
      icon={ImportIcon}
      title="Import a canvas file"
      sub="Exported from Canvas"
      onClick={onClick}
    />
  )
}

function DashedRow({
  icon: Icon,
  title,
  sub,
  onClick,
}: {
  icon: LucideIcon
  title: string
  sub: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-ml-2 flex min-h-15 w-[calc(100%+0.5rem)] items-center gap-3.5 rounded-2xl px-2 py-2 text-left hover:bg-accent"
    >
      <span
        aria-hidden
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-dashed border-input text-muted-foreground"
      >
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{title}</span>
        <span className="block truncate text-sm text-muted-foreground">{sub}</span>
      </span>
    </button>
  )
}
