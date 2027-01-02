/**
 * Lineup: the precursor to a super agent. A mode picked in Appearance (`layout-picker.tsx`), it shows every bot's chats, threads,
 * code and canvases in the screens that already exist. A row wears its bot's face, and what you
 * start goes to the bot on the send button. This board draws it for review; nothing here is wired
 * to a host.
 */
import {
  PlusIcon,
  ChevronDownIcon,
  FrameIcon,
  LayoutGridIcon,
  FolderIcon,
  type LucideIcon,
} from "lucide-react"
import { useRef, useState, type ReactNode } from "react"

import type { Thinking } from "@/lib/thinking-level"
import { cn } from "@/lib/utils"
import { LiveActivityPill } from "./activity-rail"
import { BotMenu } from "./bot-menu"
import { botById, type Bot } from "./bots"
import { CanvasCard, PageBars } from "./canvas-parts"
import { SEED } from "./canvas-data"
import { ChatLog } from "./chat-screen"
import { chatSeed } from "./chat-seed"
import { CoinFace } from "./coin-face"
import { Composer } from "./composer"
import { FaceButton } from "./face-button"
import { LINEUP, FAN, asOf, modelOf, type Away } from "./lineup-seed"
import { FaceStartBox, type FaceStartBoxProps } from "./face-start-box"
import { FloatButton } from "./float-button"
import { Hub } from "./hub"
import { SIDE_GROUPS, type PlaceLine } from "./menu-data"
import { ModelPill } from "./model-picker"
import {
  FootSlot,
  INPUT,
  PageSheet,
  PageTitle,
  PageTopBar,
  PhoneTop,
  PageFrame,
  PillButton,
  SheetField,
} from "./page-frame"
import { PhoneMenuDrawer } from "./phone-drawer"
import type { HubPlaceId } from "./places"
import { Presence } from "./presence"
import { useDevice } from "./responsive"
import { GotsHead } from "./mark"
import { SearchGhost, SidebarFoot, ThreadGroups } from "./sidebar"
import { StartTarget } from "./start-box"
import { EffortPicker } from "./thinking-meter"
import { FaceBar } from "./thread-bar"
import { WorkingRow } from "./code-parts"
import { ThreadRow } from "./thread-row"
import { THREADS, dateGroup, type Thread } from "./threads-data"
import { LeadParts } from "./work-marks"

const hermes = botById("hermes")

/** Today's chats, each given to the bot that holds it. */
const WHO: Record<string, string> = {
  pkgs: "hermes",
  photo: "homelab",
  heat: "hermes",
  therm: "homelab",
  gym: "scout",
  leak: "chef",
  cleanup: "courier",
  invoice: "ledger",
  dent: "inbox",
  pack: "scout",
  car: "courier",
  school: "inbox",
  budget: "ledger",
  gift: "scout",
  bike: "garage",
}

const ROWS = THREADS.filter((t) => t.kind === "chat" && WHO[t.id] && !t.archived).map((t) => ({
  thread: t,
  bot: botById(WHO[t.id]),
}))

/** A bot's projects, by the bot: a project with two bots is listed under each. */
const PROJECTS: { id: string; name: string; bots: string[] }[] = [
  { id: "gots", name: "Gots app", bots: ["hermes"] },
  { id: "site", name: "Website", bots: ["hermes"] },
  { id: "recipes", name: "Family recipes", bots: ["hermes", "chef"] },
  { id: "homelab", name: "Homelab", bots: ["homelab"] },
  { id: "parcels", name: "Parcel tracker", bots: ["courier"] },
  { id: "invoices", name: "Invoices", bots: ["ledger"] },
]

/** Every bot's lines on the places, added up. */
const LINES: Partial<Record<HubPlaceId, PlaceLine>> = {
  chat: { name: "Bots", line: "1 needs you", tone: "info" },
  threads: { line: "1 needs you", tone: "info" },
}

/** What a thread still says when its bot's host is away: its last line, not a run nobody can see. */
const asLeft = (t: Thread, bot: Bot): Thread =>
  bot.presence === "offline" ? { ...t, state: undefined, line: t.line || (t.reason ?? "") } : t

/** A page's line: what waits and works, then what is offline. */
function LiveSub({ away, waits, works }: { away?: Away; waits: string; works: string }) {
  return away === true ? (
    <>All bots are offline</>
  ) : (
    <LeadParts
      parts={[
        { t: waits, tone: "info" },
        { t: ", " },
        { t: works, tone: "green" },
        ...(away ? [{ t: ` · ${away} is offline` }] : []),
      ]}
    />
  )
}

function DateHead({ children }: { children: ReactNode }) {
  return <p className="px-2 pt-3 pb-1 text-sm font-semibold text-muted-foreground">{children}</p>
}

/** The screen's frame in Lineup: the title, and the box at its foot. */
function LineupFrame({
  current,
  title,
  sub,
  add,
  foot,
  over,
  children,
}: {
  current: HubPlaceId
  title: string
  sub?: ReactNode
  /** The page's own button, at the right of its title. */
  add?: ReactNode
  foot?: ReactNode
  over?: ReactNode
  children: ReactNode
}) {
  const phone = useDevice() === "phone"
  const head = (
    <div className="flex items-center justify-between gap-2">
      <PageTitle title={title} sub={sub} />
      {add}
    </div>
  )
  return (
    <PageFrame current={current} bot={LINEUP} superAgent lines={LINES} foot={foot} over={over}>
      <div
        className={cn(
          "mx-auto flex max-w-[720px] flex-col gap-4",
          phone ? "px-4 pb-6" : "px-7 pt-7 pb-8",
        )}
      >
        {phone ? <PageTopBar backTo="Bots">{head}</PageTopBar> : head}
        {children}
      </div>
    </PageFrame>
  )
}

// ---------------------------------------------------------------------------------------------
// Chat: every bot's main chat, as a list
// ---------------------------------------------------------------------------------------------

/** The last thing said in each bot's main chat. */
const MAIN: (Pick<Thread, "line" | "when" | "day" | "state" | "reason" | "unread"> & {
  bot: string
})[] = [
  { bot: "hermes", line: "Renewing the certificate now", when: "09:12", day: 0, state: "working" },
  {
    bot: "scout",
    line: "",
    reason: "Book the 10:40 or the 13:15?",
    when: "08:55",
    day: 0,
    state: "waiting",
    unread: true,
  },
  { bot: "chef", line: "Shopping list is ready for Friday", when: "08:31", day: 0, unread: true },
  { bot: "courier", line: "You: thanks, leave it with the neighbour", when: "07:48", day: 0 },
  { bot: "ledger", line: "November is 4% under budget", when: "Yesterday", day: 1 },
  { bot: "homelab", line: "Backups finished, 212 GB", when: "Yesterday", day: 1 },
  { bot: "inbox", line: "Two emails need an answer this week", when: "Mon", day: 2 },
  { bot: "tutor", line: "You: let’s do past tense next time", when: "Sun", day: 3 },
  { bot: "atlas", line: "No messages yet", when: "", day: 99 },
]

/**
 * Bots: a row per bot, the last to speak first, each opening that bot's main chat. It has no box: a
 * message to a bot is written in its chat, and Threads is where a new one starts. With no Roster in
 * this mode, New bot is the plus at the right of the header.
 */
export function LineupChats({
  away,
  places,
  menu,
}: {
  away?: Away
  places?: "edit"
  /** The phone's menu is open. */
  menu?: boolean
}) {
  const phone = useDevice() === "phone"
  const [open, setOpen] = useState(Boolean(menu))
  const rows = (
    <div className="flex flex-col gap-0.5">
      {MAIN.map(({ bot: id, ...said }) => {
        const bot = asOf(botById(id), away)
        const thread: Thread = { ...said, id, kind: "chat", title: bot.name }
        return <ThreadRow key={id} thread={asLeft(thread, bot)} bot={bot} />
      })}
    </div>
  )
  const sub = <LiveSub away={away} waits="1 needs you" works="1 working" />
  const add = (
    <FloatButton aria-label="New bot">
      <PlusIcon />
    </FloatButton>
  )
  if (!phone)
    return (
      <LineupFrame current="chat" title="Bots" sub={sub} add={add}>
        {rows}
      </LineupFrame>
    )
  return (
    <Hub
      bot={LINEUP}
      bare
      lines={LINES}
      initialPlaces={places}
      over={
        <Presence>
          {open && (
            <PhoneMenuDrawer onClose={() => setOpen(false)}>
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-3">
                <div className="flex items-start justify-end gap-1">
                  <div className="flex min-w-0 flex-1 flex-col gap-3">
                    <GotsHead />
                  </div>
                  <SearchGhost className="my-1.5" onClick={() => undefined} />
                </div>
                <ThreadGroups groups={SIDE_GROUPS} superAgent />
              </div>
              <SidebarFoot />
            </PhoneMenuDrawer>
          )}
        </Presence>
      }
    >
      <div className="flex flex-col gap-3">
        <PhoneTop search="Search every bot" onMenu={() => setOpen(true)}>
          <div className="flex items-center justify-between gap-2">
            <PageTitle title="Bots" sub={sub} />
            {add}
          </div>
        </PhoneTop>
        {rows}
      </div>
    </Hub>
  )
}

/**
 * One of the Bots rows, opened: the bot's big coin at the top, which leads to its profile and holds
 * no Roster, and Back to the list.
 */
export function LineupChat() {
  const phone = useDevice() === "phone"
  const bot = botById("scout")
  return (
    <Hub
      bot={bot}
      lines={LINES}
      lineup
      noRow
      head={
        <FaceBar phone={phone} back={{ to: "Bots", go: () => {} }}>
          <div className="flex flex-col items-center">
            <FaceButton bot={bot} others={0} />
            <LiveActivityPill line={bot.name} />
          </div>
        </FaceBar>
      }
      dock={<Composer botName={bot.name} value="" />}
    >
      <ChatLog items={chatSeed("talk", bot.name).items} botName={bot.name} />
    </Hub>
  )
}

// ---------------------------------------------------------------------------------------------
// Threads
// ---------------------------------------------------------------------------------------------

/** The model or thinking control the box draws today, for the bot picked. */
function Pills({ bot, thinking }: { bot: Bot; thinking?: boolean }) {
  const [level, setLevel] = useState<Thinking>("medium")
  return (
    <span className="mr-1 -ml-1.5 flex min-w-0 shrink items-center">
      {thinking ? (
        <EffortPicker level={level} own="medium" onPick={setLevel} />
      ) : (
        <ModelPill {...modelOf(bot)} open={false} onClick={() => {}} />
      )}
    </span>
  )
}

export function LineupThreads({
  count = 9,
  first,
  picked = "hermes",
  thinking,
  away,
  local,
  start,
}: {
  /** How many bots there are. */
  count?: number
  /** No bot picked yet: the send button is plain. */
  first?: boolean
  /** The bot Send starts on. */
  picked?: string
  /** The bot has one model, so the box draws the thinking control in its place. */
  thinking?: boolean
} & Pick<FaceStartBoxProps, "away" | "local" | "start">) {
  const bots = FAN.slice(0, count)
  return (
    <LineupFrame
      current="threads"
      title="Threads"
      sub={<LiveSub away={away} waits="1 needs you" works="2 working" />}
      foot={
        <FootSlot>
          <FaceStartBox
            value="thread"
            bots={bots}
            picked={first ? undefined : botById(picked)}
            away={away}
            local={local}
            placeholder={(b) => (b ? `Start a new thread with ${b.name}` : "Start a new thread")}
            tools={(b) => b && <Pills key={b.id} bot={b} thinking={thinking} />}
            start={start}
          />
        </FootSlot>
      }
    >
      <div className="flex flex-col gap-0.5">
        {[...new Set(ROWS.map((r) => dateGroup(r.thread.day)))].map((g) => (
          <section key={g} className="flex flex-col gap-0.5">
            <DateHead>{g}</DateHead>
            {ROWS.filter((r) => dateGroup(r.thread.day) === g).map(({ thread, bot: b }) => {
              const bot = asOf(b, away)
              return <ThreadRow key={thread.id} thread={asLeft(thread, bot)} bot={bot} />
            })}
          </section>
        ))}
      </div>
    </LineupFrame>
  )
}

// ---------------------------------------------------------------------------------------------
// Code: the project says which bots can take the session
// ---------------------------------------------------------------------------------------------

/** A project in the picker, wearing the faces of the bots on it. */
function ProjectRow({
  project,
  onPick,
}: {
  project: (typeof PROJECTS)[number]
  onPick: () => void
}) {
  const faces = project.bots.map(botById)
  return (
    <button
      type="button"
      role="option"
      aria-selected={false}
      onClick={onPick}
      className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-2 text-left hover:bg-accent"
    >
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted">
        <FolderIcon aria-hidden className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{project.name}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {faces.map((b) => b.name).join(" and ")}
        </span>
      </span>
      <span className="flex -space-x-1.5">
        {faces.map((b) => (
          <CoinFace
            key={b.id}
            coin={b}
            size={24}
            cue={false}
            className="rounded-full ring-2 ring-popover"
          />
        ))}
      </span>
    </button>
  )
}

function ProjectMenu({ onPick }: { onPick: (id: string) => void }) {
  return (
    <div
      role="listbox"
      aria-label="Select Project"
      className="overflow-hidden rounded-3xl bg-popover shadow-lg ring-1 ring-border"
    >
      <div className="flex max-h-80 flex-col overflow-y-auto p-1.5">
        <p className="px-2 pt-1 pb-1.5 text-xs font-medium text-muted-foreground">Select Project</p>
        {PROJECTS.map((p) => (
          <ProjectRow key={p.id} project={p} onPick={() => onPick(p.id)} />
        ))}
      </div>
    </div>
  )
}

const CODE_ROWS: Thread[] = THREADS.filter((t) => t.kind === "session").map((t, i) => ({
  ...t,
  project: ["Gots app", "Homelab", "Website", "Parcel tracker", "Invoices"][i % 5],
}))
const CODE_WHO = ["hermes", "homelab", "hermes", "courier", "ledger"]

export function LineupCode({
  project: startProject = "gots",
  menu,
  start,
}: {
  project?: string
  /** The project menu is open. */
  menu?: boolean
} & Pick<FaceStartBoxProps, "start">) {
  const [project, setProject] = useState(startProject)
  const [open, setOpen] = useState(Boolean(menu))
  const p = PROJECTS.find((x) => x.id === project) ?? PROJECTS[0]
  const bots = p.bots.map(botById)
  return (
    <LineupFrame
      current="code"
      title="Code"
      sub={<LiveSub waits="1 needs you" works="2 working" />}
      foot={
        <FootSlot>
          <FaceStartBox
            key={p.id}
            value="code"
            bots={bots}
            picked={bots[0]}
            placeholder={() => "What should it do?"}
            target={
              <StartTarget
                icon={FolderIcon}
                name={p.name}
                label={`Project: ${p.name}`}
                onClick={() => setOpen(!open)}
              />
            }
            menu={
              open ? (
                <ProjectMenu
                  onPick={(id) => {
                    setProject(id)
                    setOpen(false)
                  }}
                />
              ) : undefined
            }
            start={start}
          />
        </FootSlot>
      }
    >
      <div className="flex flex-col gap-0.5">
        <WorkingRow
          title="Storybook for the redesign"
          project="Gots app"
          step="Write the Atoms stories"
          steps={{ done: 3, total: 5 }}
          helpers={2}
          when="14:24"
          bot={botById("hermes")}
        />
        <WorkingRow
          title="Move the backups"
          project="Homelab"
          step="Working"
          when="14:20"
          bot={botById("homelab")}
        />
        {CODE_ROWS.map((t, i) => (
          <ThreadRow key={t.id} thread={t} bot={botById(CODE_WHO[i])} />
        ))}
      </div>
    </LineupFrame>
  )
}

// ---------------------------------------------------------------------------------------------
// A new project: its bot is the sheet's first row
// ---------------------------------------------------------------------------------------------

export function LineupNewProject({ picking = false }: { picking?: boolean }) {
  const [bot, setBot] = useState<Bot>(hermes)
  const [open, setOpen] = useState(picking)
  const [name, setName] = useState("")
  const chip = useRef<HTMLButtonElement>(null)
  return (
    <LineupFrame
      current="projects"
      title="Projects"
      sub="6 projects on 2 hosts"
      over={
        <PageSheet title="New project">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Bot</span>
            <button
              ref={chip}
              type="button"
              aria-label={`Bot: ${bot.name}. Change`}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              className="flex items-center gap-3 rounded-2xl bg-muted px-3 py-2.5 text-left hover:bg-accent"
            >
              <CoinFace coin={bot} size={32} cue={false} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{bot.name}</span>
                <span className="block text-xs text-muted-foreground">{bot.host}</span>
              </span>
              <ChevronDownIcon aria-hidden className="size-4 text-muted-foreground" />
            </button>
            {open && (
              <BotMenu
                current={bot}
                label="Make it with"
                onPick={(b) => {
                  setBot(b)
                  setOpen(false)
                }}
              />
            )}
          </div>
          {!open && (
            <>
              <SheetField label="Name">
                <input
                  className={INPUT}
                  placeholder="Smart garden"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </SheetField>
              <SheetField label="What it’s for" note="(optional)">
                <input className={INPUT} placeholder="Watering and sensors for the garden" />
              </SheetField>
              <PillButton wide dark disabled={!name.trim()}>
                Create project
              </PillButton>
            </>
          )}
        </PageSheet>
      }
    >
      <div className="h-40" />
    </LineupFrame>
  )
}

// ---------------------------------------------------------------------------------------------
// Canvas
// ---------------------------------------------------------------------------------------------

const MAKE: { id: string; label: string; icon: LucideIcon }[] = [
  { id: "page", label: "Page", icon: FrameIcon },
  { id: "widget", label: "Widget", icon: LayoutGridIcon },
]

export function LineupCanvas({ start }: Pick<FaceStartBoxProps, "start">) {
  const [kind, setKind] = useState("page")
  const phone = useDevice() === "phone"
  return (
    <LineupFrame
      current="canvas"
      title="Canvas"
      sub="7 canvases from 3 bots"
      foot={
        <FootSlot>
          <FaceStartBox
            choices={MAKE}
            value={kind}
            onChoice={setKind}
            bots={FAN.slice(0, 9)}
            picked={hermes}
            placeholder={(b) => `Make something with ${b?.name ?? "a bot"}…`}
            start={start}
          />
        </FootSlot>
      }
    >
      <div className={cn("grid gap-3", phone ? "grid-cols-1" : "grid-cols-2")}>
        {SEED.slice(0, 6).map((c) => (
          <CanvasCard
            key={c.id}
            canvas={c}
            face
            art={
              <PageBars
                bars={c.drawn.bars.length ? c.drawn.bars : [2, 3, 2, 4, 3]}
                hue={c.hue}
                className="h-14"
              />
            }
            onOpen={() => {}}
          />
        ))}
      </div>
    </LineupFrame>
  )
}
