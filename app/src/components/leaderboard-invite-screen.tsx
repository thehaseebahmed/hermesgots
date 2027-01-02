/**
 * The leaderboard invitation's storyboard, over the chat it appears in. Each `start` is one of the
 * spec's moments and the buttons carry on from there, so the first story plays the whole flow. Nothing
 * here signs in or reaches the board: the people, the name and the answers are samples.
 */
import { useState } from "react"

import { BOTS } from "./bots"
import { ChatLog } from "./chat-screen"
import { chatSeed } from "./chat-seed"
import { Composer } from "./composer"
import { FaceButton } from "./face-button"
import { Hub, Toast } from "./hub"
import {
  LeaderboardInvite,
  LeaderboardSheet,
  type BoardPerson,
  type InviteStep,
} from "./leaderboard-invite"
import { Presence } from "./presence"
import { useDevice } from "./responsive"
import { FaceBar } from "./thread-bar"

export type LeaderboardInviteStart = "invite" | InviteStep

const PEOPLE: BoardPerson[] = [
  { login: "nightowl", models: [21_400_000, 12_100_000, 4_900_000] },
  { login: "quillfeather", models: [14_800_000, 9_700_000, 2_600_000] },
  { login: "patchwork", models: [9_200_000, 3_100_000, 5_300_000] },
]

const LOGIN = "ada-l"

const hermes = BOTS[0]

export function LeaderboardInviteScreen({ start = "invite" }: { start?: LeaderboardInviteStart }) {
  const device = useDevice()
  const [step, setStep] = useState<InviteStep | undefined>(start === "invite" ? undefined : start)
  const [invited, setInvited] = useState(start !== "joined" && start !== "refused")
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
              <LeaderboardInvite onOpen={() => setStep("signin")} onLater={later} />
            ) : undefined
          }
        />
      }
      over={
        <>
          <Presence>
            {step && (
              <LeaderboardSheet
                step={step}
                people={PEOPLE}
                login={LOGIN}
                onSignIn={() => setStep("share")}
                onJoin={() => {
                  setInvited(false)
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
