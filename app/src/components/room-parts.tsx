/**
 * The parts Rooms is drawn from, in the app and in its stories alike: the member box a room wears as
 * its picture, a room's row, its header, a member's reply, a notice, the line that says who is
 * answering, the seat pill and the seat sheet. A room is the Host's (ADR 0115), so every part takes
 * the faces and words it draws and reads nothing itself.
 */
import {
  ArrowLeftIcon,
  AtSignIcon,
  CheckIcon,
  ChevronDownIcon,
  EllipsisIcon,
  FileIcon,
} from "lucide-react"
import { useMemo, useRef, useState, type ReactNode } from "react"

import type { RoomRow as LogRow } from "@/lib/room-log"
import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { MyBubble } from "./chat-parts"
import { CoinFace } from "./coin-face"
import { ApprovalCard, QuestionCard } from "./docked-cards"
import { FloatButton } from "./float-button"
import { HubScope } from "./hub-scope"
import { Markdown } from "./markdown"
import { useDevice } from "./responsive"
import { PICKED, usePick } from "./selection"
import { BottomSheet, SheetHead } from "./sheets"
import { useSendLift } from "./use-send-lift"

/**
 * A room's picture: its members' coins two by two, filling the square a row's picture takes, with the
 * count of the rest in the fourth cell past four members (ADR 0126, 0216).
 */
export function MemberBox({ faces, size = 40 }: { faces: Bot[]; size?: number }) {
  const cell = size / 2
  const more = faces.length > 4 ? faces.length - 3 : 0
  const shown = more ? faces.slice(0, 3) : faces.slice(0, 4)
  return (
    <span
      aria-hidden
      data-member-box
      className="grid shrink-0 grid-cols-2 place-items-center"
      style={{ width: size, height: size }}
    >
      {shown.map((face) => (
        <CoinFace key={face.id} coin={face} size={cell - 2} cue={false} />
      ))}
      {more > 0 && (
        <span
          className="inline-flex items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground tabular-nums"
          style={{ width: cell - 2, height: cell - 2 }}
        >
          +{more}
        </span>
      )}
    </span>
  )
}

/** A room as a list draws it. */
export interface RoomItem {
  id: string
  title: string
  /** Its members' faces, in roster order: the bots this device holds for them. */
  faces: Bot[]
  /** Its members' names in roster order: the row's muted line where it has no glance (ADR 0215). */
  names: string
  /** Who is answering, else its last message, where the plugin looked at it (ADR 0307). */
  line?: string
  pinned?: boolean
  archived?: boolean
  /** It waits on the reader: an approval, a question or an `@user` not yet drawn here. */
  needs?: boolean
  /** The date group its last activity falls in. */
  group: string
}

/** One room's row: its member box, its title and its members' names, and a blue dot while it needs you. */
export function RoomRow({
  room,
  current,
  onOpen,
  pickKey,
}: {
  room: RoomItem
  current?: boolean
  onOpen?: (room: RoomItem) => void
  /** Its key in the selection drawn above it: a hold picks the row. */
  pickKey?: string
}) {
  const pick = usePick(pickKey ?? "", () => onOpen?.(room))
  const pickable = pickKey !== undefined
  return (
    <button
      type="button"
      aria-label={`Room, ${room.title}. ${room.names}.${room.line ? ` ${room.line}` : ""}${room.needs ? " Needs you." : ""}`}
      aria-current={current || undefined}
      {...(pickable ? pick.props : { onClick: () => onOpen?.(room) })}
      className={cn(
        "flex min-h-16 w-full items-center gap-3 rounded-[18px] px-2 py-2 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        current && "bg-accent",
        pickable && pick.picked && PICKED,
      )}
    >
      <MemberBox faces={room.faces} />
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate", room.needs ? "font-semibold" : "font-medium")}>
          {room.title}
        </span>
        <span className="block truncate text-sm text-muted-foreground">
          {room.line ?? room.names}
        </span>
      </span>
      {room.needs && (
        <span aria-hidden data-needs-you className="size-2.5 shrink-0 rounded-full bg-info" />
      )}
    </button>
  )
}

/** The rooms in their groups: Pinned first, then by last activity. */
export function RoomList({
  rooms,
  current,
  onOpen,
  pickKeyOf,
}: {
  rooms: RoomItem[]
  current?: string
  onOpen?: (room: RoomItem) => void
  /** Each row's key in the selection drawn above the list, where it has one. */
  pickKeyOf?: (room: RoomItem) => string
}) {
  const pins = rooms.filter((room) => room.pinned)
  const rest = rooms.filter((room) => !room.pinned)
  const groups = [...new Set(rest.map((room) => room.group))]
  const row = (room: RoomItem) => (
    <RoomRow
      key={room.id}
      room={room}
      current={room.id === current}
      onOpen={onOpen}
      pickKey={pickKeyOf?.(room)}
    />
  )
  return (
    <div className="flex flex-col gap-3">
      {[
        ["Pinned", pins] as const,
        ...groups.map((g) => [g, rest.filter((r) => r.group === g)] as const),
      ]
        .filter(([, list]) => list.length > 0)
        .map(([title, list]) => (
          <section key={title} aria-label={title} className="flex flex-col gap-0.5">
            <h3 className="px-2 pt-2 pb-1 text-[13px] font-semibold text-muted-foreground">
              {title}
            </h3>
            {list.map(row)}
          </section>
        ))}
    </div>
  )
}

/** The list's heading: Rooms, and New room where the host can make one. */
export function RoomsHeading({ onNew }: { onNew?: () => void }) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-2">
      <h1 className="truncate px-1 text-[22px] leading-tight font-semibold tracking-tight">
        Rooms
      </h1>
      {onNew && <NewRoomButton onNew={onNew} />}
    </div>
  )
}

export function NewRoomButton({ onNew }: { onNew: () => void }) {
  const desktop = useDevice() === "desktop"
  return desktop ? (
    <button
      type="button"
      onClick={onNew}
      className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-muted px-4 text-sm font-semibold whitespace-nowrap hover:bg-accent"
    >
      <PlusGlyph /> New room
    </button>
  ) : (
    <button
      type="button"
      aria-label="New room"
      onClick={onNew}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-muted hover:bg-accent"
    >
      <PlusGlyph />
    </button>
  )
}

function PlusGlyph() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

/** No rooms yet: a member box, one sentence, and New room where the host can make one. */
export function RoomsEmpty({ faces, onNew }: { faces: Bot[]; onNew?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
      <MemberBox faces={faces} size={64} />
      <p className="text-lg font-semibold">No rooms yet</p>
      <p className="text-muted-foreground">Put two to six bots in one chat.</p>
      {onNew && (
        <button
          type="button"
          onClick={onNew}
          className="mt-1 h-11 rounded-full bg-primary px-5 font-semibold whitespace-nowrap text-primary-foreground"
        >
          New room
        </button>
      )}
    </div>
  )
}

/** The members' coins, overlapped, the working ones wearing the working ring. */
function Overlapped({
  faces,
  working = [],
  size = 32,
}: {
  faces: Bot[]
  working?: string[]
  size?: number
}) {
  const shown = faces.slice(0, 4)
  return (
    <span aria-hidden className="flex shrink-0 items-center">
      {shown.map((face, at) => (
        <span
          key={face.id}
          className={cn(
            "relative inline-flex rounded-full ring-2 ring-background",
            at > 0 && "-ml-2.5",
          )}
          style={{ zIndex: shown.length - at }}
        >
          <CoinFace coin={face} size={size} state={working.includes(face.id) ? "busy" : "idle"} />
        </span>
      ))}
    </span>
  )
}

/**
 * An open room's header, as every thread's: three floating pieces over a fade. Back; a pill with the
 * members' overlapped coins, the room's name and its members' names; the room's … menu.
 */
export function RoomBar({
  faces,
  working,
  title,
  names,
  backTo,
  onBack,
  onMenu,
}: {
  faces: Bot[]
  /** The bots the Host has at work now, by id: their coins wear the working ring. */
  working?: string[]
  title: string
  names: string
  backTo: string
  onBack: () => void
  onMenu?: (button: HTMLElement) => void
}) {
  const phone = useDevice() === "phone"
  return (
    <div data-room-head className="relative pb-2">
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 -bottom-6 bg-linear-to-b from-background via-background/85 to-transparent"
      />
      <div
        className={cn(
          "relative grid grid-cols-[48px_minmax(0,1fr)_48px] items-center gap-2 px-3",
          phone ? "pt-[calc(var(--safe-top)+8px)]" : "pt-3",
        )}
      >
        <FloatButton
          aria-label={`Back to ${backTo}`}
          onClick={onBack}
          className="pointer-events-auto"
        >
          <ArrowLeftIcon />
        </FloatButton>
        <div className="pointer-events-auto flex h-12 max-w-full min-w-0 items-center gap-2 justify-self-center rounded-full bg-background/85 py-1.5 pr-4 pl-2 shadow-sm ring-1 ring-border backdrop-blur-md">
          <Overlapped faces={faces} working={working} />
          <div className="min-w-0">
            <h2 className="truncate text-sm leading-tight font-semibold">{title}</h2>
            <p className="truncate text-xs leading-tight text-muted-foreground">{names}</p>
          </div>
        </div>
        {onMenu ? (
          <FloatButton
            aria-label="Room options"
            aria-haspopup="menu"
            onClick={(e) => onMenu(e.currentTarget)}
            className="pointer-events-auto"
          >
            <EllipsisIcon />
          </FloatButton>
        ) : (
          <span aria-hidden className="size-12" />
        )}
      </div>
    </div>
  )
}

/** The blank New room page's header: Back and the page's name. */
export function NewRoomBar({ backTo, onBack }: { backTo: string; onBack: () => void }) {
  const phone = useDevice() === "phone"
  return (
    <div className="relative pb-2">
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 -bottom-6 bg-linear-to-b from-background via-background/85 to-transparent"
      />
      <div
        className={cn(
          "relative flex items-center gap-3 px-3",
          phone ? "pt-[calc(var(--safe-top)+8px)]" : "pt-3",
        )}
      >
        <FloatButton
          aria-label={`Back to ${backTo}`}
          onClick={onBack}
          className="pointer-events-auto"
        >
          <ArrowLeftIcon />
        </FloatButton>
        <h2 className="truncate text-lg font-semibold">New room</h2>
      </div>
    </div>
  )
}

/** A file a room's message carried, as a chip that opens it. */
export interface RoomFileChip {
  key: string
  name: string
}

function FileChips({
  files,
  onOpen,
  end,
}: {
  files: RoomFileChip[]
  onOpen?: (at: number) => void
  end?: boolean
}) {
  return (
    <div className={cn("flex flex-wrap gap-1.5", end && "justify-end")}>
      {files.map((file, at) => (
        <button
          key={file.key}
          type="button"
          aria-label={`Open ${file.name}`}
          disabled={!onOpen}
          onClick={() => onOpen?.(at)}
          className="inline-flex min-h-11 max-w-[290px] items-center gap-1.5 rounded-2xl bg-muted px-3 py-2 text-left text-sm font-medium hover:bg-accent disabled:hover:bg-muted"
        >
          <FileIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{file.name}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * A member's reply: no bubble. Their coin and name in their colour over a rail of it beside the
 * words, so six speakers stay apart; a reply after one by the same member keeps to the rail.
 */
export function MemberReply({
  bot,
  name,
  text,
  first = true,
  files,
  onOpenFile,
}: {
  bot: Bot
  name: string
  text: string
  /** The first of a run by this member, which carries the name line. */
  first?: boolean
  files?: RoomFileChip[]
  onOpenFile?: (at: number) => void
}) {
  return (
    <HubScope
      bot={bot}
      away={bot.id === "plain"}
      className={cn("flex flex-col gap-1.5", !first && "-mt-2")}
    >
      {first && (
        <p className="flex items-center gap-2 text-sm font-semibold text-(--hub-fg)">
          <CoinFace coin={bot} size={22} cue={false} />
          {name}
        </p>
      )}
      <div
        data-member-reply
        className="ml-2.5 flex flex-col gap-2 border-l-[3px] border-(--hub) pl-3"
      >
        {text.trim() && <Markdown text={text} />}
        {files && files.length > 0 && <FileChips files={files} onOpen={onOpenFile} />}
      </div>
    </HubScope>
  )
}

/** The reader's own message's files, under the bubble the chat draws. */
export function MyFiles({
  files,
  onOpen,
}: {
  files: RoomFileChip[]
  onOpen?: (at: number) => void
}) {
  return <FileChips files={files} onOpen={onOpen} end />
}

/** Something the Host said happened in the room: one centred muted line. */
export function RoomNotice({ children }: { children: ReactNode }) {
  return <p className="py-1 text-center text-[13px] text-muted-foreground">{children}</p>
}

/** Who the Host has answering now, at the transcript's end. */
export function AnsweringLine({ faces, line }: { faces: Bot[]; line: string }) {
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
      {faces.slice(0, 1).map((face) => (
        <CoinFace key={face.id} coin={face} size={28} state="busy" />
      ))}
      {line}
    </p>
  )
}

/** The @ button beside +, which offers the members' handles. */
export function AtButton({ open, onClick }: { open?: boolean; onClick?: () => void }) {
  return (
    <button
      type="button"
      aria-label="Mention a member"
      aria-haspopup="menu"
      aria-expanded={open ?? undefined}
      onClick={onClick}
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
    >
      <AtSignIcon className="size-5" />
    </button>
  )
}

/** The members a mention can name, over the box. */
export function MentionMenu({
  members,
  onPick,
}: {
  members: { id: string; bot?: Bot; name: string; handle: string }[]
  onPick: (handle: string) => void
}) {
  return (
    <div
      role="menu"
      aria-label="Mention a member"
      className="flex flex-col rounded-3xl bg-popover p-1.5 shadow-lg ring-1 ring-border"
    >
      {members.map((member) => (
        <button
          key={member.id}
          type="button"
          role="menuitem"
          onClick={() => onPick(member.handle)}
          className="flex min-h-11 items-center gap-2.5 rounded-2xl px-2.5 text-left hover:bg-accent"
        >
          {member.bot && <CoinFace coin={member.bot} size={24} cue={false} />}
          <span className="truncate font-medium">{member.name}</span>
          <span className="truncate text-sm text-muted-foreground">@{member.handle}</span>
        </button>
      ))}
    </div>
  )
}

/** The New room page's seat pill over the box: who is picked, and the sheet a tap opens. */
export function SeatPill({ picks, onClick }: { picks: Bot[]; onClick?: () => void }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={onClick}
      className="mx-4 inline-flex h-11 max-w-[calc(100%-2rem)] items-center gap-2 self-start rounded-full bg-muted pr-3 pl-1.5 font-medium hover:bg-accent"
    >
      {picks.length > 0 && <Overlapped faces={picks} size={28} />}
      <span className="truncate whitespace-nowrap">
        {picks.length ? picks.map((bot) => bot.name).join(", ") : "Pick who’s in the room"}
      </span>
      <ChevronDownIcon aria-hidden className="size-4 shrink-0" />
    </button>
  )
}

/** One bot the seat sheet offers. */
export interface SeatChoice {
  bot: Bot
  /** The connection seats it only once the create sets its host up (ADR 0128, 0129). */
  setsUp?: boolean
}

/** Who's in the room: the current host's bots, two to six, picked in their own colour. */
export function SeatSheet({
  choices,
  picked,
  onPick,
  onDone,
  onClose,
}: {
  choices: SeatChoice[]
  picked: string[]
  onPick: (id: string) => void
  onDone: () => void
  onClose: () => void
}) {
  const full = picked.length >= 6
  return (
    <BottomSheet label="Who's in the room" onClose={onClose}>
      <SheetHead
        title="Who's in the room"
        sub="2 to 6 bots on one host. Can't change later."
        onClose={onClose}
      />
      <div role="group" aria-label="Members" className="flex flex-col gap-0.5">
        {choices.map(({ bot, setsUp }) => {
          const on = picked.includes(bot.id)
          return (
            <HubScope key={bot.id} bot={bot} away={false}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                disabled={!on && full}
                onClick={() => onPick(bot.id)}
                className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-1 text-left hover:bg-accent disabled:opacity-50"
              >
                <CoinFace coin={bot} size={40} cue={false} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{bot.name}</span>
                  {setsUp && (
                    <span className="block truncate text-sm text-warning-ink">
                      Host gets set up on create
                    </span>
                  )}
                </span>
                <span
                  aria-hidden
                  className={cn(
                    "inline-flex size-6 shrink-0 items-center justify-center rounded-full",
                    on
                      ? "bg-(--hub) text-primary-foreground"
                      : "ring-2 ring-muted-foreground/40 ring-inset",
                  )}
                >
                  {on && <CheckIcon className="size-4" />}
                </span>
              </button>
            </HubScope>
          )
        })}
      </div>
      <button
        type="button"
        onClick={onDone}
        className="mt-2 h-12 w-full rounded-full bg-primary font-semibold whitespace-nowrap text-primary-foreground"
      >
        Done
      </button>
    </BottomSheet>
  )
}

/**
 * A room's transcript: the reader's messages as the chat's bubbles, members' replies on their rails,
 * the Host's notices as one line each, and who is answering at the end.
 */
export function RoomTranscript({
  room,
  rows,
  faceOf,
  answering,
  onOpenFile,
}: {
  /** The room's id, which its box keeps a send under for the message to lift from. */
  room?: string
  rows: LogRow[]
  /** The bot a member is on this device, by member id; a member it holds none for is drawn plain. */
  faceOf: (memberId?: string) => Bot | undefined
  answering?: { faces: Bot[]; line: string }
  onOpenFile?: (row: LogRow, at: number) => void
}) {
  const log = useRef<HTMLDivElement>(null)
  const sent = useMemo(
    () =>
      rows.flatMap((row) =>
        row.kind === "user" ? [{ id: String(row.seq), words: row.text }] : [],
      ),
    [rows],
  )
  useSendLift({ chat: room, log, sent })
  return (
    <div ref={log} data-room-log className="flex flex-col gap-4 pb-2">
      {rows.map((row, at) => {
        const files = row.attachments?.map((file) => ({ key: file.attachmentId, name: file.name }))
        const open = onOpenFile && ((index: number) => onOpenFile(row, index))
        if (row.kind === "notice") return <RoomNotice key={row.seq}>{row.text}</RoomNotice>
        if (row.kind === "user")
          return (
            <div key={row.seq} data-row={row.seq} className="contents">
              <div className="flex flex-col items-end gap-1.5">
                {row.text.trim() && <MyBubble text={row.text} botName="the room" />}
                {files && <MyFiles files={files} onOpen={open} />}
              </div>
            </div>
          )
        const before = rows[at - 1]
        const first = !(before?.kind === "member" && before.memberId === row.memberId)
        const bot = faceOf(row.memberId) ?? PLAIN
        return (
          <MemberReply
            key={row.seq}
            bot={bot}
            name={row.name ?? bot.name}
            text={row.text}
            first={first}
            files={files}
            onOpenFile={open}
          />
        )
      })}
      {answering && <AnsweringLine faces={answering.faces} line={answering.line} />}
    </div>
  )
}

/** A member this device holds no bot for: drawn in a muted coin under its own name. */
const PLAIN: Bot = {
  id: "plain",
  name: "",
  host: "",
  presence: "offline",
  face: { hue: 0, eyes: "pill", finish: "matte", lobes: 0, tone: "solid", turn: 0 },
}

/** The Rooms list kept beside an open room on a desktop. */
export function RoomLane({ children }: { children: ReactNode }) {
  return (
    <aside
      aria-label="Rooms"
      className="flex w-[360px] shrink-0 flex-col overflow-y-auto overscroll-contain border-r border-border px-3 pt-3 pb-4"
    >
      {children}
    </aside>
  )
}

/**
 * A member's approval, docked in the box's place in the member's colour. The Host's approve takes
 * Once or Deny and nothing else, so those are the two answers.
 */
export function RoomApproval({
  bot,
  name,
  command,
  description,
  onAnswer,
}: {
  bot: Bot
  name: string
  command?: string
  description?: string
  onAnswer: (choice: "once" | "deny") => void
}) {
  return (
    <HubScope bot={bot} away={false}>
      <ApprovalCard
        botName={name}
        command={command ?? description ?? ""}
        plain={command ? description : undefined}
        offered={["no", "once"]}
        onAnswer={(answer) => onAnswer(answer === "once" ? "once" : "deny")}
      />
    </HubScope>
  )
}

/** One question a member asked, as the Host asked it. */
export interface RoomQuestionItem {
  id: string
  question: string
  choices?: string[]
  multiSelect?: boolean
}

/**
 * A member's question, docked in the box's place: one page a question, a choice answers it, and the
 * last answer sends them all. A question with no choices takes words.
 */
export function RoomQuestion({
  bot,
  name,
  questions,
  onAnswer,
}: {
  bot: Bot
  name: string
  questions: RoomQuestionItem[]
  onAnswer: (answers: Record<string, string | string[]>) => void
}) {
  const [page, setPage] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({})
  const [words, setWords] = useState("")
  const one = questions[Math.min(page, questions.length - 1)]
  const answered = (value: string | string[]) => {
    const next = { ...answers, [one.id]: value }
    setAnswers(next)
    setWords("")
    if (page + 1 >= questions.length) onAnswer(next)
    else setPage(page + 1)
  }
  const picked = Array.isArray(answers[one.id]) ? (answers[one.id] as string[]) : []
  return (
    <HubScope bot={bot} away={false}>
      {one.choices?.length ? (
        <QuestionCard
          botName={name}
          page={page + 1}
          pages={questions.length}
          question={one.question}
          choices={one.choices}
          multi={one.multiSelect}
          picked={picked}
          onPick={(choice) =>
            one.multiSelect
              ? setAnswers({
                  ...answers,
                  [one.id]: picked.includes(choice)
                    ? picked.filter((c) => c !== choice)
                    : [...picked, choice],
                })
              : answered(choice)
          }
          onNext={() => answered(picked)}
        />
      ) : (
        <form
          aria-label={one.question}
          onSubmit={(e) => {
            e.preventDefault()
            if (words.trim()) answered(words.trim())
          }}
          className="mx-3 flex flex-col gap-3 rounded-3xl bg-popover p-4 shadow-lg ring-1 ring-border"
        >
          <div>
            <p className="text-xs font-medium text-muted-foreground">{name} asks</p>
            <h3 className="font-semibold">{one.question}</h3>
          </div>
          <input
            value={words}
            onChange={(e) => setWords(e.target.value)}
            aria-label="Your answer"
            className="h-12 rounded-full bg-muted px-4 text-base outline-none"
          />
          <button
            type="submit"
            data-sound="send"
            disabled={!words.trim()}
            className="h-11 self-end rounded-full bg-(--hub) px-5 font-semibold whitespace-nowrap text-primary-foreground disabled:opacity-50"
          >
            Answer
          </button>
        </form>
      )}
    </HubScope>
  )
}

/** In the box's place where a room can't take a message, in the app's words. */
export function RoomClosed({ children }: { children: ReactNode }) {
  return (
    <div className="mx-3 rounded-3xl bg-muted p-4 text-sm text-muted-foreground">{children}</div>
  )
}
