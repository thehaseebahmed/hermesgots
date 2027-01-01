/**
 * The Previewer, as the Panel board draws it: a chat with Hermes, and a file opened from it. On a
 * phone the file rises as a sheet that leaves the chat's top in view; from 1024 px it is a panel at
 * the right edge with the chat beside it. A picture shows the files around it in a strip, a note
 * reads as a reply does, and where the host can save it, Write edits its markdown.
 */
import { useState } from "react"

import { BOTS } from "./bots"
import { BotText, DayLine, MyBubble } from "./chat-parts"
import { HubScope } from "./hub-scope"
import { Presence } from "./presence"
import { Previewer, type NoteTab, type PreviewFile } from "./previewer"
import { useDevice } from "./responsive"

export type PreviewerStart =
  "image" | "note" | "write" | "soul" | "discard" | "page" | "file" | "loading" | "failed"

const HERMES = BOTS[0]

/** Where the moments' clock stands: Tuesday 16 December, 15:00. */
const NOW = new Date(2026, 11, 16, 15, 0).getTime()

/** A harbour at sunset, drawn rather than shipped, so the stories need no picture file. */
const HARBOR = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b3a7a"/><stop offset=".55" stop-color="#f08a5d"/><stop offset="1" stop-color="#f9c784"/></linearGradient></defs><rect width="300" height="200" fill="url(#s)"/><circle cx="210" cy="112" r="26" fill="#ffe0a3"/><rect y="124" width="300" height="76" fill="#2c3e64"/><path d="M40 124h70l-10 14H50z" fill="#1b2440"/><path d="M74 60v64M74 64l28 50H74z" stroke="#1b2440" stroke-width="3" fill="#f4efe6"/><path d="M0 150h300M20 166h260M60 182h180" stroke="#f9c784" stroke-opacity=".35"/></svg>`,
)}`

const LAUNCH = `# Launch plan

Ship the new app to testers on **Friday**.

## Goals

- Every screen in light and dark
- The Previewer opens files beside the chat
- No button words on two lines

## To do

- [x] Draw the Panel
- [ ] Build it
- [ ] Put it on the candidate site
`

const SOUL = `# Soul

Warm, brief and plain. Says when it isn’t sure.
Prefers short answers.
`

const PAGE = `<!doctype html><html><head><style>body{font:16px system-ui;margin:24px;color:#1d2030}h1{font-size:22px}</style></head><body><h1>Lisbon fares</h1><p>Cheapest this week: <b>€84</b> on Thursday.</p></body></html>`

const at = (hours: number) => NOW - hours * 3_600_000

/** The five files the chat holds. */
const CHAT: PreviewFile[] = [
  {
    key: "harbor",
    name: "harbor-sunset.png",
    type: "image/png",
    size: 1_887_437,
    from: "Hermes",
    at: at(0.75),
    where: "site/assets",
    width: 2048,
    height: 1365,
    src: HARBOR,
  },
  {
    key: "plan",
    name: "launch-plan.md",
    type: "text/markdown",
    size: 412,
    from: "Hermes",
    at: at(1),
    where: "notes",
    text: LAUNCH,
  },
  {
    key: "fares",
    name: "fares.html",
    type: "text/html",
    size: 1_204,
    from: "Hermes",
    at: at(3),
    where: "site",
    text: PAGE,
  },
  {
    key: "call",
    name: "standup.m4a",
    type: "audio/mp4",
    size: 3_400_000,
    from: "You",
    at: at(5),
  },
  {
    key: "backup",
    name: "site-backup.zip",
    type: "application/zip",
    size: 18_300_000,
    from: "Hermes",
    at: at(26),
    where: "backups",
    src: "data:application/zip;base64,UEsFBgAAAAAAAAAAAAAAAAAAAAAAAA==",
  },
]

const SOUL_FILE: PreviewFile = { key: "soul", name: "Soul", from: "Hermes", text: SOUL }

/** The file each moment opens on, and how it opens. */
const OPENS: Record<
  PreviewerStart,
  { files: PreviewFile[]; index: number; note?: NoteTab; draft?: string }
> = {
  image: { files: CHAT, index: 0 },
  note: { files: CHAT, index: 1 },
  write: {
    files: CHAT,
    index: 1,
    note: "write",
    draft: LAUNCH.replace("**Friday**", "**Thursday**").replace("- [ ] Build it", "- [x] Build it"),
  },
  soul: { files: [SOUL_FILE], index: 0, note: "write" },
  discard: {
    files: [SOUL_FILE],
    index: 0,
    note: "write",
    draft: `${SOUL}Never books anything before 10.\n`,
  },
  page: { files: CHAT, index: 2 },
  file: { files: CHAT, index: 4 },
  loading: {
    files: [
      {
        key: "harbor",
        name: "harbor-sunset.png",
        type: "image/png",
        from: "Hermes",
        loading: true,
      },
    ],
    index: 0,
  },
  failed: {
    files: [
      {
        key: "harbor",
        name: "harbor-sunset.png",
        type: "image/png",
        from: "Hermes",
        failed: "Couldn’t reach Hermes’s host.",
      },
    ],
    index: 0,
  },
}

export function PreviewerScreen({ start = "image" }: { start?: PreviewerStart }) {
  const device = useDevice()
  const opens = OPENS[start]
  const [open, setOpen] = useState(true)
  const [index, setIndex] = useState(opens.index)
  // Saving a note the bot made needs plugin work; a bot's own Soul saves today. The board draws
  // both, so Write shows on either here.
  const saves = start === "write" || start === "soul" || start === "discard"
  return (
    <HubScope
      bot={HERMES}
      className="relative flex size-full flex-col overflow-hidden bg-background text-foreground"
    >
      <header className="flex h-14 shrink-0 items-center px-4 pt-[var(--safe-top)] font-semibold">
        {HERMES.name}
      </header>
      <div
        className={
          device === "phone"
            ? "min-h-0 flex-1 overflow-y-auto px-4"
            : "min-h-0 flex-1 overflow-y-auto px-7 pr-[492px]"
        }
      >
        <div className="mx-auto flex max-w-[672px] flex-col gap-4 py-4">
          <DayLine label="Today" />
          <MyBubble
            text="Can you make a header picture for the site, and a plan for the launch?"
            botName={HERMES.name}
          />
          <BotText
            text="Here’s the harbour at sunset, and the launch plan as a note."
            by={HERMES}
          />
          <MyBubble
            text="Thanks"
            botName={HERMES.name}
            files={CHAT.slice(0, 2).map((f) => f.name)}
            onOpenFile={(i) => {
              setIndex(i)
              setOpen(true)
            }}
          />
        </div>
      </div>
      <Presence>
        {open && (
          <Previewer
            key={start}
            files={opens.files}
            index={index}
            onIndex={setIndex}
            onClose={() => setOpen(false)}
            others="Same chat"
            onQuote={opens.files === CHAT ? () => setOpen(false) : undefined}
            onSave={saves ? async () => undefined : undefined}
            onRemove={start === "soul" ? async () => undefined : undefined}
            onRetry={start === "failed" ? () => undefined : undefined}
            start={{
              note: opens.note,
              draft: opens.draft,
              leaving: start === "discard",
            }}
          />
        )}
      </Presence>
    </HubScope>
  )
}
