import { PlaceWriterSlots } from "@/components/place-writer"
/**
 * Research in Lineup: every bot's missions together, what needs you first, each naming its bot. The
 * box picks a kind, and the bot on the send button runs it.
 */
import { TelescopeIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { Skeleton } from "@/components/skeleton"
import type { Bot } from "@/components/bots"
import {
  Gather,
  LineupWide,
  PlaceBox,
  boardOf,
  drawn,
  together,
  type Gathered,
} from "@/components/lineup-gather"
import { allAway, LineupSub, useFaceChoice, type LineupPlaceProps } from "@/components/lineup-parts"
import { PageTitle, SectionHead } from "@/components/page-frame"
import { KINDS } from "@/components/research-data"
import { useDevice } from "@/components/responsive"
import { SelectionScope, useDeleteBar, useSelection, type Selection } from "@/components/selection"
import { EmptyState, FilterChips, type Tone } from "@/components/work-marks"
import type { Kind } from "@/lib/research-plan"
import { cn } from "@/lib/utils"
import {
  KIND_CHOICES,
  RESEARCH_CHIPS,
  useKindChoice,
  useResearchPlace,
  type ResearchBoard,
} from "./research-place"

const GROUPS = [
  ["week", "This week"],
  ["earlier", "Earlier"],
] as const

function ResearchOf({
  bot,
  with: openIn,
  children,
}: {
  bot: Bot
  with: LineupPlaceProps["openIn"]
  children: (board: ResearchBoard) => ReactNode
}) {
  const none = () => undefined
  const place = useResearchPlace(bot, {
    onScreen: true,
    homeRow: true,
    lineup: true,
    onOpen: (id) => id && openIn(bot.id, `research/${encodeURIComponent(id)}`),
    onBack: none,
    onSearch: none,
  })
  return children(place.board())
}

export function LineupResearch(props: LineupPlaceProps) {
  const sel = useSelection()
  return (
    <SelectionScope value={sel}>
      <Gather bots={props.bots} one={ResearchOf} with={props.openIn}>
        {(boards) => <Page {...props} boards={boards} sel={sel} />}
      </Gather>
    </SelectionScope>
  )
}

function Page({
  bots,
  top,
  slots,
  boards,
  sel,
}: LineupPlaceProps & { boards: Gathered<ResearchBoard>[]; sel: Selection }) {
  const device = useDevice()
  const picking = useDeleteBar(
    sel,
    new Map(boards.map(({ bot, board }) => [bot.id, board.remove])),
    {
      one: "mission",
      body: "Their write-ups and sources go too, and any links to them stop working.",
    },
  )
  const [chip, setChip] = useState<"all" | Kind>("all")
  const [kind, setKind] = useKindChoice("lineup")
  const [ask, setAsk] = useState("")
  const able = bots.filter((b) => boardOf(boards, b)?.able)
  const faces = useFaceChoice(able)

  const needs = together(boards, (b) => b.needs)
  const working = together(boards, (b) => b.working)
  const done = together(boards, (b) => b.done)
  const groups = GROUPS.map(([group, name]) => ({
    name,
    cards: together(boards, (b) =>
      b.done.filter((c) => c.group === group && (chip === "all" || c.kind === chip)),
    ),
  })).filter((g) => g.cards.length)
  const settled = boards.every(({ board }) => board.settled)

  const lead: { t: string; tone?: Tone }[] =
    !needs.length && !working.length
      ? !settled
        ? []
        : done.length
          ? [{ t: "Nothing waiting on you", tone: "green" }]
          : [{ t: "Nothing researched yet" }]
      : [
          ...(needs.length
            ? [
                {
                  t: `${needs.length} ${needs.length === 1 ? "needs" : "need"} you`,
                  tone: "info" as const,
                },
              ]
            : []),
          ...(needs.length && working.length ? [{ t: ", " }] : []),
          ...(working.length
            ? [{ t: `${working.length} being researched`, tone: "green" as const }]
            : []),
        ]
  const cols = device === "desktop" ? "grid-cols-2" : "grid-cols-1"

  return (
    <LineupWide
      top={top(<PageTitle title="Research" sub={<LineupSub bots={bots} parts={lead} />} />)}
    >
      {!settled && !needs.length && !working.length && !done.length && !allAway(bots) && (
        <Skeleton label="Reading research…" />
      )}
      {needs.length > 0 && (
        <section aria-label="Needs you" className="flex flex-col gap-2.5">
          <SectionHead name="Needs you" count={needs.length} dot="bg-info" tone="info" />
          <div className={cn("grid items-start gap-3", cols)}>{needs.map(drawn)}</div>
        </section>
      )}
      {working.length > 0 && (
        <section aria-label="Being researched" className="flex flex-col gap-2.5">
          <SectionHead
            name="Being researched"
            count={working.length}
            dot="bg-primary dark:bg-success"
            tone="green"
          />
          <div className={cn("grid gap-2.5", cols)}>{working.map(drawn)}</div>
        </section>
      )}
      <section aria-label="Finished research" className="flex flex-col gap-3.5">
        {done.length > 0 && (
          <FilterChips label="Kind" items={RESEARCH_CHIPS} value={chip} onChange={setChip} />
        )}
        {groups.map((g) => (
          <div key={g.name} className="flex flex-col gap-2.5">
            <h2 className="text-[13px] font-semibold text-muted-foreground">{g.name}</h2>
            <div
              className={cn(
                "grid gap-3",
                device === "desktop"
                  ? "grid-cols-3"
                  : device === "tablet"
                    ? "grid-cols-2"
                    : "grid-cols-1",
              )}
            >
              {g.cards.map(drawn)}
            </div>
          </div>
        ))}
        {settled &&
          !allAway(bots) &&
          !groups.length &&
          (done.length > 0 || (!needs.length && !working.length)) && (
            <EmptyState icon={<TelescopeIcon aria-hidden />}>
              {done.length
                ? "Nothing of this kind yet"
                : able.length
                  ? "No finished research yet"
                  : "No bot’s host has Research yet. Update their Gots plugin to have them read the web."}
            </EmptyState>
          )}
      </section>

      <PlaceWriterSlots slots={slots} enabled={!picking.bar && able.length > 0} scope="lineup-research" title="Research" bot={faces.bot} dock={(launcher) => <>
        {picking.bar ??
          (able.length > 0 && (
            <PlaceBox
              faces={faces}
              launcher={launcher}
              choices={KIND_CHOICES}
              value={kind}
              onChoice={setKind}
              text={ask}
              onText={setAsk}
              placeholder={KINDS[kind].ex}
              label={`Start research: ${KINDS[kind].short}`}
              onSend={(bot, words) => boardOf(boards, bot)?.begin(words, kind, () => setAsk(""))}
            />
          ))}
      </>} over={<>{picking.over}</>} />
    </LineupWide>
  )
}
