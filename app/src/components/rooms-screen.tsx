/**
 * Rooms, as its spec draws it (`docs/specs/rooms.md`): the Rooms list, an open room and what docks in
 * its box, the blank New room page with its seat sheet, and the room's … menu. Drawn from the parts
 * the app's own Rooms place draws (`room-parts.tsx`), over one host's bots.
 */
import { ArchiveIcon, PencilIcon, PinIcon, Trash2Icon } from "lucide-react"
import { useState } from "react"

import { answeringLine, type RoomRow as LogRow } from "@/lib/room-log"
import { botById, type Bot } from "./bots"
import { Composer, EdgeNote } from "./composer"
import { Hub, Toast } from "./hub"
import { OptionsMenu } from "./options-menu"
import { Layer, Presence } from "./presence"
import { useDevice } from "./responsive"
import { BarButton, SelectionBar, SelectionScope, useSelection } from "./selection"
import {
  AtButton,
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
} from "./room-parts"
import { AskOnce, SheetRow } from "./sheets"
import { Skeleton } from "./skeleton"

export type RoomsStart =
  | "list"
  | "loading"
  | "empty"
  | "needs"
  | "norooms"
  | "created"
  | "room"
  | "working"
  | "stopped"
  | "files"
  | "closed"
  | "offline"
  | "approval"
  | "question"
  | "new"
  | "new-one"
  | "new-picks"
  | "new-setup"
  | "new-refused"
  | "menu"
  | "disband"
  | "select"

const hermes = botById("hermes")
const scout = botById("scout")
const courier = botById("courier")
const tutor = botById("tutor")
const ledger = botById("ledger")
const homelab = botById("homelab")

const ROOMS: RoomItem[] = [
  {
    id: "launch",
    title: "Launch checklist",
    faces: [courier, scout, hermes],
    names: "Courier, Scout, Hermes",
    line: "Courier is answering…",
    pinned: true,
    group: "Today",
  },
  {
    id: "chat",
    title: "Chat room",
    faces: [hermes, ledger],
    names: "Hermes, Ledger",
    line: "Ledger: The March numbers are in the sheet.",
    group: "Today",
  },
  {
    id: "weekly",
    title: "Weekly review",
    faces: [courier, scout, hermes, ledger, tutor],
    names: "Courier, Scout, Hermes, Ledger, Tutor",
    line: "You: Let's keep it to the three launch risks.",
    group: "Yesterday",
  },
  {
    id: "pricing",
    title: "Pricing page copy",
    faces: [scout, hermes],
    names: "Scout, Hermes",
    group: "This week",
  },
]

const MEMBERS: Record<string, Bot> = { m1: courier, m2: scout, m3: hermes }

const LOG: LogRow[] = [
  {
    seq: 1,
    kind: "user",
    eventId: "e1",
    text: "Can you three split the launch checklist? Courier on copy, Scout on QA.",
  },
  {
    seq: 2,
    kind: "member",
    eventId: "e2",
    memberId: "m2",
    name: "Scout",
    text: "On it. I'll run the smoke tests on candidate and post what fails.",
  },
  {
    seq: 3,
    kind: "member",
    eventId: "e3",
    memberId: "m3",
    name: "Hermes",
    text: "I'll draft the release notes from the merged PRs. **@courier**, send me the hero line when it's ready.",
  },
]
const STOPPED: LogRow = { seq: 4, kind: "notice", eventId: "e4", text: "The room was stopped." }
const FILES: LogRow[] = [
  {
    seq: 4,
    kind: "user",
    eventId: "e5",
    text: "Here are the screenshots.",
    attachments: [
      {
        attachmentId: "a1",
        kind: "image",
        name: "home-phone.png",
        size: 120_000,
        mime: "image/png",
      },
      {
        attachmentId: "a2",
        kind: "pdf",
        name: "release-plan.pdf",
        size: 80_000,
        mime: "application/pdf",
      },
    ],
  },
  {
    seq: 5,
    kind: "member",
    eventId: "e6",
    memberId: "m2",
    name: "Scout",
    text: "Two failures, both on the share sheet.",
    attachments: [
      {
        attachmentId: "a3",
        kind: "file",
        name: "smoke-report.txt",
        size: 2_400,
        mime: "text/plain",
      },
    ],
  },
]

const isNew = (start: RoomsStart) => start.startsWith("new")
const isList = (start: RoomsStart) =>
  ["list", "loading", "empty", "needs", "norooms", "select"].includes(start)

export function RoomsScreen({ start = "list" }: { start?: RoomsStart }) {
  const device = useDevice()
  const [menu, setMenu] = useState(start === "menu")
  const [asking, setAsking] = useState(start === "disband")
  const [seating, setSeating] = useState(start === "new-picks" || start === "new-setup")
  const [picks, setPicks] = useState<string[]>(
    start === "new" ? [] : start === "new-one" ? ["hermes"] : ["hermes", "courier", "scout"],
  )
  const [words, setWords] = useState("")
  const [toast, setToast] = useState("")
  const sel = useSelection(undefined, true, start === "select" ? [ROOMS[1].id, ROOMS[2].id] : [])

  const rooms =
    start === "needs" ? ROOMS.map((r) => (r.id === "launch" ? { ...r, needs: true } : r)) : ROOMS
  const writes = start !== "norooms"
  const list = (
    <div className="flex flex-col gap-2">
      <RoomsHeading onNew={writes ? () => setToast("New room") : undefined} />
      {start === "loading" ? (
        <Skeleton label="Loading rooms" />
      ) : start === "empty" || start === "norooms" ? (
        <RoomsEmpty
          faces={[courier, scout, hermes, homelab]}
          onNew={writes ? () => {} : undefined}
        />
      ) : (
        <SelectionScope value={sel}>
          <RoomList
            rooms={rooms}
            current={isList(start) ? undefined : "launch"}
            pickKeyOf={isList(start) ? (room) => room.id : undefined}
          />
        </SelectionScope>
      )}
    </div>
  )

  if (isList(start))
    return (
      <Hub
        bot={hermes}
        place="rooms"
        lines={
          start === "needs" ? { rooms: { line: "1 need you", tone: "info", dot: true } } : undefined
        }
        dock={
          sel.selecting ? (
            <SelectionBar count={sel.picked.length} onDone={sel.clear}>
              <BarButton
                icon={ArchiveIcon}
                label="Archive"
                onClick={() => {
                  sel.clear()
                  setToast("Archived")
                }}
              />
              <BarButton icon={Trash2Icon} label="Disband" danger onClick={() => setAsking(true)} />
            </SelectionBar>
          ) : undefined
        }
        over={
          sel.selecting && asking ? (
            <AskOnce
              title={`Disband ${sel.picked.length} rooms?`}
              body="The rooms and their messages go for every member."
              yes="Disband"
              no="Cancel"
              onYes={() => {
                sel.clear()
                setAsking(false)
              }}
              onNo={() => setAsking(false)}
            />
          ) : undefined
        }
      >
        <div className="mx-auto flex max-w-[672px] flex-col">{list}</div>
        {toast && <Toast>{toast}</Toast>}
      </Hub>
    )

  if (isNew(start)) {
    const choices = [hermes, courier, scout, ledger, tutor].map((bot) => ({
      bot,
      setsUp: start === "new-setup" && bot.id === "ledger",
    }))
    const chosen = start === "new-setup" ? [...picks, "ledger"] : picks
    const picked = chosen.map(botById)
    return (
      <Hub
        bot={hermes}
        place="rooms"
        bare
        noRow
        head={<NewRoomBar backTo="Rooms" onBack={() => {}} />}
        lane={device === "desktop" ? <RoomLane>{list}</RoomLane> : undefined}
        dock={
          <div className="flex flex-col gap-2">
            <SeatPill picks={picked} onClick={() => setSeating(true)} />
            <Composer
              botName="the room"
              placeholder="Say what the room is for"
              noPlus
              value={start === "new-refused" ? "Plan the launch week" : words}
              onChange={setWords}
              edge={
                start === "new-refused" ? (
                  <p role="alert" className="px-1 text-sm font-medium text-destructive-ink">
                    The handle “scout” is already taken in this room.
                  </p>
                ) : undefined
              }
            />
          </div>
        }
        over={
          <Presence>
            {seating && (
              <Layer className="fixed inset-0 z-40">
                <SeatSheet
                  choices={choices}
                  picked={chosen}
                  onPick={(id) =>
                    setPicks((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
                  }
                  onDone={() => setSeating(false)}
                  onClose={() => setSeating(false)}
                />
              </Layer>
            )}
          </Presence>
        }
      >
        <div />
      </Hub>
    )
  }

  const rows =
    start === "created"
      ? []
      : start === "stopped"
        ? [...LOG, STOPPED]
        : start === "files"
          ? [...LOG, ...FILES]
          : LOG
  const working = start === "working" ? [courier] : []
  const line = answeringLine(
    working.map((b) => b.name),
    [],
    false,
  )
  const dock =
    start === "approval" ? (
      <RoomApproval
        bot={courier}
        name="Courier"
        command="pnpm run deploy:candidate"
        onAnswer={() => {}}
      />
    ) : start === "question" ? (
      <RoomQuestion
        bot={scout}
        name="Scout"
        questions={[
          {
            id: "q1",
            question: "Which build should I test?",
            choices: ["candidate", "production"],
          },
        ]}
        onAnswer={() => {}}
      />
    ) : start === "closed" ? (
      <RoomClosed>This room can’t be written to.</RoomClosed>
    ) : start === "offline" ? (
      <RoomClosed>Can’t reach this room’s host.</RoomClosed>
    ) : (
      <Composer
        botName="Launch checklist"
        placeholder="Message the room"
        plusLabel="Add files"
        value={words}
        onChange={setWords}
        busy={start === "working"}
        tools={<AtButton />}
        edge={
          start === "created" ? (
            <EdgeNote>Courier, Scout and Hermes are in the room</EdgeNote>
          ) : undefined
        }
      />
    )
  return (
    <Hub
      bot={hermes}
      place="rooms"
      bare
      noRow
      head={
        <RoomBar
          faces={[courier, scout, hermes]}
          working={working.map((b) => b.id)}
          title={start === "created" ? "Chat room" : "Launch checklist"}
          names="Courier, Scout, Hermes"
          backTo="Rooms"
          onBack={() => {}}
          onMenu={() => setMenu(!menu)}
        />
      }
      lane={device === "desktop" ? <RoomLane>{list}</RoomLane> : undefined}
      dock={dock}
      over={
        <>
          {menu && (
            <OptionsMenu
              label="Room options"
              title="Launch checklist"
              onClose={() => setMenu(false)}
            >
              <SheetRow icon={PinIcon} title="Unpin" onClick={() => setMenu(false)} />
              <SheetRow icon={ArchiveIcon} title="Archive" onClick={() => setMenu(false)} />
              <SheetRow icon={PencilIcon} title="Rename" onClick={() => setMenu(false)} />
              <SheetRow
                icon={Trash2Icon}
                title="Disband"
                danger
                onClick={() => {
                  setMenu(false)
                  setAsking(true)
                }}
              />
            </OptionsMenu>
          )}
          {asking && (
            <AskOnce
              title="Disband “Launch checklist”?"
              body="The room and its messages go for every member."
              yes="Disband"
              no="Cancel"
              onYes={() => setAsking(false)}
              onNo={() => setAsking(false)}
            />
          )}
        </>
      }
    >
      <div className="mx-auto flex w-full max-w-[672px] flex-col">
        <RoomTranscript
          rows={rows}
          faceOf={(id) => (id ? MEMBERS[id] : undefined)}
          answering={line ? { faces: working, line } : undefined}
          onOpenFile={() => {}}
        />
      </div>
    </Hub>
  )
}
