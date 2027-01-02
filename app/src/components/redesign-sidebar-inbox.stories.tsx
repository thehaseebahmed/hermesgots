import type { Meta, StoryObj } from "@storybook/react-vite"
import { useState } from "react"

import { botById } from "./bots"
import { HubScope } from "./hub-scope"
import { DeviceProvider } from "./responsive"
import { SidebarThreads } from "./sidebar-threads"
import type { AnswerRow, Thread } from "./threads-data"

const MINUTE = 60_000

const row = (id: string, title: string, bot: string, over: Partial<Thread>): Thread => ({
  id,
  kind: "chat",
  title,
  line: "",
  when: "",
  day: 0,
  bot: botById(bot),
  ...over,
})

/** What is pinned, and a prompt in each state a wait can be in. */
const threads = (): Thread[] => {
  const now = Date.now()
  const waiting = { state: "waiting" as const }
  const session = { kind: "session" as const }
  return [
    row("drawer", "Smoother drawer in Gots", "hermes", {
      ...session,
      pinned: true,
      state: "working",
      line: "Checks running",
    }),
    row("pack", "Holiday packing list", "scout", {
      pinned: true,
      unread: true,
      line: "Added chargers and the kids’ passports.",
    }),
    row("login", "Fix the login bug", "hermes", {
      ...waiting,
      ...session,
      reason: "2 questions to answer",
    }),
    row("packages", "Clean up old packages", "courier", {
      ...waiting,
      ...session,
      reason: "Approve rm -rf node_modules",
      endsAt: now + 4.9 * MINUTE,
    }),
    row("disk", "Free up disk space", "homelab", {
      ...waiting,
      ...session,
      reason: "Timed out",
      ranOut: "approval",
    }),
    row("notes", "Draft the release notes", "scout", {
      ...waiting,
      ...session,
      reason: "Went ahead without you",
      ranOut: "question",
    }),
  ]
}

const ANSWERS: AnswerRow[] = [
  {
    id: "brief",
    name: "Morning brief",
    line: "3 pull requests wait on your review. Main is green.",
    at: 3,
    when: "7:05",
    bot: botById("hermes"),
  },
  {
    id: "fares",
    name: "Lisbon fares",
    line: "Returns from Lisbon start at €86 on Tuesday.",
    at: 2,
    when: "7:00",
    bot: botById("scout"),
  },
  {
    id: "stale",
    name: "Weekly look at old pull requests",
    line: "Five open pull requests are older than a week.",
    at: 1,
    when: "Mon 9:00",
    bot: botById("hermes"),
  },
]

/** The list over sample rows: an answer opened stays until another row is, as in the app. */
function Inbox({
  lineup,
  phone,
  empty,
  answersOnly,
}: {
  lineup?: boolean
  phone?: boolean
  empty?: boolean
  answersOnly?: boolean
}) {
  const [rows, setRows] = useState(() => (empty || answersOnly ? [] : threads()))
  const [answers, setAnswers] = useState(empty ? [] : ANSWERS)
  const [current, setCurrent] = useState<string>()
  // One bot's own hub: its rows carry no faces.
  const faced = <T extends { bot?: unknown }>(all: T[]) =>
    lineup ? all : all.map((one) => ({ ...one, bot: undefined }))
  const go = (id: string) => {
    if (id !== current) setAnswers((all) => all.filter((a) => a.id !== current))
    setCurrent(id)
  }
  return (
    <DeviceProvider device={phone ? "phone" : "desktop"}>
      <HubScope bot={botById("hermes")} className="w-80 bg-sidebar p-3 text-foreground">
        <SidebarThreads
          rows={faced(rows)}
          answers={faced(answers)}
          current={current}
          onOpen={(t) => go(t.id)}
          onAnswer={(a) => go(a.id)}
          onRead={(read) =>
            setAnswers((all) => all.filter((a) => !read.some((r) => r.id === a.id)))
          }
          onAskAgain={(t) => setRows((all) => all.filter((r) => r.id !== t.id))}
        />
      </HubScope>
    </DeviceProvider>
  )
}

const meta = {
  title: "Redesign/Molecules/Sidebar inbox",
  component: Inbox,
  tags: ["new-in-the-app"],
} satisfies Meta<typeof Inbox>

export default meta
type Story = StoryObj<typeof meta>

export const OneBot: Story = { name: "One bot" }

/** Every bot's in one list, each row with its bot's face. */
export const Lineup: Story = { args: { lineup: true } }

export const AnswersOnly: Story = { name: "Answers only", args: { answersOnly: true } }

export const Empty: Story = { args: { empty: true } }

export const Phone: Story = { args: { phone: true } }
