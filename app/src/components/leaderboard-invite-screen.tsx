/**
 * The leaderboard invitation's storyboard, over the chat it appears in. Each `start` is one of the
 * spec's moments and the buttons carry on from there, so the first story plays the whole flow. Nothing
 * here signs in or reaches the board: the people, the name and the answers are samples.
 */
import { useState } from "react"

import type { Provider } from "@/lib/account"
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

/** The name each sign-in is shown by on the board. */
const LOGINS: Record<Provider, string> = { github: "ada-l", google: "gots-4kx9tw" }

const hermes = BOTS[0]

export function LeaderboardInviteScreen({ start = "invite" }: { start?: LeaderboardInviteStart }) {
  const device = useDevice()
  const [step, setStep] = useState<ClimbStep | undefined>(start === "invite" ? undefined : start)
  const [invited, setInvited] = useState(start !== "joined" && start !== "refused")
  const [from, setFrom] = useState<DOMRect>()
  const [provider, setProvider] = useState<Provider>("github")
  const [toast, setToast] = useState("")
  const [text, setText] = useState("")
  const finish = (words = "") => {
    setStep(undefined)
    setInvited(false)
    setToast(words)
  }
  const later = () => finish("You can join later in Settings")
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
                board={BOARD}
                bot={{ ...hermes, presence: "idle" }}
                login={LOGINS[provider]}
                provider={provider}
                from={from}
                onStep={setStep}
                onSignIn={(next) => {
                  setProvider(next)
                  setStep("share")
                }}
                onJoin={() => {
                  setInvited(false)
                  setFrom(undefined)
                  setStep("joined")
                }}
                onLater={later}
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
