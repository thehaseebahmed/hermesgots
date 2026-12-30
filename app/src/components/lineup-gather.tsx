/**
 * How a Lineup place shows every bot's board as one. Each bot's own place hook runs in a part of its
 * own (`Gather`), so a card's buttons do exactly what they do on that bot's screen, and one host that
 * is away holds up no other. The page then draws the parts together, once for each thing.
 */
import { Fragment, useState, type ComponentType, type ReactNode } from "react"
import { createPortal } from "react-dom"

import { cn } from "@/lib/utils"
import { hostKeyOf, type Bot } from "./bots"
import { useDevice } from "./responsive"
import { StartBox, type StartBoxProps } from "./start-box"
import { useSendFace, type FaceChoice, type FanFor } from "./use-send-face"

/** One bot's board, as its place answered it. */
export interface Gathered<B> {
  bot: Bot
  board: B
}

/** A card or row of one bot's, with what it is sorted by. */
export interface Part {
  key: string
  at: number
  node: ReactNode
}

/** Runs one bot's place and hands its board on. */
export type BoardOf<B, W> = ComponentType<{
  bot: Bot
  with: W
  children: (board: B) => ReactNode
}>

/** Runs `one` for every bot, a part inside the next, and draws `children` with all their boards. */
export function Gather<B, W>({
  bots,
  one: One,
  with: shared,
  got = [],
  children,
}: {
  bots: Bot[]
  one: BoardOf<B, W>
  with: W
  got?: Gathered<B>[]
  children: (boards: Gathered<B>[]) => ReactNode
}) {
  const [bot, ...rest] = bots
  if (!bot) return children(got)
  return (
    <One key={bot.id} bot={bot} with={shared}>
      {(board) => (
        <Gather bots={rest} one={One} with={shared} got={[...got, { bot, board }]}>
          {children}
        </Gather>
      )}
    </One>
  )
}

/** Every bot's parts of one band in one order. A thing two bots on a host both list shows once. */
// oxlint-disable-next-line react/only-export-components
export function together<B, P extends Part>(
  boards: Gathered<B>[],
  pick: (board: B) => readonly P[],
  order: "soonest" | "newest" = "newest",
): P[] {
  const seen = new Set<string>()
  return boards
    .flatMap(({ bot, board }) =>
      pick(board).map((p) => ({ ...p, key: `${hostKeyOf(bot)}/${p.key}` })),
    )
    .filter((p) => !seen.has(p.key) && seen.add(p.key))
    .sort((a, b) => (order === "newest" ? b.at - a.at : a.at - b.at))
}

/** Draws a part, for a list's `map` or its render function. */
// oxlint-disable-next-line react/only-export-components
export const drawn = (part: Part) => <Fragment key={part.key}>{part.node}</Fragment>

// oxlint-disable-next-line react/only-export-components
export const boardOf = <B,>(boards: Gathered<B>[], bot: Bot): B | undefined =>
  boards.find((one) => one.bot.id === bot.id)?.board

/** Where a gathered page puts its box and its sheets: the hub's own dock and layer above it. */
export interface Slots {
  dock: HTMLElement | null
  over: HTMLElement | null
}

export function InSlot({ slot, children }: { slot: HTMLElement | null; children: ReactNode }) {
  return slot && createPortal(children, slot)
}

/** A page as wide as its cards need, with the title at its head. */
export function LineupWide({
  top,
  narrow,
  children,
}: {
  top: ReactNode
  /** A list rather than cards: the column every list reads in. */
  narrow?: boolean
  children: ReactNode
}) {
  const phone = useDevice() === "phone"
  return (
    <div
      className={cn(
        "flex flex-col gap-6",
        phone ? "pb-6" : "mx-auto w-full px-7 pt-7 pb-8",
        !phone && (narrow ? "max-w-[728px]" : "max-w-[1120px]"),
      )}
    >
      {top}
      {children}
    </div>
  )
}

/** A place's box in Lineup: words, and a send button that is the bot they go to. */
export function PlaceBox({
  faces,
  onSend,
  tail,
  ...box
}: Omit<StartBoxProps, "onSend" | "after" | "menu" | "edge"> & {
  faces: FaceChoice
  onSend: (bot: Bot, words: string) => void
  /** A second way in, such as a routine's form: handed what asks for a bot, then opens on it. */
  tail?: (withBot: (go: (bot: Bot) => void) => void) => ReactNode
}) {
  const face = useSendFace(faces)
  const [waiting, setWaiting] = useState<{ go: (bot: Bot) => void }>()
  const words = box.text.trim()
  const onPicked = (bot: Bot, why: FanFor) => {
    if (why === "which") waiting?.go(bot)
    else if (words) onSend(bot, words)
  }
  const send = () => {
    if (!words) return
    if (!faces.bot) return face.openFan("send")
    if (!face.offline) onSend(faces.bot, words)
  }
  const withBot = (go: (bot: Bot) => void) => {
    if (faces.bot && !face.offline) return go(faces.bot)
    setWaiting({ go })
    face.openFan("which")
  }
  return face.wrap(
    <StartBox
      {...box}
      onSend={send}
      edge={face.edge}
      menu={face.menu(onPicked)}
      after={(typed) => (
        <>
          {tail?.(withBot)}
          {face.face(typed, onPicked)}
        </>
      )}
    />,
  )
}
