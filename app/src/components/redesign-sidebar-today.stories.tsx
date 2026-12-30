import type { Meta, StoryObj } from "@storybook/react-vite"
import { useState } from "react"

import { botById } from "./bots"
import { HubScope } from "./hub-scope"
import { DeviceProvider } from "./responsive"
import { ThreadSideList, type SidebarThreadsProps } from "./sidebar-threads"
import type { LaterRow, Thread } from "./threads-data"

const MINUTE = 60_000

const row = (id: string, title: string, bot: string, over: Partial<Thread>): Thread => ({
  id,
  kind: "chat",
  title,
  line: "",
  when: "14:00",
  day: 0,
  bot: botById(bot),
  ...over,
})

/** What every bot is doing today, with a prompt in each state a wait can be in. */
const rows = (): Thread[] => {
  const now = Date.now()
  const waiting = { state: "waiting" as const }
  const session = { kind: "session" as const }
  const closed = { archived: true, closedDay: 0 }
  return [
    row("login", "Fix the login bug", "hermes", {
      ...waiting,
      ...session,
      reason: "2 questions to answer",
    }),
    row("porto", "Weekend in Porto", "scout", {
      ...waiting,
      reason: "Awaiting your answer",
      endsAt: now + 90 * MINUTE,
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
    row("cert", "Renew the certificate", "hermes", { state: "working", line: "Working" }),
    row("shopping", "Shopping for Friday", "chef", { line: "The list is ready", unread: true }),
    row("budget", "November budget", "ledger", { line: "4% under budget" }),
    row("slider", "Servings slider", "chef", { ...session, line: "Added the slider." }),
    row("parcel", "Where is the parcel", "courier", {
      ...closed,
      closedAt: 2,
      line: "Delivered to the neighbour",
    }),
    row("gym", "Gym plan for December", "scout", {
      ...closed,
      closedAt: 1,
      line: "Three days a week",
    }),
  ]
}

const LATER: LaterRow[] = [
  {
    id: "flights",
    title: "Flight prices",
    time: "15:00",
    line: "Every day",
    bot: botById("scout"),
  },
]

/** The list over sample threads: Done, Undo and Ask again move the rows as the app's writes would. */
function Today({
  spotlight,
  phone,
  open = false,
  ...props
}: Partial<SidebarThreadsProps> & { spotlight?: boolean; phone?: boolean; open?: boolean }) {
  const [threads, setThreads] = useState(rows)
  const [unfolded, setUnfolded] = useState(open)
  const change = (id: string, over: Partial<Thread>) =>
    setThreads((all) => all.map((t) => (t.id === id ? { ...t, ...over } : t)))
  // Spotlight is one bot's hub: its rows carry no faces.
  const faced = <T extends { bot?: unknown }>(all: T[]) =>
    spotlight ? all.map((t) => ({ ...t, bot: undefined })) : all
  return (
    <DeviceProvider device={phone ? "phone" : "desktop"}>
      <HubScope bot={botById("hermes")} className="w-80 bg-sidebar p-3 text-foreground">
        <ThreadSideList
          rows={faced(threads)}
          later={faced(LATER)}
          unfolded={unfolded}
          onFold={setUnfolded}
          onOpen={(t) => t.ranOut && change(t.id, { state: undefined, ranOut: undefined })}
          onDone={(t) => {
            change(t.id, { archived: true, closedDay: 0, closedAt: Date.now() })
            return () =>
              change(t.id, { archived: false, closedDay: undefined, closedAt: undefined })
          }}
          onAskAgain={(t) => change(t.id, { state: "working", ranOut: undefined, line: "Working" })}
          {...props}
        />
      </HubScope>
    </DeviceProvider>
  )
}

const meta = {
  title: "Redesign/Molecules/Sidebar today",
  component: Today,
  tags: ["new-in-the-app"],
} satisfies Meta<typeof Today>

export default meta
type Story = StoryObj<typeof meta>

/** Needs you, Working and Later stand open; idle and done fold into one row. */
export const Lineup: Story = {}

/** Hover or focus an idle row for its Done. */
export const Unfolded: Story = { args: { open: true } }

export const Spotlight: Story = { args: { spotlight: true, open: true } }

export const Empty: Story = { args: { rows: [], later: [] } }

/** On a phone, a swipe right on an idle row uncovers Done. */
export const Phone: Story = {
  args: { open: true, phone: true },
}
