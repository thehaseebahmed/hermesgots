/**
 * The leaderboard invitation's storyboard, over the chat it appears in. Each `start` is one of the
 * spec's moments and the buttons carry on from there, so the first story plays the whole flow. Nothing
 * here reaches the board: the people, the name and the answers are samples.
 */
import { useState } from "react"

import { BOTS } from "./bots"
import { ChatLog } from "./chat-screen"
import { chatSeed } from "./chat-seed"
import { Composer } from "./composer"
import { FaceButton } from "./face-button"
import { Hub, Toast } from "./hub"
import { LeaderboardClimb, type ClimbStep } from "./leaderboard-climb"
import { LeaderboardInvite } from "./leaderboard-invite"
import { BOARD } from "./leaderboard-invite-data"
import { Presence } from "./presence"
import { useDevice } from "./responsive"
import { FaceBar } from "./thread-bar"

export type LeaderboardInviteStart = "invite" | ClimbStep

const hermes = BOTS[0]

export function LeaderboardInviteScreen({ start = "invite" }: { start?: LeaderboardInviteStart }) {
  const device = useDevice()
  const [step, setStep] = useState<ClimbStep | undefined>(start === "invite" ? undefined : start)
  const [invited, setInvited] = useState(start !== "joined")
  const [from, setFrom] = useState<DOMRect>()
  const [toast, setToast] = useState("")
  const [text, setText] = useState("")
  const finish = (words = "") => {
    setStep(undefined)
    setInvited(false)
    setToast(words)
  }
  const later = () => finish("You can join later in Settings › Community")
  return (
    <Hub
      bot={{ ...hermes, presence: "idle" }}
      others={1}
      head={
        device !== "phone" ? (
          <FaceBar>
            <FaceButton bot={{ ...hermes, presence: "idle" }} others={1} />
          </FaceBar>
        ) : undefined
      }
      dock={
        <Composer
          botName={hermes.name}
          value={text}
          onChange={setText}
          edge={
            invited ? (
              <LeaderboardInvite
                bot={hermes}
                onOpen={(box) => {
                  setFrom(box)
                  setStep("arrive")
                }}
                onLater={later}
              />
            ) : undefined
          }
        />
      }
      over={
        <>
          <Presence>
            {step && (
              <LeaderboardClimb
                step={step}
                boards={BOARD}
                bot={{ ...hermes, presence: "idle" }}
                login="ada-l"
                provider="github"
                from={from}
                onStep={setStep}
                onJoin={() => {
                  setInvited(false)
                  setFrom(undefined)
                  setStep("joined")
                }}
                onLater={later}
                onBoard={() => finish()}
                onDone={() => finish()}
                onClose={() => setStep(undefined)}
              />
            )}
          </Presence>
          {toast && <Toast>{toast}</Toast>}
        </>
      }
    >
      <ChatLog items={chatSeed("talk", hermes.name).items} botName={hermes.name} />
    </Hub>
  )
}
