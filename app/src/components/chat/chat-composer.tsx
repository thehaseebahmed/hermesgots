import { useLiveQuery } from "dexie-react-hooks"
import type { ReactNode } from "react"
import { useNavigate } from "react-router"

import { Cheatsheet, useCheatsheet } from "@/components/chat/cheatsheet"
import { Composer } from "@/components/chat/composer"
import type { ModeSettings } from "@/components/chat/mode-menu"
import { ModelMenu } from "@/components/chat/model-picker"
import { serverConfig } from "@/lib/connection"
import {
  DEFAULT_SETTINGS,
  getSettings,
  type Attachment,
  type ModelChoice,
  type Profile,
} from "@/lib/db"
import { usePluginFeature } from "@/lib/features"
import { chosenOf } from "@/lib/model-pick"

/**
 * The chat's composer, from what a send needs rather than a chat's row: the bot, the model it runs
 * on, its draft key and the handlers. A chat-next surface with no record yet mounts this same
 * composer, so a chat that has nothing written for it is still drawn by the one composer.
 */
export function ChatComposer({
  bot,
  mentionable,
  draftKey,
  modelChoice,
  onChooseModel,
  dictationHint,
  session,
  notice,
  disabled,
  sendBlocked,
  busy,
  canSteer,
  subagents,
  runId,
  onSend,
  onQueue,
  onSteer,
  onStop,
}: {
  bot: Profile
  /** What may be tagged under an `@`: the bot, and the chat it is where the surface has one. */
  mentionable?: { bot: Profile; here?: string }
  /** Where the unsent text is kept (`draftKey` in `lib/drafts.ts`), so it's there on return. */
  draftKey?: string
  /** The model the chat runs on: what its pill names, and what a send runs with. */
  modelChoice?: ModelChoice
  /** Where a pick from the pill goes. */
  onChooseModel: (choice: ModelChoice | undefined) => void
  /** Names the chat may mention (its title, a project's repos), to help the host hear them. */
  dictationHint?: string
  /** A project session: its permission mode, picked in the `+` menu. */
  session?: ModeSettings
  /** The account's warning, which the composer draws above its text while it holds. */
  notice?: ReactNode
  /**
   * Whether this surface's field is shut — a chat whose bot has no key or profile yet — as the
   * composer's own `disabled`.
   */
  disabled?: boolean
  /**
   * Whether this surface can send yet while its field still takes the words — a start screen with no
   * project, or no repository chosen.
   */
  sendBlocked?: boolean
  busy: boolean
  canSteer: boolean
  /** How many of the session's subagents are still at work, which keep Stop rather than Send. */
  subagents: number
  /** The run Stop is for, so its acknowledgement ends when another run takes the button. */
  runId?: string
  onSend: (text: string, attachments: Attachment[]) => Promise<void> | void
  onQueue: (text: string, attachments: Attachment[]) => Promise<void> | void
  onSteer: (text: string, attachments: Attachment[]) => Promise<void> | void
  onStop: () => boolean | void | Promise<boolean>
}) {
  const navigate = useNavigate()
  const filesFeature = usePluginFeature(bot, "attachments")
  const sheet = useCheatsheet()
  const steerByDefault = useLiveQuery(async () => (await getSettings()).steerByDefault, [])
  const sendOnEnter = useLiveQuery(async () => (await getSettings()).sendOnEnter, [])
  // Without a key nothing on the host answers for Auto, so a session runs as Accept edits.
  const tracked = Boolean(bot.apiKey && !bot.disabled)
  return (
    <>
      <Composer
        busy={busy}
        disabled={disabled}
        sendBlocked={sendBlocked}
        notice={notice}
        connection={serverConfig(bot)}
        botName={bot.name}
        mentionable={mentionable}
        dictationWords={bot.vocabulary}
        dictationHint={dictationHint}
        draftKey={draftKey}
        filesFeature={filesFeature}
        imagesAvailable={bot.imageInput !== false}
        onSend={onSend}
        onQueue={onQueue}
        onSteer={onSteer}
        canSteer={canSteer}
        model={
          tracked && (
            <ModelMenu
              profile={bot}
              choice={chosenOf(modelChoice)}
              onChoose={onChooseModel}
              disabled={busy}
            />
          )
        }
        steerByDefault={Boolean(steerByDefault)}
        sendOnEnter={sendOnEnter ?? DEFAULT_SETTINGS.sendOnEnter}
        subagentsRunning={subagents}
        onStop={onStop}
        runId={runId}
        session={session}
        onCommand={async (command) => {
          if (command === "settings") return navigate("/settings")
          if (command === "cheatsheet") return void sheet.show()
        }}
      />
      <Cheatsheet open={sheet.open} onOpenChange={sheet.setOpen} switches={sheet.switches} />
    </>
  )
}
