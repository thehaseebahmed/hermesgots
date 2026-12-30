/** Interactive fixture-only stories for the live call surface. */
import { useState } from "react"
import { useWide } from "@/lib/media"
import { BOTS } from "./bots"
import { CodeScreen } from "./code-screen"
import { ResearchScreen } from "./research-screen"
import { ThreadsScreen } from "./threads-screen"
import {
  ContinuousTalkSurface,
  type TalkJob,
  type TalkLine,
  type TalkRoute,
  type TalkSignal,
} from "./continuous-talk"
import { Button } from "./ui/button"
import { TalkOnboarding, type TourMoment } from "./continuous-talk-onboarding"

type CallStart =
  | "listening"
  | "speaking"
  | "compact"
  | "transcript"
  | "activity"
  | "needs"
  | "reconnecting"
  | "muted"
  | "ended"
  | "earpiece"
const TOUR_STARTS = {
  "onboarding-welcome": "welcome",
  "onboarding-practice": "practice",
  "onboarding-controls": "controls",
  "onboarding-work": "work",
  "onboarding-compact": "compact",
  "onboarding-complete": "complete",
} as const
export type TalkStart = CallStart | keyof typeof TOUR_STARTS
const bot = BOTS[0]
const lines: TalkLine[] = [
  { who: "You", text: "Start a code session for the Storybook redesign." },
  { who: "Bot", text: "The Storybook session is running. I'll keep you posted." },
  { who: "You", text: "While that runs, research local LLMs." },
  { who: "Bot", text: "The home server research mission is running too." },
  { who: "You", text: "How is the Storybook redesign going?" },
  { who: "Bot", text: "The foundation is done. I'm writing the Atoms stories now." },
]
const jobs: TalkJob[] = [
  {
    id: "code",
    title: "Storybook redesign section",
    kind: "code",
    status: "working",
    detail: "Writing stories",
  },
  {
    id: "research",
    title: "Running LLMs on a home server",
    kind: "research",
    status: "working",
    detail: "Reading sources",
  },
  {
    id: "chat",
    title: "Heat pump quotes",
    kind: "chat",
    status: "working",
    detail: "2 subagents at work",
  },
]
export function ContinuousTalkPreview({ start = "listening" }: { start?: TalkStart }) {
  if (Object.hasOwn(TOUR_STARTS, start))
    return <TourPreview start={TOUR_STARTS[start as keyof typeof TOUR_STARTS]} />
  return <CallPreview start={start as CallStart} />
}
function TourPreview({ start }: { start: TourMoment }) {
  const [open, setOpen] = useState(true)
  const [shot, setShot] = useState(start)
  return (
    <div className="relative size-full overflow-hidden bg-background" data-talk-preview>
      <CodeScreen start="home" />
      {open ? (
        <TalkOnboarding
          inline
          start={shot}
          bot={bot}
          capability={{ ready: true, mode: "gpt-live" }}
          canStartCall
          onAction={() => setOpen(false)}
        />
      ) : (
        <Button
          className="absolute right-4 bottom-20 h-11 lg:bottom-4"
          onClick={() => {
            setShot("welcome")
            setOpen(true)
          }}
        >
          Replay onboarding
        </Button>
      )}
    </div>
  )
}
function CallPreview({ start }: { start: CallStart }) {
  const full = !useWide()
  const [signal, setSignal] = useState<TalkSignal>(
    start === "ended"
      ? "error"
      : start === "speaking" || start === "muted" || start === "reconnecting"
        ? start
        : "listening",
  )
  const [route, setRoute] = useState<TalkRoute>(start === "earpiece" ? "earpiece" : "speaker")
  const [compact, setCompact] = useState(start === "compact")
  const [hidden, setHidden] = useState(false)
  const [destination, setDestination] = useState("home")
  const [viewKey, setViewKey] = useState(0)
  const selected =
    start === "needs"
      ? [
          {
            id: "approval",
            title: "Fix the sync test",
            kind: "code",
            status: "needs_you",
          } as TalkJob,
          ...jobs,
        ]
      : jobs
  const reset = () => {
    setSignal("listening")
    setCompact(false)
    setHidden(false)
    setViewKey((v) => v + 1)
  }
  return (
    <div className="relative size-full overflow-hidden bg-background" data-talk-preview>
      <div className="size-full" inert={full && !compact && !hidden}>
        {destination === "research" ? (
          <ResearchScreen key="research" start="reading" />
        ) : destination === "chat" ? (
          <ThreadsScreen key="chat" start="work" />
        ) : (
          <CodeScreen
            key={destination}
            start={
              destination === "approval" ? "approval" : destination === "code" ? "session" : "home"
            }
          />
        )}
      </div>
      {hidden ? (
        <Button
          className="absolute right-4 bottom-20 z-50 h-11 shadow-lg lg:bottom-4"
          onClick={reset}
        >
          Start a call
        </Button>
      ) : (
        <ContinuousTalkSurface
          key={viewKey}
          bot={bot}
          signal={signal}
          elapsed="04:32"
          compact={compact}
          onCompact={setCompact}
          route={full ? route : undefined}
          onRoute={setRoute}
          onMute={() => setSignal((s) => (s === "muted" ? "listening" : "muted"))}
          onEnd={() => setHidden(true)}
          onInterrupt={() => setSignal("listening")}
          onRetry={reset}
          onClose={() => setHidden(true)}
          onWork={(job) => setDestination(job.id)}
          jobs={selected}
          lines={signal === "speaking" ? lines : lines.slice(0, 5)}
          caption={signal === "speaking" ? lines[5].text : lines[4].text}
          captionWho={signal === "speaking" ? "Bot" : "You"}
          detail={signal === "error" ? "The voice connection dropped." : undefined}
          initialView={start === "transcript" || start === "activity" ? start : "call"}
        />
      )}
    </div>
  )
}
