/**
 * Variations of the sidebar with Today gone: what you pinned, then an inbox of what routines
 * answered. An answer leaves the inbox once you have read it and moved on, and stays in Routines.
 * They are drawn here, over sample rows, until one is picked.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"
import { CheckCheckIcon, CheckIcon, ChevronUpIcon, HistoryIcon, InboxIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { Spinner } from "@/components/ui/spinner"
import { cn } from "@/lib/utils"
import { BOTS } from "./bots"
import { ChatLog } from "./chat-screen"
import { chatSeed, type ChatItem } from "./chat-seed"
import { Composer } from "./composer"
import { Hub, WideColumn } from "./hub"
import { HubScope } from "./hub-scope"
import { PLACE_LINES, type PlaceLine } from "./menu-data"
import { PhoneMenuDrawer } from "./phone-drawer"
import type { PlaceId } from "./places"
import { Presence } from "./presence"
import { DeviceProvider, useDevice } from "./responsive"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"
import { BotCard, PlaceList, SearchGhost, SidebarFoot, SidebarFrame } from "./sidebar"
import { ThreadLine } from "./sidebar-threads"
import { CountBadge, UnreadDot } from "./status-marks"
import { KIND_ICON, type Thread } from "./threads-data"
import { usePlacesChrome } from "./use-places-chrome"

type Variation = "list" | "waits" | "preview" | "tray"

const hermes = BOTS[0]
const USAGE = {}
const MINUTE = 60_000

interface Answer {
  id: string
  name: string
  when: string
  text: string
}

const ANSWERS: Answer[] = [
  {
    id: "brief",
    name: "Morning brief",
    when: "7:05",
    text: "3 pull requests wait on your review. Main is green. Build 1.9.2 went to testers at 6:40. Nothing failed overnight.",
  },
  {
    id: "fares",
    name: "Lisbon fares",
    when: "7:00",
    text: "Returns from Lisbon start at €86 on Tuesday and €94 on Wednesday.",
  },
  {
    id: "stale",
    name: "Weekly look at old pull requests",
    when: "Mon 9:00",
    text: "Five open pull requests are older than a week. Two only need a rebase.",
  },
]

const row = (id: string, title: string, over: Partial<Thread>): Thread => ({
  id,
  kind: "chat",
  title,
  line: "",
  when: "",
  day: 0,
  ...over,
})

const PINNED: Thread[] = [
  row("therm", "Thermostat schedule", { line: "Set to 18° from 22:00.", unread: true }),
  row("drawer", "Smoother drawer in Gots", {
    kind: "session",
    line: "Checks running",
    state: "working",
  }),
  row("pack", "Holiday packing list", { line: "Added chargers and the kids’ passports." }),
]

const waits = (): Thread[] => [
  row("pkgs", "Clean up old packages", {
    state: "waiting",
    reason: "Approve rm -rf node_modules",
    endsAt: Date.now() + 4.9 * MINUTE,
  }),
  row("login", "Fix the login bug", {
    kind: "session",
    state: "waiting",
    reason: "2 questions to answer",
  }),
]

/** A wait has one home: its place's line, unless the inbox lists it. */
const linesFor = (variation: Variation): Partial<Record<PlaceId, PlaceLine>> => {
  const wait: PlaceLine =
    variation === "waits" ? { line: "" } : { line: "1 needs you", tone: "info" }
  return { ...PLACE_LINES, projects: { line: "" }, code: wait, threads: wait }
}

function useInbox(empty?: boolean, reading?: string) {
  const [gone, setGone] = useState<string[]>([])
  const [open, setOpen] = useState(reading)
  const answers = empty ? [] : ANSWERS
  const left = answers.filter((a) => !gone.includes(a.id))
  return {
    answers,
    open,
    left,
    isGone: (id: string) => gone.includes(id),
    /** An answer leaves the inbox when you move on from it, not under the finger that opened it. */
    go: (id?: string) => {
      if (id === open) return
      if (open && ANSWERS.some((a) => a.id === open)) setGone((all) => [...all, open])
      setOpen(id)
    },
    read: (ids: string[]) => setGone((all) => [...all, ...ids]),
  }
}
type Inbox = ReturnType<typeof useInbox>

function Heading({ name, children }: { name: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center gap-2 pl-3">
      <h3 className="flex-1 text-[13px] font-semibold text-muted-foreground">{name}</h3>
      {children}
    </div>
  )
}

function ReadAll({ inbox }: { inbox: Inbox }) {
  if (inbox.left.length < 2) return null
  return (
    <button
      type="button"
      aria-label="Mark all read"
      onClick={() => inbox.read(inbox.left.map((a) => a.id))}
      className="inline-flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
    >
      <CheckCheckIcon aria-hidden className="size-4" />
    </button>
  )
}

function AnswerRow({
  answer,
  inbox,
  preview,
  onOpen,
}: {
  answer: Answer
  inbox: Inbox
  preview?: boolean
  onOpen: () => void
}) {
  const gone = inbox.isGone(answer.id)
  const current = inbox.open === answer.id
  const wide = useDevice() !== "phone"
  return (
    <div
      inert={gone}
      className={cn(
        "grid transition-[grid-template-rows,opacity] duration-[var(--dur-medium2)] ease-[var(--ease-emphasized-decelerate)] motion-reduce:transition-none",
        gone ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]",
      )}
    >
      <div className="group relative min-h-0 overflow-hidden">
        <button
          type="button"
          aria-current={current ? "page" : undefined}
          onClick={onOpen}
          className={cn(
            "flex min-h-12 w-full gap-3 rounded-xl px-3 text-left hover:bg-accent",
            preview ? "items-start py-2.5" : "items-center py-1.5",
            current && "bg-accent",
          )}
        >
          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-routine-soft text-routine-ink">
            <HistoryIcon aria-hidden className="size-3.5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span
                className={cn(
                  "min-w-0 flex-1 truncate text-sm",
                  current ? "font-medium" : "font-semibold",
                )}
              >
                {answer.name}
              </span>
              <span
                className={cn(
                  "shrink-0 text-xs text-muted-foreground tabular-nums",
                  wide && "group-focus-within:invisible group-hover:invisible",
                )}
              >
                {answer.when}
              </span>
            </span>
            <span
              className={cn(
                "text-xs text-muted-foreground",
                preview ? "mt-0.5 line-clamp-3 leading-relaxed" : "block truncate",
              )}
            >
              {answer.text}
            </span>
          </span>
        </button>
        {wide && (
          <button
            type="button"
            aria-label={`Mark ${answer.name} read`}
            onClick={() => inbox.read([answer.id])}
            className={cn(
              "absolute right-1 inline-flex size-11 items-center justify-center rounded-full bg-accent text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-foreground",
              preview ? "top-0" : "inset-y-0 my-auto",
            )}
          >
            <CheckIcon aria-hidden className="size-4" />
          </button>
        )}
      </div>
    </div>
  )
}

function PinnedTile({
  thread,
  current,
  onOpen,
}: {
  thread: Thread
  current: boolean
  onOpen: () => void
}) {
  const Icon = KIND_ICON[thread.kind]
  return (
    <button
      type="button"
      aria-current={current ? "page" : undefined}
      onClick={onOpen}
      className={cn(
        "relative flex h-[88px] min-w-0 flex-col justify-between rounded-[18px] bg-card p-2.5 text-left ring-1 ring-border ring-inset hover:bg-accent",
        current && "bg-accent",
      )}
    >
      <Icon aria-hidden className="size-4 text-muted-foreground" />
      <span className="line-clamp-2 text-xs leading-snug font-medium">{thread.title}</span>
      {thread.state === "working" ? (
        <Spinner aria-label="Working" className="absolute top-2.5 right-2.5 text-(--hub)" />
      ) : (
        thread.unread && <UnreadDot className="absolute top-3 right-3" />
      )}
    </button>
  )
}

/** What stands under the places, or under the bot card in the phone's menu. */
function Lists({
  variation,
  inbox,
  onOpen,
  trayOpen,
}: {
  variation: Variation
  inbox: Inbox
  onOpen: (id: string) => void
  trayOpen?: boolean
}) {
  const [waiting] = useState(waits)
  const [raised, setRaised] = useState(!!trayOpen)
  const needs = variation === "waits" && inbox.answers.length > 0 ? waiting : []
  const line = (t: Thread) => (
    <ThreadLine key={t.id} row={t} current={inbox.open === t.id} onOpen={() => onOpen(t.id)} />
  )
  const answers = (preview?: boolean) =>
    inbox.answers.map((a) => (
      <AnswerRow
        key={a.id}
        answer={a}
        inbox={inbox}
        preview={preview}
        onOpen={() => onOpen(a.id)}
      />
    ))
  const empty = !inbox.left.length && !needs.length

  return (
    <>
      <section aria-label="Pinned" className="flex flex-col">
        <Heading name="Pinned" />
        {variation === "preview" ? (
          <div className="grid grid-cols-3 gap-2">
            {PINNED.map((t) => (
              <PinnedTile
                key={t.id}
                thread={t}
                current={inbox.open === t.id}
                onOpen={() => onOpen(t.id)}
              />
            ))}
          </div>
        ) : (
          PINNED.map(line)
        )}
      </section>
      {variation === "tray" ? (
        <section
          aria-label="Inbox"
          className="sticky -bottom-3 z-10 -mx-3 mt-auto -mb-3 shrink-0 border-t border-border bg-sidebar px-3 py-2"
        >
          <button
            type="button"
            aria-expanded={raised}
            onClick={() => setRaised(!raised)}
            className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium hover:bg-accent"
          >
            <InboxIcon aria-hidden className="size-[18px] shrink-0 text-muted-foreground" />
            <span className="flex-1">Inbox</span>
            {empty ? (
              <span className="text-xs text-muted-foreground">All read</span>
            ) : (
              <>
                <span className="sr-only">{inbox.left.length} unread</span>
                <CountBadge count={inbox.left.length} className="ring-sidebar" />
              </>
            )}
            <ChevronUpIcon
              aria-hidden
              className={cn(
                "size-4 shrink-0 text-muted-foreground transition-transform duration-[var(--dur-short4)] motion-reduce:transition-none",
                raised && "rotate-180",
              )}
            />
          </button>
          <div
            inert={!raised}
            className={cn(
              "grid transition-[grid-template-rows] duration-[var(--dur-medium2)] ease-[var(--ease-emphasized-decelerate)] motion-reduce:transition-none",
              raised ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
            )}
          >
            <div className="min-h-0 overflow-hidden">{answers()}</div>
          </div>
        </section>
      ) : (
        <section aria-label="Inbox" className="flex flex-col">
          <Heading name="Inbox">
            <ReadAll inbox={inbox} />
          </Heading>
          {needs.map(line)}
          {answers(variation === "preview")}
          {empty && <p className="px-3 pb-2 text-sm text-muted-foreground">All read</p>}
        </section>
      )}
    </>
  )
}

interface SidebarProps {
  variation: Variation
  empty?: boolean
  /** The answer or thread open as the story starts. */
  reading?: string
  trayOpen?: boolean
  /** The phone's menu starts shut, over the page. */
  shut?: boolean
}

function pageItems(open?: string): ChatItem[] {
  const answer = ANSWERS.find((a) => a.id === open)
  if (!answer) return chatSeed("talk", hermes.name).items
  return [
    {
      k: "bot",
      t: answer.text,
      routine: { name: answer.name, when: answer.when, runId: answer.id },
    },
  ]
}

function WideSidebar({ variation, inbox, trayOpen }: SidebarProps & { inbox: Inbox }) {
  const lines = linesFor(variation)
  const chrome = usePlacesChrome({
    current: inbox.open ? null : "chat",
    lines,
    onGo: () => inbox.go(),
    scope: hermes.id,
  })
  return (
    <SidebarFrame usage={USAGE}>
      <PlaceList {...chrome.list} onSearch={() => undefined} head={<BotCard bot={hermes} />} />
      <Lists variation={variation} inbox={inbox} onOpen={inbox.go} trayOpen={trayOpen} />
    </SidebarFrame>
  )
}

function SidebarVariation(props: SidebarProps) {
  const { variation, empty, reading, shut, trayOpen } = props
  const inbox = useInbox(empty, reading)
  const [menu, setMenu] = useState(!shut)
  const page = <ChatLog items={pageItems(inbox.open)} botName={hermes.name} />
  const dock = <Composer botName={hermes.name} value="" />
  if (useDevice() !== "phone")
    return (
      <HubScope bot={hermes} className="flex size-full bg-background text-foreground">
        <WideSidebar {...props} inbox={inbox} />
        <WideColumn dock={dock}>{page}</WideColumn>
      </HubScope>
    )
  return (
    <Hub
      bot={hermes}
      onMenu={() => setMenu(true)}
      dock={dock}
      over={
        <Presence>
          {menu && (
            <PhoneMenuDrawer onClose={() => setMenu(false)}>
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-3">
                <div className="flex items-start gap-1">
                  <div className="min-w-0 flex-1">
                    <BotCard bot={hermes} />
                  </div>
                  <SearchGhost className="my-1.5" />
                </div>
                <Lists
                  variation={variation}
                  inbox={inbox}
                  trayOpen={trayOpen}
                  onOpen={(id) => {
                    inbox.go(id)
                    setMenu(false)
                  }}
                />
              </div>
              <SidebarFoot usage={USAGE} />
            </PhoneMenuDrawer>
          )}
        </Presence>
      }
    >
      {page}
    </Hub>
  )
}

function Compared({ variation, label }: { variation: Variation; label: string }) {
  const inbox = useInbox()
  return (
    <section aria-label={label} className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold">{label}</h2>
      <HubScope
        bot={hermes}
        className="h-[800px] w-80 overflow-hidden rounded-2xl text-foreground ring-1 ring-border"
      >
        <WideSidebar variation={variation} inbox={inbox} />
      </HubScope>
    </section>
  )
}

const meta = {
  title: "Redesign/Molecules/Sidebar inbox",
  component: SidebarVariation,
  tags: ["needs-plugin-work"],
  parameters: SCREEN_PARAMETERS,
  render: (args) => (
    <Screen>
      <SidebarVariation {...args} />
    </Screen>
  ),
} satisfies Meta<typeof SidebarVariation>

export default meta
type Story = StoryObj<typeof meta>

/** The four beside each other, at the docked sidebar's own width. */
export const SideBySide: Story = {
  name: "Side by side",
  args: { variation: "list" },
  render: () => (
    <DeviceProvider device="desktop">
      <div className="flex min-h-dvh w-max gap-6 bg-background p-6">
        <Compared variation="list" label="A. Pinned, then inbox" />
        <Compared variation="waits" label="B. Inbox with what needs you" />
        <Compared variation="preview" label="C. Pinned tiles, answers to read" />
        <Compared variation="tray" label="D. Inbox at the foot" />
      </div>
    </DeviceProvider>
  ),
}

export const List: Story = {
  name: "A. Pinned, then inbox",
  args: { variation: "list" },
}

export const Waits: Story = {
  name: "B. Inbox with what needs you",
  args: { variation: "waits" },
}

export const Preview: Story = {
  name: "C. Pinned tiles, answers to read",
  args: { variation: "preview" },
}

export const Tray: Story = {
  name: "D. Inbox at the foot",
  args: { variation: "tray" },
}

export const TrayRaised: Story = {
  name: "D. Inbox at the foot, raised",
  args: { variation: "tray", trayOpen: true },
}

/** Open another row and this one leaves the inbox. */
export const Reading: Story = {
  name: "Reading an answer",
  args: { variation: "waits", reading: "brief", shut: true },
}

export const Empty: Story = {
  name: "All read",
  args: { variation: "waits", empty: true },
}
