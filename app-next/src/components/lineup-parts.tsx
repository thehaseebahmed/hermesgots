/** What Lineup's pages share: the title's bar, the line under it, and the bots a box offers. */
import { useMemo, type ReactNode } from "react"

import { useRecentBots } from "@/lib/hub-bots"
import { fanOrder, pickBot, usePicks } from "@/lib/layout-choice"
import type { Bot } from "./bots"
import type { Slots } from "./lineup-gather"
import type { FaceChoice } from "./use-send-face"
import { LeadParts, type Tone } from "./work-marks"

type LeadPart = { t: string; tone?: Tone }

/** What Lineup hands each of its places. */
export interface LineupPlaceProps {
  bots: Bot[]
  /** The page's title in its bar, with the menu and search beside it on a phone. */
  /** `end` stands in search's place on a page with a search of its own. */
  top: (title: ReactNode, end?: ReactNode) => ReactNode
  slots: Slots
  /** Opens something of one bot's, in that bot's own screens. */
  openIn: (bot: string, path: string, state?: unknown) => void
  /** Opens a page of the place's own, under `/all`. */
  onVisit: (path: string, how?: { replace?: boolean }) => void
  /** Leaves a page of the place's own. */
  onBack: () => void
}

/** The bots a box can send to, the last picked first, and the one it points at now. */
// oxlint-disable-next-line react/only-export-components
export function useFaceChoice(bots: Bot[]): FaceChoice {
  const picks = usePicks()
  const recent = useRecentBots()
  return useMemo(() => {
    const ordered = fanOrder(bots, picks, recent)
    // The last picked of these: a project's box offers its own bots, not the last one picked anywhere.
    const bot = ordered.find((b) => picks.includes(b.id))
    return { bots: ordered, bot, onPick: (b) => pickBot(b.id) }
  }, [bots, picks, recent])
}

/**
 * A page's second line: its own counts, then whose host is away. With every host away the counts
 * are guesses, so it says only that.
 */
// oxlint-disable-next-line react/only-export-components
export function subParts(bots: Bot[], parts: LeadPart[]): LeadPart[] {
  const away = bots.filter((b) => b.presence === "offline")
  if (allAway(bots)) return [{ t: "All bots are offline" }]
  const hosts = [...new Set(away.map((b) => b.host))]
  if (!hosts.length) return parts
  const said = hosts.length === 1 ? `${hosts[0]} is offline` : `${hosts.length} hosts are offline`
  return [...parts, { t: parts.length ? ` · ${said}` : said }]
}

/** Every host is away, so a place with nothing kept to show can't say it is empty. */
// oxlint-disable-next-line react/only-export-components
export const allAway = (bots: Bot[]) =>
  bots.length > 0 && bots.every((b) => b.presence === "offline")

export function LineupSub({ bots, parts }: { bots: Bot[]; parts: LeadPart[] }) {
  return <LeadParts parts={subParts(bots, parts)} />
}

/** The counts of rows that wait on you and that are being worked on, as every page leads with. */
// oxlint-disable-next-line react/only-export-components
export function liveParts(waits: number, works: number): { t: string; tone?: Tone }[] {
  if (!waits && !works) return [{ t: "Nothing needs you" }]
  return [
    ...(waits
      ? [{ t: `${waits} ${waits === 1 ? "needs" : "need"} you`, tone: "info" as const }]
      : []),
    ...(waits && works ? [{ t: ", " }] : []),
    ...(works ? [{ t: `${works} working`, tone: "green" as const }] : []),
  ]
}

/** A page's column on a wide screen, and the phone's plain one, with the title at its head. */
export function LineupPage({ top, children }: { top: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-[672px] flex-col gap-3">
      {top}
      {children}
    </div>
  )
}
