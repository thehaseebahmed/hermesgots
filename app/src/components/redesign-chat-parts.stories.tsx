import type { Meta, StoryObj } from "@storybook/react-vite"

import { BOTS, botById } from "./bots"
import {
  AnswerLine,
  BotText,
  DayLine,
  HandoffCard,
  MyBubble,
  StatusLine,
  ThreadCard,
  WaitLine,
  WorkRow,
} from "./chat-parts"
import { ActivityRail, ActivityReveal, LiveActivityPill, type ActivityWork } from "./activity-rail"
import { LaunchCard } from "./chat-log"
import { HubScope } from "./hub-scope"
import { DeviceProvider } from "./responsive"

const meta = {
  title: "Redesign/Molecules/Chat parts",
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <HubScope bot={BOTS[0]} className="flex w-[390px] flex-col gap-3">
        <Story />
      </HubScope>
    ),
  ],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Messages: Story = {
  render: () => (
    <>
      <DayLine label="Today" />
      <MyBubble text="Can you find a plumber for Thursday?" botName="Hermes" />
      <BotText text="Two can come on Thursday morning. The cheaper one starts at 8:00." />
      <DayLine label="New" news />
      <MyBubble
        text="/plan the move, then ask @Scout for vans"
        botName="Hermes"
        picks={{ skills: ["plan"], mentions: ["Scout"] }}
      />
    </>
  ),
}
/** A message's states: sent, waiting in the host's queue, steering the work now, and not sent. */
export const SendStates: Story = {
  render: () => (
    <>
      <MyBubble text="Sent" botName="Hermes" />
      <MyBubble
        text="Goes next"
        state="queued"
        botName="Hermes"
        onAgain={() => {}}
        onRemove={() => {}}
      />
      <MyBubble text="Right now" state="steer" botName="Hermes" />
      <MyBubble
        text="Didn’t send"
        state="failed"
        botName="Hermes"
        onAgain={() => {}}
        onRemove={() => {}}
      />
      <MyBubble
        text="Waits for an update"
        state="failed"
        todo="Update gots on box.example.com to use this chat."
        botName="Hermes"
        onAgain={() => {}}
        onRemove={() => {}}
      />
    </>
  ),
}
/**
 * A reply's work: one block per stretch of thinking and calls. At work it is open; once words come it
 * folds to one line, and a tap shows each step: thoughts, commands with their output, edits as diffs.
 */
export const Work: Story = {
  render: () => (
    <>
      <WorkRow
        title="Searching the web"
        steps={[
          {
            kind: "thought",
            t: "Three plumbers nearby have reviews. I’ll check which work Saturdays.",
          },
          { kind: "web", t: "Searching the web", running: true, input: "plumber open saturday" },
        ]}
      />
      <WorkRow
        title="Running a command"
        steps={[
          { kind: "command", t: "Running a command", running: true, input: "pnpm test" },
          { kind: "read", t: "Read app.log", input: "/var/log/app.log" },
        ]}
      />
      <WorkRow
        title="Worked for 9s"
        sub="3 steps"
        added={1}
        removed={1}
        done
        defaultOpen
        steps={[
          { kind: "thought", t: "The cap is in the script." },
          {
            kind: "edit",
            t: "Edited backup.sh",
            input: "bin/backup.sh",
            added: 1,
            removed: 1,
            diff: [
              { k: "del", t: "restic backup ~/Pictures --limit-upload 2048", n: 12 },
              { k: "add", t: "restic backup ~/Pictures", n: 12 },
            ],
          },
          {
            kind: "command",
            t: "Ran a command",
            input: "bash -n backup.sh && echo ok",
            output: ["ok"],
            exit: 0,
          },
        ]}
      />
      <WorkRow
        title="Worked for 21s"
        sub="2 steps · 1 failed"
        done
        defaultOpen
        steps={[
          {
            kind: "command",
            t: "Ran a command",
            input: "restic forget --keep-daily 7 --prune",
            output: [
              "unable to create lock in backend:",
              "repository is already locked by PID 2211",
            ],
            exit: 1,
            failed: true,
          },
          { kind: "command", t: "Ran a command", input: "ls /mnt/backup/locks", trimmed: true },
        ]}
      />
      <WorkRow
        title="Worked for 3s"
        sub="1 step"
        done
        steps={[
          {
            kind: "read",
            t: "Read 3 files, searched code",
            items: ["auth.ts", "cookies.ts", "config.ts", "“setCookie”"],
          },
        ]}
      />
      <WorkRow
        title="Stopped"
        stopped
        done
        steps={[{ kind: "command", t: "Ran a command", input: "pnpm prune" }]}
      />
      <StatusLine look={{ state: "working", variant: "gyro" }} word="Pondering" />
    </>
  ),
}
/** The end-of-chat status line: the orb's look follows what the bot is doing. */
export const Status: Story = {
  render: () => (
    <>
      <StatusLine look={{ state: "reasoning" }} word="Untangling" />
      <StatusLine look={{ state: "working", variant: "gyro" }} word="Weighing" />
      <StatusLine look={{ state: "searching", variant: "lighthouse" }} word="Plotting" />
      <StatusLine look={{ state: "background", variant: "spiral" }} word="Mapping" />
    </>
  ),
}
export const Cards: Story = {
  render: () => (
    <>
      <ThreadCard title="Heat pump quotes" sub="A sub-agent is comparing three installers" />
      <HandoffCard bot={botById("chef")} title="Saturday dinner" sub="Chef took this over" />
      <WaitLine text="Waiting for your OK" />
      <AnswerLine text="You allowed it once" />
      <AnswerLine text="You didn’t allow it" deny />
    </>
  ),
}
export const SuperAgentText: Story = {
  render: () => <BotText text="Chef has the shopping list ready." by={botById("chef")} />,
}

const WORK: ActivityWork = {
  k: "work",
  id: "w1",
  title: "Worked for 3s",
  summary: "Read 2 files · 3s",
  sub: "4 steps",
  steps: [
    { kind: "command", t: "Ran a command", input: "tail -n 20 backup.log", output: ["done 03:12 ok"], exit: 0 },
    { kind: "read", t: "Read backup.log" },
    { kind: "search", t: "Searched code", items: ["rotate"] },
    { kind: "edit", t: "Edited rotate.py", added: 3, removed: 2 },
  ],
  done: true,
}

/** A simple chat's finished reply: prose, with its steps out of the stream until it is tapped. */
export const CalmReply: Story = {
  render: () => (
    <ActivityReveal work={WORK}>
      <BotText text="Tonight’s backup finished at 3:12 with no errors." at={Date.now() - 300_000} />
    </ActivityReveal>
  ),
}

/** The same reply tapped: one pill, which opens the activity. */
export const CalmReplyOpen: Story = {
  render: () => (
    <ActivityReveal work={WORK}>
      <BotText text="Tonight’s backup finished at 3:12 with no errors." at={Date.now() - 300_000} />
    </ActivityReveal>
  ),
  play: async ({ canvasElement }) => {
    canvasElement.querySelector<HTMLElement>("[data-reveal] p")?.click()
  },
}

/** The activity the pill opens: its heading, the step count, then the timeline. */
export const Activity: Story = {
  render: () => <ActivityRail work={WORK} onClose={() => undefined} inline />,
}

/** The phone's Activity sheet: the header names the stretch and counts the steps, then only steps. */
export const ActivitySheet: Story = {
  render: () => (
    <DeviceProvider device="phone">
      <ActivityRail work={WORK} onClose={() => undefined} />
    </DeviceProvider>
  ),
}

/** The live status pill under the coin while a simple chat works: the line and a chevron, no spinner. */
export const LiveStatus: Story = {
  render: () => (
    <LiveActivityPill line="Running a command" onOpen={() => undefined} />
  ),
}

/** The same pill while the bot is idle: the bot's name as a plain label, with no chevron. */
export const LiveStatusIdle: Story = {
  render: () => <LiveActivityPill line="Hermes" />,
}

/** The cards a `/thread` leaves in Main: starting, running, ready, and one that could not start. */
export const SideThreadCards: Story = {
  render: () => (
    <>
      <LaunchCard card={{ key: "a", title: "Plan my Lisbon weekend", working: true }} />
      <LaunchCard card={{ key: "b", id: "c1", title: "Compare car insurance quotes", working: true }} />
      <LaunchCard card={{ key: "c", id: "c2", title: "Find a dentist near work", working: false }} />
      <LaunchCard card={{ key: "d", id: "c3", title: "Sort the Q4 receipts", working: false, failed: true }} />
    </>
  ),
}
