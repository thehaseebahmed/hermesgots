/**
 * The start box where the send button is a bot (`send-face.tsx`): Lineup's threads, code and
 * canvases all start here. It keeps the picked bot, sends when a face is let go with words in the
 * box, and says who hears the mic.
 */
import { PlusIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import type { Bot } from "./bots"
import { BotMenu } from "./bot-menu"
import { COMPOSER_CONTROLS_PAD, EdgeNote } from "./composer"
import { asOf, type Away } from "./lineup-seed"
import { HubScope } from "./hub-scope"
import { LocalVoiceBar } from "./local-voice-bar"
import { SendFace } from "./send-face"
import { StartBox, type StartBoxProps } from "./start-box"
import { FanVeil } from "./use-send-face"
import { VoiceBar } from "./voice-bar"

const HEARD = "Book the car in for its service"
const LEVELS = [0.15, 0.35, 0.65, 0.9, 0.5, 0.25, 0.75, 0.4, 0.2, 0.55, 0.8, 0.3]

export function Plus() {
  return (
    <button
      type="button"
      aria-label="Add a photo, file or skill"
      className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
    >
      <PlusIcon className="size-5" />
    </button>
  )
}

export interface FaceStartBoxProps extends Pick<
  StartBoxProps,
  "choices" | "value" | "onChoice" | "target" | "menu" | "className"
> {
  /** Every bot this box can send to, most recent first. */
  bots: Bot[]
  /** The bot Send starts on; none before the reader has ever picked one. */
  picked?: Bot
  onPicked?: (bot: Bot) => void
  /** The host that is offline, or every one. */
  away?: Away
  /** Local Transcription is on: the phone hears the mic, so it needs no bot. */
  local?: boolean
  placeholder: (bot: Bot | undefined) => string
  /** The controls after +, for the bot picked. */
  tools?: (bot: Bot | undefined) => ReactNode
  /** Takes words alone, with no + and no mic, as Routines and Research do. */
  wordsOnly?: boolean
  /** What sits before Send, such as a routine's Form. */
  tail?: ReactNode
  onSent?: (words: string, bot: Bot) => void
  /** What a story opens on. */
  start?: { typed?: string; fan?: "send" | "talk" | "whole"; over?: string; talking?: boolean }
}

export function FaceStartBox({
  bots,
  picked,
  onPicked,
  away,
  local,
  placeholder,
  tools,
  wordsOnly,
  tail,
  onSent,
  menu,
  start = {},
  ...box
}: FaceStartBoxProps) {
  const [botId, setBotId] = useState(picked?.id)
  const [text, setText] = useState(start.typed ?? "")
  /** What the fan is out for: picking who to send to, or who hears the mic. */
  const [fan, setFan] = useState<"send" | "talk" | undefined>(
    start.fan === "whole" ? "send" : start.fan,
  )
  const [every, setEvery] = useState(false)
  const [talkingSince, setTalkingSince] = useState<number | undefined>(() =>
    start.talking ? Date.now() - 4000 : undefined,
  )
  const [said, setSaid] = useState("")
  const all = bots.map((b) => asOf(b, away))
  const bot = all.find((b) => b.id === botId)
  const offline = bot?.presence === "offline"
  const talking = talkingSince !== undefined
  const talk = () => {
    // The bot's host writes the take down, so it needs a bot; the phone's own model doesn't.
    if (!local && !bot) setFan("talk")
    else if (local || !offline) setTalkingSince(Date.now())
  }
  const stopTalking = (words: string) => {
    setTalkingSince(undefined)
    setText(words)
  }
  const send = () => {
    if (!bot || offline) return
    onSent?.(text.trim(), bot)
    stopTalking("")
  }
  const pick = (b: Bot) => {
    setBotId(b.id)
    onPicked?.(b)
    setEvery(false)
    const sends = fan !== "talk" && (talking || Boolean(text.trim()))
    setSaid(sends ? `Sent to ${b.name}` : `${b.name} picked`)
    if (fan === "talk") setTalkingSince(Date.now())
    else if (sends) {
      onSent?.(text.trim(), b)
      stopTalking("")
    }
  }
  const face = (typed: boolean) => (
    <SendFace
      bot={bot}
      fan={all.filter((b) => b.id !== botId)}
      typed={typed}
      open={fan !== undefined}
      onOpen={(open) => setFan(open ? "send" : undefined)}
      onPick={pick}
      onEvery={() => setEvery(true)}
      ask={fan === "talk" ? "Talk to…" : bot ? undefined : "Send to…"}
      startOver={start.over}
      startWhole={start.fan === "whole"}
    />
  )
  const bar = {
    state: "listening" as const,
    levels: LEVELS,
    // Escape puts the fan away before it drops the take behind it.
    onCancel: () => (fan ? setFan(undefined) : setTalkingSince(undefined)),
    onStop: () => stopTalking(HEARD),
    onSend: send,
    end: <span className="size-11 shrink-0" />,
  }
  return (
    <HubScope bot={bot ?? all[0]} className="relative">
      {fan && <FanVeil />}
      <StartBox
        {...box}
        text={text}
        onText={setText}
        onSend={send}
        placeholder={placeholder(bot)}
        edge={offline && away !== true ? <EdgeNote>{bot.name} is offline</EdgeNote> : undefined}
        menu={
          every ? (
            <BotMenu
              current={bot}
              onPick={(b) => {
                pick(b)
                setEvery(false)
              }}
            />
          ) : (
            menu
          )
        }
        before={
          wordsOnly ? undefined : (
            <>
              <Plus />
              {tools?.(bot)}
            </>
          )
        }
        onTalk={wordsOnly ? undefined : talk}
        micOff={!local && (offline || away === true)}
        voice={
          talking ? (
            // Send stands over the bar rather than in it: the local bar clips its own edges, and
            // the fan reaches far past them.
            <form
              className="relative"
              onSubmit={(e) => {
                e.preventDefault()
                send()
              }}
            >
              {local ? (
                <LocalVoiceBar {...bar} words={HEARD.split(" ").slice(0, 5)} />
              ) : (
                <VoiceBar
                  {...bar}
                  startedAt={talkingSince}
                  onRetry={() => setTalkingSince(Date.now())}
                />
              )}
              <div
                className={cn(
                  "pointer-events-none absolute inset-0 z-10 flex items-end justify-end",
                  COMPOSER_CONTROLS_PAD,
                )}
              >
                <span className="pointer-events-auto inline-flex">{face(true)}</span>
              </div>
            </form>
          ) : undefined
        }
        after={(typed) => (
          <>
            {tail}
            {face(typed)}
          </>
        )}
      />
      <p role="status" className="sr-only">
        {said}
      </p>
    </HubScope>
  )
}
