/**
 * The sheets and the menu of a project's board: New project, Edit, All files, Usage and the …
 * menu. Each reads or changes the host through `lib/projects-host.ts`; the board passes in what it
 * already holds.
 */
import {
  ChevronDownIcon,
  ArchiveIcon,
  ArchiveRestoreIcon,
  ChartColumnIcon,
  FileTextIcon,
  FolderIcon,
  GitBranchIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  Trash2Icon,
  UsersIcon,
  XIcon,
  type LucideIcon,
} from "lucide-react"
import { useEffect, useState, type ReactNode, type RefObject } from "react"

import type { Bot } from "@/components/bots"
import { BotMenu } from "@/components/bot-menu"
import { CoinFace } from "@/components/coin-face"
import { OptionsMenu } from "@/components/options-menu"
import { INPUT, PageSheet, PillButton, SheetField } from "@/components/page-frame"
import { SearchField } from "@/components/search-field"
import { SheetRow } from "@/components/sheets"
import { Switch } from "@/components/ui/switch"
import { READ_TIMEOUT_MS } from "@/lib/freshness"
import type { HostConnection } from "@/lib/plugin-info"
import {
  costWords,
  isImage,
  tokenWords,
  usageShares,
  type HostProject,
  type LibraryFolder,
  type ProjectUsage,
} from "@/lib/project-board"
import {
  listGitHubRepos,
  readGitHub,
  readProjectUsage,
  type GitHubAccount,
} from "@/lib/projects-host"
import { whenOf } from "@/lib/threads"
import { cn } from "@/lib/utils"

export type MenuId = "usage" | "agents" | "edit" | "pin" | "archive" | "delete"

/** The … menu: Usage, Bots, Edit, Pin or Unpin, Archive or Restore, and Delete, which asks first. */
export function ProjectMenu({
  name,
  pinned,
  archived,
  usage,
  agents,
  anchor,
  onClose,
  onPick,
}: {
  /** The project's name, over the rows in the sheet. */
  name: string
  pinned: boolean
  archived: boolean
  usage: boolean
  /** The host shares projects between agents, so its bots can be chosen. */
  agents?: boolean
  /** The … button it opened from. */
  anchor: RefObject<HTMLElement | null>
  onClose: () => void
  onPick: (id: MenuId) => void
}) {
  const rows: { id: MenuId; t: string; icon: LucideIcon; danger?: boolean }[] = [
    ...(usage ? [{ id: "usage" as const, t: "Usage", icon: ChartColumnIcon }] : []),
    ...(agents ? [{ id: "agents" as const, t: "Bots", icon: UsersIcon }] : []),
    { id: "edit", t: "Edit", icon: PencilIcon },
    { id: "pin", t: pinned ? "Unpin" : "Pin", icon: pinned ? PinOffIcon : PinIcon },
    {
      id: "archive",
      t: archived ? "Restore" : "Archive",
      icon: archived ? ArchiveRestoreIcon : ArchiveIcon,
    },
    { id: "delete", t: "Delete", icon: Trash2Icon, danger: true },
  ]
  return (
    <OptionsMenu label="Project options" title={name} anchor={anchor} onClose={onClose}>
      {rows.map((m) => (
        <SheetRow
          key={m.id}
          icon={m.icon}
          title={m.t}
          danger={m.danger}
          onClick={() => onPick(m.id)}
        />
      ))}
    </OptionsMenu>
  )
}

/** The host's GitHub account and its repositories, read once a sheet that picks them opens. */
function useGitHub(host: HostConnection, offered: boolean) {
  const [account, setAccount] = useState<GitHubAccount>()
  const [repos, setRepos] = useState<string[]>()
  useEffect(() => {
    if (!offered) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
    readGitHub(host, signal)
      .then((found) => {
        if (controller.signal.aborted) return
        setAccount(found)
        return found.connected ? listGitHubRepos(host, signal) : []
      })
      .then(
        (found) => found && !controller.signal.aborted && setRepos(found),
        () => !controller.signal.aborted && setAccount({ connected: false }),
      )
    return () => controller.abort()
  }, [host, offered])
  return { account, repos }
}

/** Repositories to pick from, matching what's typed; the first few of many. */
function RepoPicker({
  login,
  repos,
  taken,
  onPick,
  autoFocus,
}: {
  login?: string
  repos: string[]
  taken: string[]
  onPick: (repo: string) => void
  autoFocus?: boolean
}) {
  const [query, setQuery] = useState("")
  const q = query.trim().toLowerCase()
  const free = repos.filter((r) => !taken.includes(r) && r.toLowerCase().includes(q)).slice(0, 8)
  return (
    <>
      <SearchField
        value={query}
        onChange={setQuery}
        label={login ? `Search ${login}’s repositories` : "Search repositories"}
        autoFocus={autoFocus}
      />
      <div className="flex flex-col">
        {free.length === 0 && (
          <p className="px-3 py-2 text-sm text-muted-foreground">
            {q
              ? `No repository of yours matches “${query.trim()}”`
              : "No other repository of yours"}
          </p>
        )}
        {free.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => {
              onPick(r)
              setQuery("")
            }}
            className="flex h-11 items-center justify-between rounded-xl px-3 text-left font-mono text-sm hover:bg-accent"
          >
            <span className="truncate">{r}</span>
            <PlusIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </button>
        ))}
      </div>
    </>
  )
}

/** New project: the bot and its server, a name, what it's for and repositories from GitHub. */
export function NewProjectSheet({
  bot,
  choice,
  seeToo,
  host,
  github,
  onClose,
  onCreate,
}: {
  bot: Bot
  /** The bots it can be made on, where that is the reader's to pick. */
  choice?: { bots: Bot[]; onPick: (bot: Bot) => void }
  seeToo: string
  host: HostConnection
  github: boolean
  onClose: () => void
  onCreate: (fields: { name: string; description: string; repos: string[] }) => Promise<void>
}) {
  const [name, setName] = useState("")
  const [goal, setGoal] = useState("")
  const [picked, setPicked] = useState<string[]>([])
  const [sending, setSending] = useState(false)
  const [picking, setPicking] = useState(false)
  const { account, repos } = useGitHub(host, github)
  const Row = choice ? "button" : "div"
  return (
    <PageSheet title="New project" onClose={onClose}>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Bot</span>
        <Row
          {...(choice && {
            type: "button" as const,
            "aria-label": `Bot: ${bot.name}`,
            "aria-haspopup": "listbox" as const,
            "aria-expanded": picking,
            onClick: () => setPicking(!picking),
          })}
          className="flex items-center gap-3 rounded-2xl bg-muted px-3 py-2.5 text-left"
        >
          <CoinFace coin={bot} size={32} />
          <span>
            <span className="block text-sm font-semibold">{bot.name}</span>
            <span className="block text-xs text-muted-foreground">
              {bot.host}
              {seeToo && ` · ${seeToo}`}
            </span>
          </span>
          {choice && (
            <ChevronDownIcon aria-hidden className="ml-auto size-4 text-muted-foreground" />
          )}
        </Row>
        {choice && picking && (
          <BotMenu
            current={bot}
            bots={choice.bots}
            recent={choice.bots.slice(0, 3)}
            offOf={(b) => (b.presence === "offline" ? `${b.name} is offline` : undefined)}
            onPick={(b) => {
              setPicking(false)
              // The repositories picked were the other host's to reach.
              if (b.host !== bot.host) setPicked([])
              choice.onPick(b)
            }}
          />
        )}
      </div>
      <SheetField label="Name">
        <input
          className={INPUT}
          placeholder="Smart garden"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </SheetField>
      <SheetField label="What it’s for" note="(optional)">
        <input
          className={INPUT}
          placeholder="Watering and sensors for the garden"
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
        />
      </SheetField>
      {github && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">
            Repositories <span className="font-normal text-muted-foreground">(optional)</span>
          </span>
          {picked.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {picked.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-label={`Remove ${r}`}
                  onClick={() => setPicked(picked.filter((x) => x !== r))}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-muted px-3.5 font-mono text-xs"
                >
                  {r}
                  <XIcon aria-hidden className="size-3.5" />
                </button>
              ))}
            </div>
          )}
          {account && !account.connected ? (
            <p className="text-sm text-muted-foreground">
              {bot.host} has no GitHub account, so this makes a folder there.
            </p>
          ) : repos ? (
            <RepoPicker
              login={account?.login}
              repos={repos}
              taken={picked}
              onPick={(r) => setPicked([...picked, r])}
            />
          ) : null}
        </div>
      )}
      <PillButton
        wide
        dark
        disabled={!name.trim() || sending}
        onClick={() => {
          setSending(true)
          void onCreate({ name: name.trim(), description: goal.trim(), repos: picked }).finally(
            () => setSending(false),
          )
        }}
      >
        Create project
      </PillButton>
    </PageSheet>
  )
}

/** Edit project: its name, what it's for, and its folders and repositories. */
export function EditProjectSheet({
  bot,
  project,
  host,
  canRepos,
  onClose,
  onSave,
}: {
  bot: Bot
  project: HostProject
  host: HostConnection
  canRepos: boolean
  onClose: () => void
  onSave: (
    fields: { name: string; description: string },
    add: string[],
    remove: string[],
  ) => Promise<void>
}) {
  const [name, setName] = useState(project.name)
  const [goal, setGoal] = useState(project.description ?? "")
  const [add, setAdd] = useState<string[]>([])
  const [remove, setRemove] = useState<string[]>([])
  const [adding, setAdding] = useState(false)
  const [sending, setSending] = useState(false)
  const { account, repos } = useGitHub(host, canRepos && adding)
  const folders = project.folders.filter(
    (f) => f.status !== "removing" && !(f.repo && remove.includes(f.repo)),
  )
  const rows: { key: string; title: string; sub: string; repo?: string; icon: ReactNode }[] = [
    ...folders.map((f) => ({
      key: f.path,
      title: f.repo ?? f.label ?? f.path,
      sub: f.repo
        ? f.branch
          ? `Starts from ${f.branch}`
          : "On GitHub"
        : `A folder on ${bot.host}`,
      repo: f.repo ?? undefined,
      icon: f.repo ? (
        <GitBranchIcon aria-hidden className="size-4 text-muted-foreground" />
      ) : (
        <FolderIcon aria-hidden className="size-4 text-muted-foreground" />
      ),
    })),
    ...add.map((r) => ({
      key: `add:${r}`,
      title: r,
      sub: "Clones when you save",
      repo: r,
      icon: <PlusIcon aria-hidden className="size-4 text-muted-foreground" />,
    })),
  ]
  const taken = [...project.folders.flatMap((f) => (f.repo ? [f.repo] : [])), ...add]
  return (
    <PageSheet title="Edit project" onClose={onClose}>
      <SheetField label="Name">
        <input className={INPUT} value={name} onChange={(e) => setName(e.target.value)} />
      </SheetField>
      <SheetField label="What it’s for">
        <input className={INPUT} value={goal} onChange={(e) => setGoal(e.target.value)} />
      </SheetField>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Folders and repositories</span>
        {remove.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Removed repositories leave when you save; their branches on GitHub stay.
          </p>
        )}
        {rows.length === 0 && (
          <p className="text-sm text-muted-foreground">
            A folder on {bot.host} until you add a repository
          </p>
        )}
        {rows.map((row) => (
          <div key={row.key} className="flex items-center gap-3 rounded-2xl bg-muted px-3 py-2.5">
            {row.icon}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-mono text-sm">{row.title}</span>
              <span className="block text-xs text-muted-foreground">{row.sub}</span>
            </span>
            {canRepos && row.repo && (
              <button
                type="button"
                aria-label={`Remove ${row.title}`}
                onClick={() => {
                  const repo = row.repo!
                  if (add.includes(repo)) setAdd(add.filter((x) => x !== repo))
                  else setRemove([...remove, repo])
                }}
                className="inline-flex size-11 items-center justify-center rounded-full hover:bg-accent"
              >
                <XIcon aria-hidden className="size-4" />
              </button>
            )}
          </div>
        ))}
        {canRepos &&
          (adding ? (
            account && !account.connected ? (
              <p className="text-sm text-muted-foreground">{bot.host} has no GitHub account</p>
            ) : (
              repos && (
                <RepoPicker
                  login={account?.login}
                  repos={repos}
                  taken={taken}
                  autoFocus
                  onPick={(r) => {
                    setAdd([...add, r])
                    setAdding(false)
                  }}
                />
              )
            )
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="flex h-11 items-center gap-2 rounded-2xl px-3 text-sm font-medium hover:bg-accent"
            >
              <PlusIcon aria-hidden className="size-4" />
              Add a repository
            </button>
          ))}
      </div>
      <PillButton
        wide
        dark
        disabled={!name.trim() || sending}
        onClick={() => {
          setSending(true)
          void onSave({ name: name.trim(), description: goal.trim() }, add, remove).finally(() =>
            setSending(false),
          )
        }}
      >
        Save
      </PillButton>
    </PageSheet>
  )
}

/** The project's bots: local bots on its host, each switched on or off; at least one stays. */
export function ProjectBotsSheet({
  project,
  bots,
  onClose,
  onSave,
}: {
  project: HostProject
  /** Local bots on the project's host, with the host's profile name for each. */
  bots: { agent: string; bot: Bot }[]
  onClose: () => void
  onSave: (agents: string[]) => Promise<void>
}) {
  const [on, setOn] = useState(() => new Set(project.agents ?? []))
  const [sending, setSending] = useState(false)
  const known = new Set(bots.map((one) => one.agent))
  const extras = (project.agents ?? []).filter((agent) => !known.has(agent))
  const sorted = [...on].sort()
  const was = [...(project.agents ?? [])].sort()
  const changed = sorted.join("\n") !== was.join("\n")
  const toggle = (agent: string) =>
    setOn((prev) => {
      const next = new Set(prev)
      if (next.has(agent)) {
        if (next.size === 1) return prev
        next.delete(agent)
      } else next.add(agent)
      return next
    })
  return (
    <PageSheet title="Bots on this project" sub={project.name} onClose={onClose}>
      <p className="text-sm text-muted-foreground">
        The bots attached work in this project and see its sessions, files and tasks.
      </p>
      <div className="flex flex-col gap-2">
        {bots.map(({ agent, bot }) => {
          const checked = on.has(agent)
          return (
            <div key={agent} className="flex items-center gap-3 rounded-2xl bg-muted px-3 py-2.5">
              <CoinFace coin={bot} size={32} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{bot.name}</span>
                <span className="block truncate font-mono text-xs text-muted-foreground">
                  {agent}
                </span>
              </span>
              <Switch
                checked={checked}
                disabled={checked && on.size === 1}
                onCheckedChange={() => toggle(agent)}
                aria-label={`Include ${bot.name}`}
              />
            </div>
          )
        })}
        {extras.map((agent) => (
          <div
            key={agent}
            className="flex items-center gap-3 rounded-2xl bg-muted px-3 py-2.5 opacity-70"
          >
            <UsersIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{agent}</span>
              <span className="block text-xs text-muted-foreground">
                On the host, not paired on this device
              </span>
            </span>
            <Switch checked disabled aria-label={`Include ${agent}`} />
          </div>
        ))}
      </div>
      <PillButton
        wide
        dark
        disabled={!changed || sending || on.size === 0}
        onClick={() => {
          setSending(true)
          void onSave([...on].sort()).finally(() => setSending(false))
        }}
      >
        Save
      </PillButton>
    </PageSheet>
  )
}

/** All files: what the bot filed for this project, by piece of work. */
export function FilesSheet({
  name,
  folders,
  now,
  onOpen,
  onClose,
}: {
  name: string
  folders: LibraryFolder[]
  now: number
  onOpen?: (path: string) => void
  onClose: () => void
}) {
  return (
    <PageSheet title="All files" sub={name} onClose={onClose}>
      {folders.map((g) => (
        <section key={g.name} aria-label={g.name} className="flex flex-col gap-1">
          <h3 className="flex justify-between gap-3 text-sm">
            <span className="truncate font-mono font-medium">{g.name}</span>
            <span className="shrink-0 text-muted-foreground">
              {g.files.length} {g.files.length === 1 ? "file" : "files"}
            </span>
          </h3>
          {g.files.map((f) => {
            const image = isImage(f.name)
            const row = (
              <>
                <span
                  aria-hidden
                  className={cn(
                    "inline-flex size-10 shrink-0 items-center justify-center rounded-lg",
                    image ? "bg-linear-to-br from-primary/25 to-info/30" : "bg-muted",
                  )}
                >
                  {!image && <FileTextIcon className="size-4 text-muted-foreground" />}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{f.name}</span>
                  <span className="block text-xs text-muted-foreground">{whenOf(f.at, now)}</span>
                </span>
              </>
            )
            return onOpen ? (
              <button
                key={f.path}
                type="button"
                onClick={() => onOpen(f.path)}
                className="flex min-h-12 items-center gap-3 rounded-xl px-1 text-left hover:bg-accent"
              >
                {row}
              </button>
            ) : (
              <div key={f.path} className="flex min-h-12 items-center gap-3 px-1">
                {row}
              </div>
            )
          })}
        </section>
      ))}
      <p className="text-sm text-muted-foreground">Code changes stay in their pull requests</p>
    </PageSheet>
  )
}

const KIND_FILL: Record<string, string> = {
  Input: "bg-usage-input",
  Output: "bg-usage-output",
  "Cache write": "bg-usage-cache-write",
  "Cache read": "bg-usage-cache-read",
}

/** Usage: totals, where the tokens went, and the costliest sessions. */
export function UsageSheet({
  project,
  host,
  onClose,
}: {
  project: HostProject
  host: HostConnection
  onClose: () => void
}) {
  const [usage, setUsage] = useState<ProjectUsage | null>()
  useEffect(() => {
    const controller = new AbortController()
    readProjectUsage(
      host,
      project.id,
      AbortSignal.any([controller.signal, AbortSignal.timeout(READ_TIMEOUT_MS)]),
    ).then(
      (found) => !controller.signal.aborted && setUsage(found),
      () => !controller.signal.aborted && setUsage(null),
    )
    return () => controller.abort()
  }, [host, project.id])
  const tokens = usage ? usage.input + usage.output + usage.cacheRead + usage.cacheWrite : 0
  const stats: [string, string][] = usage
    ? [
        ...(usage.cost !== undefined ? [[costWords(usage.cost), "Cost"] as [string, string]] : []),
        [tokenWords(tokens), "Tokens"],
        [String(usage.sessions), usage.sessions === 1 ? "Session" : "Sessions"],
      ]
    : []
  return (
    <PageSheet title="Usage" sub={project.name} onClose={onClose}>
      {usage === null && <p className="text-muted-foreground">Couldn’t read its usage</p>}
      {usage && (
        <>
          <div className={cn("grid gap-2", stats.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
            {stats.map(([v, t]) => (
              <div key={t} className="rounded-2xl bg-muted p-3">
                <span className="block text-xl font-semibold tabular-nums">{v}</span>
                <span className="block text-xs text-muted-foreground">{t}</span>
              </div>
            ))}
          </div>
          {tokens > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold">Where the tokens went</span>
              <div className="flex h-3 overflow-hidden rounded-full">
                {usageShares(usage).map(([t, v]) => (
                  <span key={t} className={KIND_FILL[t]} style={{ width: `${v}%` }} />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {usageShares(usage).map(([t, v]) => (
                  <span key={t} className="inline-flex items-center gap-1.5">
                    <span aria-hidden className={cn("size-2 rounded-full", KIND_FILL[t])} />
                    {t} {v}%
                  </span>
                ))}
              </div>
            </div>
          )}
          {usage.biggest.length > 0 && (
            <div className="flex flex-col">
              <span className="mb-1 text-sm font-semibold">Biggest sessions</span>
              {usage.biggest.slice(0, 3).map((b) => (
                <div key={b.id} className="flex h-10 items-center justify-between gap-3 text-sm">
                  <span className="truncate">{b.title}</span>
                  <span className="tabular-nums">{costWords(b.cost)}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </PageSheet>
  )
}
