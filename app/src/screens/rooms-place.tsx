/**
 * Rooms with real bots: the rooms whose roster seats the bot in the hub, a room's transcript read from
 * its Host's log, and the blank New room page. A room is the Host's (ADR 0115): its record says its
 * name and roster, its log is read by sequence and kept here (ADR 0116), and every write is the Host's
 * own call through the plugin (`plugin/rooms.py`). What the host doesn't advertise isn't drawn: no
 * Rooms content without `rooms`, no New room, Rename or Disband without `rooms_write`, no files
 * without `room_media`, no question card without `rooms_questions`.
 */
import { useLiveQuery } from "dexie-react-hooks"
import {
  ArchiveIcon,
  FileIcon,
  PinIcon,
  PencilIcon,
  PinOffIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import type { Bot } from "@/components/bots"
import { DraftComposer, EdgeNote } from "@/components/composer"
import { keepPress } from "@/lib/send-lift"
import { OptionsMenu } from "@/components/options-menu"
import { PageTopBar } from "@/components/page-frame"
import { SelectionScope } from "@/components/selection"
import { Layer, Presence } from "@/components/presence"
import { useDevice } from "@/components/responsive"
import { Skeleton } from "@/components/skeleton"
import {
  AtButton,
  MentionMenu,
  NewRoomBar,
  RoomApproval,
  RoomBar,
  RoomClosed,
  RoomLane,
  RoomList,
  RoomQuestion,
  RoomTranscript,
  RoomsEmpty,
  RoomsHeading,
  SeatPill,
  SeatSheet,
  type RoomItem,
} from "@/components/room-parts"
import { AskOnce, BottomSheet, SheetRow } from "@/components/sheets"
import { ROOM_MAX_ATTACHMENTS } from "@/lib/attachment-caps"
import { db, type Conversation, type Profile } from "@/lib/db"
import { Draft } from "@/lib/draft"
import { usePluginInfo, type HostConnection } from "@/lib/plugin-info"
import { useReach } from "@/lib/use-reach"
import {
  ROOM_NAME,
  ROOM_SEATS,
  membersOf,
  needsYou,
  sendFirst,
  startRoom,
  useRoom,
  useRoomNeeds,
} from "@/lib/room"
import { roomFileUrl, type RoomApproval as Approval, type RoomAsked } from "@/lib/room-host"
import {
  answeringLine,
  glanceLine,
  memberLabel,
  nameList,
  type RoomGlance,
  type RoomMember,
  type RoomRow,
} from "@/lib/room-log"
import { seatedByAny } from "@/lib/room-seats"
import { hostKey, seatingBots } from "@/lib/rooms"
import { tell } from "@/lib/tell"
import { archiveThreads, removeThreads, renameThread, togglePin } from "@/lib/thread-marks"
import { groupOf } from "@/lib/threads"
import { useMinute } from "@/lib/use-minute"
import { useRoomsSelection } from "./rooms-selection"
import { useVoiceTake } from "./use-voice-take"
import { usePreviewer } from "./use-previewer"
import { play } from "@/lib/sounds"

const hostOf = (bot: Profile): HostConnection => ({ baseUrl: bot.baseUrl, apiKey: bot.apiKey })

/** Each room's words being typed, kept apart so leaving a room keeps what was typed in it. */
const drafts = new Map<string, Draft>()
const draftFor = (id: string) => {
  let draft = drafts.get(id)
  if (!draft) drafts.set(id, (draft = new Draft()))
  return draft
}

/** The bot each member is on this device: the one with its profile on the room's Host. */
function seatsOf(members: RoomMember[], host: string | undefined, profiles: Profile[]) {
  const found = new Map<string, Profile>()
  for (const member of members) {
    const bot = profiles.find(
      (p) =>
        p.hermesProfile && p.hermesProfile === member.profile && (!host || hostKey(p) === host),
    )
    if (bot && member.memberId) found.set(member.memberId, bot)
  }
  return found
}

const namesOf = (members: RoomMember[]) => members.map(memberLabel).filter(Boolean).join(", ")

export function useRoomsPlace(
  bot: Bot,
  bots: Bot[],
  profiles: Profile[],
  {
    onScreen,
    open,
    homeRow,
    backTo,
    onBack,
    onSearch,
    onOpen,
    onNew,
    onLeave,
  }: {
    /** Whether Rooms shows: off screen, nothing is read. */
    onScreen: boolean
    /** The room open: its id, `new` for the blank New room page, or none for the list. */
    open?: string
    homeRow?: boolean
    backTo: string
    onBack: () => void
    onSearch?: () => void
    onOpen: (id: string, replace?: boolean) => void
    onNew: () => void
    /** Leaves an open room or New room for the list. */
    onLeave: () => void
  },
) {
  const device = useDevice()
  const desktop = device === "desktop"
  const now = useMinute()
  const me = profiles.find((p) => p.id === bot.id)
  // A live query hands back new profiles on every write, so the connection is kept on its values.
  const myHost = useMemo(
    () => (me ? hostOf(me) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [me?.baseUrl, me?.apiKey],
  )
  const info = usePluginInfo(onScreen ? myHost : undefined)
  const has = (feature: string) => Boolean(info?.features.includes(feature))
  const canRooms = has("rooms")
  const canWrite = has("rooms_write")
  const faceById = useMemo(() => new Map(bots.map((b) => [b.id, b])), [bots])

  // The rooms whose roster seats this bot, whichever bot carried the record here (ADR 0115).
  const all = useLiveQuery(() => db.conversations.where("_isRoom").equals(1).toArray(), [])
  const rooms = useMemo(
    () =>
      (all ?? [])
        .map((room) => ({ room, seated: seatingBots(room, profiles) }))
        .filter(({ seated }) => seated.some((p) => p.id === bot.id)),
    [all, profiles, bot.id],
  )
  /** The bot a room is read and written as: this one, which it seats. */
  const answerer = (room: Conversation) =>
    rooms.find((one) => one.room.id === room.id)?.seated.find((p) => p.id === bot.id) ??
    profiles.find((p) => p.id === room.profileId)
  useRoomNeeds(
    rooms.map((one) => one.room),
    (room) => {
      const by = answerer(room)
      return by ? hostOf(by) : undefined
    },
    onScreen && canRooms,
    (room) => answerer(room),
  )

  const items: (RoomItem & { at: number })[] = useMemo(
    () =>
      rooms
        .map(({ room, seated }) => ({
          id: room.id,
          title: room.title?.trim() || ROOM_NAME,
          faces: seated.flatMap((p) => faceById.get(p.id) ?? []),
          names: namesOf(membersOf(room)),
          line: glanceLine(room.glance as RoomGlance | undefined, membersOf(room)),
          pinned: Boolean(room.pinned) && !room.archived,
          archived: Boolean(room.archived),
          needs: needsYou(room),
          group: room.archived ? "Archived" : groupOf(room.updatedAt, now),
          at: room.updatedAt,
        }))
        .sort((a, b) => Number(a.archived) - Number(b.archived) || b.at - a.at),
    [rooms, faceById, now],
  )
  const picking = useRoomsSelection(
    rooms.map(({ room }) => ({
      id: room.id,
      archived: Boolean(room.archived),
      by: answerer(room),
      disbands: canWrite,
    })),
    onScreen && !open,
  )
  const shownItems = items.filter((room) => !picking.sel.gone.has(picking.keyFor(room.id)))
  const needing = items.filter((room) => room.needs && !room.archived).length

  // --- one room ---------------------------------------------------------------------------
  const openRoom = open && open !== "new" ? rooms.find((one) => one.room.id === open) : undefined
  const chat = openRoom?.room
  const by = chat ? answerer(chat) : undefined
  const roomHost = useMemo(
    () => (by ? hostOf(by) : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [by?.baseUrl, by?.apiKey],
  )
  const room = useRoom(chat, roomHost, onScreen && Boolean(chat), by)
  const reach = useReach(roomHost)
  const seats = useMemo(
    () => seatsOf(room.live.members, by ? hostKey(by) : undefined, profiles),
    [room.live.members, by, profiles],
  )
  const faceOf = (memberId?: string) => {
    const seat = memberId ? seats.get(memberId) : undefined
    return seat ? faceById.get(seat.id) : undefined
  }
  const memberFaces = room.live.members.flatMap((m) => (m.memberId && faceOf(m.memberId)) || [])
  const workingFaces = room.live.working.flatMap((id) => faceOf(id) ?? [])
  const nameOf = (memberId: string) =>
    memberLabel(room.live.members.find((m) => m.memberId === memberId) ?? {})
  const line = answeringLine(
    room.live.working.map(nameOf).filter(Boolean),
    room.live.queued.map(nameOf).filter(Boolean),
    room.live.busy,
  )
  const atWork = room.live.busy || room.live.working.length > 0 || room.live.queued.length > 0
  const title = chat?.title?.trim() || room.live.name.trim() || ROOM_NAME
  const media = has("room_media")

  const sign = useCallback(
    async (path: string) => {
      const [, roomId, eventId, attachmentId] = path.split("/")
      if (!roomHost) throw new Error(`Couldn’t reach ${bot.host}.`)
      return roomFileUrl(roomHost, roomId, eventId, attachmentId)
    },
    [roomHost, bot.host],
  )
  const previewer = usePreviewer({
    host: roomHost,
    hostName: bot.host,
    others: "Same room",
    sign,
  })
  const openFile = (row: RoomRow, at: number) => {
    if (!chat) return
    previewer.open(
      (row.attachments ?? []).map((file) => ({
        path: `room/${chat.id}/${row.eventId}/${file.attachmentId}`,
        name: file.name,
        type: file.mime,
        size: file.size,
      })),
      at,
    )
  }

  // --- the room's menu --------------------------------------------------------------------
  const menuFrom = useRef<HTMLElement | null>(null)
  const [menu, setMenu] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [disbanding, setDisbanding] = useState(false)

  // --- the box ---------------------------------------------------------------------------
  const draft = draftFor(open ?? "rooms")
  const field = useRef<HTMLTextAreaElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [mention, setMention] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const [sending, setSending] = useState(false)
  // Another room, or New room, starts with no files picked and the @ menu shut.
  const [boxFor, setBoxFor] = useState(open)
  if (boxFor !== open) {
    setBoxFor(open)
    setFiles([])
    setMention(false)
  }

  const sendWords = async (words: string) => {
    if (!chat || sending) return
    const carried = files
    setSending(true)
    keepPress(chat.id, words)
    draft.set("")
    setFiles([])
    try {
      await room.send(words, carried)
    } catch (error) {
      draft.set(words)
      setFiles(carried)
      tell(
        error instanceof Error && error.message
          ? error.message
          : "The message didn’t go. Try again.",
        "failure",
      )
    } finally {
      setSending(false)
    }
  }

  // New room has no room yet, so its words are dictated on this bot's own host.
  const talksOn = chat ? by : me
  const voice = useVoiceTake({
    botId: bot.id,
    botName: bot.name,
    connection: talksOn ? { server: talksOn.baseUrl, key: talksOn.apiKey } : undefined,
    fieldRef: field,
    onScreen: onScreen && Boolean(open),
    scope: `room:${open ?? ""}`,
    draft,
    onSend: (words) => void (chat ? sendWords(words) : createWith(words)),
  })

  const mentionable = room.live.members.flatMap((m) =>
    m.memberId && m.handle
      ? [{ id: m.memberId, bot: faceOf(m.memberId), name: memberLabel(m), handle: m.handle }]
      : [],
  )

  const fileChips =
    files.length > 0 ? (
      <>
        {files.map((file, at) => (
          <span
            key={`${file.name}-${at}`}
            className="inline-flex h-9 max-w-[220px] items-center gap-1.5 rounded-full bg-background pr-1 pl-3 text-xs font-medium shadow-sm"
          >
            <FileIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 truncate">{file.name}</span>
            <button
              type="button"
              aria-label={`Remove ${file.name}`}
              data-sound="delete"
              onClick={() => setFiles(files.filter((_, i) => i !== at))}
              className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground before:absolute before:-inset-2 before:content-[''] hover:bg-accent hover:text-foreground"
            >
              <XIcon aria-hidden className="size-3.5" />
            </button>
          </span>
        ))}
      </>
    ) : undefined

  const filePicker = (
    <input
      ref={picker}
      type="file"
      multiple
      hidden
      onChange={(e) => {
        const picked = [...(e.target.files ?? [])]
        e.target.value = ""
        const left = ROOM_MAX_ATTACHMENTS - files.length
        if (picked.length > left)
          tell(`A room’s message carries ${ROOM_MAX_ATTACHMENTS} files at most.`, "warning")
        setFiles([...files, ...picked.slice(0, Math.max(0, left))])
        if (picked.length && left > 0) play("add")
      }}
    />
  )

  const approval = room.live.waiting.find((w): w is Approval => w.kind === "approval")
  const asked = has("rooms_questions")
    ? room.live.waiting.find((w): w is RoomAsked => w.kind === "question")
    : undefined
  const away = reach !== "online" || room.live.away
  const seatedNames = room.live.members.map(memberLabel).filter(Boolean)
  const closed = room.live.canSend === false

  const roomDock = !chat ? undefined : approval ? (
    <RoomApproval
      bot={faceOf(approval.memberId) ?? bot}
      name={nameOf(approval.memberId) || "A member"}
      command={approval.command}
      description={approval.description}
      onAnswer={(choice) =>
        void room
          .approve(approval, choice)
          .catch((error: unknown) =>
            tell(
              error instanceof Error ? error.message : "Couldn’t answer it. Try again.",
              "failure",
            ),
          )
      }
    />
  ) : asked ? (
    <RoomQuestion
      key={asked.questionId}
      bot={faceOf(asked.memberId) ?? bot}
      name={nameOf(asked.memberId) || "A member"}
      questions={asked.questions}
      onAnswer={(answers) =>
        void room
          .answer(asked, answers)
          .catch((error: unknown) =>
            tell(
              error instanceof Error ? error.message : "Couldn’t answer it. Try again.",
              "failure",
            ),
          )
      }
    />
  ) : away ? (
    <RoomClosed>Can’t reach this room’s host.</RoomClosed>
  ) : closed ? (
    <RoomClosed>This room can’t be written to.</RoomClosed>
  ) : (
    <DraftComposer
      draft={draft}
      botName={title}
      placeholder="Message the room"
      fieldRef={field}
      noPlus={!media}
      plusLabel="Add files"
      onPlus={() => picker.current?.click()}
      files={fileChips}
      ready={files.length > 0}
      busy={atWork && room.live.canStop === true}
      onStop={() =>
        void room
          .stop()
          .catch((error: unknown) =>
            tell(
              error instanceof Error ? error.message : "Couldn’t stop the room. Try again.",
              "failure",
            ),
          )
      }
      onSend={() => void sendWords(draft.get())}
      onTalk={voice.onTalk}
      onTalkPress={voice.onTalkPress}
      micOff={voice.micOff}
      voice={voice.voice}
      voiceField={voice.field}
      edge={
        voice.note ? (
          <EdgeNote>{voice.note}</EdgeNote>
        ) : room.loaded && room.rows.length === 0 && seatedNames.length > 1 ? (
          <EdgeNote>{nameList(seatedNames)} are in the room</EdgeNote>
        ) : undefined
      }
      tools={
        mentionable.length > 0 ? (
          <AtButton open={mention} onClick={() => setMention(!mention)} />
        ) : undefined
      }
      menu={
        mention ? (
          <MentionMenu
            members={mentionable}
            onPick={(handle) => {
              setMention(false)
              draft.set((words) => `${words}${words && !words.endsWith(" ") ? " " : ""}@${handle} `)
              field.current?.focus()
            }}
          />
        ) : undefined
      }
    />
  )

  // --- New room ---------------------------------------------------------------------------
  // New room only where the host can make one; elsewhere `/rooms/new` leaves for the list.
  const isNew = open === "new" && canRooms && canWrite
  const seatable = info?.roomSeats
  const choices = useMemo(
    () =>
      me
        ? profiles
            .filter((p) => !p.disabled && p.hermesProfile && hostKey(p) === hostKey(me))
            .flatMap((p) => {
              const face = faceById.get(p.id)
              return face
                ? [
                    {
                      bot: face,
                      setsUp: !seatedByAny(
                        [{ profile: p.hermesProfile, seatable }],
                        p.hermesProfile,
                      ),
                    },
                  ]
                : []
            })
        : [],
    [me, profiles, faceById, seatable],
  )
  const [picks, setPicks] = useState<string[]>([bot.id])
  const [seating, setSeating] = useState(false)
  const [creating, setCreating] = useState(false)
  const [createRefused, setCreateRefused] = useState<string>()
  // Each visit to New room starts with this bot picked and no refusal on show.
  const [newFor, setNewFor] = useState(isNew ? bot.id : undefined)
  if ((isNew ? bot.id : undefined) !== newFor) {
    setNewFor(isNew ? bot.id : undefined)
    if (isNew) {
      setPicks([bot.id])
      setCreateRefused(undefined)
    }
  }
  const picked = picks.flatMap((id) => choices.find((c) => c.bot.id === id)?.bot ?? [])

  async function createWith(words: string) {
    if (creating) return
    if (picks.length < ROOM_SEATS.min) {
      setSeating(true)
      return
    }
    const chosen = picks.flatMap((id) => profiles.find((p) => p.id === id) ?? [])
    setCreating(true)
    setCreateRefused(undefined)
    let made: string | undefined
    try {
      const { roomId, maker, seated } = await startRoom(chosen, (p) =>
        p.id === bot.id ? seatable : undefined,
      )
      made = roomId
      draft.set("")
      if (seated.length)
        tell(
          `The host now seats ${nameList(
            seated.map((name) => profiles.find((p) => p.hermesProfile === name)?.name ?? name),
          )}.`,
        )
      const said = words.trim()
      if (said) {
        // The first send is the room's first turn; a create that landed and a send that didn't
        // leaves the room empty with the words back in its box (ADR 0125).
        await sendFirst(hostOf(maker), roomId, said).catch(() => {
          draftFor(roomId).set(said)
          tell("The room is made, but the message didn’t go. Try again.", "failure")
        })
      }
      onOpen(roomId, true)
    } catch (error) {
      if (!made) {
        draft.set(words)
        setCreateRefused(
          error instanceof Error && error.message
            ? error.message
            : "The host didn’t make the room.",
        )
      }
    } finally {
      setCreating(false)
    }
  }

  const newDock = (
    <div className="flex flex-col gap-2">
      <SeatPill picks={picked} onClick={() => setSeating(true)} />
      <DraftComposer
        draft={draft}
        botName="the room"
        placeholder="Say what the room is for"
        fieldRef={field}
        noPlus
        autoFocus
        onSend={() => void createWith(draft.get())}
        onTalk={voice.onTalk}
        onTalkPress={voice.onTalkPress}
        micOff={voice.micOff}
        voice={voice.voice}
        voiceField={voice.field}
        edge={
          createRefused ? (
            <p role="alert" className="px-1 text-sm font-medium text-destructive-ink">
              {createRefused}
            </p>
          ) : undefined
        }
      />
    </div>
  )

  // --- the list ---------------------------------------------------------------------------
  const emptyFaces = choices.slice(0, 4).map((c) => c.bot)
  const list = (
    <div className="flex flex-col gap-2">
      <RoomsHeading onNew={canRooms && canWrite ? onNew : undefined} />
      {all === undefined || (onScreen && info === undefined) ? (
        <Skeleton label="Loading rooms" />
      ) : !canRooms || shownItems.length === 0 ? (
        <RoomsEmpty
          faces={emptyFaces.length ? emptyFaces : [bot]}
          onNew={canRooms && canWrite ? onNew : undefined}
        />
      ) : (
        <SelectionScope value={picking.sel}>
          <RoomList
            rooms={shownItems}
            current={open}
            onOpen={(item) => onOpen(item.id)}
            pickKeyOf={open ? undefined : (item) => picking.keyFor(item.id)}
          />
        </SelectionScope>
      )}
    </div>
  )
  const home =
    device === "phone" && !homeRow ? (
      <div className="mx-auto flex max-w-[672px] flex-col gap-2">
        <PageTopBar onBack={onBack} backTo={backTo} onSearch={onSearch} />
        {list}
      </div>
    ) : (
      <div className="mx-auto flex max-w-[672px] flex-col">{list}</div>
    )

  const missing =
    (open && open !== "new" && all !== undefined && !chat) ||
    (open === "new" && info !== undefined && !isNew)
  // A room the list doesn't hold (disbanded, or another bot's) leaves for the list.
  const leftFor = useRef<string>(undefined)
  const leave = useRef(onLeave)
  useEffect(() => {
    leave.current = onLeave
  })
  useEffect(() => {
    if (!onScreen || !missing || leftFor.current === open) return
    leftFor.current = open
    leave.current()
  }, [onScreen, missing, open])

  const body: ReactNode = isNew ? (
    <div />
  ) : chat ? (
    <div className="mx-auto flex w-full max-w-[672px] flex-col">
      <RoomTranscript
        room={chat.id}
        rows={room.rows}
        faceOf={faceOf}
        answering={line ? { faces: workingFaces, line } : undefined}
        onOpenFile={media ? openFile : undefined}
      />
    </div>
  ) : (
    home
  )

  const head = isNew ? (
    <NewRoomBar backTo="Rooms" onBack={onLeave} />
  ) : chat ? (
    <RoomBar
      faces={memberFaces}
      working={workingFaces.map((f) => f.id)}
      title={title}
      names={namesOf(room.live.members)}
      backTo="Rooms"
      onBack={onLeave}
      onMenu={(button) => {
        menuFrom.current = button
        setMenu(!menu)
      }}
    />
  ) : undefined

  const over = (
    <>
      {picking.over}
      {filePicker}
      {previewer.node}
      {menu && chat && by && (
        <OptionsMenu
          label="Room options"
          title={title}
          anchor={menuFrom}
          onClose={() => setMenu(false)}
        >
          <SheetRow
            icon={chat.pinned ? PinOffIcon : PinIcon}
            title={chat.pinned ? "Unpin" : "Pin"}
            onClick={async () => {
              setMenu(false)
              const said = await togglePin(by, chat.id)
              if (said) tell(said, "failure")
            }}
          />
          <SheetRow
            icon={ArchiveIcon}
            title={chat.archived ? "Unarchive" : "Archive"}
            onClick={async () => {
              setMenu(false)
              const said = await archiveThreads(by, [chat.id], !chat.archived)
              if (said) tell(said, "failure")
            }}
          />
          {canWrite && (
            <SheetRow
              icon={PencilIcon}
              title="Rename"
              onClick={() => {
                setMenu(false)
                setRenaming(true)
              }}
            />
          )}
          {canWrite && (
            <SheetRow
              icon={Trash2Icon}
              title="Disband"
              danger
              onClick={() => {
                setMenu(false)
                setDisbanding(true)
              }}
            />
          )}
        </OptionsMenu>
      )}
      <Presence>
        {renaming && chat && by && (
          <Layer className="fixed inset-0 z-40">
            <RenameRoom
              title={title}
              onClose={() => setRenaming(false)}
              onSave={async (name) => {
                setRenaming(false)
                const said = await renameThread(by, chat.id, name)
                if (said) tell(said, "failure")
              }}
            />
          </Layer>
        )}
      </Presence>
      {disbanding && chat && by && (
        <AskOnce
          title={`Disband “${title}”?`}
          body="The room and its messages go for every member."
          yes="Disband"
          no="Cancel"
          onYes={async () => {
            setDisbanding(false)
            const said = await removeThreads(by, [chat.id])
            if (said) tell(said, "failure")
            else onLeave()
          }}
          onNo={() => setDisbanding(false)}
        />
      )}
      <Presence>
        {seating && (
          <Layer className="fixed inset-0 z-40">
            <SeatSheet
              choices={choices}
              picked={picks}
              onPick={(id) =>
                setPicks((now) =>
                  now.includes(id)
                    ? now.filter((p) => p !== id)
                    : now.length >= ROOM_SEATS.max
                      ? now
                      : [...now, id],
                )
              }
              onDone={() => setSeating(false)}
              onClose={() => setSeating(false)}
            />
          </Layer>
        )}
      </Presence>
    </>
  )

  return {
    /** What Lineup's page needs to draw every bot's rooms as one list. */
    board: {
      items,
      settled: all !== undefined && info !== undefined,
      makes: canRooms && canWrite,
    },
    body,
    head,
    dock: isNew ? newDock : (picking.bar ?? roomDock),
    over,
    /** The list kept beside an open room on a desktop. */
    lane: desktop && open ? <RoomLane>{list}</RoomLane> : undefined,
    /** A room or New room is open: a step off the hub. */
    detail: Boolean(open),
    /** Rooms waiting on the reader, for the place's line. */
    needing,
  }
}

/** A room's new name, in a sheet with its box. The Host renames it (`groups.rename`). */
function RenameRoom({
  title,
  onClose,
  onSave,
}: {
  title: string
  onClose: () => void
  onSave: (name: string) => void
}) {
  const [value, setValue] = useState(title)
  return (
    <BottomSheet label="Rename" onClose={onClose}>
      <form
        className="flex flex-col gap-3 px-1"
        onSubmit={(e) => {
          e.preventDefault()
          const next = value.trim()
          if (next && next !== title) onSave(next)
          else onClose()
        }}
      >
        <p className="px-1 font-semibold">Rename</p>
        <input
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label="Room name"
          className="h-12 rounded-full bg-muted px-4 text-base outline-none"
        />
        <button
          type="submit"
          className="h-11 self-end rounded-full bg-primary px-5 font-semibold whitespace-nowrap text-primary-foreground"
        >
          Save
        </button>
      </form>
    </BottomSheet>
  )
}
