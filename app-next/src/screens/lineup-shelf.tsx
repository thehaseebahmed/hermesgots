import { PlaceWriterSlots } from "@/components/place-writer"
import { pickFile } from "@/lib/pick-file"
/**
 * Shelf in Lineup: what every host's shelf holds, as one. A host keeps one shelf for all its bots, so
 * only its first bot reads it; the bot on the send button is the one that reads what you save, or
 * answers from its host's shelf.
 */
import { BookmarkIcon, MessageCircleIcon, UploadIcon } from "lucide-react"
import { useMemo, useState, type ReactNode } from "react"

import { hostKeyOf, type Bot } from "@/components/bots"
import {
  Gather,
  LineupWide,
  PlaceBox,
  boardOf,
  type Gathered,
} from "@/components/lineup-gather"
import {
  LineupSub,
  allAway,
  subParts,
  useFaceChoice,
  type LineupPlaceProps,
} from "@/components/lineup-parts"
import { PageTitle } from "@/components/page-frame"
import { filtered, fits, shelfCounts, type ShelfFilter } from "@/components/shelf-data"
import { JustSaved, PickCard, ShelfCard, ShelfFilters, ShelfHome } from "@/components/shelf-parts"
import { useDevice } from "@/components/responsive"
import { StartButton, useStartChoice } from "@/components/start-box"
import { DAY_MS, useShelfPlace, type ShelfBoard } from "./shelf-place"
import { useMinute } from "@/lib/use-minute"

const CHOICES = [
  { id: "ask", label: "Ask", icon: MessageCircleIcon },
  { id: "save", label: "Save", icon: BookmarkIcon },
  { id: "upload", label: "Upload", icon: UploadIcon },
]

interface With {
  /** The first bot of each host, which reads its shelf. */
  readers: Set<string>
  openIn: LineupPlaceProps["openIn"]
}

function ShelfOf({
  bot,
  with: { readers, openIn },
  children,
}: {
  bot: Bot
  with: With
  children: (board: ShelfBoard) => ReactNode
}) {
  const none = () => undefined
  const place = useShelfPlace(bot, {
    onScreen: true,
    homeRow: true,
    lineup: { reads: readers.has(bot.id) },
    onOpen: (id) => id && openIn(bot.id, `shelf/${encodeURIComponent(id)}`),
    onAnswer: (id) => openIn(bot.id, `shelf?ask=${encodeURIComponent(id)}`),
    onChat: none,
    onThread: none,
    onResearch: none,
    onBack: none,
    onSearch: none,
  })
  return children(place.board())
}

export function LineupShelf(props: LineupPlaceProps) {
  const { bots, openIn } = props
  const readers = useMemo(
    () =>
      new Set(
        bots
          .filter((b, i) => bots.findIndex((x) => hostKeyOf(x) === hostKeyOf(b)) === i)
          .map((b) => b.id),
      ),
    [bots],
  )
  return (
    <Gather bots={bots} one={ShelfOf} with={{ readers, openIn }}>
      {(boards) => <Page {...props} boards={boards} />}
    </Gather>
  )
}

function Page({
  bots,
  top,
  slots,
  boards,
  openIn,
}: LineupPlaceProps & { boards: Gathered<ShelfBoard>[] }) {
  const phone = useDevice() === "phone"
  const now = useMinute()
  const [choice, setChoice] = useStartChoice("lineup", "shelf", CHOICES)
  const able = bots.filter((b) => {
    const board = boardOf(boards, b)
    return board?.able && (choice !== "ask" || board.asks || b.presence === "offline")
  })
  const faces = useFaceChoice(able)
  const [text, setText] = useState("")
  const [time, setTime] = useState<number | null>(null)
  const [turn, setTurn] = useState(0)
  const [filter, setFilter] = useState<ShelfFilter>("all")
  const [who, setWho] = useState("all")

  // Two hosts may each use one id, or have a bot of one name, so both are known by their host too.
  const all = boards
    .flatMap(({ bot, board }) =>
      board.items.map((one) => ({
        ...one,
        bot,
        id: one.item.id,
        item: {
          ...one.item,
          id: `${hostKeyOf(bot)}/${one.item.id}`,
          bot: `${hostKeyOf(bot)}/${one.item.bot}`,
        },
      })),
    )
    .toSorted((a, b) => b.at - a.at)
  const byId = new Map(all.map((one) => [one.item.id, one]))
  const items = all.map((one) => one.item)
  const saverNames = new Map(all.map((one) => [one.item.bot, one.saver]))
  const faceOf = (id: string) => {
    const one = byId.get(id)
    return one && bots.find((b) => hostKeyOf(b) === hostKeyOf(one.bot) && b.name === one.saver)
  }
  const { ready, unread } = shelfCounts(items)
  const fit =
    time === null
      ? []
      : fits(
          items,
          time,
          all.filter((one) => one.later).map((one) => one.item.id),
        )
  const picked = fit.length ? fit[turn % fit.length] : undefined
  const just = all
    .filter(
      ({ item, at }) => item.state === "reading" || item.state === "failed" || now - at < DAY_MS,
    )
    .slice(0, 3)
    .map((one) => one.item)
  const settled = boards.every(({ board }) => board.settled)
  const open = (id: string) => {
    const one = byId.get(id)
    if (one) openIn(one.bot.id, `shelf/${encodeURIComponent(one.id)}`)
  }
  /** Its host's shelf is read by its first bot, whichever bot saved to it. */
  const saved = (bot: Bot) => () => {
    setText("")
    for (const one of boards) if (hostKeyOf(one.bot) === hostKeyOf(bot)) one.board.reread()
  }
  const notes = [...new Set(boards.flatMap(({ board }) => board.note ?? []))]

  if (!items.length && allAway(bots))
    return (
      <LineupWide top={top(<PageTitle title="Shelf" sub={<LineupSub bots={bots} parts={[]} />} />)}>
        {null}
      </LineupWide>
    )
  return (
    <>
      <ShelfHome
        inHub
        title="Shelf"
        top={top}
        loading={!settled && !items.length}
        botName="a bot"
        empty={!items.length}
        note={notes[0]}
        lead={subParts(bots, [
          { t: `${ready.length} saved · ` },
          { t: `${unread} unread`, tone: unread ? "info" : undefined },
        ])}
        pick={
          <PickCard
            time={time}
            onTime={(t) => {
              setTime(t)
              setTurn(0)
            }}
            item={picked}
            onStart={() => picked && open(picked.id)}
            onAnother={fit.length > 1 ? () => setTurn((n) => n + 1) : undefined}
            onNotNow={() => picked && byId.get(picked.id)?.notNow()}
          />
        }
        just={<JustSaved items={just} onOpen={open} />}
        filters={
          <ShelfFilters
            items={items}
            phone={phone}
            filter={filter}
            onFilter={setFilter}
            who={who}
            onWho={setWho}
            nameOf={(id) => saverNames.get(id) ?? ""}
          />
        }
        cards={filtered(items, filter, who).map((x) => (
          <ShelfCard
            key={x.id}
            item={x}
            saver={byId.get(x.id)?.saver ?? ""}
            coin={faceOf(x.id)}
            onOpen={() => open(x.id)}
          />
        ))}
      />
      <PlaceWriterSlots slots={slots} enabled={able.length > 0} scope="lineup-shelf" title="Shelf" bot={faces.bot} focus={choice !== "upload"} dock={(launcher) => <>
        {able.length > 0 && (
          <PlaceBox
            faces={faces}
            launcher={launcher}
            choices={CHOICES}
            value={choice}
            onChoice={setChoice}
            text={text}
            onText={setText}
            placeholder={
              choice === "ask"
                ? "Ask what you saved…"
                : choice === "upload"
                  ? "A file, up to 10 MB"
                  : "Paste a link or some words"
            }
            label={
              choice === "ask"
                ? "Ask your shelf"
                : choice === "upload"
                  ? "Upload to Shelf"
                  : "Save to Shelf"
            }
            onSend={(bot, words) => {
              const board = boardOf(boards, bot)
              if (choice === "ask") board?.ask(words, () => setText(""))
              else board?.save(words, saved(bot))
            }}
            tail={
              choice === "upload"
                ? (withBot) => (
                    <StartButton
                      tone="foreground"
                      now
                      onClick={() =>
                        withBot((bot) =>
                          pickFile((file) => boardOf(boards, bot)?.upload(file, saved(bot))),
                        )
                      }
                    >
                      Choose
                    </StartButton>
                  )
                : undefined
            }
          />
        )}
      </>} over={<></>} />
    </>
  )
}
