/**
 * The pieces of the Projects board: a project's card on the home (needing you, quiet, cloning, worn
 * by a super agent), a card in each lane of one project's board, a lane, and the To do switch.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"
import { useState } from "react"

import { BOTS, type Bot } from "./bots"
import {
  LaneCard,
  LaneColumn,
  LaneSwitch,
  MadeTile,
  NewProjectCard,
  ProjectCard,
  RepoChip,
} from "./project-parts"
import { GOTS_BOARD, LANES, PROJECTS_ON_HOST } from "./projects-data"

const meta = {
  title: "Redesign/Molecules/Project parts",
  parameters: { layout: "padded" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** The gallery, including shared projects, long latest text, and a larger roster. */
function CardsStory() {
  const [opened, setOpened] = useState("")
  const roster = (bots: readonly Bot[]) => ({
    agents: bots.map((bot) => bot.name),
  })
  const pair = BOTS.slice(0, 2)
  const trio = BOTS.slice(0, 3)
  const team = [BOTS[0], BOTS[1], BOTS[2], BOTS[3], BOTS[4]]
  return (
    <div className="mx-auto w-full max-w-[960px]">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        <ProjectCard
          project={{
            ...PROJECTS_ON_HOST.gots,
            ...roster(pair),
            last: "Latest: Improve project navigation and #212 checks passed",
          }}
          agentBots={pair}
          pinned
          onOpen={() => setOpened("Gots app")}
        />
        <ProjectCard
          project={{
            ...PROJECTS_ON_HOST.homelab,
            ...roster(trio),
            id: "shared-home",
            name: "Shared home",
            goal: "",
          }}
          agentBots={trio}
          onOpen={() => setOpened("Shared home")}
        />
        <ProjectCard
          project={{ ...PROJECTS_ON_HOST.recipes, ...roster(team) }}
          agentBots={team}
          onOpen={() => setOpened("Family recipes")}
        />
        <ProjectCard project={PROJECTS_ON_HOST.homelab} onOpen={() => setOpened("Homelab")} />
        <ProjectCard
          project={{
            ...PROJECTS_ON_HOST.website,
            id: "solo-owner",
            name: "Solo build",
            ...roster(pair.slice(1)),
          }}
          agentBots={pair.slice(1)}
          onOpen={() => setOpened("Solo build")}
        />
        <ProjectCard
          project={{
            ...PROJECTS_ON_HOST.recipes,
            id: "empty",
            name: "New notes",
            goal: "",
            last: "",
            lastTime: undefined,
          }}
          onOpen={() => setOpened("New notes")}
        />
        <ProjectCard
          project={{
            ...PROJECTS_ON_HOST.recipes,
            ...roster(pair),
            id: "garden",
            name: "Smart garden",
            repos: [],
            last: "Made",
            lastTime: { short: "now", full: "just now" },
          }}
          agentBots={pair}
          cloning={{ part: 25, words: "Cloning 1 of 2 repositories" }}
          onOpen={() => setOpened("Smart garden")}
          onCancel={() => setOpened("Cancel Smart garden")}
        />
        <ProjectCard project={PROJECTS_ON_HOST.parcels} face onOpen={() => setOpened("Parcels")} />
        <ProjectCard
          project={{ ...PROJECTS_ON_HOST.oldblog, agents: ["Hermes", "Unpaired agent"] }}
          agentBots={pair.slice(0, 1)}
          onOpen={() => setOpened("Old blog")}
        />
        <NewProjectCard onClick={() => setOpened("New project")} />
      </div>
      <output aria-live="polite" className="sr-only">
        {opened}
      </output>
    </div>
  )
}

export const Cards: Story = {
  name: "Project cards",
  render: () => <CardsStory />,
}

/** One card per kind: waits on you, at work, from a meeting, from an issue, blocked, done. */
export const Lane: Story = {
  name: "Lane cards",
  render: () => (
    <div className="grid w-[960px] grid-cols-3 gap-3">
      <LaneCard card={GOTS_BOARD.needs[2]} />
      <LaneCard card={GOTS_BOARD.working[0]} />
      <LaneCard card={GOTS_BOARD.todo[0]} />
      <LaneCard card={GOTS_BOARD.todo[0]} ticked />
      <LaneCard card={GOTS_BOARD.todo[3]} />
      <LaneCard card={GOTS_BOARD.todo[5]} />
      <LaneCard card={GOTS_BOARD.done[0]} />
      <LaneCard card={GOTS_BOARD.needs[1]} face="scout" />
      <LaneCard card={GOTS_BOARD.needs[0]} bot={BOTS[0]} />
    </div>
  ),
}

function Todo() {
  const [on, setOn] = useState(false)
  const l = LANES[2]
  return (
    <div className="h-[560px] w-[300px]">
      <LaneColumn
        name={l.name}
        dot={l.dot}
        tone={l.tone}
        count={GOTS_BOARD.todo.length}
        scroll
        head={
          <LaneSwitch
            title="Auto-start issues"
            sub={on ? "On · up to 2 at once" : "Off · you start them"}
            on={on}
            onChange={setOn}
          />
        }
      >
        {GOTS_BOARD.todo.map((c) => (
          <LaneCard key={c.id} card={c} />
        ))}
      </LaneColumn>
    </div>
  )
}

export const Column: Story = { name: "To do lane", render: () => <Todo /> }

export const Empty: Story = {
  name: "An empty lane",
  render: () => (
    <div className="w-[300px]">
      <LaneColumn name={LANES[0].name} dot={LANES[0].dot} tone={LANES[0].tone} count={0} empty={LANES[0].empty}>
        {null}
      </LaneColumn>
    </div>
  ),
}

export const Bits: Story = {
  name: "Repository chip and file tile",
  render: () => (
    <div className="flex items-center gap-4">
      <RepoChip repo="gotsfather/hermesgots" branch="main" />
      <MadeTile name="roster-open.png" image />
      <MadeTile name="plan.md" image={false} />
    </div>
  ),
}
