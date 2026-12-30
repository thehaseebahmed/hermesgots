import { memo, useEffect, useMemo, useRef, useState } from "react"
import { useLocation, useNavigate } from "react-router"
import { useLiveQuery } from "dexie-react-hooks"
import { Trash2Icon, UsersIcon } from "lucide-react"

import { Bot } from "@/components/bot"
import { ChatHeader } from "@/components/chat/chat-header"
import { ChatMenu, type ConversationEnding } from "@/components/chat/chat-menu"
import { ChatSettings, ChatTitlePress } from "@/components/chat/chat-settings"
import { Composer } from "@/components/chat/composer"
import { Markdown } from "@/components/chat/markdown"
import { SystemLine } from "@/components/chat/system-line"
import { UserBubble } from "@/components/chat/user-bubble"
import { HeadMark } from "@/components/head-mark"
import { RoomWaiting } from "@/components/room/room-waiting"
import { ROOM_CELL, RoomRowMedia } from "@/components/room/room-media"
import { Banner } from "@/components/banner"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import {
  MessageScroller,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import { Spinner } from "@/components/ui/spinner"
import { ROOM_MAX_ATTACHMENTS } from "@/lib/attachment-caps"
import { chatOwner } from "@/lib/chat-owner"
import { serverConfig } from "@/lib/connection"
import { usePluginFeatureOn } from "@/lib/features"
import { useChatLead } from "@/lib/chat-lead"
import { laneState } from "@/lib/lane"
import { useNav } from "@/lib/nav"
import { useChatsPane } from "@/lib/pane"
import { AttachmentError } from "@/lib/send-turn"
import { tell } from "@/lib/tell"
import type { HermesConfig } from "@/lib/hermes"
import {
  DEFAULT_SETTINGS,
  db,
  getSettings,
  type Attachment,
  type Profile,
  type RoomMember,
} from "@/lib/db"
import { COLUMN, REPLY_EDGE, REPLY_TEXT, THREAD_GUTTER } from "@/lib/layout"
import { seatedLine } from "@/lib/room-seats"
import { useRoom } from "@/lib/room"
import { disbandRoomNow } from "@/lib/room-writes"
import { memberLabel, roomBlocks, type RoomRow } from "@/lib/room-log"
import { botsByProfile, roomMembersLine, roomName } from "@/lib/rooms"
import { cn } from "@/lib/utils"

/**
 * A room's screen: the Host's transcript with each member's name and picture, the who-is-working
 * line while a round runs, and a composer that appends one message (ADR 0116, ADR 0117).
 *
 * The room is not a session, so nothing here is a tool row or a thinking row: what the members did
 * with a message is theirs, and a room draws what they said (Q7). It is reached at the chat's own
 * address, chosen by the row — a room is a chat-shaped thing to a reader, and back, deep links and
 * the sidebar's highlight already work there.
 */
export function RoomChat({ id, slot }: { id: string; slot?: string }) {
  const chat = useLiveQuery(() => db.conversations.get(id), [id])
  const bots = useLiveQuery(() => db.profiles.toArray(), [])
  const sendOnEnter = useLiveQuery(
    async () => (await getSettings()).sendOnEnter ?? DEFAULT_SETTINGS.sendOnEnter,
    [],
  )
  const seated = useMemo(() => new Map((bots ?? []).map((bot) => [bot.id, bot])), [bots])
  // The member that answers for the room: one of its roster this device holds, so a room no member
  // of ours can reach still draws, read-only (ADR 0115).
  const answerer = useMemo(() => (chat ? chatOwner(chat, seated).bot : undefined), [chat, seated])
  const { live, rows, send, approve, answer, stop } = useRoom(chat, answerer)
  const { root } = useNav()
  const location = useLocation()
  const navigate = useNavigate()
  // The bot that carries this room's way back: an older build's history entry may name the bot the
  // row was opened from in the address's state, else the bot that carries the room onto this device.
  // A room is no bot's chat (`listsAsChat`), so the shell asks the Chat lane to fit it beside.
  const carrier = (location.state as { bot?: string } | null)?.bot ?? chat?.profileId
  const chatsPane = useChatsPane()
  const lead = useChatLead({
    listed: Boolean(carrier),
    beside: Boolean(chatsPane),
  })
  // A room's row going while the room is open — a disband on another device, or a merge landing
  // first — leaves to the list: the chat screen's own "gone" state would draw an empty chat for a
  // room nothing owns any more.
  const held = useRef(false)
  useEffect(() => {
    if (chat?.room) held.current = true
    else if (held.current) root("/")
  }, [chat, root])
  const connection = useMemo(() => serverConfig(answerer), [answerer])
  // A refused send goes back into the field, the way a chat's does: what the Host would not take is
  // the user's words. A file the Host won't take is marked on its own tile and said in a toast by
  // the composer; anything else it refused about the message is said here, so no banner is needed.
  const write = async (text: string, files: Attachment[] = []) => {
    try {
      await send(text, files)
    } catch (error) {
      if (!(error instanceof AttachmentError))
        tell.error(
          error instanceof Error && error.message
            ? error.message
            : "The room didn't take that message.",
        )
      throw error
    }
  }

  // A room made a moment ago hands its first message over through the address (ADR 0125): the room
  // did not exist when the user typed it, so the screen that made it could not send it. The state is
  // cleared first, so a reload of this address never sends it twice — all but the lane a start from
  // Home named, which is what keeps the tree beside the room (ADR 0236).
  const handed = (
    location.state as {
      first?: { text: string; attachments?: Attachment[]; seated?: string[] }
    } | null
  )?.first
  // A create that had to add a profile to this Host's roster says so once, on the room it made: the
  // words belong to the making, and the address it came on is cleared below (ADR 0129).
  const [wasSeated] = useState(() => seatedLine(handed?.seated))
  const sentFirst = useRef(false)
  useEffect(() => {
    if (!handed || sentFirst.current || !answerer || live.canSend === false) return
    sentFirst.current = true
    navigate(location.pathname, { replace: true, state: laneState(location.state) })
    void write(handed.text, handed.attachments ?? []).catch(() => undefined)
  }, [handed, answerer, live.canSend])
  // A message's files are the Host's room store's, and the row that carries them is drawn only where
  // the Host advertises the store: an older plugin's room is words alone.
  const canMedia = usePluginFeatureOn(answerer, "room_media")
  // A question card is drawn only where the Host declares it can be answered: `rooms_questions` is
  // the row whose absence says the pairing can't be made (rooms.py, ADR 0118).
  const asksQuestions = usePluginFeatureOn(answerer, "rooms_questions")
  // A member's picture is the bot seated at its profile on the room's own Host, which is the same
  // seat the answerer came from: a profile name is unique on its Host, not across a device's bots.
  const pictures = useMemo(
    () => botsByProfile(bots ?? [], chat ? seated.get(chat.profileId) : undefined),
    [bots, chat, seated],
  )
  const byMember = useMemo(
    () => new Map(live.members.map((member) => [member.memberId, member])),
    [live.members],
  )
  // The row is the Host's own record — a write's answer or the projection — so it is read first: a
  // rename the user just made is on the row before the room's next read names it (ADR 0123).
  const name = roomName(chat, live.name)
  // The roster the bar draws: the Host's read where it has one, and the record's seats until it does,
  // so a room opened cold never shows a bar with no one in it.
  const seats = useMemo(
    () => (live.members.length ? live.members : (chat?.room?.members ?? [])),
    [live.members, chat],
  )
  const membersLine = seats.length ? roomMembersLine({ id, members: seats }) : ""
  // The press the room's name answers opens the one Edit sheet — its name through the Host — and the
  // bar trails the `…` every conversation's does: its pin and its archive as the reader's own marks,
  // carried to them as a record of their own (ADR 0157), then the disband, which is the Host's write
  // and offered only where the Host can make it. No context ring follows: a room runs no model call of
  // its own (ADR 0153).
  const [settingsOpen, setSettingsOpen] = useState(false)
  const canWrite = usePluginFeatureOn(answerer, "rooms_write")
  const actions = chat && (
    <ChatMenu
      chat={chat}
      ending={answerer && canWrite ? disbandEnding(answerer, chat.id) : undefined}
      onArchived={lead.stepBack}
    />
  )

  return (
    <div data-slot="chat-pane" data-pane={slot} className="relative flex min-h-0 flex-1 flex-col">
      <ChatHeader
        title={<ChatTitlePress title={name} open={settingsOpen} />}
        onTitlePress={() => setSettingsOpen(true)}
        line={membersLine ? { words: membersLine } : undefined}
        // The bar wears the app's own room glyph, in the disc a project's bar wears its own, rather than
        // the cluster the room's row draws: a bar is one screen's, and the line under the title names the
        // members anyway (ADR 0216).
        head={
          lead.besideList ? undefined : (
            <HeadMark name="room">
              <UsersIcon className="size-5" />
            </HeadMark>
          )
        }
        leading={lead.leading}
        actions={actions}
      />
      <MessageScrollerProvider autoScroll defaultScrollPosition="end">
        <MessageScroller className="flex-1">
          <MessageScrollerViewport aria-label="Room messages">
            <MessageScrollerContent className={cn("w-full gap-6 pt-32 pb-6", THREAD_GUTTER)}>
              {wasSeated && (
                // A sentence about the room itself rather than anyone in it, so it stands across the
                // thread, centred, where a member's words never do.
                <p
                  data-slot="room-seated"
                  className="px-3.5 text-center text-sm text-muted-foreground"
                >
                  {wasSeated}
                </p>
              )}
              {roomBlocks(rows).map((block) =>
                block.kind === "notices" ? (
                  // One block for the notices that fell together: a thread's gap is a message apart,
                  // and two lines the Host said in a row are one thought.
                  <MessageScrollerItem
                    key={`notices-${block.rows[0].seq}`}
                    data-slot="room-row"
                    data-kind="notice"
                    className={REPLY_EDGE}
                  >
                    <div data-slot="room-notices" className="flex flex-col items-center gap-0.5">
                      {block.rows.map((row) => (
                        <SystemLine key={row.seq} className="min-h-0 py-0 text-center">
                          {row.text}
                        </SystemLine>
                      ))}
                    </div>
                  </MessageScrollerItem>
                ) : (
                  <MessageScrollerItem
                    key={block.row.seq}
                    data-slot="room-row"
                    data-kind={block.row.kind}
                    className={REPLY_EDGE}
                  >
                    <RoomRowView
                      row={block.row}
                      roomId={id}
                      member={block.row.memberId ? byMember.get(block.row.memberId) : undefined}
                      bots={pictures}
                      connection={connection}
                      canMedia={canMedia}
                    />
                  </MessageScrollerItem>
                ),
              )}
              {live.working && (
                // The who-is-working line is the app's, not the room's: it stands on the same edge
                // every other screen puts its status line on, left, not across the thread.
                <div
                  role="status"
                  data-slot="room-working"
                  className={cn(
                    REPLY_EDGE,
                    "flex items-center gap-2 text-sm text-muted-foreground",
                  )}
                >
                  <Spinner className="size-4 text-info" />
                  {live.working}
                </div>
              )}
            </MessageScrollerContent>
          </MessageScrollerViewport>
        </MessageScroller>
      </MessageScrollerProvider>
      {(live.refused ?? live.error) && (
        // A refused send is a toast (and a refused file its own red tile), so what stands here is
        // the two things no toast says: a read that failed, and an answer or a stop the Host
        // refused. A toast clears it as well as the composer, so the two never sit on each other.
        <div className={cn(COLUMN, "px-3 pb-2 sm:px-4")} role="alert" data-toast-above>
          <Banner tone="error">{live.refused ?? live.error}</Banner>
        </div>
      )}
      <RoomWaiting
        roomId={id}
        members={live.members}
        waiting={
          asksQuestions ? live.waiting : live.waiting.filter((one) => one.kind === "approval")
        }
        asking={live.asking}
        onApprove={approve}
        onAnswer={answer}
        composer={
          <Composer
            plain
            // Stop takes Send's place while a round runs and the field is empty, which is the one
            // place a room's Stop can be: the Host's own control, with nothing typed over it.
            busy={Boolean(live.working) && Boolean(answerer && live.canStop)}
            connection={connection}
            botName={answerer?.name ?? "Hermes"}
            draftKey={`room-${id}`}
            // No answerer, no send: a room whose members this device holds no bot for still draws,
            // and every message to it could only come back refused (ADR 0115).
            disabled={!answerer || live.canSend === false}
            // A file is the Host's room store's, so it is offered only where the Host has one.
            files={canMedia}
            filesFeature={canMedia ? "yes" : "no"}
            // The Host caps a room's message at eight, so a ninth is refused here rather than after
            // every file had gone up and the send had failed.
            maxAttachments={ROOM_MAX_ATTACHMENTS}
            // A room's photo is a file the Host stores, never an inline image part.
            imagesAvailable={false}
            placeholder={
              answerer && live.canSend !== false
                ? "Message the room…"
                : "This room can't be written to"
            }
            sendOnEnter={sendOnEnter ?? DEFAULT_SETTINGS.sendOnEnter}
            onSend={write}
            onQueue={write}
            onStop={stop}
          />
        }
      />
      {chat && (
        <ChatSettings
          chat={chat}
          answerer={answerer}
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
        />
      )}
    </div>
  )
}

/**
 * A room's ending, as its bar's `…` offers it and as its sheet asked it: the disband is the Host's own
 * write, and the id the question opened under is the whole of what makes a retry after a dropped
 * answer the same stop (ADR 0123).
 */
function disbandEnding(bot: Profile, roomId: string): ConversationEnding {
  return {
    label: "Disband",
    icon: Trash2Icon,
    ask: "Disband this room?",
    description: "The room is gone for every device. This can't be undone.",
    confirmLabel: "Disband",
    write: (questionId) => disbandRoomNow(bot, roomId, questionId),
  }
}

/** One row: the user's words on the right, a member's reply on the left with its name and picture. */
const RoomRowView = memo(function RoomRowView({
  row,
  roomId,
  member,
  bots,
  connection,
  canMedia,
}: {
  row: RoomRow
  roomId: string
  member?: RoomMember
  bots: Map<string, Profile>
  /** The room's Host, as its answerer's connection names it: what a file's address is signed by. */
  connection: HermesConfig
  /** Whether the Host advertises its room store: a room from an older plugin carries words alone. */
  canMedia: boolean
}) {
  const files = canMedia && row.attachments?.length ? row.attachments : undefined
  // A message's files are one block, drawn above its words on the row's own edge: the user's on
  // theirs, a member's under its name.
  const media = files && (
    <RoomRowMedia
      roomId={roomId}
      eventId={row.eventId}
      attachments={files}
      config={connection}
      align={row.kind === "user" ? "end" : "start"}
      // A room's files are one size whichever side sent them: a reply's bubble fits what it holds, so a
      // cell inside it can be no share of a row, and a reader's own message drawn at a share would put
      // two sizes of the same photo in one thread.
      width={ROOM_CELL}
    />
  )
  if (row.kind === "user") {
    // A sent file sits above the words, on the reader's own edge, as a chat's sent media does.
    return (
      <div className="flex flex-col items-end gap-2">
        {media}
        {row.text.trim() && <UserBubble className="ml-auto">{row.text}</UserBubble>}
      </div>
    )
  }
  const bot = member?.profile ? bots.get(member.profile) : undefined
  const spoken = row.name || (member ? memberLabel(member) : "")
  // A reply is a message a room shows, so its files are inside it, under the name, as a message's
  // words are: a row is the bubble, and nothing stands outside it but the bot's picture. The bubble
  // fits what it holds rather than taking the column, so a photo sits in the box it needs and no grey
  // stands beside it; a cell carries a width of its own (`ROOM_CELL`) because a share of a box whose
  // width its text decides is no width at all.
  const shown = Boolean(media) || Boolean(row.text.trim())
  return (
    // A room is several bots' words, so each reply says who speaks: its bot's picture in the row's
    // own left column — level with the name that opens the bubble, not with the bubble's foot, which
    // is where it used to sit — then the name and what was said inside the bubble. A chat, one bot
    // throughout, needs neither. The picture takes a chat's 32px, since several of them name several
    // speakers in one thread.
    <div data-slot="message" className="flex min-w-0 gap-2">
      {(bot || spoken) && (
        <div data-slot="room-picture" className="flex shrink-0 items-start pt-1">
          {bot ? (
            <Bot id={bot.botId} className="size-8" />
          ) : (
            <span
              aria-hidden
              className="flex size-8 items-center justify-center rounded-full bg-muted text-xs font-medium"
            >
              {(spoken || "?").slice(0, 1).toUpperCase()}
            </span>
          )}
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        {shown && (
          // A room groups several speakers, so a reply keeps a bubble of its own — but on the app's
          // muted wash rather than the room's own background, and at the size a chat's reply is drawn,
          // so a room reads at the measure a chat does (ADR 0083's text, `REPLY_TEXT`).
          <Bubble variant="muted" align="start" className="max-w-full">
            <BubbleContent className={cn(REPLY_TEXT, "px-4 py-2.5")}>
              {spoken && (
                <div data-slot="room-sender" className="min-w-0 truncate text-[13px] font-semibold">
                  {spoken}
                </div>
              )}
              {media}
              {row.text.trim() && <Markdown tone="fill">{row.text}</Markdown>}
            </BubbleContent>
          </Bubble>
        )}
      </div>
    </div>
  )
})
