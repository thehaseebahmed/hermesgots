/**
 * Threads, as Detail 3 draws it: one bot's side chats only. Today groups them by what they need from
 * you; All is today's list by date, with today's pills and the pins in a band of their own. Rooms,
 * code sessions and routines have their own pages. Finding a thread by its words is not this list's:
 * the bar's Search button opens the Search page. Hold a row to select, open one to see a session
 * waiting on you, resolved, or read-only.
 */
import {
  ArchiveIcon,
  ArrowLeftIcon,
  BellOffIcon,
  CheckCheckIcon,
  EllipsisIcon,
  PencilIcon,
  PinIcon,
  Trash2Icon,
} from "lucide-react"
import { useRef, useState, type ReactNode } from "react"

import type { Connection } from "@/chat-next/api"
import { swapTabsAcross } from "@/lib/motion"
import { PIN_FULL, PIN_LIMIT } from "@/lib/threads"
import { cn } from "@/lib/utils"
import { BOTS, type Bot } from "./bots"
import { AskedCard } from "./asked-card"
import { askedReceipt } from "./chat-seed"
import { QuestionCard } from "./docked-cards"
import { BotText, MyBubble, WorkRow } from "./chat-parts"
import { WorkAside, WorkList } from "./code-parts"
import { Hub, Toast } from "./hub"
import { ChatScreen } from "./chat-screen"
import { INPUT, PageTitle, PageTopBar, PillButton } from "./page-frame"
import { OptionsMenu } from "./options-menu"
import { PillTabs } from "./pill-tabs"
import { BarButton as ActionButton, SelectionBar } from "./selection"
import { AskOnce, BottomSheet, SheetRow } from "./sheets"
import { useDevice, type Device } from "./responsive"
import type { FaceChoice } from "./use-send-face"
import type { ThreadStartCarry } from "@/lib/thread-start-carry"
import type { RefObject } from "react"
import { useThreadStart, type ThreadsSend } from "./thread-start"
import { NearRows } from "./near-rows"
import { ThreadRow } from "./thread-row"
import {
  PILLS,
  THREADS,
  dateGroup,
  pillFilter,
  threadRowHeight,
  type Pill,
  type Thread,
} from "./threads-data"
import type { SoundName } from "tonette"

export type ThreadsStart =
  | "today"
  | "all"
  | "scrolled"
  | "archived"
  | "select"
  | "menu"
  | "pinfull"
  | "empty"
  | "waiting"
  | "resolved"
  | "readonly"
  | "sending"
  | "work"

export type { ThreadsSend } from "./thread-start"

const hermes = BOTS[0]

/** What the list does with a reader's marks. Each answers the sentence to say, if any. */
export interface ThreadMarks {
  pin: (t: Thread) => string | void | Promise<string | void>
  mute: (t: Thread) => void | Promise<void>
  rename: (t: Thread, title: string) => string | void | Promise<string | void>
  archive: (ids: string[], archived: boolean) => string | void | Promise<string | void>
  remove: (ids: string[]) => string | void | Promise<string | void>
}

export interface ThreadsListProps {
  botName: string
  /** The bot whose skills and threads the composer's `/` and `@` menus read. */
  botId?: string
  /** The host connection the composer's skill list is read from. */
  connection?: Connection
  /** Lineup's list: every bot's threads, and a box that sends to the bot on its button. */
  faces?: FaceChoice
  /** The title's second line, in place of what the page is for. */
  sub?: ReactNode
  /** Draws the title in a bar of the caller's own, in place of the list's. */
  top?: (title: ReactNode) => ReactNode
  /** Puts the cursor in the box as the page opens, as New thread does in Lineup. */
  autoFocus?: boolean
  rows: Thread[]
  marks: ThreadMarks
  onOpen: (t: Thread) => void
  /** Back out of the page, to the page it was opened over. */
  onBack?: () => void
  /** The bar's search button: opens the search page. */
  onSearch?: () => void
  /** The page Back names, or Main chat when none does. */
  backTo?: string
  /** The list is the page row's own hub page, so the hub's header is above it; no Back bar. */
  homeRow?: boolean
  /** The box under the list: its first message starts a thread. */
  onNew: (text: string, extra?: ThreadsSend, to?: Bot) => void
  /** The box's mic: a new thread opens with the mic on. */
  onStartWith?: (how: "talk", text: string, extra?: ThreadsSend) => void
  /** Opens the blank new thread page when the reader clicks or focuses the box. */
  onNewScreen?: (extra?: ThreadsSend) => void
  carry?: RefObject<ThreadStartCarry | undefined>
  shown?: boolean
  /** Says a sentence in passing; without it the list draws its own toast. */
  say?: (text: string, sound?: SoundName) => void
  /** Threads just deleted, so a screen showing one of them can leave it. */
  onRemoved?: (ids: string[]) => void
  /** The moment a story opens on. */
  start?: ThreadsStart
}

/** The list's parts, for a hub to draw: the list, the box or selection bar, and the sheets over it. */
export function useThreadsList({
  botName,
  botId,
  connection,
  faces,
  sub = "History & archive",
  top,
  autoFocus,
  rows,
  marks,
  onOpen,
  onBack,
  onSearch,
  backTo,
  homeRow,
  onNew,
  onStartWith,
  onNewScreen,
  carry,
  shown,
  say,
  onRemoved,
  start = "all",
}: ThreadsListProps) {
  const [asking, setAsking] = useState("")
  const [pill, setPill] = useState<Pill>(start === "archived" ? "Archived" : "All")
  const tabBody = useRef<HTMLDivElement>(null)
  const pickPill = (next: Pill) => {
    if (next === pill) return
    swapTabsAcross(PILLS, pill, next, () => setPill(next), tabBody.current)
  }
  // The page lists side chats only: rooms, code sessions and routines have their own pages.
  const chats = rows.filter((r) => r.kind === "chat")
  const [picked, setPicked] = useState<string[]>(start === "select" ? ["dent", "school"] : [])
  const [menu, setMenu] = useState(start === "menu" ? "car" : start === "pinfull" ? "budget" : "")
  /** A coding thread closes its workspace rather than just hiding its chat. */
  const [menuCode, setMenuCode] = useState<CodeThreadActions>()
  /** The … or Options button the menu opened from, which a desktop's menu hangs from. */
  const menuFrom = useRef<HTMLElement | null>(null)
  const optionsButton = useRef<HTMLButtonElement>(null)
  const [renaming, setRenaming] = useState("")
  const [toast, setToast] = useState(start === "pinfull" ? PIN_FULL : "")
  // What a mark answers is why it was refused; the start box names its own sound.
  const tell = (said: string | void, sound: SoundName = "failure") => {
    if (!said) return
    if (say) say(said, sound)
    else setToast(said)
  }
  const starter = useThreadStart({
    botName,
    botId,
    connection,
    faces,
    onNew,
    onStartWith,
    onActivate: onNewScreen,
    carry,
    shown,
    autoFocus,
    start,
    tell,
    // One box for every bot: the words stay as the bot under them changes, and the mic is heard here.
    ...(faces ? { scope: "lineup", talkInPlace: true } : {}),
  })
  // Rows another device removed leave the selection too.
  const live = picked.filter((id) => rows.some((r) => r.id === id))
  const selecting = live.length > 0
  const tap = (t: Thread) =>
    selecting
      ? setPicked((p) => (p.includes(t.id) ? p.filter((x) => x !== t.id) : [...p, t.id]))
      : onOpen(t)
  const hold = (t: Thread) => setPicked((p) => (p.includes(t.id) ? p : [...p, t.id]))

  const pickedRows = rows.filter((r) => live.includes(r.id))
  const done = () => setPicked([])
  const dock = selecting ? (
    <SelectionBar count={live.length} onDone={done}>
      {live.length === 1 && (
        <ActionButton
          ref={optionsButton}
          icon={EllipsisIcon}
          label="Options"
          haspopup
          onClick={() => {
            menuFrom.current = optionsButton.current
            setMenuCode(undefined)
            setMenu(menu ? "" : live[0])
          }}
        />
      )}
      <ActionButton
        icon={ArchiveIcon}
        label={pickedRows.every((r) => r.archived) ? "Unarchive" : "Archive"}
        onClick={async () => {
          const archived = !pickedRows.every((r) => r.archived)
          done()
          tell(await marks.archive(live, archived))
        }}
      />
      <ActionButton icon={Trash2Icon} label="Delete" danger onClick={() => setAsking("picked")} />
    </SelectionBar>
  ) : (
    starter.dock
  )
  const pickedAsk = {
    title: live.length === 1 ? "Delete 1 thread?" : `Delete ${live.length} threads?`,
    body: "This can’t be undone.",
    yes: "Delete",
  }
  const menuRow = rows.find((r) => r.id === menu)
  const renameRow = rows.find((r) => r.id === renaming)
  const askingRow = rows.find((r) => r.id === asking)
  const over = (
    <>
      {starter.over}
      {menuRow && (
        <OptionsMenu
          label="Thread options"
          title={menuRow.title}
          anchor={menuFrom}
          onClose={() => setMenu("")}
        >
          <ThreadMenuRows
            row={menuRow}
            code={
              menuCode && {
                resolve:
                  menuCode.resolve &&
                  (() => {
                    setMenu("")
                    menuCode.resolve?.()
                  }),
                archive: () => {
                  setMenu("")
                  menuCode.archive()
                },
              }
            }
            onPin={async () => {
              setMenu("")
              done()
              tell(await marks.pin(menuRow))
            }}
            onRename={() => {
              setMenu("")
              setRenaming(menuRow.id)
            }}
            onMute={async () => {
              setMenu("")
              done()
              await marks.mute(menuRow)
            }}
            onArchive={async () => {
              setMenu("")
              done()
              tell(await marks.archive([menuRow.id], !menuRow.archived))
            }}
            onDelete={() => {
              setMenu("")
              setAsking(menuRow.id)
            }}
          />
        </OptionsMenu>
      )}
      {renameRow && (
        <RenameSheet
          title={renameRow.title}
          onClose={() => setRenaming("")}
          onSave={async (title) => {
            setRenaming("")
            done()
            tell(await marks.rename(renameRow, title))
          }}
        />
      )}
      {asking === "picked" && (
        <AskOnce
          title={pickedAsk.title}
          body={pickedAsk.body}
          yes={pickedAsk.yes}
          no="Cancel"
          onYes={async () => {
            const ids = live
            done()
            setAsking("")
            tell(await marks.remove(ids))
            onRemoved?.(ids)
          }}
          onNo={() => setAsking("")}
        />
      )}
      {askingRow && (
        <AskOnce
          title={`Delete “${askingRow.title}”?`}
          body="This can’t be undone."
          yes="Delete"
          no="Cancel"
          onYes={async () => {
            setAsking("")
            done()
            tell(await marks.remove([askingRow.id]))
            onRemoved?.([askingRow.id])
          }}
          onNo={() => setAsking("")}
        />
      )}
      {toast && <Toast>{toast}</Toast>}
    </>
  )
  const title = <PageTitle title="Threads" sub={sub} />
  const body = (
    <div className="mx-auto flex max-w-[672px] flex-col gap-3">
      {top ? (
        top(title)
      ) : homeRow ? (
        title
      ) : (
        <PageTopBar onBack={onBack} backTo={backTo} onSearch={onSearch}>
          {title}
        </PageTopBar>
      )}
      <div className="flex flex-col gap-3">
        {chats.length > 0 && (
          <PillTabs
            label="Filter threads"
            tabs={PILLS.map((p) => ({ value: p, label: p }))}
            value={pill}
            onChange={pickPill}
          />
        )}
        <div ref={tabBody} className="flex flex-col gap-3">
          {chats.length === 0 ? (
            // With every bot away, what this device keeps is all it knows, so none is not "no threads".
            faces && faces.bots.every((b) => b.presence === "offline") ? null : (
              <p className="py-16 text-center text-muted-foreground">
                {faces ? "No threads yet" : `No threads with ${botName} yet`}
              </p>
            )
          ) : (
            <AllView
              rows={chats}
              pill={pill}
              picked={live}
              selecting={selecting}
              onOpen={tap}
              onHold={hold}
            />
          )}
        </div>
      </div>
    </div>
  )
  return {
    body,
    dock,
    over,
    waiting: rows.filter((r) => r.state === "waiting" && !r.archived).length,
    /** Opens a thread's menu, with a code session's lifecycle actions where applicable. */
    openMenu: (id: string, code?: CodeThreadActions, from?: HTMLElement) => {
      menuFrom.current = from ?? null
      setMenuCode(code)
      setMenu((m) => (m === id ? "" : id))
    },
  }
}

/** A code session's Archive closes its workspace; Resolve keeps it. */
export interface CodeThreadActions {
  resolve?: () => void
  archive: () => void
}

/** The same thread option rows in the live hub and the screen stories. */
export function ThreadMenuRows({
  row,
  code,
  onPin,
  onRename,
  onMute,
  onArchive,
  onDelete,
}: {
  row: Pick<Thread, "pinned" | "muted" | "archived">
  code?: CodeThreadActions
  onPin: () => void
  onRename: () => void
  onMute: () => void
  onArchive: () => void
  onDelete: () => void
}) {
  return (
    <>
      {!row.archived && code?.resolve && (
        <SheetRow icon={CheckCheckIcon} title="Resolve" onClick={code.resolve} />
      )}
      <SheetRow icon={PinIcon} title={row.pinned ? "Unpin" : "Pin"} onClick={onPin} />
      <SheetRow icon={PencilIcon} title="Rename" onClick={onRename} />
      <SheetRow
        icon={BellOffIcon}
        title={row.muted ? "Unmute notifications" : "Mute notifications"}
        onClick={onMute}
      />
      <SheetRow
        icon={ArchiveIcon}
        title={row.archived ? "Unarchive" : "Archive"}
        onClick={!row.archived && code ? code.archive : onArchive}
      />
      <SheetRow icon={Trash2Icon} title="Delete" danger onClick={onDelete} />
    </>
  )
}

/** The live prototype: Hermes's threads on the canvas's day, every mark kept in the page. */
export function ThreadsScreen({ start = "today" }: { start?: ThreadsStart }) {
  const [rows, setRows] = useState<Thread[]>(() =>
    start === "empty"
      ? []
      : THREADS.map((t) =>
          start === "pinfull" && ["dent", "school", "gift"].includes(t.id)
            ? { ...t, pinned: true }
            : t,
        ),
  )
  const [open, setOpen] = useState<string>(
    ["waiting"].includes(start)
      ? "login"
      : ["resolved", "readonly"].includes(start)
        ? "router"
        : start === "work"
          ? "heat"
          : "",
  )
  /** Back leaves the page for the Main chat, as the hub's own Back does. */
  const [left, setLeft] = useState(false)
  /** The Threads box opened the blank new thread screen. */
  const [newThread, setNewThread] = useState(false)
  const change = (ids: string[], o: Partial<Thread>) =>
    setRows((rs) => rs.map((r) => (ids.includes(r.id) ? { ...r, ...o } : r)))
  const list = useThreadsList({
    botName: hermes.name,
    rows,
    start,
    onBack: () => setLeft(true),
    onStartWith: () => {},
    onNewScreen: () => setNewThread(true),
    onOpen: (t) => setOpen(t.id),
    onNew: (title) =>
      setRows((rs) => [
        {
          id: `new-${rs.length}`,
          kind: "chat",
          title,
          line: "Thinking",
          when: "Now",
          day: 0,
          state: "working",
        },
        ...rs,
      ]),
    marks: {
      pin: (t) => {
        if (t.pinned) return change([t.id], { pinned: false })
        if (rows.filter((r) => r.pinned).length >= PIN_LIMIT) return PIN_FULL
        change([t.id], { pinned: true })
      },
      mute: (t) => change([t.id], { muted: !t.muted }),
      rename: (t, title) => change([t.id], { title }),
      archive: (ids, archived) => {
        change(
          ids,
          archived
            ? { archived, pinned: false, closedDay: 0, closedAt: Date.now() }
            : { archived, closedDay: undefined, closedAt: undefined },
        )
        if (archived) return ids.length === 1 ? "Archived" : `Archived ${ids.length}`
      },
      remove: (ids) => setRows((rs) => rs.filter((r) => !ids.includes(r.id))),
    },
  })

  if (open) {
    const t = rows.find((r) => r.id === open) ?? THREADS[0]
    return (
      <ThreadPage
        thread={t}
        mode={
          start === "resolved"
            ? "resolved"
            : start === "readonly"
              ? "readonly"
              : start === "work"
                ? "work"
                : "waiting"
        }
        onBack={() => setOpen("")}
      />
    )
  }
  if (newThread) return <ChatScreen start="empty" bot={hermes} />
  if (left) return <ChatScreen start="talk" bot={hermes} />
  return (
    <Hub
      bot={{ ...hermes, presence: "busy" }}
      others={1}
      waiting={list.waiting}
      bare
      noRow
      dock={list.dock}
      dockAway={start === "scrolled"}
      over={list.over}
    >
      {list.body}
    </Hub>
  )
}

/** A thread's new name, in a sheet with its box. */
function RenameSheet({
  title,
  onClose,
  onSave,
}: {
  title: string
  onClose: () => void
  onSave: (title: string) => void
}) {
  const [value, setValue] = useState(title)
  const save = () => {
    const next = value.trim()
    if (next && next !== title) onSave(next)
    else onClose()
  }
  return (
    <BottomSheet label="Rename" onClose={onClose}>
      <form
        className="flex flex-col gap-3 px-1"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <p className="px-1 font-semibold">Rename</p>
        <input
          aria-label="Thread name"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className={INPUT}
        />
        <div className="flex justify-end gap-2">
          <PillButton size={44} onClick={onClose}>
            Cancel
          </PillButton>
          <PillButton size={44} dark onClick={save}>
            Save
          </PillButton>
        </div>
      </form>
    </BottomSheet>
  )
}

function Group({
  title,
  count,
  urgent,
  children,
}: {
  title: string
  count?: number
  urgent?: boolean
  children: React.ReactNode
}) {
  // An empty group says nothing the summary line doesn't: it is left out.
  if (count === 0) return null
  return (
    <section aria-label={title} className="flex flex-col gap-1">
      <h3
        className={cn(
          "px-2 pt-2 pb-1 text-[13px] font-semibold",
          urgent ? "text-info" : "text-muted-foreground",
        )}
      >
        {title}
        {count !== undefined && <span className="ml-1.5 font-normal">{count}</span>}
      </h3>
      {children}
    </section>
  )
}

interface AllViewProps {
  rows: Thread[]
  pill: Pill
  picked: string[]
  selecting: boolean
  onOpen: (t: Thread) => void
  onHold: (t: Thread) => void
}

function AllView({ rows, pill, picked, selecting, onOpen, onHold }: AllViewProps) {
  const shown = rows.filter(pillFilter(pill))
  const pins = pill !== "All" ? [] : shown.filter((t) => t.pinned)
  const rest = shown.filter((t) => !pins.includes(t))
  const groupOf = (t: Thread) => t.group ?? dateGroup(t.day)
  const groups = [...new Set(rest.map(groupOf))]
  const row = (t: Thread) => (
    <ThreadRow
      key={t.id}
      thread={t}
      onOpen={onOpen}
      onHold={onHold}
      selecting={selecting}
      picked={picked.includes(t.id)}
    />
  )
  return (
    <>
      {pins.length > 0 && (
        <section aria-label="Pinned" className="rounded-[22px] bg-muted/50 p-1">
          <h3 className="flex items-center gap-1.5 px-2 pt-1.5 text-[13px] font-semibold text-muted-foreground">
            <PinIcon className="size-3.5" aria-hidden /> Pinned{" "}
            <span className="font-normal">
              {pins.length} of {PIN_LIMIT}
            </span>
          </h3>
          {pins.map(row)}
        </section>
      )}
      {shown.length === 0 && (
        <p className="py-10 text-center text-muted-foreground">Nothing under {pill}</p>
      )}
      {groups.map((g) => (
        <Group key={g} title={g}>
          <NearRows
            rows={rest.filter((t) => groupOf(t) === g)}
            row={row}
            height={threadRowHeight}
            gap={4}
            className="flex flex-col gap-1"
          />
        </Group>
      ))}
    </>
  )
}

/** A resolved session's card where the box was: today's words, and Reopen. */
export function ResolvedCard({ onReopen }: { onReopen?: () => void }) {
  return (
    <div className="mx-3 flex items-center justify-between gap-3 rounded-3xl bg-muted p-4">
      <p className="text-sm">This session is resolved.</p>
      <button
        type="button"
        onClick={onReopen}
        className="h-11 shrink-0 rounded-full bg-background px-4 font-semibold whitespace-nowrap shadow-sm"
      >
        Reopen
      </button>
    </div>
  )
}

/** In the box's place while a session can't take another turn, with the host's reason. */
export function ReadOnlyCard({ reason }: { reason: string }) {
  return (
    <div className="mx-3 rounded-3xl bg-muted p-4 text-sm">
      <p className="font-medium">This session is read-only.</p>
      <p className="text-muted-foreground">{reason}</p>
    </div>
  )
}

/**
 * One thread opened: a session waiting on you, today's resolved and read-only cards, or a thread at
 * work with its steps and sub-agents beside it on a tablet or desktop.
 */
function ThreadPage({
  thread,
  mode,
  onBack,
}: {
  thread: Thread
  mode: "waiting" | "resolved" | "readonly" | "work"
  onBack: () => void
}) {
  const device = useDevice()
  const [page, setPage] = useState(1)
  const [picks, setPicks] = useState(["Lint", "Tests"])
  const [answer, setAnswer] = useState<ReturnType<typeof askedReceipt> | null>(null)
  const card =
    mode === "resolved" ? (
      <ResolvedCard />
    ) : mode === "readonly" ? (
      <ReadOnlyCard reason="It was closed on Hermes’s host, so it can’t take another turn." />
    ) : page === 1 ? (
      <QuestionCard
        botName="Hermes"
        page={1}
        pages={2}
        question="Which checks should run on it?"
        choices={["Lint", "Tests", "Build"]}
        multi
        picked={picks}
        onPick={(c) => setPicks((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]))}
        onNext={() => setPage(2)}
      />
    ) : page === 2 ? (
      <QuestionCard
        botName="Hermes"
        page={2}
        pages={2}
        question="Open it as a draft?"
        choices={["Yes, as a draft", "No, ready for review"]}
        onPick={(c) => {
          setAnswer(askedReceipt(picks, c))
          setPage(3)
        }}
      />
    ) : null
  return (
    <Hub
      bot={{ ...hermes, presence: mode === "waiting" ? "waiting" : "idle" }}
      bare
      dock={card}
      aside={mode === "work" && device !== "phone" && <HeatWork device={device} />}
    >
      <div className="mx-auto flex max-w-[672px] flex-col gap-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Back to threads"
            onClick={onBack}
            className="inline-flex size-11 items-center justify-center rounded-full hover:bg-accent"
          >
            <ArrowLeftIcon className="size-5" />
          </button>
          <div className="min-w-0">
            <h2 className="truncate font-semibold">{thread.title}</h2>
            <p className="truncate text-xs text-muted-foreground">
              {[thread.project, mode === "waiting" ? thread.reason : null]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        </div>
        {mode === "work" ? (
          <>
            <MyBubble text="Get three quotes for a heat pump for the house" botName="Hermes" />
            <WorkRow
              title="Working"
              steps={[
                { kind: "web", t: "Searched the web", input: "heat pump installers near me" },
                { kind: "other", t: "Started 2 sub-agents" },
              ]}
            />
            <BotText text="Two sub-agents are asking installers. I’ll put the quotes side by side." />
          </>
        ) : (
          <>
            <MyBubble
              text={
                mode === "waiting"
                  ? "Fix the login bug and open a pull request"
                  : "Check the router for a firmware update"
              }
              botName="Hermes"
            />
            <WorkRow
              title={mode === "waiting" ? "Ran a command, editing 2 files" : "Worked for 6s"}
              sub={mode === "waiting" ? undefined : "2 steps"}
              done={mode !== "waiting"}
              steps={
                mode === "waiting"
                  ? [
                      {
                        kind: "command",
                        t: "Ran a command",
                        input: "git switch -c fix/login",
                        output: ["Switched to a new branch 'fix/login'"],
                        exit: 0,
                      },
                      {
                        kind: "edit",
                        t: "Editing 2 files",
                        input: "src/server/cookies.ts",
                        added: 9,
                        removed: 0,
                        running: true,
                      },
                    ]
                  : [
                      {
                        kind: "command",
                        t: "Ran a command",
                        input: "ssh router cat /etc/version",
                        output: ["3.4.12"],
                        exit: 0,
                      },
                      {
                        kind: "web",
                        t: "Searched the web",
                        input: "router firmware 3.4 latest release",
                      },
                    ]
              }
            />
            <BotText
              text={mode === "waiting" ? thread.line : "Nothing to update. Closed with no changes."}
            />
          </>
        )}
        {answer && (
          <>
            <AskedCard bot={hermes} model={answer} />
            <BotText text="Done. The pull request is open, and the checks you picked are running." />
          </>
        )}
      </div>
    </Hub>
  )
}

/** The work beside the heat pump thread: its steps and the sub-agents asking installers. */
function HeatWork({ device }: { device: Device }) {
  return (
    <WorkAside device={device}>
      <WorkList
        steps={[
          { t: "Find installers near the house", kind: "done" },
          { t: "Ask three for a quote", kind: "doing" },
          { t: "Put the quotes side by side", kind: "todo" },
        ]}
        helpers={[
          { id: "h1", goal: "Ask Warmte Direct for a quote", state: "running" },
          { id: "h2", goal: "Ask Klimaat Plus for a quote", state: "running" },
        ]}
      />
    </WorkAside>
  )
}
