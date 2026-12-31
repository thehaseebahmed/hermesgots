/** The shared first-message composer for Threads, Code and New code session. */
import { CodeXmlIcon, FolderGit2Icon, FolderIcon, MessageCircleIcon, PlusIcon } from "lucide-react"
import { useEffect, useEffectEvent, useMemo, useRef, useState, type RefObject } from "react"
import type { Connection } from "@/chat-next/api"
import { useWide } from "@/lib/media"
import { afterPageMoves } from "@/lib/motion"
import { stage, type Staged } from "@/chat-next/attach"
import { pickMarks, pickToken, withPick } from "@/chat-next/pick-token"
import { Draft, useDraftWith } from "@/lib/draft"
import { updateProfile, type ModelChoice } from "@/lib/db"
import type { Mention } from "@/lib/mention-marker"
import type { ThreadStartCarry } from "@/lib/thread-start-carry"
import { chosenOf, storedPick, withRecent } from "@/lib/model-pick"
import { DEFAULT_MODE, MODE_WORDS, type SessionMode } from "@/lib/session-work"
import { useComposerModelPickerShown } from "@/lib/use-developer-settings"
import { useModelMenu } from "@/lib/use-model-menu"
import { useThinking } from "@/lib/use-thinking"
import type { Thinking } from "@/lib/thinking-level"
import { usePicks } from "@/screens/use-picks"
import { useComposerDictationReady, useVoiceTake } from "@/screens/use-voice-take"
import { cn } from "@/lib/utils"
import { useProfile } from "@/lib/shared-records"
import type { Bot } from "./bots"
import { COMPOSER_CONTROLS_PAD, EdgeNote } from "./composer"
import { ModelChooser, ModelPill } from "./model-picker"
import { ModeBadge } from "./mode-badge"
import { PickMenu } from "./pick-menu"
import { PlaceHome } from "./place-weather"
import { usePlaceWriter } from "./place-writer"
import { usePickKeys } from "./use-pick-keys"
import { Presence } from "./presence"
import { BottomSheet, PlusSheet, ProjectSheet, RepoSheet } from "./sheets"
import { DraftStartBox, StartBox, StartSend } from "./start-box"
import { EffortPicker, ThinkingCard } from "./thinking-meter"
import { useSendFace, type FaceChoice, type FanFor } from "./use-send-face"
import { play } from "@/lib/sounds"
import type { SoundName } from "tonette"

export interface ThreadsSend {
  /** Unsent compact launcher words carried into the real new-thread page, not a send. */
  draft?: string
  /** The row's + was pressed: the new thread's box opens its + menu once it lands. */
  withPlus?: true
  compactCarry?: true
  files?: File[]
  mentions?: Mention[]
  projectName?: string
  mode?: SessionMode
  /** The project folder paths a coding session starts in; every repository where absent. */
  startRepos?: string[]
  /** The model the started chat runs on, kept on the chat record; absent when never picked. */
  modelChoice?: ModelChoice
  /** The thinking level the started chat runs its turns at; absent when never picked. */
  thinking?: Thinking
  with?: "talk"
}

export interface StartCode {
  projects?: { id: string; name: string }[]
  failed?: boolean
  project?: { id: string; name: string }
  onProject: (project: { id: string; name: string }) => void
  onProjects?: () => void
  /**
   * The project's repositories and the ones the session takes. With two or more, a second chip
   * beside the project's picks them, so the box can start a session without the full start.
   */
  repos?: {
    list: { name: string; path: string }[]
    selected: readonly string[]
    onToggle: (path: string) => void
    /** Whether this bot would start in the repositories the chip shows; always, where left out. */
    sameFor?: (bot: Bot) => boolean
  }
  /** Why a code session cannot start right now, said when Send is pressed. */
  blocked?: string
  /** `to` is the bot the send button pointed at, where the box offers a choice of bot. */
  onStart: (text: string, extra?: ThreadsSend, to?: Bot) => void
}

interface ThreadStartOptions {
  botName: string
  botId?: string
  connection?: Connection
  /**
   * Lineup's box: the send button is the picked bot, and holding it offers these. `botName`, `botId`
   * and `connection` are then the picked bot's, or left out before the first pick.
   */
  faces?: FaceChoice
  onNew: (text: string, extra?: ThreadsSend, to?: Bot) => void
  onStartWith?: (how: "talk", text: string, extra?: ThreadsSend) => void
  code?: StartCode
  shown?: boolean
  start?: string
  tell: (text: string, sound?: SoundName) => void
  fixedCode?: boolean
  /** Record the mic's take in this box, rather than opening a new screen with the mic on. */
  talkInPlace?: boolean
  /** Opens the full start when the reader clicks or focuses the box. */
  onActivate?: (extra?: ThreadsSend) => void
  carry?: RefObject<ThreadStartCarry | undefined>
  /** Puts the cursor in the words field when the box appears. */
  autoFocus?: boolean
  scope?: string
}

export function useThreadStart({
  botName,
  botId,
  connection,
  faces,
  onNew,
  onStartWith,
  code,
  shown = true,
  start = "",
  tell,
  fixedCode = false,
  talkInPlace = false,
  onActivate,
  carry: carryRef,
  autoFocus,
  scope = botId,
}: ThreadStartOptions) {
  const [pickingCode, setPickingCode] = useState(false)
  const [pickingRepos, setPickingRepos] = useState(start === "repos")
  const projectChip = useRef<HTMLButtonElement>(null)
  const repoChip = useRef<HTMLButtonElement>(null)
  const plusAnchor = useRef<HTMLButtonElement>(null)
  const fieldRef = useRef<HTMLTextAreaElement>(null)
  const [plus, setPlus] = useState(false)
  const [codeLauncherTalk, setCodeLauncherTalk] = useState(false)
  /** Code's row + was pressed: the New code session page's box opens its + menu once it lands. */
  const [codeLauncherPlus, setCodeLauncherPlus] = useState(false)
  const launcherTake = useRef<{ entered: boolean; started: boolean } | undefined>(undefined)
  useEffect(() => {
    launcherTake.current = undefined
  }, [scope])
  const [staged, setStaged] = useState<Staged[]>([])
  const [mentions, setMentions] = useState<Mention[]>([])
  const [mode, setMode] = useState<SessionMode>(DEFAULT_MODE)
  const profileId = botId ?? "hermes"
  const modelPicker = useComposerModelPickerShown() === true
  const modelServer = connection?.server
  const modelKey = connection?.key
  const modelHost = useMemo(
    () =>
      modelServer !== undefined && modelKey !== undefined
        ? { baseUrl: modelServer, apiKey: modelKey }
        : undefined,
    [modelServer, modelKey],
  )
  const modelMenu = useModelMenu(modelHost, modelPicker && shown)
  const [thinkingPick, setThinkingPick] = useState<Thinking>()
  const thinking = useThinking(modelServer, modelKey, {
    level: thinkingPick,
    onPick: setThinkingPick,
  })
  const profile = useProfile(profileId)
  /** The model this box starts its chat on; `used` separates a pick from the bot's own. */
  const [modelPick, setModelPick] = useState<{ used: boolean; pick?: ModelChoice }>()
  const [modelOpen, setModelOpen] = useState(false)
  const [thinkingOpen, setThinkingOpen] = useState(false)
  const thinkingAnchor = useRef<HTMLButtonElement>(null)
  const threadChoices = [
    { id: "thread", label: "Thread", icon: MessageCircleIcon },
    ...(code ? [{ id: "code", label: "Code session", icon: CodeXmlIcon, target: true }] : []),
  ]
  // The box starts on Thread: the list stays mounted across pages, so returning to it clears the
  // add sheet and resets the mode.
  const [choice, setChoice] = useState("thread")
  const [seenShown, setSeenShown] = useState(shown)
  if (seenShown !== shown) {
    setSeenShown(shown)
    if (shown) {
      setPlus(false)
      setModelOpen(false)
      setThinkingOpen(false)
      setMode(DEFAULT_MODE)
      setThinkingPick(undefined)
    }
  }
  const codeOn = fixedCode || (choice === "code" && Boolean(code))
  const [draft, setDraft] = useState(
    () => new Draft(start === "sending" ? "Find a plumber for the dripping tap" : ""),
  )
  // The words are read when they're needed, never drawn here: whatever calls this hook (a hub, or
  // Lineup with every bot's lists) would draw again on every key. The box draws them itself.
  const setText = draft.set
  const [seenScope, setSeenScope] = useState(scope)
  if (seenScope !== scope) {
    setSeenScope(scope)
    setCodeLauncherTalk(false)
    setDraft(new Draft(""))
    setStaged([])
    setMentions([])
    setPlus(false)
    setPickingCode(false)
    setPickingRepos(false)
    setChoice("thread")
    setMode(DEFAULT_MODE)
    setModelOpen(false)
    setModelPick(undefined)
    setThinkingPick(undefined)
  }
  // Only the real Threads board consumes its writer's returned unsent draft.
  useEffect(() => {
    if (!shown || !carryRef || carryRef.current?.botId !== botId) return
    const held = carryRef.current
    carryRef.current = undefined
    if (!held) return
    draft.set(held.text)
    // A native writer has closed: reconcile its external draft snapshot into this board.
    // oxlint-disable-next-line react/set-state-in-effect
    setStaged(stage([], held.files).staged)
    setMentions(held.mentions)
    setModelPick(held.modelChoice ? { used: true, pick: chosenOf(held.modelChoice) } : undefined)
    setThinkingPick(held.thinking)
  }, [shown, carryRef, botId, draft])
  const sendFace = useSendFace(faces)
  // The model belongs to the bot it was picked on, so another bot starts on its own.
  const [seenBot, setSeenBot] = useState(botId)
  if (seenBot !== botId) {
    setSeenBot(botId)
    setModelPick(undefined)
    setThinkingPick(undefined)
    setModelOpen(false)
  }
  const send = (words: string, to = faces?.bot) => {
    const said = words.trim()
    const files = staged.map((one) => one.file)
    if (!said && !files.length) return
    if (faces && (!to || to.presence === "offline")) {
      // Words with nowhere to go stay in the box: a take's join what was typed.
      setText(words)
      if (!to) sendFace.openFan("send")
      return
    }
    const named = mentions.filter((one) => said.includes(`@${one.name}`))
    const extra: ThreadsSend = {
      ...(files.length ? { files } : {}),
      ...(named.length ? { mentions: named } : {}),
      ...pickExtra(),
    }
    if (codeOn) {
      if (!code?.project) {
        // A typed draft keeps its own words; a take's heard words land in the box.
        setText((was) => (was.trim() === said ? was : words))
        return
      }
      if (code.blocked) {
        tell(code.blocked, "warning")
        return
      }
      code.onStart(said, { ...extra, projectName: code.project.name, mode }, to)
      setChoice("thread")
      setMode(DEFAULT_MODE)
    } else onNew(said, extra, to)
    setText("")
    setStaged([])
    setMentions([])
    setModelPick(undefined)
    setThinkingPick(undefined)
    setModelOpen(false)
  }
  const tokenKey = useDraftWith(draft, (words, at) => {
    const found = at === null ? null : pickToken(words, at)
    return found ? `${found.sign}${found.start}:${found.end}:${found.query}` : null
  })
  const token = useMemo(
    () => (tokenKey ? pickToken(draft.get(), draft.at() ?? undefined) : null),
    [tokenKey, draft],
  )
  const { picks, skillNames } = usePicks(botId ?? "hermes", connection, token)
  const take = useVoiceTake({
    botId: botId ?? "hermes",
    botName,
    connection: talkInPlace ? connection : undefined,
    fieldRef,
    onScreen: shown && talkInPlace,
    scope: scope ?? botId ?? "hermes",
    draft,
    onSend: send,
    ...(faces
      ? {
          end: <span className="size-11 shrink-0" />,
          onCancelFirst: () => {
            if (!sendFace.fan) return false
            sendFace.openFan(undefined)
            return true
          },
          onNoHost: () => sendFace.openFan("talk"),
        }
      : {}),
  })
  // Code's compact mic enters its own existing full-page start first, so the project and
  // repository scope are visible while recording. The same take controller starts after morph.
  const talkAfterLauncher = useEffectEvent(() => take.onTalk())
  useEffect(() => {
    const request = launcherTake.current
    if (!codeLauncherTalk || !request) return
    if (!talkInPlace) {
      if (request.entered) {
        launcherTake.current = undefined
        setCodeLauncherTalk(false)
      }
      return
    }
    request.entered = true
    if (!shown || request.started) return
    return afterPageMoves(() => {
      if (launcherTake.current !== request || request.started) return
      request.started = true
      talkAfterLauncher()
    })
  }, [codeLauncherTalk, talkInPlace, shown])
  useEffect(() => {
    if (!codeLauncherPlus || !talkInPlace || !shown) return
    return afterPageMoves(() => {
      setCodeLauncherPlus(false)
      setPlus(true)
    })
  }, [codeLauncherPlus, talkInPlace, shown])
  // Leaving New code session before its + menu opened drops the ask, so a later tap on the board's
  // field opens the page with no menu over it.
  const wasInPlace = useRef(talkInPlace)
  useEffect(() => {
    if (wasInPlace.current && !talkInPlace) setCodeLauncherPlus(false)
    wasInPlace.current = talkInPlace
  }, [talkInPlace])
  /** The mic was pressed for a bot just picked: it starts once this box is on that bot's host. */
  const [talkTo, setTalkTo] = useState<{ id: string }>()
  const talked = useRef<{ id: string }>(undefined)
  const startTalking = useEffectEvent(() => {
    if (!connection || !talkTo || talkTo.id !== botId || talked.current === talkTo) return
    talked.current = talkTo
    take.onTalk()
  })
  const host = connection?.server
  useEffect(() => startTalking(), [botId, host, talkTo])
  const marksFor = (words: string) =>
    pickMarks(
      words,
      skillNames,
      mentions.map((one) => one.name),
    )
  const onFace = (to: Bot, why: FanFor) => {
    if (why === "talk") {
      setTalkTo({ id: to.id })
      return
    }
    // Its own repositories may not be the ones the chip showed, so they are seen before they're used.
    if (codeOn && code?.repos?.sameFor?.(to) === false) {
      tell(`Now ${to.name}. Check the repositories, then send.`, "info")
      if (take.listening) take.onStopTake()
      return
    }
    if (take.listening) return take.onSendTake()
    // A model or a skill picked for the last bot may not be this one's, so a second tap sends it.
    const words = draft.get()
    if (botId && to.id !== botId && (modelPick?.used || marksFor(words).length > 0)) {
      tell(`Now ${to.name}. Check the model and skills, then send.`, "info")
      return
    }
    send(words, to)
  }
  const addFiles = (picked: File[]) => {
    setPlus(false)
    const next = stage(staged, picked)
    setStaged(next.staged)
    for (const refusal of next.refusals) tell(refusal, "warning")
    if (next.staged.length > staged.length) play("add")
  }
  const addKey = (sign: "/" | "@") => {
    setPlus(false)
    setText((text) => (text && !/\s$/.test(text) ? `${text} ${sign}` : `${text}${sign}`))
  }
  const chooseModel = (pick: ModelChoice | undefined) => {
    setModelOpen(false)
    setModelPick({ used: true, pick })
    if (pick)
      void updateProfile(profileId, {
        recentModels: withRecent(profile?.recentModels ?? [], pick),
      }).catch(() => undefined)
  }
  const modelOffered =
    modelMenu.menu !== undefined &&
    modelMenu.menu !== null &&
    (modelMenu.menu.providers.length > 0 ||
      Boolean(modelMenu.menu.model) ||
      Boolean(modelPick?.pick))
  const currentModel = modelPick?.pick?.model ?? modelMenu.menu?.model
  const currentProvider =
    modelPick?.pick?.provider ??
    modelMenu.menu?.provider ??
    modelMenu.menu?.providers.find((one) => one.models.includes(currentModel ?? ""))?.slug
  const currentProviderName =
    modelMenu.menu?.providers.find((one) => one.slug === currentProvider)?.name ?? currentProvider
  const modelPill =
    modelPicker && modelOffered ? (
      <ModelPill
        model={currentModel}
        provider={currentProvider}
        providerName={currentProviderName}
        open={modelOpen}
        onClick={() => {
          setThinkingOpen(false)
          setPlus(false)
          setModelOpen((open) => !open)
        }}
      />
    ) : null
  const pickExtra = (): ThreadsSend | undefined => {
    const extra: ThreadsSend = {
      ...(modelPick?.used ? { modelChoice: storedPick(modelPick.pick) } : {}),
      ...(thinkingPick ? { thinking: thinkingPick } : {}),
    }
    return Object.keys(extra).length ? extra : undefined
  }
  const pick = (item: NonNullable<typeof picks>["items"][number]) => {
    if (!token) return
    const next = withPick(draft.get(), token, item.name)
    draft.place(next.words, next.caret, fieldRef.current)
    const mention = item.mention
    if (mention) setMentions((was) => [...was.filter((one) => one.id !== mention.id), mention])
  }
  const pickKeys = usePickKeys({
    items: picks?.items ?? [],
    open: Boolean(picks && token),
    onPick: pick,
    draft,
    skills: skillNames,
  })
  const pickMenu =
    picks && token ? (
      <PickMenu
        label={picks.label}
        items={picks.items}
        note={picks.note}
        active={pickKeys.active}
        field={fieldRef}
        onPick={pick}
      />
    ) : null
  const wide = useWide()
  const compactLauncher = !wide && !!onActivate && !faces && !talkInPlace
  const lineupLauncher = !wide && !!faces && shown
  const voiceReady = useComposerDictationReady(connection, compactLauncher && shown)
  const launcherMic = voiceReady && (!codeOn || (!!code?.project && !code.blocked))
  const lineupWriter = usePlaceWriter({
    enabled: !!faces && shown,
    scope: scope ?? "lineup:threads",
    title: fixedCode ? "Code" : "Threads",
    bot: faces?.bot,
  })
  const openLineupWriter = useEffectEvent(() => lineupWriter.open())
  useEffect(() => {
    if (lineupLauncher && autoFocus) openLineupWriter()
  }, [lineupLauncher, autoFocus])
  const hadLineupWriter = useRef(false)
  const leaveLineupWriter = useEffectEvent(() => {
    take.cancel()
    setPlus(false)
    setModelOpen(false)
    setPickingCode(false)
    setPickingRepos(false)
    sendFace.openFan(undefined)
  })
  useEffect(() => {
    if (hadLineupWriter.current && !lineupWriter.showing && (!wide || !shown)) leaveLineupWriter()
    hadLineupWriter.current = lineupWriter.showing
  }, [lineupWriter.showing, wide, shown])
  const sendTyped = (typed: boolean) =>
    faces ? (
      sendFace.face(typed, onFace)
    ) : (
      <StartSend typed={typed && !(codeOn && !code?.project)} />
    )
  const placeholder = codeOn
    ? "What should it do?"
    : botId || !faces
      ? `Start a new thread with ${botName}`
      : "Start a new thread"
  const voice =
    talkInPlace && take.voice && faces ? (
      take.field?.keep ? (
        take.voice
      ) : (
        // The face stands over the bar rather than in it: the local bar clips its own edges, and the
        // fan reaches far past them.
        <form
          className="relative"
          onSubmit={(e) => {
            e.preventDefault()
            if (take.listening) take.onSendTake()
          }}
        >
          {take.voice}
          {take.listening && (
            <div
              className={cn(
                "pointer-events-none absolute inset-0 z-10 flex items-end justify-end",
                COMPOSER_CONTROLS_PAD,
              )}
            >
              <span className="pointer-events-auto inline-flex">{sendFace.face(true, onFace)}</span>
            </div>
          )}
        </form>
      )
    ) : talkInPlace ? (
      take.voice
    ) : undefined
  const repos = code?.project && code.repos && code.repos.list.length > 1 ? code.repos : undefined
  const repoWords = repos && repoChipWords(repos.list, repos.selected)
  const plusButton = (
    <button
      ref={plusAnchor}
      type="button"
      aria-label={
        codeOn
          ? `Add a photo, file or skill. Mode: ${MODE_WORDS[mode]}`
          : "Add a photo, file or skill"
      }
      aria-haspopup="dialog"
      data-popup-swap=""
      aria-expanded={plus}
      onClick={() => {
        setThinkingOpen(false)
        setModelOpen(false)
        setPlus((open) => !open)
      }}
      className="relative inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
    >
      <PlusIcon className="size-5" />
      {codeOn && <ModeBadge mode={mode} />}
    </button>
  )
  /** Opens the full start from the row, carrying its draft, and the + menu when + was pressed. */
  const activateStart = (withPlus = false) => {
    if (!onActivate) return
    if (withPlus && fixedCode) setCodeLauncherPlus(true)
    const files = staged.map((one) => one.file)
    if (compactLauncher && !fixedCode && carryRef && botId) {
      carryRef.current = {
        botId,
        text: draft.get(),
        files,
        mentions,
        modelChoice: pickExtra()?.modelChoice,
        thinking: pickExtra()?.thinking,
      }
    }
    const extra: ThreadsSend = {
      ...(files.length ? { files } : {}),
      ...(withPlus && !fixedCode ? { withPlus: true as const } : {}),
      ...pickExtra(),
      ...(compactLauncher && !fixedCode
        ? {
            compactCarry: true,
            draft: draft.get(),
            ...(mentions.length ? { mentions } : {}),
          }
        : {}),
    }
    setModelOpen(false)
    onActivate(
      files.length ||
        extra.modelChoice !== undefined ||
        extra.thinking !== undefined ||
        extra.draft ||
        extra.compactCarry ||
        extra.mentions?.length ||
        extra.withPlus
        ? extra
        : undefined,
    )
  }
  const box = (
    <DraftStartBox
      draft={draft}
      choices={fixedCode ? [] : threadChoices}
      value={codeOn ? "code" : "thread"}
      onChoice={setChoice}
      onText={draft.edit}
      onCaret={draft.moved}
      onFieldKey={pickKeys.onKey}
      files={
        staged.length
          ? staged.map(({ id, file }) => ({
              name: file.name,
              onRemove: () => setStaged((now) => now.filter((one) => one.id !== id)),
            }))
          : undefined
      }
      ready={staged.length > 0}
      marksFor={marksFor}
      menu={sendFace.menu(onFace) ?? pickMenu}
      onPasteFiles={addFiles}
      onActivate={onActivate ? () => activateStart() : undefined}
      autoFocus={autoFocus && !codeLauncherTalk && !lineupLauncher}
      onSend={() => send(draft.get())}
      note={codeOn && !code?.project ? "Choose a project first" : undefined}
      fieldRef={fieldRef}
      placeholder={compactLauncher && !codeOn ? "Start a new thread" : placeholder}
      label={codeOn ? "Start a code session" : placeholder}
      target={
        code ? (
          <>
            <StartBox.Target
              buttonRef={projectChip}
              icon={FolderIcon}
              name={code.project?.name ?? "Choose a project"}
              label={`Project: ${code.project?.name ?? "Choose a project"}`}
              onClick={() => setPickingCode(true)}
            />
            {repoWords && (
              <StartBox.Target
                buttonRef={repoChip}
                icon={FolderGit2Icon}
                name={repoWords}
                label={`Repositories: ${repoWords}`}
                onClick={() => setPickingRepos(true)}
              />
            )}
          </>
        ) : undefined
      }
      launcherPlus={
        compactLauncher
          ? {
              label: codeOn
                ? `Add a photo, file or skill. Mode: ${MODE_WORDS[mode]}`
                : "Add a photo, file or skill",
              anchor: plusAnchor,
              open: plus,
              onClick: () => activateStart(true),
              mode: codeOn ? mode : undefined,
            }
          : undefined
      }
      launcherMic={launcherMic}
      launcher={lineupWriter.launcher}
      before={
        <>
          {plusButton}
          {connection && !modelPicker && thinking.offered && (
            // A two-control row pulls the meter in against +, as the chat composer does.
            <span className="mr-1 -ml-1.5 flex shrink-0 items-center">
              <EffortPicker
                level={thinking.level}
                own={thinking.own}
                onPick={thinking.pick}
                open={thinkingOpen}
                onOpen={() => {
                  setPlus(false)
                  setModelOpen(false)
                  setThinkingOpen(true)
                }}
                onClose={() => setThinkingOpen(false)}
                card={false}
                buttonRef={thinkingAnchor}
              />
            </span>
          )}
          {modelPill && (
            <span className="mr-1 -ml-1.5 flex min-w-0 shrink items-center">
              <Presence>{modelPill}</Presence>
            </span>
          )}
        </>
      }
      onTalk={
        talkInPlace
          ? take.onTalk
          : onStartWith
            ? () => {
                if (codeOn) {
                  // Do not record against a concealed repository scope. The real Code start
                  // restores its existing pills and repository list before voice begins.
                  if (compactLauncher && onActivate) {
                    if (!code?.project || code.blocked || launcherTake.current) return
                    launcherTake.current = { entered: false, started: false }
                    setCodeLauncherTalk(true)
                    onActivate()
                    return
                  }
                  if (!code?.project) return
                  if (code.blocked) {
                    tell(code.blocked, "warning")
                    return
                  }
                  code.onStart(draft.get(), {
                    ...pickExtra(),
                    projectName: code.project.name,
                    mode,
                    with: "talk",
                    files: staged.map((one) => one.file),
                    mentions,
                  })
                  setModelPick(undefined)
                  setThinkingPick(undefined)
                  setModelOpen(false)
                } else {
                  if (compactLauncher && carryRef && botId) {
                    carryRef.current = {
                      botId,
                      text: draft.get(),
                      files: [],
                      mentions: [],
                      modelChoice: pickExtra()?.modelChoice,
                      thinking: pickExtra()?.thinking,
                    }
                    onStartWith("talk", draft.get(), { ...pickExtra(), compactCarry: true })
                    return
                  }
                  onStartWith("talk", draft.get())
                }
                setText("")
                setStaged([])
                setMentions([])
              }
            : undefined
      }
      // With no bot picked the press opens the fan, which a finger still down would put away.
      onTalkPress={talkInPlace && (!faces || connection) ? take.onTalkPress : undefined}
      micOff={talkInPlace ? take.micOff : undefined}
      voice={voice}
      voiceField={take.field}
      edge={talkInPlace && take.note ? <EdgeNote>{take.note}</EdgeNote> : sendFace.edge}
      after={sendTyped}
    />
  )
  const dock = faces ? sendFace.wrap(box) : box
  const over = (
    <>
      <Presence>
        {thinkingOpen && thinking.offered && (
          <ThinkingCard
            level={thinking.level}
            own={thinking.own}
            anchor={thinkingAnchor}
            onPick={thinking.pick}
            onClose={() => setThinkingOpen(false)}
          />
        )}
      </Presence>
      <Presence>
        {modelOpen && (
          <BottomSheet
            label="Model"
            onClose={() => setModelOpen(false)}
            className="max-h-[min(640px,85dvh)]"
          >
            <ModelChooser
              botName={botName}
              menu={modelMenu.menu}
              catalog={modelMenu.catalog}
              recent={profile?.recentModels ?? []}
              chosen={modelPick?.pick}
              scores={false}
              thinking={
                thinking.offered ? { level: thinking.level, onPick: thinking.pick } : undefined
              }
              onPick={(pick) => chooseModel(pick)}
              onRefresh={modelMenu.refresh}
              refreshing={modelMenu.refreshing}
              onClose={() => setModelOpen(false)}
            />
          </BottomSheet>
        )}
      </Presence>
      <Presence>
        {plus && (
          <PlusSheet
            botName={botName}
            anchor={plusAnchor}
            onClose={() => setPlus(false)}
            onFiles={addFiles}
            onKey={addKey}
            mode={
              codeOn
                ? {
                    value: mode,
                    saving: false,
                    onChange: async (next) => {
                      setMode(next)
                      return true
                    },
                  }
                : undefined
            }
          />
        )}
      </Presence>
      <Presence>
        {pickingRepos && repos && (
          <RepoSheet
            anchor={repoChip}
            repos={repos.list}
            selected={repos.selected}
            onToggle={repos.onToggle}
            onClose={() => setPickingRepos(false)}
          />
        )}
      </Presence>
      <Presence>
        {pickingCode && code && (
          <ProjectSheet
            anchor={projectChip}
            projects={code.projects}
            failed={code.failed}
            onPick={(p) => {
              code.onProject(p)
              setPickingCode(false)
            }}
            onProjects={
              code.onProjects
                ? () => {
                    setPickingCode(false)
                    code.onProjects?.()
                  }
                : undefined
            }
            onClose={() => setPickingCode(false)}
          />
        )}
      </Presence>
    </>
  )
  if (faces) return lineupWriter.present(dock, over)
  // A list's box opens its start page; the box on that page has nothing to open.
  const home = onActivate && shown ? `${fixedCode ? "code" : "threads"}:${botId}` : undefined
  return { dock: dock && <PlaceHome place={home}>{dock}</PlaceHome>, over }
}

/**
 * The repository chip's words: the one repository chosen, how many, or that none is. A chip has
 * room for a repository's own name, not its owner's, which every repository of a project shares.
 */
function repoChipWords(list: { name: string; path: string }[], selected: readonly string[]) {
  const chosen = list.filter((one) => selected.includes(one.path))
  if (chosen.length === 1) return chosen[0].name.split("/").at(-1) || chosen[0].name
  if (chosen.length === 0) return "No repos"
  return chosen.length === list.length ? "All repos" : `${chosen.length} repos`
}
