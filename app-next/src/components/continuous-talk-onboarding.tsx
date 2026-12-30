/** Learn Calls with the real controls, without microphone, provider or host requests. */
import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { defaultFace } from "@/lib/face"
import { useWide } from "@/lib/media"
import type { TalkCapability } from "@/lib/continuous-talk-api"
import type { TalkJob, TalkLine, TalkSignal, TalkView } from "@/lib/continuous-talk-types"
import { ContinuousTalkSurface } from "./continuous-talk"
import type { Bot } from "./bots"
import { GuideTip } from "./setup-guide-tip"
import { AskOnce } from "./sheets"
import { Button } from "./ui/button"
import { useOverlayLayer } from "./overlay"

const PRACTICE_BOT: Bot = {
  id: "talk-practice",
  name: "Practice bot",
  host: "Practice",
  presence: "idle",
  face: defaultFace("talk-practice"),
}
const MODE_LABELS = {
  "gpt-live": "GPT-Live",
  "grok-live": "Grok Voice",
  "gemini-live": "Gemini Live",
  "elevenlabs-live": "ElevenLabs Realtime",
  chained: "speech-to-text and spoken replies",
}
const EXAMPLE: TalkLine[] = [
  { who: "You", text: "What’s on my agenda today?" },
  { who: "Bot", text: "You have a clear morning and a project review at two." },
]
const WORK_LINES: TalkLine[] = [
  { who: "You", text: "Fix the tests, research caching, and draft a release note." },
  { who: "Bot", text: "I’ve started all three. I’ll keep you posted while we talk." },
]
const WORK: TalkJob[] = [
  {
    id: "practice-code",
    kind: "code",
    title: "Fix the tests",
    status: "working",
    detail: "Running tests",
  },
  {
    id: "practice-research",
    kind: "research",
    title: "Caching options",
    status: "working",
    detail: "Reading sources",
  },
  {
    id: "practice-chat",
    kind: "chat",
    title: "Draft a release note",
    status: "working",
    detail: "Writing draft",
  },
]

export type TourMoment = "welcome" | "practice" | "controls" | "work" | "compact" | "complete"
export type TourAction = "cancel" | "skip" | "done" | "call"
export interface TalkOnboardingProps {
  bot?: Bot
  capability?: TalkCapability
  canStartCall?: boolean
  busy?: boolean
  onAction: (action: TourAction) => void
  /** A story can open any real moment; production always starts at welcome. */
  start?: TourMoment
  /** Storybook renders in its own frame; the app's tour belongs beside the routed app. */
  inline?: boolean
}

function TourSummary({
  bot,
  capability,
  canStartCall,
  busy,
  onAction,
  onPractice,
  done,
}: TalkOnboardingProps & { onPractice: () => void; done: boolean }) {
  const ready =
    canStartCall && capability?.ready && bot
      ? `${bot.name} is set up for ${MODE_LABELS[capability.mode] ?? "voice"}. `
      : ""
  return (
    <div data-talk-tour={done ? "complete" : "welcome"}>
      <AskOnce
        neutral
        busy={busy}
        danger={false}
        title={done ? "Practice call ended" : "Try a call?"}
        body={
          done
            ? `Ending a call doesn’t stop its background work. ${canStartCall ? "Start a real call when you’re ready." : "Replay anytime from Settings › Guides."}`
            : `${ready}Try talking to a bot and following its work using sample messages. Your microphone stays off.`
        }
        yes={done ? (canStartCall ? "Start call" : "Done") : "Guide me"}
        no={done ? (canStartCall ? "Done for now" : "Practice again") : "Not now"}
        onYes={done ? () => onAction(canStartCall ? "call" : "done") : onPractice}
        onNo={
          done ? (canStartCall ? () => onAction("done") : onPractice) : () => onAction("cancel")
        }
        onDismiss={() => onAction("cancel")}
      />
    </div>
  )
}

/** Private practice state is ephemeral. The only persisted state is deliberate completion/skip. */
export function TalkOnboarding({ start = "welcome", inline, ...props }: TalkOnboardingProps) {
  const [phase, setPhase] = useState<TourMoment>(start)
  const [attempt, setAttempt] = useState(0)
  const practice = phase !== "welcome" && phase !== "complete"
  const content = practice ? (
    <PracticeCall
      key={attempt}
      start={phase}
      bot={props.bot ?? PRACTICE_BOT}
      inline={inline}
      onCancel={() => props.onAction("cancel")}
      onSkip={props.canStartCall ? () => props.onAction("skip") : undefined}
      onEnd={() => setPhase("complete")}
    />
  ) : (
    <TourSummary
      {...props}
      done={phase === "complete"}
      onPractice={() => {
        setAttempt((n) => n + 1)
        setPhase("practice")
      }}
    />
  )
  const layer = (
    <div
      className={`${inline ? "absolute" : "fixed"} inset-0 z-50 ${practice ? "pointer-events-none" : ""}`}
      data-talk-tour-layer
    >
      {content}
    </div>
  )
  // The actual call is a sibling of the app; the tour uses the same placement. The practice layer
  // itself is transparent to clicks outside its panel except on a fullscreen phone.
  return inline ? layer : createPortal(layer, document.body)
}

function PracticeCall({
  start,
  bot,
  inline,
  onCancel,
  onSkip,
  onEnd,
}: {
  start: TourMoment
  bot: Bot
  inline?: boolean
  onCancel: () => void
  onSkip?: () => void
  onEnd: () => void
}) {
  const [sample, setSample] = useState(start !== "practice")
  const [signal, setSignal] = useState<TalkSignal>(start === "controls" ? "speaking" : "listening")
  const [triedMute, setTriedMute] = useState(start === "work" || start === "compact")
  const [transcript, setTranscript] = useState(start === "work" || start === "compact")
  const [work, setWork] = useState(start === "compact")
  const [opened, setOpened] = useState(start === "compact")
  const [compact, setCompact] = useState(start === "compact")
  const [restored, setRestored] = useState(false)
  const [shownView, setShownView] = useState<TalkView>("call")
  const [picked, setPicked] = useState<TalkJob | undefined>(
    start === "compact" ? WORK[0] : undefined,
  )
  const full = !useWide()
  useOverlayLayer(true, onCancel)
  useEffect(() => {
    if (inline || !full || compact) return
    const root = document.getElementById("root")
    if (!root) return
    const previous = root.inert
    root.inert = true
    return () => {
      root.inert = previous
    }
  }, [inline, full, compact])
  const [route, setRoute] = useState<"speaker" | "earpiece">("speaker")
  const onView = (view: TalkView) => {
    setShownView(view)
    if (view === "transcript") setTranscript(true)
  }
  const shrink = (next: boolean) => {
    if (!next && compact) setRestored(true)
    setCompact(next)
  }
  const mute = () => {
    if (signal === "muted") {
      setTriedMute(true)
      setSignal("listening")
    } else setSignal("muted")
  }
  const request = () => {
    setSample(true)
    if (signal !== "muted") setSignal("speaking")
  }
  const delegate = () => {
    setWork(true)
    if (signal !== "muted") setSignal("speaking")
  }
  const pick = (job: TalkJob) => {
    setPicked(job)
    setOpened(true)
    setCompact(true)
  }
  let anchor = "status",
    title = "Try a conversation",
    hint = "Play a sample request to see how a call feels.",
    action: { label: string; run: () => void } | undefined = {
      label: "Try a request",
      run: request,
    }
  if (compact) {
    anchor = "expand"
    title = picked ? picked.title : "Keep the call with you"
    hint = picked
      ? "This is a sample session, not real work. Tap the compact call to return. Real approvals stay in their session."
      : "You can use the app while a call is minimized. Tap the compact call to expand it."
    action = undefined
  } else if (shownView === "transcript") {
    anchor = "back"
    title = "Return to the call"
    hint = "Both sides of the conversation appear here. Close the transcript to continue."
    action = undefined
  } else if (shownView === "activity") {
    anchor = "jobs"
    title = "Open a sample session"
    hint = "Choose a session. The call stays with you while you follow its work."
    action = undefined
  } else if (sample && !triedMute) {
    anchor = "mute"
    title = signal === "muted" ? "Unmute when ready" : "Try mute"
    hint =
      signal === "muted"
        ? "Tap Unmute. Your call stays open either way."
        : "The latest words appear automatically. Tap Mute to pause your microphone."
    action = undefined
  } else if (sample && !transcript) {
    anchor = "transcript"
    title = "Open the transcript"
    hint = "Tap Transcript to read the conversation so far."
    action = undefined
  } else if (sample && !work) {
    title = "Start background work"
    hint = "Try asking the bot to fix a test, research a topic and draft a note."
    action = { label: "Try a work request", run: delegate }
  } else if (work && !opened) {
    anchor = "work"
    title = "Follow your work"
    hint = "Open the working sessions to see what the bot started."
    action = undefined
  } else if (work && opened && restored) {
    anchor = "end"
    title = "End the practice call"
    hint = "Tap End when you’re ready. In a real call, your sessions keep going."
    action = undefined
  }
  return (
    <div className="pointer-events-none absolute inset-0" data-talk-tour="practice">
      <ContinuousTalkSurface
        bot={bot}
        signal={signal}
        elapsed="00:42"
        jobs={work ? WORK : []}
        lines={sample ? (work ? [...EXAMPLE, ...WORK_LINES] : EXAMPLE) : []}
        caption={sample ? (work ? WORK_LINES[1].text : EXAMPLE[1].text) : undefined}
        captionWho="Bot"
        compact={compact}
        route={full ? route : undefined}
        onRoute={setRoute}
        onInterrupt={() => setSignal("listening")}
        onPracticeView={onView}
        onCompact={shrink}
        onMute={mute}
        onEnd={onEnd}
        onRetry={() => undefined}
        onClose={onCancel}
        onWork={pick}
        levels={[0.2, 0.32, 0.18, 0.42, 0.64, 0.32, 0.22, 0.45, 0.62, 0.32, 0.17]}
      />
      <GuideTip
        key={anchor}
        anchor={`talk-guide-${anchor}`}
        alignAnchor="talk-guide-panel"
        title={title}
        body={hint}
        onClose={onCancel}
        actions={
          action || onSkip ? (
            <>
              {onSkip && (
                <Button size="lg" variant="ghost" onClick={onSkip}>
                  Skip tour
                </Button>
              )}
              {action && (
                <Button size="lg" variant="secondary" onClick={action.run}>
                  {action.label}
                </Button>
              )}
            </>
          ) : undefined
        }
      />
    </div>
  )
}
