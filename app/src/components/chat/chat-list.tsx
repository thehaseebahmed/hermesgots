/**
 * A list of chats, drawn as a body: the bar the words are pinned under, the search where the width
 * puts it, the pill row, the rows themselves, the sentence a pill that keeps nothing says, and the
 * foot's shape.
 *
 * What the bar says, where a row's press goes and what the foot starts are the **caller's**: a
 * screen's own words and its own moves are not this body's to word or to place. What is drawn here,
 * so that no second list of the same chats can disagree with the first, is everything a row is
 * drawn by — the search's one field, the order of the pills under it, the order the rows stand in,
 * the sentence an empty pill says, and whether a press replaces the item the list stands beside.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { useLocation } from "react-router"

import { BotChatRow, type ChatRowPress } from "@/components/chat/bot-chat-row"
import { ChatHeader } from "@/components/chat/chat-header"
import { Chip, ChipRow } from "@/components/chip"
import { ItemGroup, RowList } from "@/components/item-list"
import { CHATS_SEARCH_FIELD_ID, ListFoot } from "@/components/list-foot"
import { SearchField } from "@/components/search-field"
import {
  CHAT_FILTERS,
  chatBand,
  chatList,
  emptyOf,
  filterChatRows,
  pinnedBand,
  type BotListRow,
  type ChatClock,
  type ChatFilter,
} from "@/lib/chat-list"
import { useListScroll } from "@/lib/list-scroll"
import { useXLarge } from "@/lib/media"
import { setBackGuard } from "@/lib/native"
import { useNav } from "@/lib/nav"
import { useReadPoint } from "@/lib/read-point"
import { useCanMakeRoom } from "@/lib/room"
import { useNow } from "@/lib/threads"
import { useAllLiveRuns } from "@/lib/waiting"
import { PAGE_BODY } from "@/lib/layout"
import { cn } from "@/lib/utils"

/** A pill as a list holds it: the key it narrows by, its word, and the sentence it keeps nothing by. */
type ChatPill = (typeof CHAT_FILTERS)[number]

export function ChatList({
  title,
  actions,
  pills,
  filter,
  onFilter,
  above,
  group,
  clock = "at",
  listPath,
  press,
  onNewChat,
  onNewRoom,
  rows,
  selected,
  beside,
  scroll,
}: {
  /** The bar's title, which is the screen's own words. */
  title: ReactNode
  /** The control the bar trails, drawn by the screen that knows what it leads to. */
  actions?: ReactNode
  /** The pills this list narrows by, in the order they stand. */
  pills: readonly ChatPill[]
  /** The pill this list is drawn under, and the way the reader presses another. */
  filter: ChatFilter
  onFilter: (filter: ChatFilter) => void
  /** What the screen draws above its rows, under the pills: the Chat list's strip of bots. */
  above?: ReactNode
  /** The heading its rows stand under, in Code's group style; a list that has none draws them bare. */
  group?: string
  /**
   * The clock the rows are ordered by (`ChatClock`): received (`at`) by default, or `latest` for the
   * Chat list, since the chat the reader has just written in is the one they are in.
   */
  clock?: ChatClock
  /**
   * The address this list stands on. A row's press replaces an item already open beside the list
   * rather than stacking a second — two rows of one list are siblings — and the list's own address is
   * where the press is a push instead, so the list stays the rung behind the chat it opens.
   */
  listPath: string
  /**
   * Where a row's press goes, as the caller makes it: its address and the entry it carries. The
   * list says whether the press replaces the item already beside it, since that is the one thing
   * every list of a screen's rows decides the same way.
   */
  press: (row: BotListRow, replace: boolean) => ChatRowPress
  /**
   * The foot's New chat. The Chat list opens New chat's own screen, where the bot is picked above the
   * composer and the first send makes the chat.
   */
  onNewChat?: () => void
  /** New room, where the host advertises rooms: the list's foot offers the start screen. */
  onNewRoom?: () => void
  rows: readonly BotListRow[]
  selected?: string
  /** Whether the list stands beside a chat, which is what its rows' presses turn on. */
  beside?: boolean
  /**
   * The name this list's place is kept under (ADR 0257): one list of chats is the app's, so it never
   * comes back to another list's scroll.
   */
  scroll: string
}) {
  const scroller = useListScroll(scroll)
  const { back } = useNav()
  const { pathname } = useLocation()
  const readPoint = useReadPoint()
  // The press is the app's at its first entry — where this list stands when nothing opened it — and a
  // step back wherever something did, which `back()` answers itself.
  const step = back()
  useEffect(() => setBackGuard(step), [step])
  // The host's answer for each session, read once for the whole list: a run started on another device
  // is in flight here too, and only the poll can say so.
  const runs = useAllLiveRuns()
  // A room is made on a Host that advertises it, so the control is offered only where it can be used
  // — the rule every list of the app's keeps (ADR 0129).
  const canMakeRoom = useCanMakeRoom()
  const now = useNow()
  // From the laptop width up the list has room for the field to stand in the bar, and the foot draws no
  // search at all there: one field, in the one place this width puts it (ADR 0145).
  const wide = useXLarge()
  const [query, setQuery] = useState("")
  // The pill narrows first and the search narrows what it kept, so the two emptinesses stay apart: a pill
  // that holds nothing says its own sentence, and a pill whose rows the words miss says the search's.
  const kept = useMemo(() => filterChatRows(rows, filter, readPoint), [rows, filter, readPoint])
  // The one ladder, read off each row's own state and the host's answer for its run: a pin, what
  // waits on the reader, what runs, then the rest — each band by its clock.
  const shown = useMemo(
    () =>
      chatList(kept, query, clock, (row) =>
        pinnedBand(row.pinned, chatBand(row, row.session ? runs[row.session] : undefined)),
      ),
    [kept, query, clock, runs],
  )
  const empty = kept.length === 0 ? emptyOf(filter) : shown.length === 0 ? "No chats match." : null

  // A row opens its conversation over this list: a push from the list's own screen, so the list stays
  // the rung behind it. Where an item already stands beside the list the press replaces it instead —
  // two rows of one list are siblings, not steps, so back from the second is still the list.
  const replace = Boolean(beside) && pathname !== listPath

  /**
   * One row of the list. Every row here is a sibling of the list's: a chat and a room alike open
   * above it, and take the place of one already open beside it.
   */
  const draw = (row: BotListRow) => (
    <li key={row.id}>
      <BotChatRow
        row={row}
        now={now}
        readPoint={readPoint(row.id)}
        selected={row.id === selected}
        live={row.session ? runs[row.session] : undefined}
        link={press(row, replace)}
      />
    </li>
  )

  return (
    <div ref={scroller} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <ChatHeader
        pinned
        heading
        // The bar names the list itself, so it draws no bot head.
        title={title}
        actions={actions}
        // The pills are pinned with the bar, in the slot the routines page fills with its state chips, so
        // a long list is filtered without scrolling back up to reach them (ADR 0145).
        below={
          <div className="flex flex-col gap-2">
            {wide && (
              <SearchField
                id={CHATS_SEARCH_FIELD_ID}
                value={query}
                onChange={setQuery}
                label="Search chats"
              />
            )}
            <ChipRow label="Filter chats">
              {pills.map(({ key, label }) => (
                <Chip key={key} active={filter === key} onClick={() => onFilter(key)}>
                  {label}
                </Chip>
              ))}
            </ChipRow>
          </div>
        }
      />

      <div
        className={cn(
          PAGE_BODY,
          "flex flex-col gap-4 pt-2 pb-[max(2rem,env(safe-area-inset-bottom))]",
        )}
      >
        {above}
        {empty && <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p>}

        {shown.length > 0 &&
          (group ? (
            // The rows wear the same slot whether or not a heading names them.
            <ItemGroup group={{ label: group, items: shown }} listSlot="chat-rows">
              {shown.map(draw)}
            </ItemGroup>
          ) : (
            <RowList data-slot="chat-rows">{shown.map(draw)}</RowList>
          ))}
      </div>

      <ListFoot
        canMakeRoom={canMakeRoom}
        searchable={!wide}
        query={query}
        onQueryChange={setQuery}
        onNewChat={onNewChat ? () => void onNewChat() : undefined}
        onNewRoom={onNewRoom}
      />
    </div>
  )
}
