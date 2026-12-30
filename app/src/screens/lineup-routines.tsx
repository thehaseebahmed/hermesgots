import { PlaceWriterSlots } from "@/components/place-writer"
/**
 * Routines in Lineup: every bot's in one day plan, each naming its bot. What keeps failing leads,
 * then whichever routine of any bot runs next, large, then the rest by when they run. The box asks
 * the bot on the send button for a new one, or opens its form.
 */
import { CalendarClockIcon } from "lucide-react"
import { Fragment, useState, type ReactNode } from "react"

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
  type Part,
} from "@/components/lineup-gather"
import { allAway, LineupSub, useFaceChoice, type LineupPlaceProps } from "@/components/lineup-parts"
import { PageTitle, PillButton, SectionHead } from "@/components/page-frame"
import { useDevice } from "@/components/responsive"
import { SelectionScope, useSelection, type Selection } from "@/components/selection"
import { EmptyState, FilterChips, GREEN_FILL, type Tone } from "@/components/work-marks"
import type { Kind } from "@/lib/routine-plan"
import { useMinute } from "@/lib/use-minute"
import { cn } from "@/lib/utils"
import { AutomationsSection } from "./automations-home"
import { ROUTINE_CHIPS, RoutineList, useRoutinesPlace, type RoutinesBoard } from "./routines-place"
import { useRoutinesBar } from "./routines-selection"

interface With {
  chip: "all" | Kind
  openIn: LineupPlaceProps["openIn"]
}

const automationRoute = (id: string) => `routines/automation/${encodeURIComponent(id)}`

function RoutinesOf({
  bot,
  with: { chip, openIn },
  children,
}: {
  bot: Bot
  with: With
  children: (board: RoutinesBoard) => ReactNode
}) {
  const none = () => undefined
  const place = useRoutinesPlace(bot, {
    onScreen: true,
    homeRow: true,
    lineup: { chip },
    onOpen: (id) => id && openIn(bot.id, `routines/${encodeURIComponent(id)}`),
    onOpenRun: (id) => openIn(bot.id, `routines/run/${encodeURIComponent(id)}`),
    onOpenAutomation: (id) => openIn(bot.id, automationRoute(id)),
    onThread: (id) => openIn(bot.id, `threads/${encodeURIComponent(id)}`),
    onAsk: (words) => openIn(bot.id, "threads/new", { quote: words }),
    onBack: none,
    onSearch: none,
  })
  return children(place.board())
}

export function LineupRoutines(props: LineupPlaceProps) {
  const [chip, setChip] = useState<"all" | Kind>("all")
  const sel = useSelection()
  return (
    <SelectionScope value={sel}>
      <Gather bots={props.bots} one={RoutinesOf} with={{ chip, openIn: props.openIn }}>
        {(boards) => <Page {...props} boards={boards} chip={chip} onChip={setChip} sel={sel} />}
      </Gather>
    </SelectionScope>
  )
}

function Page({
  bots,
  openIn,
  top,
  slots,
  boards,
  chip,
  onChip,
  sel,
}: LineupPlaceProps & {
  boards: Gathered<RoutinesBoard>[]
  chip: "all" | Kind
  onChip: (chip: "all" | Kind) => void
  sel: Selection
}) {
  const device = useDevice()
  const phone = device === "phone"
  const now = useMinute()
  const [text, setText] = useState("")
  const faces = useFaceChoice(bots)
  const picking = useRoutinesBar(
    sel,
    new Map(boards.map(({ bot, board }) => [bot.id, board.batch])),
  )

  const midnight = new Date(now).setHours(24, 0, 0, 0)
  const heroes = boards.flatMap(({ board }) => board.hero ?? []).toSorted((a, b) => a.at - b.at)
  const [next, ...others] = heroes
  const rows = (pick: (b: RoutinesBoard) => readonly Part[], more: Part[] = []) =>
    [...together(boards, pick, "soonest"), ...more].toSorted((a, b) => a.at - b.at)
  const waiting = others.map((h) => h.row)
  const fails = together(boards, (b) => b.fails)
  const asking = together(boards, (b) => b.asking)
  const running = together(boards, (b) => b.running)
  const today = rows(
    (b) => b.today,
    waiting.filter((p) => p.at < midnight),
  )
  const later = rows(
    (b) => b.later,
    waiting.filter((p) => p.at >= midnight),
  )
  const paused = together(boards, (b) => b.paused)
  // One list a host, however many of its bots are here.
  const automations = [
    ...new Map(
      boards.flatMap(({ bot, board }) => {
        const { host, list } = board.automations
        return host && list ? [[host.baseUrl, { bot, host, list }] as const] : []
      }),
    ).values(),
  ]
  const count = boards.reduce((n, { board }) => n + board.count, 0)
  const settled = boards.every(({ board }) => board.settled)
  const empty = settled && !count && !asking.length
  const shown =
    fails.length +
    asking.length +
    running.length +
    heroes.length +
    today.length +
    later.length +
    paused.length

  const lead: { t: string; tone?: Tone }[] = !settled
    ? []
    : empty
      ? [{ t: "No routines yet" }]
      : !shown
        ? [{ t: "Nothing here with this filter" }]
        : [
            fails.length
              ? {
                  t: `${fails.length} ${fails.length === 1 ? "needs" : "need"} you`,
                  tone: "danger" as const,
                }
              : { t: "All running fine", tone: "green" as const },
            ...(next ? [{ t: `. Next up: ${next.name}` }] : []),
          ]

  return (
    <LineupWide
      top={top(<PageTitle title="Routines" sub={<LineupSub bots={bots} parts={lead} />} />)}
    >
      {count > 1 && (
        <FilterChips label="How often" items={ROUTINE_CHIPS} value={chip} onChange={onChip} />
      )}
      {!settled && !shown && !allAway(bots) && <Skeleton label="Reading routines…" />}
      {empty && !allAway(bots) && (
        <EmptyState icon={<CalendarClockIcon />} className="pt-16">
          Nothing runs on its own yet. Ask a bot for a routine below, like a morning brief.
        </EmptyState>
      )}
      {fails.length > 0 && (
        <section aria-label="Needs you" className="flex flex-col gap-3">
          <SectionHead name="Needs you" dot="bg-destructive" tone="danger" count={fails.length} />
          <div className={cn("grid gap-3", device === "desktop" ? "grid-cols-2" : "grid-cols-1")}>
            {fails.map(drawn)}
          </div>
        </section>
      )}
      {next?.big}
      <RoutineList name="Setting up" dot="bg-info" tone="info" rows={asking}>
        {drawn}
      </RoutineList>
      <RoutineList name="Running now" dot={GREEN_FILL} tone="green" rows={running}>
        {drawn}
      </RoutineList>
      <RoutineList name="Later today" dot="bg-foreground/70" rows={today}>
        {drawn}
      </RoutineList>
      <RoutineList name="Coming up" dot="bg-foreground/70" rows={later}>
        {drawn}
      </RoutineList>
      <RoutineList name="Paused" dot="bg-muted-foreground/50" rows={paused}>
        {drawn}
      </RoutineList>
      {automations.map(({ bot, host, list }) => (
        <AutomationsSection
          key={host.baseUrl}
          name={automations.length > 1 ? `Automations · ${bot.host}` : undefined}
          host={host}
          list={list}
          onOpen={(id) => openIn(bot.id, automationRoute(id))}
        />
      ))}
      <PlaceWriterSlots slots={slots} enabled={!picking.bar} scope="lineup-routines" title="Routines" bot={faces.bot} dock={(launcher) => <>
        {picking.bar ?? (
          <PlaceBox
            faces={faces}
            launcher={launcher}
            value=""
            text={text}
            onText={setText}
            placeholder={phone ? "What, and when?" : "Every weekday at 8, sum up my unread mail"}
            label="Ask for a routine"
            onSend={(bot, words) => {
              setText("")
              boardOf(boards, bot)?.ask(words, () => setText(words))
            }}
            tail={(withBot) => (
              <PillButton size={38} onClick={() => withBot((bot) => boardOf(boards, bot)?.form())}>
                {phone ? "Form" : "Set it up yourself"}
              </PillButton>
            )}
          />
        )}
      </>} over={<>
        {picking.over}
        {boards.map(({ bot, board }) => (
          <Fragment key={bot.id}>{board.over}</Fragment>
        ))}
      </>} />

    </LineupWide>
  )
}
