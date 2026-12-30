import { PlaceWriterSlots } from "@/components/place-writer"
/**
 * Canvas in Lineup: every bot's canvases, each as its card or its widget, wearing its bot's face.
 * The bot on the send button makes the next one.
 */
import { PlusIcon } from "lucide-react"
import { Fragment, useRef, useState, type ReactNode } from "react"

import { stage, type Staged } from "@/chat-next/attach"
import type { Bot } from "@/components/bots"
import { STARTERS, leadParts, shownCanvases } from "@/components/canvas-data"
import { CanvasHome, CanvasStartSheet } from "@/components/canvas-pages"
import {
  Gather,
  LineupWide,
  PlaceBox,
  boardOf,
  together,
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
import { Presence } from "@/components/presence"
import { useStartChoice } from "@/components/start-box"
import { useCanvasOrder } from "@/lib/canvas-order"
import { tell } from "@/lib/tell"
import { CANVAS_CHOICES, useCanvasPlace, type CanvasBoard } from "./canvas-place"
import { play } from "@/lib/sounds"

interface With {
  openIn: LineupPlaceProps["openIn"]
}

function CanvasOf({
  bot,
  with: { openIn },
  children,
}: {
  bot: Bot
  with: With
  children: (board: CanvasBoard) => ReactNode
}) {
  const none = () => undefined
  const place = useCanvasPlace(bot, {
    onScreen: true,
    homeRow: true,
    lineup: true,
    onOpen: (id) => id && openIn(bot.id, `canvas/${encodeURIComponent(id)}`),
    onBack: none,
    onSearch: none,
  })
  return children(place.handOn())
}

export function LineupCanvas(props: LineupPlaceProps) {
  return (
    <Gather bots={props.bots} one={CanvasOf} with={{ openIn: props.openIn }}>
      {(boards) => <Page {...props} boards={boards} />}
    </Gather>
  )
}

function Page({
  bots,
  top,
  slots,
  boards,
}: LineupPlaceProps & { boards: Gathered<CanvasBoard>[] }) {
  const order = useCanvasOrder()
  const able = bots.filter((b) => boardOf(boards, b)?.able)
  const faces = useFaceChoice(able)
  const [kind, setKind] = useStartChoice("lineup", "canvas", CANVAS_CHOICES)
  const [text, setText] = useState("")
  const [files, setFiles] = useState<Staged[]>([])
  const [sheet, setSheet] = useState<"" | "start">("")
  const picker = useRef<HTMLInputElement>(null)
  const addFiles = (picked: File[]) => {
    const next = stage(files, picked)
    setFiles(next.staged)
    for (const refusal of next.refusals) tell(refusal, "warning")
    if (next.staged.length > files.length) play("add")
  }

  const cards = together(boards, (b) => b.cards)
  const nodes = new Map(cards.map((c) => [c.canvas, c.node]))
  const views = cards.map((c) => c.canvas)
  const settled = boards.every(({ board }) => board.settled)

  if (!views.length && allAway(bots))
    return (
      <LineupWide
        top={top(<PageTitle title="Canvas" sub={<LineupSub bots={bots} parts={[]} />} />)}
      >
        {null}
      </LineupWide>
    )
  return (
    <>
      <CanvasHome
        inHub
        title="Canvas"
        top={top}
        botName="a bot"
        loading={!settled && !views.length}
        lead={subParts(bots, leadParts(views))}
        cards={shownCanvases(views, order).map((c) => (
          <Fragment key={`${c.bot}/${c.id}`}>{nodes.get(c)}</Fragment>
        ))}
        empty={!views.length}
      />
      <PlaceWriterSlots slots={slots} enabled={able.length > 0} scope="lineup-canvas" title="Canvas" bot={faces.bot} dock={(launcher) => <>
        {able.length > 0 && (
          <PlaceBox
            faces={faces}
            launcher={launcher}
            choices={CANVAS_CHOICES}
            value={kind}
            onChoice={setKind}
            text={text}
            onText={setText}
            onPasteFiles={addFiles}
            placeholder={kind === "widget" ? "What should the widget show?" : "Make something…"}
            label={kind === "widget" ? "Start a widget" : "Make something…"}
            files={files.map(({ id, file }) => ({
              name: file.name,
              onRemove: () => setFiles((all) => all.filter((one) => one.id !== id)),
            }))}
            before={
              <button
                type="button"
                aria-label="Add files"
                aria-haspopup="dialog"
                aria-expanded={sheet === "start" || undefined}
                onClick={() => setSheet("start")}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
              >
                <PlusIcon className="size-5" />
              </button>
            }
            onSend={(bot, words) =>
              boardOf(boards, bot)?.make(words, kind, files, () => {
                setText("")
                setFiles([])
              })
            }
          />
        )}
      </>} over={<>
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const picked = [...(e.target.files ?? [])]
            e.target.value = ""
            if (picked.length) addFiles(picked)
          }}
        />
        <Presence>
          {sheet === "start" && (
            <CanvasStartSheet
              key="start"
              ideas={STARTERS}
              onFiles={() => {
                setSheet("")
                picker.current?.click()
              }}
              onIdea={(words) => {
                setText(words)
                setSheet("")
              }}
              onClose={() => setSheet("")}
            />
          )}
        </Presence>
        {boards.map(({ bot, board }) => (
          <Fragment key={bot.id}>{board.over}</Fragment>
        ))}
      </>} />

    </>
  )
}
