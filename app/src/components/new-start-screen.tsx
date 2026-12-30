import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Ref } from "react"
import { ChevronDownIcon, FolderKanbanIcon, MessageCircleIcon } from "lucide-react"
import { Navigate, useLocation, useNavigate } from "react-router"

import { callable } from "@/chat-next/route"
import { BackButton } from "@/components/back-button"
import { Refusal } from "@/components/banner"
import { BotPicker } from "@/components/chat/bot-picker"
import { PILL } from "@/components/chat/pill"
import { ChatComposer } from "@/components/chat/chat-composer"
import { ChatHeader } from "@/components/chat/chat-header"
import { EmptyChatState } from "@/components/chat/empty-states"
import { ProjectSheet } from "@/components/project-sheet"
import { Button } from "@/components/ui/button"
import { attempt } from "@/lib/attempt"
import { hold, type HoldSlot } from "@/lib/chat-hold"
import type { Attachment } from "@/lib/db"
import { dictationHint } from "@/lib/dictation-hint"
import { draftKey } from "@/lib/drafts"
import { CHATS_PATH, CODE_PATH, landingOf } from "@/lib/list-screens"
import { useListScreensHidden } from "@/lib/use-list-screens-hidden"
import { COLUMN, COMPOSER_SLOT } from "@/lib/layout"
import { setBackGuard } from "@/lib/native"
import { useNav } from "@/lib/nav"
import { useHomePane, useProjectsPane, useSplit } from "@/lib/pane"
import { useSessionStart } from "@/lib/use-session-start"
import { cn } from "@/lib/utils"

/**
 * One screen starts a chat or a coding session (ADR 0237).
 *
 * It opens on a chat. The project control at the composer reads **Chat**; choosing a project turns
 * the screen into a session — its repositories under the bot's face, the mode control in the
 * composer, and the first send starting the session in those folders — and choosing Chat again
 * clears the project and takes the screen back. Nothing is written before the press, so a reader who
 * only looked leaves no draft behind.
 *
 * It is the one screen both old starts became: `/new-chat` and `/code/new` land here, and the feet of
 * Home, Chat and Code all open it, carrying the list they came from so the way back is that list.
 *
 * A project's own button opens it locked: the project's key, the bot that screen was opened for and
 * `locked` ride the entry, so the screen opens on that session with both pills gone. The lock holds
 * only while the project opened — one that can't take a session still asks, since nothing else on
 * the screen could.
 */
export function NewStartScreen({ slot }: { slot: HoldSlot }) {
  const location = useLocation()
  const state =
    (location.state as {
      project?: string
      bot?: string
      from?: string
      home?: boolean
      locked?: boolean
    } | null) ?? null
  // Developer's **Hide Chat, Projects and Code**: the list that opened this screen may be one the
  // device hides, so the way back names the tree instead (ADR 0240).
  const screensHidden = useListScreensHidden()
  const from = landingOf(state?.from ?? "/", screensHidden)
  const {
    bots,
    bot,
    opening,
    project,
    chosen,
    repos,
    selected,
    toggle,
    mode,
    setMode,
    modelChoice,
    chooseModel,
    pickBot,
    chooseProject,
    start: beginStart,
    refusal,
  } = useSessionStart({ carried: state?.project, bot: state?.bot, openOn: "chat" })
  const inSession = Boolean(chosen)
  // A start handed a project and the bot that opened it — a project's own button — asks the reader
  // nothing about either: the pills that would ask are gone, and the lock holds only while that
  // project opened, so one that can't take a session still leaves the reader a pick to make.
  const locked = Boolean(state?.locked && chosen)
  // The pill the project picker opens from: from 1024px the pop-up is a menu beside it.
  const pill = useRef<HTMLButtonElement>(null)
  const [sheet, setSheet] = useState(false)
  // Beside the list it was opened from there is no way back to draw — that list is on screen: Home's
  // tree, or Chat's and Code's lists, which the address's `from` names. Only a split draws it, so a
  // phone keeps the way back whichever list opened the screen.
  // The hooks are called before the answer is worked out: a `&&` or `??` over them would skip one
  // whenever the split settled after the first render, and the hook list would change under React.
  const split = useSplit()
  const home = useHomePane()
  const projects = useProjectsPane()
  const beside =
    split &&
    (Boolean(home) || Boolean(projects) || from === CHATS_PATH || from === CODE_PATH)
  const navigate = useNavigate()
  const { up } = useNav()
  const step = useCallback(() => {
    up(from)
    return true
  }, [up, from])
  useEffect(() => setBackGuard(step), [step])
  // A new chat gives its id without a fade: there is no chat it left behind.
  useLayoutEffect(() => {
    hold(slot, undefined)
  }, [slot])
  if (!bots || !opening) return null
  // No enabled bot is a device with nothing to start: Home is where a reader makes one.
  if (!bot) return <Navigate to="/" replace />
  const reachable = callable(bot)
  // Without a key nothing on the host answers for Auto, so a session runs as Accept edits.
  const tracked = Boolean(bot.apiKey && !bot.disabled)
  const send = async (text: string, attachments: Attachment[] = []) => {
    if (inSession && (!chosen || !selected.length)) return
    const started = await attempt(inSession ? "start the session" : "start the chat", () =>
      beginStart(text, attachments),
    )
    refusal.refuse(started)
  }
  return (
    <div
      data-slot="chat-pane"
      data-pane={slot}
      data-new-start
      className="relative flex min-h-0 flex-1 flex-col"
    >
      <ChatHeader
        title={inSession ? "New session" : "New chat"}
        // A start is its list's item rather than a page one rung down: a heading at the list's step.
        heading
        listStep
        leading={beside ? undefined : <BackButton label="Back" onClick={step} floating />}
      />
      <EmptyChatState
        key={bot.id}
        botId={bot.botId}
        configured={reachable}
        session={chosen ? { repos, selected, onToggle: toggle } : undefined}
      />
      <div data-slot="composer-slot" data-toast-above className={COMPOSER_SLOT}>
        <Refusal hold={refusal} className={cn(COLUMN, "mb-2")} />
        {!locked && (
          <div className={cn(COLUMN, "flex flex-nowrap items-center gap-2 pb-2")}>
            <BotPicker profile={bot} options={bots} onPick={pickBot} />
            <StartPill
              name={chosen?.name}
              open={sheet}
              onOpen={() => setSheet(true)}
              buttonRef={pill}
            />
          </div>
        )}
        {reachable && (
          <ChatComposer
            key={bot.id}
            bot={bot}
            mentionable={{ bot }}
            // One key for both modes, so the words a reader typed are still there when a project
            // turns the chat into a session.
            draftKey={draftKey(undefined, `start:${bot.id}`)}
            modelChoice={modelChoice}
            onChooseModel={chooseModel}
            dictationHint={dictationHint({})}
            session={inSession ? { mode, onMode: setMode, autoAvailable: tracked } : undefined}
            // A session with no repository still chosen has nowhere to work: Send is shut until one
            // is back. A chat has no such bound.
            sendBlocked={inSession && (!chosen || selected.length === 0)}
            busy={false}
            canSteer={false}
            subagents={0}
            onSend={send}
            onQueue={send}
            onSteer={send}
            onStop={() => false}
          />
        )}
      </div>
      {!locked && (
        <ProjectSheet
          open={sheet}
          onOpenChange={setSheet}
          anchor={pill}
          bot={bot}
          chosen={project}
          onClear={() => {
            chooseProject(undefined)
            setSheet(false)
          }}
          onPick={(key) => {
            chooseProject(key)
            setSheet(false)
          }}
          onNewProject={() => {
            setSheet(false)
            navigate(landingOf("/projects", screensHidden))
          }}
        />
      )}
    </div>
  )
}

/**
 * What the screen is about to start: **Chat**, or the project a session would run in. The app's
 * pill, narrowed the way the bot's is so the two stand on one row, and the mark says which of the two
 * the press picks.
 */
function StartPill({
  name,
  open,
  onOpen,
  buttonRef,
}: {
  name?: string
  /** Whether the pick it opens stands on screen, which the pill says to a screen reader. */
  open: boolean
  onOpen: () => void
  buttonRef?: Ref<HTMLButtonElement>
}) {
  return (
    <Button
      ref={buttonRef}
      type="button"
      variant="secondary"
      className={cn(PILL, "min-w-0 shrink px-2.5")}
      aria-label={name ? `Project: ${name}` : "Start with: Chat"}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={onOpen}
    >
      {name ? (
        <FolderKanbanIcon className="shrink-0 text-muted-foreground" />
      ) : (
        <MessageCircleIcon className="shrink-0 text-muted-foreground" />
      )}
      <span className="min-w-0 truncate">{name ?? "Chat"}</span>
      <ChevronDownIcon className="shrink-0 text-muted-foreground" />
    </Button>
  )
}
