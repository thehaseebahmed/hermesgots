/**
 * Projects in Lineup: every bot's projects, each once however many bots work in it, with their coins
 * and accessible names on its card. A new one is made on the bot its sheet names.
 */
import { FolderGit2Icon, PlusIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { Skeleton } from "@/components/skeleton"
import type { Bot } from "@/components/bots"
import {
  Gather,
  InSlot,
  LineupWide,
  boardOf,
  drawn,
  together,
  type Gathered,
} from "@/components/lineup-gather"
import {
  allAway,
  LineupSub,
  liveParts,
  useFaceChoice,
  type LineupPlaceProps,
} from "@/components/lineup-parts"
import { PageTitle, PillButton } from "@/components/page-frame"
import { Presence } from "@/components/presence"
import { NewProjectCard } from "@/components/project-parts"
import { NewProjectSheet } from "@/components/project-sheets"
import { useDevice } from "@/components/responsive"
import { EmptyState, FilterChips } from "@/components/work-marks"
import { useProjectsPlace, type ProjectsBoard } from "./projects-place"

interface With {
  bots: Bot[]
  openIn: LineupPlaceProps["openIn"]
}

function ProjectsOf({
  bot,
  with: { bots, openIn },
  children,
}: {
  bot: Bot
  with: With
  children: (board: ProjectsBoard) => ReactNode
}) {
  const none = () => undefined
  const place = useProjectsPlace(bot, bots, {
    onScreen: true,
    homeRow: true,
    lineup: true,
    onOpen: (id) => id && openIn(bot.id, `projects/${encodeURIComponent(id)}`),
    onThread: (id, other) => openIn(other ?? bot.id, `threads/${encodeURIComponent(id)}`),
    onBack: none,
    onSearch: none,
  })
  return children(place.handOn())
}

export function LineupProjects(props: LineupPlaceProps) {
  return (
    <Gather bots={props.bots} one={ProjectsOf} with={{ bots: props.bots, openIn: props.openIn }}>
      {(boards) => <Page {...props} boards={boards} />}
    </Gather>
  )
}

function Page({
  bots,
  top,
  slots,
  boards,
}: LineupPlaceProps & { boards: Gathered<ProjectsBoard>[] }) {
  const phone = useDevice() === "phone"
  const [filter, setFilter] = useState<"all" | "archived">("all")
  const [making, setMaking] = useState(false)
  const able = bots.filter((b) => boardOf(boards, b)?.able)
  const faces = useFaceChoice(able)
  const maker = faces.bot ?? faces.bots.find((b) => b.presence !== "offline") ?? faces.bots[0]
  const on = maker && boardOf(boards, maker)

  const all = together(boards, (b) => b.cards)
  const live = together(boards, (b) => b.cards.filter((c) => !c.archived))
  const pins = together(boards, (b) => b.cards.filter((c) => !c.archived && c.pinned))
  const rest = together(boards, (b) => b.cards.filter((c) => !c.archived && !c.pinned))
  const archived = together(boards, (b) => b.cards.filter((c) => c.archived))
  const waits = together(boards, (b) => b.cards.filter((c) => c.needs)).length
  const works = together(boards, (b) => b.cards.filter((c) => c.working > 0)).length
  const chosen = archived.length ? filter : "all"
  const settled = boards.every(({ board }) => board.settled)
  const empty = settled && !allAway(bots) && !all.length
  const newOne = () => setMaking(true)

  return (
    <LineupWide
      top={top(
        <PageTitle
          title="Projects"
          sub={
            <LineupSub
              bots={bots}
              parts={
                all.length ? liveParts(waits, works) : settled ? [{ t: "Nothing here yet" }] : []
              }
            />
          }
        />,
      )}
    >
      {!settled && !all.length && !allAway(bots) && <Skeleton label="Reading projects…" />}
      {archived.length > 0 && (
        <FilterChips
          label="Which projects"
          value={chosen}
          onChange={setFilter}
          items={[
            { key: "all" as const, name: "All", count: live.length },
            { key: "archived" as const, name: "Archived", count: archived.length },
          ]}
        />
      )}
      {empty ? (
        <EmptyState
          icon={<FolderGit2Icon />}
          className="pt-16"
          action={
            maker && (
              <PillButton dark size={48} className="px-6 text-base" onClick={newOne}>
                New project
              </PillButton>
            )
          }
        >
          Give a bot something to build. A project is a folder or GitHub repository that it works
          in.
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {(chosen === "archived" ? archived : [...pins, ...rest]).map(drawn)}
          {!phone && maker && settled && chosen === "all" && <NewProjectCard onClick={newOne} />}
        </div>
      )}
      <InSlot slot={slots.dock}>
        {phone && maker && all.length > 0 && (
          <div className="flex justify-end">
            <PillButton dark size={48} className="px-5 text-base shadow-lg" onClick={newOne}>
              <PlusIcon aria-hidden className="size-5" />
              New project
            </PillButton>
          </div>
        )}
      </InSlot>
      <InSlot slot={slots.over}>
        <Presence>
          {making && maker && on?.host && (
            <NewProjectSheet
              key="new"
              bot={maker}
              choice={{ bots: faces.bots, onPick: faces.onPick }}
              seeToo={on.shared ? "The other bots there will see it too" : ""}
              host={on.host}
              github={on.github}
              onClose={() => setMaking(false)}
              onCreate={async (fields) => {
                if (!(await on.create(fields))) return
                setFilter("all")
                setMaking(false)
              }}
            />
          )}
        </Presence>
      </InSlot>
    </LineupWide>
  )
}
