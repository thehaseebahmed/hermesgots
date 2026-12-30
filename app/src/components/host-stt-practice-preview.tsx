/** Storybook-only simulated recording states in the real thread chrome and composer. */
import { useState } from "react"
import { BARS } from "@/chat-next/mic-levels"
import { BOTS } from "./bots"
import { Composer } from "./composer"
import { Hub } from "./hub"
import { useDevice } from "./responsive"
import { StartEmpty } from "./start-empty"
import { StartBack } from "./thread-bar"
import { VoiceBar, type VoiceState } from "./voice-bar"
import { LocalVoiceBar } from "./local-voice-bar"
import { HostSttPracticeTip } from "./host-stt-practice-tip"

const PRACTICE_LEVELS = Array.from(
  { length: BARS },
  (_, i) => [0.2, 0.4, 0.6, 0.32, 0.8, 0.55, 0.3, 0.18][i % 8],
)

export type HostPracticeMoment = "mic" | "listening" | "live" | "processing" | "heard" | "failed"

export function HostSttPracticePreview({ start = "mic" }: { start?: HostPracticeMoment }) {
  const bot = BOTS[0]
  const phone = useDevice() === "phone"
  const [guided, setGuided] = useState(true)
  const [phase, setPhase] = useState<VoiceState | undefined>(
    start === "processing"
      ? "hearing"
      : start === "live"
        ? "listening"
        : start === "listening" || start === "failed"
          ? start
          : undefined,
  )
  const [startedAt, setStartedAt] = useState(() => Date.now() - 3_000)
  const [heard, setHeard] = useState(start === "heard")
  const [words, setWords] = useState(start === "heard" ? "Help me plan my day." : "")
  const exit = () => {
    setGuided(false)
    setPhase(undefined)
  }
  const finish = () => {
    setPhase(undefined)
    setWords("Help me plan my day.")
    setHeard(true)
  }
  const send = () => {
    setWords("")
    exit()
  }
  const voice =
    (start === "live" || start === "processing") && phase && phase !== "failed" ? (
      <LocalVoiceBar
        state={phase}
        hosted
        words={["Help", "me", "plan"]}
        levels={[0.2, 0.4, 0.25]}
        onCancel={() => setPhase(undefined)}
        onStop={finish}
        onSend={send}
        end={guided ? <span aria-hidden /> : undefined}
        stopGuideAnchor={guided ? "host-stt-stop" : undefined}
      />
    ) : phase ? (
      <VoiceBar
        state={phase}
        levels={PRACTICE_LEVELS}
        startedAt={startedAt}
        failure={phase === "failed" ? "Couldn’t write down what you said." : undefined}
        onCancel={() => setPhase(undefined)}
        onStop={finish}
        onRetry={finish}
        onSend={send}
        end={guided ? <span aria-hidden /> : undefined}
        stopGuideAnchor={guided ? "host-stt-stop" : undefined}
        retryGuideAnchor={guided ? "host-stt-retry" : undefined}
      />
    ) : undefined
  return (
    <Hub
      bot={bot}
      place="threads"
      bare={phone}
      noRow
      head={<StartBack phone={phone} backTo="Profile" onBack={exit} />}
      dock={
        <Composer
          botName={bot.name}
          value={words}
          onChange={setWords}
          onTalk={() => {
            setStartedAt(Date.now())
            setPhase("listening")
          }}
          onSend={send}
          voice={voice}
          micGuideAnchor={guided ? "host-stt-mic" : undefined}
          draftGuideAnchor={guided ? "host-stt-draft" : undefined}
          fieldGuideAnchor={guided ? "host-stt-text" : undefined}
          edge={
            guided ? <HostSttPracticeTip phase={phase} heard={heard} onExit={exit} /> : undefined
          }
        />
      }
    >
      <StartEmpty bot={bot} />
    </Hub>
  )
}
