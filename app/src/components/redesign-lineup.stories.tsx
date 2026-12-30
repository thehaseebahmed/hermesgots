/**
 * Lineup, the precursor to a super agent: every bot's chats, threads, code and canvases in the
 * screens that exist. A row wears its bot's face, and the send button is the bot it goes to.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"
import { ThemeProvider } from "next-themes"
import { useState } from "react"

import {
  LineupCanvas,
  LineupChat,
  LineupChats,
  LineupCode,
  LineupNewProject,
  LineupThreads,
} from "./lineup-board"
import { AppearanceSettings } from "./appearance-settings"
import { MeetingsScreen } from "./meetings-screen"
import { ResearchScreen } from "./research-screen"
import { RoutinesScreen } from "./routines-screen"
import { LayoutPicker, type Layout } from "./layout-picker"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Molecules/Lineup",
  parameters: SCREEN_PARAMETERS,
  tags: ["new-in-the-app"],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const WORDS = "Book the car in for its service"

function AppearancePage() {
  const [mode, setMode] = useState<Layout>("lineup")
  return (
    <div className="mx-auto flex h-full max-w-[600px] flex-col gap-6 overflow-y-auto bg-background px-4 py-6 text-foreground">
      <h1 className="px-1 text-[26px] leading-tight font-semibold tracking-tight">Appearance</h1>
      <AppearanceSettings />
      <LayoutPicker mode={mode} onPick={setMode} />
    </div>
  )
}

/** The switch between the two modes; hidden where there is only one bot. */
export const Appearance: Story = {
  name: "Appearance · Spotlight or Lineup",
  decorators: [
    (Story, context) => (
      <ThemeProvider
        key={context.globals.mode}
        attribute="class"
        defaultTheme={context.globals.mode === "dark" ? "dark" : "light"}
        enableSystem={false}
        storageKey="gots-next:story-appearance"
        scriptProps={{ type: "application/json" }}
      >
        <Story />
      </ThemeProvider>
    ),
  ],
  render: () => (
    <Screen>
      <AppearancePage />
    </Screen>
  ),
}

export const ChatsMenu: Story = {
  name: "Bots · The menu, with no bot to switch",
  render: () => (
    <Screen>
      <LineupChats menu />
    </Screen>
  ),
}

export const Chats: Story = {
  name: "Bots · Every bot’s main chat",
  render: () => (
    <Screen>
      <LineupChats />
    </Screen>
  ),
}

export const Chat: Story = {
  name: "Bots · One bot’s chat, opened",
  render: () => (
    <Screen>
      <LineupChat />
    </Screen>
  ),
}

export const ChatsPlaces: Story = {
  name: "Bots · Lineup’s own places, arranging",
  render: () => (
    <Screen>
      <LineupChats places="edit" />
    </Screen>
  ),
}

export const ChatsAway: Story = {
  name: "Bots · Every host offline",
  render: () => (
    <Screen>
      <LineupChats away />
    </Screen>
  ),
}

export const Threads: Story = {
  name: "Threads · Send to a face",
  render: () => (
    <Screen>
      <LineupThreads start={{ typed: WORDS }} />
    </Screen>
  ),
}

export const ThreadsHeld: Story = {
  name: "Threads · Held: the fan",
  render: () => (
    <Screen>
      <LineupThreads count={5} start={{ typed: WORDS, fan: "send", over: "ledger" }} />
    </Screen>
  ),
}

export const ThreadsFirst: Story = {
  name: "Threads · No bot picked yet",
  render: () => (
    <Screen>
      <LineupThreads first start={{ typed: WORDS }} />
    </Screen>
  ),
}

export const ThreadsFirstTapped: Story = {
  name: "Threads · No bot picked yet, first tap",
  render: () => (
    <Screen>
      <LineupThreads first count={6} start={{ typed: WORDS, fan: "send" }} />
    </Screen>
  ),
}

export const ThreadsMore: Story = {
  name: "Threads · 13 bots: recent ones and +5",
  render: () => (
    <Screen>
      <LineupThreads count={13} start={{ typed: WORDS, fan: "send" }} />
    </Screen>
  ),
}

export const ThreadsWhole: Story = {
  name: "Threads · 13 bots, +5 opened",
  render: () => (
    <Screen>
      <LineupThreads count={13} start={{ typed: WORDS, fan: "whole" }} />
    </Screen>
  ),
}

export const ThreadsThinking: Story = {
  name: "Threads · Beside the thinking control",
  render: () => (
    <Screen>
      <LineupThreads thinking />
    </Screen>
  ),
}

export const ThreadsHostAway: Story = {
  name: "Threads · A host offline",
  render: () => (
    <Screen>
      <LineupThreads away="Laptop" start={{ typed: WORDS }} />
    </Screen>
  ),
}

export const ThreadsHostAwayHeld: Story = {
  name: "Threads · A host offline, finger on its bot",
  render: () => (
    <Screen>
      <LineupThreads away="Laptop" start={{ typed: WORDS, fan: "send", over: "scout" }} />
    </Screen>
  ),
}

export const ThreadsPickedAway: Story = {
  name: "Threads · The picked bot offline",
  render: () => (
    <Screen>
      <LineupThreads away="Laptop" picked="scout" start={{ typed: WORDS }} />
    </Screen>
  ),
}

export const ThreadsAllAway: Story = {
  name: "Threads · Every host offline",
  render: () => (
    <Screen>
      <LineupThreads away start={{ typed: WORDS }} />
    </Screen>
  ),
}

export const Mic: Story = {
  name: "Mic · The picked bot’s host hears",
  render: () => (
    <Screen>
      <LineupThreads start={{ talking: true }} />
    </Screen>
  ),
}

export const MicFirst: Story = {
  name: "Mic · No bot picked yet: who hears",
  render: () => (
    <Screen>
      <LineupThreads first count={6} start={{ fan: "talk" }} />
    </Screen>
  ),
}

export const MicLocal: Story = {
  name: "Mic · Local Transcription, no bot picked",
  render: () => (
    <Screen>
      <LineupThreads first local start={{ talking: true }} />
    </Screen>
  ),
}

export const MicLocalHeld: Story = {
  name: "Mic · Local Transcription, then who to send to",
  render: () => (
    <Screen>
      <LineupThreads first local count={6} start={{ talking: true, fan: "send" }} />
    </Screen>
  ),
}

export const Code: Story = {
  name: "Code · The project’s only bot",
  render: () => (
    <Screen>
      <LineupCode />
    </Screen>
  ),
}

export const CodeProjects: Story = {
  name: "Code · Picking a project",
  render: () => (
    <Screen>
      <LineupCode menu />
    </Screen>
  ),
}

export const CodeTwoBots: Story = {
  name: "Code · A project with two bots, held",
  render: () => (
    <Screen>
      <LineupCode project="recipes" start={{ typed: "Add a servings slider", fan: "send" }} />
    </Screen>
  ),
}

export const NewProject: Story = {
  name: "New project · Bot row",
  render: () => (
    <Screen>
      <LineupNewProject />
    </Screen>
  ),
}

export const NewProjectPicking: Story = {
  name: "New project · Picking its bot",
  render: () => (
    <Screen>
      <LineupNewProject picking />
    </Screen>
  ),
}

export const Canvas: Story = {
  name: "Canvas · Send to a face",
  render: () => (
    <Screen>
      <LineupCanvas />
    </Screen>
  ),
}

export const CanvasHeld: Story = {
  name: "Canvas · Held",
  render: () => (
    <Screen>
      <LineupCanvas start={{ typed: "A packing list for Porto", fan: "send" }} />
    </Screen>
  ),
}

export const Routines: Story = {
  name: "Routines · Send to a face",
  render: () => (
    <Screen>
      <RoutinesScreen start="super" />
    </Screen>
  ),
}

export const RoutinesHeld: Story = {
  name: "Routines · Held",
  render: () => (
    <Screen>
      <RoutinesScreen start="super-fan" />
    </Screen>
  ),
}

export const Research: Story = {
  name: "Research · Send to a face",
  render: () => (
    <Screen>
      <ResearchScreen start="super" />
    </Screen>
  ),
}

export const ResearchHeld: Story = {
  name: "Research · Held",
  render: () => (
    <Screen>
      <ResearchScreen start="super-fan" />
    </Screen>
  ),
}

export const Meetings: Story = {
  name: "Meetings · Recording asks for no bot",
  render: () => (
    <Screen>
      <MeetingsScreen start="super" />
    </Screen>
  ),
}

export const MeetingsWho: Story = {
  name: "Meetings · Stopped: who writes it up",
  render: () => (
    <Screen>
      <MeetingsScreen start="super-who" />
    </Screen>
  ),
}
