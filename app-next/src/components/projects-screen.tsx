/**
 * Projects, as its screen board draws it. The home is a gallery that says which projects
 * need you; opening one shows a single board, from what needs you to what's done, with work from
 * meetings and GitHub waiting in To do. The box at the foot starts a session in the project.
 *
 * `start` is the board's moment; the width it is drawn at (`responsive.tsx`) picks the layout: a
 * phone stacks the lanes behind chips, a tablet or desktop sets them side by side.
 */
import {
  CheckIcon,
  EllipsisIcon,
  FileTextIcon,
  FolderGit2Icon,
  GitBranchIcon,
  PlusIcon,
  XIcon,
} from "lucide-react"
import { useRef, useState } from "react"

import { SearchField } from "@/components/search-field"
import { Skeleton } from "@/components/skeleton"
import { cn } from "@/lib/utils"
import { BOTS } from "./bots"
import { CoinFace } from "./coin-face"
import {
  AskBox,
  BackButton,
  PageSheet,
  PageFrame,
  PageTitle,
  PageTopBar,
  INPUT,
  PillButton,
  SheetField,
} from "./page-frame"
import { SESSIONS } from "./code-data"
import { useDevice } from "./responsive"
import { Toast } from "./hub"
import {
  LaneCard,
  LaneColumn,
  LaneSwitch,
  MadeTile,
  NewProjectCard,
  ProjectCard,
  RepoChip,
} from "./project-parts"
import {
  ARCHIVED,
  DONE_SHOWN,
  FILE_GROUPS,
  GOTS_BOARD,
  HOME_ORDER,
  LANES,
  MADE_LATELY,
  PROJECTS_ON_HOST,
  REPO_PICKS,
  SHELVES,
  USAGE,
  flowOf,
  type Lane,
  type LaneCardData,
  type Project,
} from "./projects-data"
import { ProjectMenu } from "./project-sheets"
import { EmptyState, FilterChips, LeadParts, LetterCoin } from "./work-marks"

export type ProjectsStart =
  | "home"
  | "project"
  | "new"
  | "started"
  | "files"
  | "cloning"
  | "menu"
  | "usage"
  | "empty"
  | "loading"
  | "super"

type Sheet = "" | "new" | "edit" | "files" | "usage" | "delete"

const hermes = BOTS[0]
const ON_BOARD: ProjectsStart[] = ["project", "started", "files", "menu", "usage"]

/** Who worked on each card last, for a super agent's faces. */
const CARD_FACE: Record<string, string> = {
  drawer: "hermes",
  sync: "scout",
  roster: "hermes",
  storybook: "courier",
  faces: "hermes",
}

/** The board opens the Gots app, as the canvas does. */
const GOTS = PROJECTS_ON_HOST.gots
const FILE_COUNT = FILE_GROUPS.reduce((n, g) => n + g.rows.length, 0)
const CODE_WORKING = SESSIONS.filter((s) => s.state === "working").length

const CLONING: Project = {
  id: "clone",
  name: "Smart garden",
  goal: "Sensors and watering for the garden",
  hue: 130,
  lobes: 6,
  phase: 0.45,
  repos: [
    ["gotsfather/smart-garden", "main"],
    ["gotsfather/garden-sensors", "main"],
  ],
  who: "hermes",
  last: "",
}

export function ProjectsScreen({ start = "home" }: { start?: ProjectsStart }) {
  const device = useDevice()
  const phone = device === "phone"
  const superAgent = start === "super"
  const [onBoard, setOnBoard] = useState(ON_BOARD.includes(start))
  const [sheet, setSheet] = useState<Sheet>(
    start === "new" || start === "files" || start === "usage" ? start : "",
  )
  const [menu, setMenu] = useState(start === "menu")
  const menuButton = useRef<HTMLButtonElement>(null)
  const [filter, setFilter] = useState<"all" | "archived">("all")
  const [allDone, setAllDone] = useState(false)
  const [made, setMade] = useState<{ project: Project; cloning: boolean } | null>(
    start === "cloning" ? { project: CLONING, cloning: true } : null,
  )
  const [started, setStarted] = useState<{ title: string; from: string }[]>(
    start === "started" ? [{ title: "Dark mode for Canvas", from: "#231" }] : [],
  )
  const [took] = useState<string[]>(start === "started" ? ["i231"] : [])
  const [ticked, setTicked] = useState<string[]>([])
  const [byItself, setByItself] = useState(false)
  const [pinned, setPinned] = useState(true)
  const [text, setText] = useState("")
  const [toast, setToast] = useState("")

  const say = (t: string) => setToast(t)

  const todo = GOTS_BOARD.todo.filter((c) => !took.includes(c.id))
  const needs = GOTS_BOARD.needs
  const working: LaneCardData[] = [
    ...started.map((s, i) => {
      const issue = s.from.match(/#(\d+)/)?.[1]
      return {
        id: `started-${i}`,
        title: s.title,
        sub: s.from ? `Just started · from ${s.from}` : "Just started",
        tone: "green" as const,
        spin: true,
        ...(issue ? { issueNumber: Number(issue) } : {}),
        ...(issue === "231"
          ? { labels: ["app-next", "canvas", "dark-mode", "design"], tasks: { done: 1, total: 2 } }
          : {}),
        stamp: "Updated Nov 2026",
      }
    }),
    ...GOTS_BOARD.working,
  ]
  const doneAll: LaneCardData[] = [...GOTS_BOARD.done]
  const done = allDone ? doneAll : doneAll.slice(0, DONE_SHOWN)
  const cards: Record<Lane, LaneCardData[]> = { needs, working, todo, done }
  const count = (k: Lane) => (k === "done" ? doneAll.length : cards[k].length)

  const create = (project: Project) => {
    setSheet("")
    setOnBoard(false)
    setFilter("all")
    setMade({ project, cloning: project.repos.length > 0 })
    say(
      project.repos.length
        ? `Making ${project.name}. It opens once its repositories are in.`
        : `Made ${project.name}`,
    )
  }

  const home = (
    <ProjectsHome
      start={start}
      filter={filter}
      onFilter={setFilter}
      pinned={pinned}
      made={made}
      onCancelMade={() => {
        if (made) say(`Stopped making ${made.project.name}`)
        setMade(null)
      }}
      onOpen={() => setOnBoard(true)}
      onNew={() => setSheet("new")}
      onSay={say}
    />
  )

  const board = (
    <div className={cn("flex flex-col", phone ? "gap-4 px-4" : "h-full gap-5 px-7 pt-5")}>
      <div className={cn("flex items-center", phone && "pt-2")}>
        <BackButton to="Projects" onClick={() => setOnBoard(false)} />
        <span className="flex-1" />
        <button
          ref={menuButton}
          type="button"
          aria-label="Project options"
          aria-haspopup="menu"
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
          className="inline-flex size-11 items-center justify-center rounded-full bg-muted hover:bg-accent"
        >
          <EllipsisIcon aria-hidden className="size-5" />
        </button>
      </div>
      <div className={cn("flex gap-4", phone ? "flex-col" : "items-end justify-between")}>
        <div className="flex flex-col gap-3">
          <button
            type="button"
            aria-label={`Edit ${GOTS.name}`}
            onClick={() => setSheet("edit")}
            className="-m-1 flex items-center gap-3 rounded-2xl p-1 text-left hover:bg-accent"
          >
            <LetterCoin
              hue={GOTS.hue}
              lobes={GOTS.lobes}
              phase={GOTS.phase}
              letter={GOTS.name[0]}
              size={phone ? 48 : 52}
            />
            <span>
              <span className={cn("block font-semibold", phone ? "text-[28px]" : "text-[30px]")}>
                {GOTS.name}
              </span>
              <span className="block text-muted-foreground">{GOTS.goal}</span>
            </span>
          </button>
          <div
            role="group"
            aria-label="Repositories"
            className={cn("flex gap-2 overflow-x-auto pb-1", phone && "-mx-4 px-4")}
          >
            {GOTS.repos.map(([repo, branch]) => (
              <RepoChip key={repo} repo={repo} branch={branch} />
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className="flex items-center justify-between gap-6 text-sm">
            <span className="font-semibold">Made lately</span>
            <button
              type="button"
              onClick={() => setSheet("files")}
              className="font-medium text-info hover:underline"
            >
              All {FILE_COUNT} files
            </button>
          </span>
          <div className="flex gap-2.5">
            {MADE_LATELY.map((m) => (
              <MadeTile
                key={m.t}
                name={m.t}
                image={m.image}
                width={phone ? 114 : 100}
                onOpen={() => say(`Opens ${m.t} in the previewer`)}
              />
            ))}
          </div>
        </div>
      </div>
      {/* On a phone the lanes sit side by side, one to a screen, with the next one peeking in. */}
      <div
        className={cn(
          phone
            ? "-mx-4 flex snap-x snap-mandatory scroll-px-4 items-start gap-3 overflow-x-auto px-4 pb-4"
            : "grid min-h-0 flex-1 grid-cols-4 gap-3 pb-2",
        )}
      >
        {LANES.map((l) => (
          <LaneColumn
            key={l.key}
            name={l.name}
            dot={l.dot}
            tone={l.tone}
            count={count(l.key)}
            scroll={!phone}
            className={phone ? "w-[calc(100%-2.25rem)] shrink-0 snap-start snap-always" : undefined}
            empty={cards[l.key].length ? undefined : l.empty}
            head={
              l.key === "todo" ? (
                <LaneSwitch
                  title="Auto-start issues"
                  sub={byItself ? "On · up to 2 at once" : "Off · you start them"}
                  on={byItself}
                  onChange={setByItself}
                />
              ) : undefined
            }
            more={
              l.key === "done" && doneAll.length > DONE_SHOWN ? (
                <button
                  type="button"
                  aria-expanded={allDone}
                  onClick={() => setAllDone(!allDone)}
                  className="h-11 rounded-full text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-accent"
                >
                  {allDone ? "Show less" : "Show more"}
                </button>
              ) : undefined
            }
          >
            {cards[l.key].map((c) => (
              <LaneCard
                key={c.id}
                card={c}
                ticked={ticked.includes(c.id)}
                fresh={c.id.startsWith("started") || c.id === "roster-done"}
                face={superAgent ? CARD_FACE[c.id] : undefined}
                onTick={() => {
                  const on = ticked.includes(c.id)
                  setTicked(on ? ticked.filter((x) => x !== c.id) : [...ticked, c.id])
                  if (!on) say("Ticked off on this device only. Keeping it needs plugin work.")
                }}
              />
            ))}
          </LaneColumn>
        ))}
      </div>
    </div>
  )

  const over = (
    <>
      {menu && onBoard && (
        <ProjectMenu
          name={GOTS.name}
          anchor={menuButton}
          pinned={pinned}
          archived={false}
          usage
          onClose={() => setMenu(false)}
          onPick={(id) => {
            setMenu(false)
            switch (id) {
              case "usage":
              case "edit":
              case "delete":
                setSheet(id)
                return
              case "pin":
                setPinned(!pinned)
                say(pinned ? "Unpinned" : "Pinned")
                return
              case "archive":
                say("Moved to Archived")
            }
          }}
        />
      )}
      {sheet === "new" && <NewProjectSheet onClose={() => setSheet("")} onCreate={create} />}
      {sheet === "edit" && (
        <EditProjectSheet
          project={GOTS}
          onClose={() => setSheet("")}
          onSave={(name) => {
            setSheet("")
            say(`Saved ${name}`)
          }}
          onSay={say}
        />
      )}
      {sheet === "delete" && (
        <PageSheet title={`Delete “${GOTS.name}”?`} onClose={() => setSheet("")}>
          <p className="text-muted-foreground">
            Hermes stops its sessions in it and forgets the project. Its repositories on GitHub stay
            as they are.
          </p>
          <div className="flex gap-2">
            <PillButton
              size={44}
              danger
              className="flex-1"
              onClick={() => {
                setSheet("")
                setOnBoard(false)
                say(`Deleted ${GOTS.name}`)
              }}
            >
              Delete
            </PillButton>
            <PillButton size={44} className="flex-1" onClick={() => setSheet("")}>
              Keep it
            </PillButton>
          </div>
        </PageSheet>
      )}
      {sheet === "files" && (
        <FilesSheet
          onClose={() => setSheet("")}
          onOpen={(t) => say(`Opens ${t} in the previewer`)}
        />
      )}
      {sheet === "usage" && <UsageSheet onClose={() => setSheet("")} />}
      {toast && <Toast>{toast}</Toast>}
    </>
  )

  return (
    <PageFrame
      current="projects"
      bot={hermes}
      superAgent={superAgent}
      lines={{
        code: { line: `${CODE_WORKING + started.length} working`, tone: "green" },
      }}
      foot={
        onBoard ? (
          <AskBox
            label={`Ask Hermes to work on ${GOTS.name}`}
            value={text}
            onChange={setText}
            onSend={() => {
              setStarted([{ title: text.trim(), from: "" }, ...started])
              setText("")
              say(`Started a session in ${GOTS.name}`)
            }}
          />
        ) : phone && start !== "empty" ? (
          <div className="flex justify-end px-4 pb-6">
            <PillButton
              dark
              size={48}
              className="px-5 text-base shadow-lg"
              onClick={() => setSheet("new")}
            >
              <PlusIcon aria-hidden className="size-5" />
              New project
            </PillButton>
          </div>
        ) : undefined
      }
      over={over}
    >
      {onBoard ? board : home}
    </PageFrame>
  )
}

function ProjectsHome({
  start,
  filter,
  onFilter,
  pinned,
  made,
  onCancelMade,
  onOpen,
  onNew,
  onSay,
}: {
  start: ProjectsStart
  filter: "all" | "archived"
  onFilter: (f: "all" | "archived") => void
  pinned: boolean
  /** A project just made: still cloning its repositories, or ready. */
  made: { project: Project; cloning: boolean } | null
  onCancelMade: () => void
  onOpen: () => void
  onNew: () => void
  onSay: (t: string) => void
}) {
  const device = useDevice()
  const phone = device === "phone"
  const superAgent = start === "super"
  const empty = start === "empty" && !made
  const loading = start === "loading"
  const cols = phone ? "grid-cols-1" : device === "tablet" ? "grid-cols-2" : "grid-cols-3"
  const order = pinned ? HOME_ORDER : ["website", "gots", ...HOME_ORDER.slice(2)]
  const ids = filter === "archived" ? ARCHIVED : order
  const live = (superAgent ? SHELVES.flatMap((sh) => sh.ids) : order).map(
    (id) => PROJECTS_ON_HOST[id],
  )
  const sum = (f: "working" | "todo") => live.reduce((n, p) => n + flowOf(p, f), 0)
  const needing = live.filter((p) => p.needs).length
  const card = (id: string) => (
    <ProjectCard
      key={id}
      project={PROJECTS_ON_HOST[id]}
      pinned={id === "gots" && pinned && !superAgent}
      face={superAgent}
      onOpen={id === "gots" ? onOpen : () => onSay(`Opens ${PROJECTS_ON_HOST[id].name}`)}
    />
  )
  const title = (
    <PageTitle
      title="Projects"
      sub={
        <>
          <LeadParts
            parts={
              loading
                ? []
                : empty
                  ? [{ t: "Nothing here yet" }]
                  : filter === "archived"
                    ? [{ t: `${ARCHIVED.length} archived projects. Open one to bring it back.` }]
                    : [
                        {
                          t: `${needing} ${needing === 1 ? "project needs" : "projects need"} you`,
                          tone: "info",
                        },
                        { t: ", " },
                        { t: `${sum("working")} sessions working`, tone: "green" },
                        { t: ` and ${sum("todo")} to-dos` },
                      ]
            }
          />
          {!empty &&
            !loading &&
            ` · ${
              superAgent
                ? "Every host, with the bot that worked there last"
                : "Scout and Atlas see these too"
            }`}
        </>
      }
    />
  )

  return (
    <div className={cn("flex flex-col gap-5", phone ? "px-4 pb-6" : "px-7 pt-7 pb-8")}>
      {phone ? <PageTopBar>{title}</PageTopBar> : title}
      {!superAgent && !empty && !loading && (
        <FilterChips
          label="Which projects"
          value={filter}
          onChange={onFilter}
          items={[
            { key: "all" as const, name: "All", count: order.length + (made ? 1 : 0) },
            { key: "archived" as const, name: "Archived", count: ARCHIVED.length },
          ]}
        />
      )}
      {loading ? (
        <Skeleton label="Reading projects…" />
      ) : empty ? (
        <EmptyState
          icon={<FolderGit2Icon />}
          className="pt-16"
          action={
            <PillButton dark size={48} className="px-6 text-base" onClick={onNew}>
              New project
            </PillButton>
          }
        >
          Give Hermes something to build. A project is a folder or GitHub repository that Hermes
          works in.
        </EmptyState>
      ) : superAgent ? (
        SHELVES.map((sh) => (
          <section key={sh.name} aria-label={sh.name} className="flex flex-col gap-3">
            <h2 className="flex items-baseline gap-2 text-[15px] font-semibold">
              {sh.name}
              <span className="text-sm font-normal text-muted-foreground">{sh.note}</span>
            </h2>
            <div className={cn("grid gap-3", cols)}>{sh.ids.map(card)}</div>
          </section>
        ))
      ) : (
        <div className={cn("grid gap-3", cols)}>
          {ids.slice(0, filter === "all" ? 3 : ids.length).map(card)}
          {made && filter === "all" && (
            <ProjectCard
              project={made.project}
              cloning={
                made.cloning
                  ? {
                      part: 25,
                      words: `Cloning 1 of ${made.project.repos.length} ${made.project.repos.length === 1 ? "repository" : "repositories"}`,
                    }
                  : undefined
              }
              onOpen={() =>
                onSay(
                  made.cloning
                    ? "Still cloning. It opens once its repositories are in."
                    : `Opens ${made.project.name}`,
                )
              }
              onCancel={made.cloning ? onCancelMade : undefined}
            />
          )}
          {filter === "all" && ids.slice(3).map(card)}
          {!phone && filter === "all" && <NewProjectCard onClick={onNew} />}
        </div>
      )}
    </div>
  )
}

/** Today's New project: the bot, a name, what it's for and repositories from your GitHub. */
function NewProjectSheet({
  onClose,
  onCreate,
}: {
  onClose: () => void
  onCreate: (project: Project) => void
}) {
  const [name, setName] = useState("")
  const [goal, setGoal] = useState("")
  const [query, setQuery] = useState("")
  const [picked, setPicked] = useState<string[]>([])
  const shown = REPO_PICKS.filter((r) => r.toLowerCase().includes(query.trim().toLowerCase()))
  const can = name.trim().length > 0
  return (
    <PageSheet title="New project" onClose={onClose}>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Bot</span>
        <div className="flex items-center gap-3 rounded-2xl bg-muted px-3 py-2.5">
          <CoinFace coin={hermes} size={32} />
          <span>
            <span className="block text-sm font-semibold">Hermes</span>
            <span className="block text-xs text-muted-foreground">
              Home server · Scout and Atlas will see it too
            </span>
          </span>
        </div>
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
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-muted px-3 font-mono text-xs"
              >
                {r}
                <XIcon aria-hidden className="size-3.5" />
              </button>
            ))}
          </div>
        )}
        <SearchField value={query} onChange={setQuery} label="Search gotsfather’s repositories" />
        <div className="flex flex-col">
          {shown.length === 0 && (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              No repository of yours matches “{query.trim()}”
            </p>
          )}
          {shown.map((r) => {
            const has = picked.includes(r)
            return (
              <button
                key={r}
                type="button"
                aria-pressed={has}
                data-sound="check"
                onClick={() => setPicked(has ? picked.filter((x) => x !== r) : [...picked, r])}
                className="flex h-11 items-center justify-between rounded-xl px-3 text-left font-mono text-sm hover:bg-accent"
              >
                {r}
                {has ? (
                  <CheckIcon aria-hidden className="size-4 text-primary" />
                ) : (
                  <PlusIcon aria-hidden className="size-4 text-muted-foreground" />
                )}
              </button>
            )
          })}
        </div>
      </div>
      <PillButton
        wide
        dark
        disabled={!can}
        onClick={() =>
          onCreate({
            id: "new",
            name: name.trim(),
            goal: goal.trim(),
            hue: 130,
            lobes: 6,
            phase: 0.45,
            repos: picked.map((r): [string, string] => [r, "main"]),
            who: "hermes",
            last: "",
          })
        }
      >
        Create project
      </PillButton>
    </PageSheet>
  )
}

function EditProjectSheet({
  project,
  onClose,
  onSave,
  onSay,
}: {
  project: Project
  onClose: () => void
  onSave: (name: string) => void
  onSay: (t: string) => void
}) {
  const [name, setName] = useState(project.name)
  const [goal, setGoal] = useState(project.goal)
  const [repos, setRepos] = useState(project.repos)
  const [adding, setAdding] = useState(false)
  const [query, setQuery] = useState("")
  const free = REPO_PICKS.filter(
    (r) => !repos.some(([x]) => x === r) && r.toLowerCase().includes(query.trim().toLowerCase()),
  )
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
        {repos.length === 0 && (
          <p className="text-sm text-muted-foreground">
            A folder on the host until you add a repository
          </p>
        )}
        {repos.map(([repo, branch]) => (
          <div key={repo} className="flex items-center gap-3 rounded-2xl bg-muted px-3 py-2.5">
            <GitBranchIcon aria-hidden className="size-4 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              <span className="block font-mono text-sm">{repo}</span>
              <span className="block text-xs text-muted-foreground">Starts from {branch}</span>
            </span>
            <button
              type="button"
              aria-label={`Remove ${repo}`}
              onClick={() => {
                setRepos(repos.filter(([x]) => x !== repo))
                onSay(`Removes ${repo} when you save. Its branches on GitHub stay.`)
              }}
              className="inline-flex size-11 items-center justify-center rounded-full hover:bg-accent"
            >
              <XIcon aria-hidden className="size-4" />
            </button>
          </div>
        ))}
        {adding ? (
          <>
            <SearchField
              value={query}
              onChange={setQuery}
              label="Search gotsfather’s repositories"
              autoFocus
            />
            {free.length === 0 && (
              <p className="px-3 py-2 text-sm text-muted-foreground">
                No other repository of yours matches
              </p>
            )}
            {free.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setRepos([...repos, [r, "main"]])
                  setAdding(false)
                  setQuery("")
                }}
                className="flex h-11 items-center justify-between rounded-xl px-3 text-left font-mono text-sm hover:bg-accent"
              >
                {r}
                <PlusIcon aria-hidden className="size-4 text-muted-foreground" />
              </button>
            ))}
          </>
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex h-11 items-center gap-2 rounded-2xl px-3 text-sm font-medium hover:bg-accent"
          >
            <PlusIcon aria-hidden className="size-4" />
            Add a repository
          </button>
        )}
      </div>
      <PillButton wide dark disabled={!name.trim()} onClick={() => onSave(name.trim())}>
        Save
      </PillButton>
    </PageSheet>
  )
}

/** Today's Library, as a sheet: what Hermes filed, by piece of work. */
function FilesSheet({ onClose, onOpen }: { onClose: () => void; onOpen: (t: string) => void }) {
  return (
    <PageSheet title="All files" sub={GOTS.name} onClose={onClose}>
      {FILE_GROUPS.map((g) => (
        <section key={g.name} aria-label={g.name} className="flex flex-col gap-1">
          <h3 className="flex justify-between text-sm">
            <span className="font-mono font-medium">{g.name}</span>
            <span className="text-muted-foreground">
              {g.rows.length} {g.rows.length === 1 ? "file" : "files"}
            </span>
          </h3>
          {g.rows.map(([t, sub, image]) => (
            <button
              key={t}
              type="button"
              onClick={() => onOpen(t)}
              className="flex min-h-12 items-center gap-3 rounded-xl px-1 text-left hover:bg-accent"
            >
              <span
                aria-hidden
                className={cn(
                  "inline-flex size-10 shrink-0 items-center justify-center rounded-lg",
                  image ? "bg-linear-to-br from-primary/25 to-info/30" : "bg-muted",
                )}
              >
                {!image && <FileTextIcon className="size-4 text-muted-foreground" />}
              </span>
              <span>
                <span className="block text-sm font-medium">{t}</span>
                <span className="block text-xs text-muted-foreground">{sub}</span>
              </span>
            </button>
          ))}
        </section>
      ))}
      <p className="text-sm text-muted-foreground">Code changes stay in their pull requests</p>
    </PageSheet>
  )
}

/** Today's Usage: totals, where the tokens went, and the costliest sessions. */
function UsageSheet({ onClose }: { onClose: () => void }) {
  return (
    <PageSheet title="Usage" sub={GOTS.name} onClose={onClose}>
      <div className="grid grid-cols-3 gap-2">
        {USAGE.stats.map(([v, t]) => (
          <div key={t} className="rounded-2xl bg-muted p-3">
            <span className="block text-xl font-semibold tabular-nums">{v}</span>
            <span className="block text-xs text-muted-foreground">{t}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold">Where the tokens went</span>
        <div className="flex h-3 overflow-hidden rounded-full">
          {USAGE.kinds.map(([t, v, c]) => (
            <span key={t} className={c} style={{ width: `${v}%` }} />
          ))}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {USAGE.kinds.map(([t, v, c]) => (
            <span key={t} className="inline-flex items-center gap-1.5">
              <span aria-hidden className={cn("size-2 rounded-full", c)} />
              {t} {v}%
            </span>
          ))}
        </div>
      </div>
      <div className="flex flex-col">
        <span className="mb-1 text-sm font-semibold">Biggest sessions</span>
        {USAGE.biggest.map(([t, v]) => (
          <div key={t} className="flex h-10 items-center justify-between text-sm">
            <span>{t}</span>
            <span className="tabular-nums">{v}</span>
          </div>
        ))}
      </div>
    </PageSheet>
  )
}
