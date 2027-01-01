/**
 * What the Shelf board draws outside the app's own screens: Android's share sheet with Save to
 * Shelf at its head, and a chat where you ask a bot to save something and it later answers from it.
 */
import { BookmarkPlusIcon, CheckIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { BOTS, botById } from "./bots"
import { CoinFace } from "./coin-face"
import { HubScope } from "./hub-scope"
import { INPUT } from "./page-frame"
import { KindChip } from "./shelf-parts"
import { type ShelfItem } from "./shelf-data"

/** Another app's page behind Android's share sheet, with Save to Shelf above the chats. */
export function ShareMock({
  item,
  why,
  onWhy,
  saved,
  onSave,
}: {
  item: ShelfItem
  why: string
  onWhy: (v: string) => void
  saved: boolean
  onSave: () => void
}) {
  return (
    <div className="relative size-full overflow-hidden bg-[oklch(0.97_0.01_80)] text-[oklch(0.25_0_0)]">
      <div className="flex flex-col gap-3 p-6 pt-12">
        <p className="text-xs tracking-wide uppercase opacity-60">{item.source}</p>
        <p className="font-serif text-3xl leading-tight">{item.title}</p>
        <p className="font-serif text-lg opacity-70">{item.take}</p>
      </div>
      <div className="absolute inset-0 bg-black/40" />
      <div className="absolute inset-x-0 bottom-0 flex flex-col gap-4 rounded-t-[28px] bg-background p-5 pb-8 text-foreground shadow-2xl">
        <div className="flex items-center gap-3">
          <KindChip kind={item.kind} />
          <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{item.url}</span>
        </div>
        <div className="flex flex-col gap-3 rounded-[22px] bg-muted/60 p-4">
          <p className="flex items-center gap-2 font-semibold">
            <BookmarkPlusIcon aria-hidden className="size-5" />
            Save to Shelf
          </p>
          <input
            aria-label="Why save it?"
            className={cn(INPUT, "bg-background")}
            placeholder="Why save it? (optional)"
            value={why}
            onChange={(e) => onWhy(e.target.value)}
          />
          <button
            type="button"
            onClick={onSave}
            className="inline-flex h-12 items-center justify-center gap-1.5 rounded-full bg-foreground text-base font-semibold whitespace-nowrap text-background"
          >
            {saved && <CheckIcon aria-hidden className="size-5" />}
            {saved ? "Saved. Hermes is reading it." : "Save to Shelf"}
          </button>
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-muted-foreground">Or send to a chat</p>
          <div className="flex gap-4">
            {BOTS.slice(0, 4).map((b) => (
              <span key={b.id} className="flex w-14 flex-col items-center gap-1 text-xs">
                <CoinFace coin={b} size={44} label={b.name} />
                {b.name}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

/** A bubble in the chat mock: yours on the right, the bot's on the left. */
function Bubble({ mine, children }: { mine?: boolean; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "max-w-[85%] rounded-[22px] px-4 py-2.5",
        mine ? "self-end bg-(--hub-soft)" : "self-start bg-muted",
      )}
    >
      {children}
    </div>
  )
}

/** A chat where you ask to save a page, and later ask what you saved, with numbered sources. */
export function ChatMock({
  item,
  sources,
  onSource,
}: {
  item: ShelfItem
  sources: ShelfItem[]
  onSource: (id: string) => void
}) {
  const bot = botById("hermes")
  return (
    <HubScope bot={bot} className="flex size-full flex-col bg-background text-foreground">
      <header className="flex items-center gap-3 px-4 pt-6 pb-3">
        <CoinFace coin={bot} size={36} label={bot.name} />
        <span className="font-semibold">{bot.name}</span>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-6">
        <Bubble mine>Save this for the sync design {item.url}</Bubble>
        <div className="flex max-w-[85%] flex-col gap-2 self-start rounded-[22px] bg-muted p-3">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-success-ink">
            <CheckIcon aria-hidden className="size-3.5" />
            Saved to Shelf
          </span>
          <span className="flex items-center gap-2">
            <KindChip kind={item.kind} />
            <span className="truncate font-medium">{item.title}</span>
          </span>
          <span className="text-sm text-muted-foreground">
            Reading it now. Ask me about it anytime.
          </span>
        </div>
        <p className="self-center text-xs text-muted-foreground">Two days later</p>
        <Bubble mine>What did I save on sync?</Bubble>
        <Bubble>
          Two ways: keep a full copy on each device and merge with CRDTs [1], or let one server
          settle conflicts property by property [2].
        </Bubble>
        <div className="flex flex-wrap gap-2 self-start">
          {sources.map((s, i) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSource(s.id)}
              className="inline-flex h-9 max-w-[260px] items-center gap-1.5 rounded-full bg-muted px-3 text-sm whitespace-nowrap hover:bg-accent"
            >
              <span className="font-semibold">{i + 1}</span>
              <span className="truncate">{s.title}</span>
            </button>
          ))}
        </div>
      </div>
    </HubScope>
  )
}
