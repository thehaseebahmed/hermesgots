/**
 * Shelf, as the board draws it. The home opens on one pick for the time you have, a box to ask the
 * shelf, what was just saved, then everything by kind and, on a wide screen, by who saved it. An item
 * opens full size: why you saved it, its summary, points and parts, or its steps while the host
 * reads it, or three fixes when it couldn't. An answer opens full size with the items it used. The
 * stories also draw Android's share sheet with Save to Shelf, and a chat that saves and answers.
 */
import { useEffect, useRef, useState } from "react"
import { BookmarkIcon, MessageCircleIcon, UploadIcon } from "lucide-react"

import { BOTS, botById } from "./bots"
import { Toast } from "./hub"
import { FootSlot, INPUT, PageFrame, PageSheet, PillButton } from "./page-frame"
import { useDevice } from "./responsive"
import {
  LOCAL_FIRST,
  OTHER_HOST,
  SEED,
  SEED_ANSWER,
  filtered,
  fits,
  type ShelfAnswer,
  type ShelfFilter,
  type ShelfItem,
  saversOf,
  shelfCounts,
} from "./shelf-data"
import { ChatMock, ShareMock } from "./shelf-mocks"
import {
  AnswerActs,
  AnswerPage,
  ItemActs,
  ItemPage,
  JustSaved,
  PickCard,
  ShelfCard,
  ShelfHome,
  ShelfPageHead,
  ShelfFilters,
} from "./shelf-parts"
import { StartBox, StartButton, StartSend, useStartChoice } from "./start-box"

export type ShelfStart =
  | "home"
  | "saving"
  | "chat"
  | "item"
  | "pick"
  | "shared"
  | "ask"
  | "reading"
  | "loading"
  | "failed"
  | "empty"
  | "super"

/** The item each moment opens on. */
const OPEN: Partial<Record<ShelfStart, string>> = { item: "a1", reading: "b1", failed: "x1" }

const seedFor = (start: ShelfStart): ShelfItem[] =>
  start === "empty" ? [] : start === "super" ? [...SEED, ...OTHER_HOST] : SEED

/** An answer from the items whose words meet the question's, as the host's search would. */
function answerFrom(items: ShelfItem[], question: string): ShelfAnswer {
  if (question === SEED_ANSWER.question) return SEED_ANSWER
  const words = question
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 3)
  const used = items
    .filter((x) => x.state === "ready")
    .filter((x) =>
      words.some((w) => `${x.title} ${x.take} ${x.tags.join(" ")}`.toLowerCase().includes(w)),
    )
    .slice(0, 3)
  return {
    question,
    searched: items.length,
    text: used.length
      ? used.map((x) => x.take).join(" ")
      : "Nothing on the shelf matches that yet.",
    used: used.map((x) => ({
      id: x.id,
      title: x.title,
      kind: x.kind,
      source: x.source,
      part: x.parts[0]?.title,
    })),
  }
}

export function ShelfScreen({ start = "home" }: { start?: ShelfStart }) {
  const device = useDevice()
  const phone = device === "phone"
  const everyone = start === "super"
  const bot = BOTS[0]
  const [items, setItems] = useState<ShelfItem[]>(() => seedFor(start))
  const [open, setOpen] = useState<string | null>(OPEN[start] ?? null)
  const [answer, setAnswer] = useState<ShelfAnswer | null>(start === "ask" ? SEED_ANSWER : null)
  const [waiting, setWaiting] = useState(false)
  const [time, setTime] = useState<number | null>(start === "pick" ? 30 : null)
  const [turn, setTurn] = useState(0)
  const [later, setLater] = useState<string[]>([])
  const [filter, setFilter] = useState<ShelfFilter>("all")
  const [who, setWho] = useState(start === "shared" ? "scribe" : "all")
  const [startText, setStartText] = useState("")
  const startChoices = [
    { id: "ask", label: "Ask", icon: MessageCircleIcon },
    { id: "save", label: "Save", icon: BookmarkIcon },
    { id: "upload", label: "Upload", icon: UploadIcon },
  ]
  const [choice, setChoice] = useStartChoice("hermes", "shelf", startChoices)
  const [why, setWhy] = useState<string | null>(null)
  const [sheet, setSheet] = useState<"" | "paste" | "summary">("")
  const [draft, setDraft] = useState("")
  const [shareWhy, setShareWhy] = useState("For the Gots sync design")
  const [shared, setShared] = useState(false)
  const [toast, setToast] = useState("")
  const timers = useRef<number[]>([])
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), [])
  const after = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms))
  }
  const say = (words: string) => {
    setToast(words)
    after(() => setToast(""), 2600)
  }
  const patch = (id: string, change: Partial<ShelfItem>) =>
    setItems((all) => all.map((x) => (x.id === id ? { ...x, ...change } : x)))
  const nameOf = (x: ShelfItem) => botById(x.bot).name

  if (start === "saving")
    return (
      <ShareMock
        item={LOCAL_FIRST}
        why={shareWhy}
        onWhy={setShareWhy}
        saved={shared}
        onSave={() => setShared(true)}
      />
    )
  if (start === "chat")
    return (
      <div className="relative size-full">
        <ChatMock
          item={LOCAL_FIRST}
          sources={items.filter((x) => x.id === "a1" || x.id === "f1")}
          onSource={(id) => say(`Opens ${items.find((x) => x.id === id)?.title} on your shelf`)}
        />
        {toast && <Toast>{toast}</Toast>}
      </div>
    )

  const current = items.find((x) => x.id === open)
  const shown = items
  const { ready, unread } = shelfCounts(shown)
  const fit = time === null ? [] : fits(shown, time, later)
  const picked = fit.length ? fit[turn % fit.length] : undefined
  const just = shown
    .filter(
      (x) =>
        x.state === "reading" ||
        x.state === "failed" ||
        x.when === "Just now" ||
        x.when === "Today",
    )
    .slice(0, 3)
  const savers = saversOf(shown)
  const cards = filtered(shown, filter, who).map((x) => (
    <ShelfCard
      key={x.id}
      item={x}
      saver={nameOf(x)}
      coin={everyone || savers.length > 1 ? botById(x.bot) : undefined}
      onOpen={() => {
        setOpen(x.id)
        if (x.unread && x.state === "ready") patch(x.id, { unread: false })
      }}
    />
  ))
  const ask = (q: string) => {
    setStartText("")
    setOpen(null)
    setAnswer(answerFrom(shown, q))
    setWaiting(true)
    after(() => setWaiting(false), 900)
  }

  const home = (
    <ShelfHome
      title="Shelf"
      loading={start === "loading"}
      botName={bot.name}
      empty={!shown.length}
      lead={[
        { t: `${ready.length} saved · ` },
        { t: `${unread} unread`, tone: unread ? "info" : undefined },
      ]}
      pick={
        <PickCard
          time={time}
          onTime={(t) => {
            setTime(t)
            setTurn(0)
          }}
          item={picked}
          onStart={() => picked && setOpen(picked.id)}
          onAnother={() =>
            fit.length > 1 ? setTurn((n) => n + 1) : say("Only one fits. Try longer.")
          }
          onNotNow={() => {
            if (!picked) return
            setLater((l) => [...l, picked.id])
            say("Back next week")
          }}
        />
      }
      just={<JustSaved items={just} onOpen={setOpen} />}
      filters={
        <ShelfFilters
          items={shown}
          phone={phone}
          filter={filter}
          onFilter={setFilter}
          who={who}
          onWho={setWho}
          nameOf={(id) => botById(id).name}
        />
      }
      cards={cards}
    />
  )

  const itemPage = current && (
    <>
      <ShelfPageHead onBack={() => setOpen(null)} />
      <ItemPage
        item={current}
        saver={nameOf(current)}
        why={why}
        onWhy={(v, save) => {
          if (save) {
            patch(current.id, { why: (v ?? "").trim() })
            setWhy(null)
            say("Saved")
          } else setWhy(v)
        }}
        onUse={(i) => say(`Opens ${current.used[i]?.title}`)}
        onEditSummary={() => {
          setDraft(current.summary)
          setSheet("summary")
        }}
        onPaste={() => {
          setDraft("")
          setSheet("paste")
        }}
        onChrome={() => say(`Opens a chat asking ${nameOf(current)} to read it in your Chrome`)}
        onKeepLink={() => {
          patch(current.id, { state: "link", error: undefined })
          say("Kept the link")
        }}
        onRetry={() => {
          patch(current.id, { state: "reading", step: "fetching", error: undefined })
          say(`${nameOf(current)} is reading it again`)
        }}
      />
    </>
  )

  const answerPage = answer && (
    <>
      <ShelfPageHead onBack={() => setAnswer(null)} />
      <AnswerPage
        answer={answer}
        waiting={waiting}
        onSource={(id) => {
          setAnswer(null)
          setOpen(id)
        }}
      />
    </>
  )

  const foot = current ? (
    <FootSlot>
      <ItemActs
        item={current}
        onOpen={() => say(`Opens ${current.source}`)}
        onAsk={() => ask(`What does “${current.title}” say?`)}
        onDone={() => {
          patch(current.id, { done: !current.done, unread: false })
          say(current.done ? "Back on your shelf" : "Done. Still searchable.")
        }}
      />
    </FootSlot>
  ) : answer && !waiting ? (
    <FootSlot>
      <AnswerActs
        onChat={() => say("Opens a chat with the answer and its sources")}
        onResearch={() => say("Starts research from this question")}
      />
    </FootSlot>
  ) : !current && !answer ? (
    <FootSlot>
      <StartBox
        className="px-0"
        choices={startChoices}
        value={choice}
        onChoice={setChoice}
        text={startText}
        onText={setStartText}
        onSend={
          choice === "ask"
            ? () => startText.trim() && ask(startText.trim())
            : choice === "save"
              ? () => {
                  if (!startText.trim()) return
                  setStartText("")
                  say("Saved. Hermes is reading it.")
                }
              : undefined
        }
        placeholder={
          choice === "ask"
            ? "Ask what you saved…"
            : choice === "upload"
              ? "A file, up to 10 MB"
              : "Paste a link or some words"
        }
        label={
          choice === "ask"
            ? "Ask your shelf"
            : choice === "upload"
              ? "Upload to Shelf"
              : "Save to Shelf"
        }
        after={(typed) =>
          choice === "upload" ? (
            <StartButton tone="foreground" onClick={() => say("Choose a file")}>
              Choose
            </StartButton>
          ) : choice === "save" ? (
            <StartSend label="Save to Shelf" typed={typed} />
          ) : (
            <StartSend label="Ask your shelf" typed={typed} />
          )
        }
      />
    </FootSlot>
  ) : undefined

  const over = (
    <>
      {sheet && current && (
        <PageSheet
          title={sheet === "paste" ? "Paste the text" : "Edit the summary"}
          sub={sheet === "paste" ? `${nameOf(current)} reads what you paste` : current.title}
          onClose={() => setSheet("")}
        >
          <textarea
            aria-label={sheet === "paste" ? "The text" : "Summary"}
            className={`${INPUT} h-48 resize-none py-3`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <PillButton
            wide
            dark
            disabled={!draft.trim()}
            onClick={() => {
              if (sheet === "paste") {
                patch(current.id, { state: "reading", step: "reading", error: undefined })
                say(`${nameOf(current)} is reading the text`)
              } else {
                patch(current.id, { summary: draft.trim() })
                say("Summary saved")
              }
              setSheet("")
            }}
          >
            {sheet === "paste" ? "Read it" : "Save"}
          </PillButton>
        </PageSheet>
      )}
      {toast && <Toast>{toast}</Toast>}
    </>
  )

  return (
    <PageFrame
      place="shelf"
      bot={bot}
      superAgent={everyone}
      placeLines={{ shelf: { line: unread ? `${unread} unread` : "" } }}
      foot={foot}
      over={over}
    >
      {itemPage || answerPage || home}
    </PageFrame>
  )
}
