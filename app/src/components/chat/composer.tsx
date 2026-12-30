import {
  useEffect,
  useId,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react"
import { ArrowUpIcon, MicIcon, SquareIcon } from "lucide-react"

import { Refusal } from "@/components/banner"
import { AttachMenu } from "@/components/chat/attach-menu"
import { PointChip, useCanvasPoints } from "@/components/chat/canvas-points"
import { useCodeFace } from "@/components/chat/code-face"
import { AttachmentTile } from "@/components/chat/attachments"
import { MentionMenu } from "@/components/chat/mention-menu"
import type { ModeSettings } from "@/components/chat/mode-menu"
import { usePreviewer, type PreviewItem } from "@/components/chat/previewer"
import { SlashMenu } from "@/components/chat/slash-menu"
import { VoiceBar } from "@/components/chat/voice-bar"
import { Spinner } from "@/components/ui/spinner"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { fresh, MAX_ATTACHMENTS } from "@/lib/attachment-caps"
import { AGENT_WORK_MS } from "@/lib/freshness"
import { openAttachment, prepareIntake } from "@/lib/attachments"
import { attachmentUrl, drawable } from "@/lib/attachment-url"
import { drawnCell, mediaKind } from "@/lib/media-kind"
import { previewItem } from "@/lib/media-items"
import type { Attachment, Profile } from "@/lib/db"
import type { Mention } from "@/lib/mention-marker"
import type { CanvasPoint } from "@/lib/point-marker"
import type { PluginFeatureAnswer } from "@/lib/features"

import { flushDrafts, loadDraft, saveDraft, saveDraftToChat, useDraftText } from "@/lib/drafts"
import { quietly } from "@/lib/report"
import { AttachmentError } from "@/lib/send-turn"
import { failed } from "@/lib/refusal"
import { useRefusal } from "@/lib/use-refusal"
import { tell } from "@/lib/tell"
import type { HermesConfig } from "@/lib/hermes"
import { COLUMN } from "@/lib/layout"
import {
  canRecord,
  joinText,
  keyboardClick,
  useChunkedDictation,
  useDictationInfo,
  type DictationAvailability,
} from "@/lib/dictation"
import { waitInserted, type TakeId } from "@/lib/dictation-wait"
import { writeDictation } from "@/lib/dictations"
import {
  SEND_COMMANDS,
  isSendMode,
  localCommand,
  localCommands,
  optionId,
  pickItem,
  pickSendMode,
  rankSlashItems,
  sendMode,
  slashToken,
  type LocalCommand,
  type SlashItem,
} from "@/lib/slash"
import { enterSends, isDoubleEscape, isInterrupt, isSendChord } from "@/lib/keys"
import { mentionToken, pickMention, rankMentions } from "@/lib/mention"
import { MENU_ROWS, useMentionRows, type MentionRow } from "@/lib/mentions"
import { markRequest } from "@/lib/request-text"
import { useSkills } from "@/lib/skills"
import { midReply, steerAsked } from "@/lib/steer"
import { runnableSkills } from "@/lib/skills-cache"
import { cn, randomId } from "@/lib/utils"

const HOLD_MS = 400
const SLIDE_CANCEL_PX = 80
/**
 * How long a press answers for while something is still at work: long enough for a cooperative stop
 * to reach the child's boundary and show it, after which Stop comes back so a stop that never landed
 * can be asked for again (ADR 0085).
 */
const STOP_ASKED_MS = 15_000
/**
 * How long a press answers for once nothing looks to be at work: one read of the session's children,
 * because a quiet reading taken before the press's own stop has landed — or an older one still in
 * flight — is not the answer, and a child that keeps working until its boundary is.
 */
const STOP_SETTLED_MS = AGENT_WORK_MS

/**
 * Whether the Previewer is what a tap on a staged attachment opens: a file it can draw — a photo, a
 * clip, a recording, a page or a note — whose bytes this device has, since a photo it can't decode is
 * handed to the platform like an archive is.
 */
const canPreview = (attachment: Attachment) =>
  drawnCell(attachment.type, attachment.name) !== "file" &&
  (!attachment.image || drawable(attachment))

export function Composer({
  busy,
  subagentsRunning = 0,
  disabled,
  sendBlocked,
  onSend,
  onQueue,
  onStop,
  runId,
  onCommand,
  connection,
  botName = "Hermes",
  mentionable,
  dictationHint,
  dictationWords,
  model,
  session,
  filesFeature,
  imagesAvailable,
  draftKey,
  onDraft,
  steerByDefault = false,
  sendOnEnter = false,
  canSteer = false,
  onSteer,
  notice,
  plain = false,
  files = !plain,
  maxAttachments,
  placeholder,
}: {
  busy: boolean
  /** Whether a message sent while a reply runs steers it unless it starts with `/queue`. */
  steerByDefault?: boolean
  /**
   * Whether Enter sends. The device's own switch (Settings > Appearance), off by default: while it
   * is off Enter starts a new line, and Ctrl+Enter sends (`enterSends` in `lib/keys.ts`).
   */
  sendOnEnter?: boolean
  /** Whether the running reply can be steered. */
  canSteer?: boolean
  /** Sends text to the running reply now (`/steer`), with what it carries. */
  onSteer?: (text: string, attachments: Attachment[]) => Promise<void> | void
  /** Where the unsent text is kept (`draftKey` in `lib/drafts.ts`), so it's there on return. */
  draftKey?: string
  /** Called with the text as it changes. */
  onDraft?: (text: string) => void
  /** The chat's Hermes profile, for the skills in the `/` menu. */
  connection: HermesConfig
  botName?: string
  /**
   * What may be tagged under an `@`: the bot whose sessions the menu offers, and the chat this is,
   * which is never one of them. Absent on a surface that tags nothing.
   */
  mentionable?: { bot: Profile; here?: string }
  /** Names the chat may mention (its title, a project's repos), to help the host hear them. */
  dictationHint?: string
  /** The bot's vocabulary: the names and words its dictation is written with. */
  dictationWords?: string[]
  /** The model pill, beside the `+` button. */
  model?: ReactNode
  /** A project session: its permission mode, picked in the `+` menu. */
  session?: ModeSettings
  filesFeature: PluginFeatureAnswer
  /** False when the model doesn't take images. */
  imagesAvailable: boolean
  /**
   * What the account behind this chat has to say about sending: the limit notice, on the box's own
   * top edge above the text. Absent where a card holds the composer's place.
   */
  notice?: ReactNode
  /**
   * Whether the field itself is shut: the textarea takes no text and says to connect first — a chat
   * whose bot this device has no key or profile for yet.
   */
  disabled?: boolean
  /**
   * Whether this surface can send yet, while its field still takes the words: Send, the menus and
   * steering are shut as `disabled` shuts them, and the surface says why — a start screen with no
   * project, or no repository chosen.
   */
  sendBlocked?: boolean
  onSend: (text: string, attachments: Attachment[]) => Promise<void> | void
  /** Called instead of `onSend` while a reply is streaming: a send queues the message. */
  onQueue: (text: string, attachments: Attachment[]) => Promise<void> | void
  /**
   * Asks for the session's stop, and answers whether the host took any of it. `false` — or a refused
   * promise — says nothing the press asked for is being carried out, so the press is not acknowledged
   * and the button stays the reader's to press.
   */
  onStop: () => boolean | void | Promise<boolean>
  /** The run this composer's Stop is for: the acknowledgement stands only while it is the same one. */
  runId?: string
  /** How many subagents the session has at work: with the turn over, Stop is still the session's. */
  subagentsRunning?: number
  onCommand?: (command: LocalCommand) => Promise<void> | void
  /**
   * A surface with no `/` menu and no local command carried out — a room's composer, which appends
   * one message rather than driving a session. It no longer decides whether files land: `files` does,
   * so a plain surface that has a place to put them still takes them.
   */
  plain?: boolean
  /**
   * Whether this composer takes files — a picked one, a pasted one, a dropped one — and offers the
   * `+` menu they come from. Absent, it follows `plain`: a words-only surface takes none, and a chat
   * takes files (its `filesFeature` and `imagesAvailable` decide which, and why a file can't land).
   * A room names it on its own, since files go where its Host stores them and words go to its log.
   */
  files?: boolean
  /**
   * The most this surface takes, where it isn't a chat's ten: a room's Host caps a message at eight,
   * and a ninth file is refused here rather than by the Host once every file had gone up.
   */
  maxAttachments?: number
  /** The field's placeholder; a chat's is `Message <bot>…`. */
  placeholder?: string
}) {
  // Send's own state, for the two ways a surface shuts it: `disabled` shuts the field too, while
  // `sendBlocked` leaves the field the reader's draft. Everything Send's press does follows both.
  const blocked = Boolean(disabled || sendBlocked)
  const [value, setValue] = useState("")
  const [attachments, setAttachments] = useState<Attachment[]>([])
  /**
   * The elements of the canvas's page this message points at, and whether the page is waiting for a tap.
   * A point is a chip the message carries, as an attachment is: it goes with the send that takes it,
   * and a send the host never took hands it back.
   */
  const pointAt = useCanvasPoints()
  const [points, setPoints] = useState<CanvasPoint[]>(() => {
    // An element picked on the page for this chat, before it was drawn: the page unmounts the chat it
    // was pointed from, so the answer is taken here — once, as the field's first chip — rather than
    // handed in as a prop that a screen no longer on top could never give.
    const picked = pointAt?.take?.()
    return picked ? [picked] : []
  })
  const [pointing, setPointing] = useState(false)
  /**
   * The sessions and bots this message names, as they were picked: the name rides in the sentence
   * and the id rides in a marker line at the send, and a message the host never took hands the picks
   * back with the text, as a point is handed back.
   */
  const [mentionsHeld, setMentionsHeld] = useState<Mention[]>([])
  /**
   * The staged files the Host refused, each with its own sentence: a tile the user can take off,
   * rather than a message the whole of which was refused with no word about which file it was. A
   * send that keeps a refused file says it again, because the Host is asked again.
   */
  const [refused, setRefused] = useState<Record<string, string>>({})
  // The send waits on the host, so a refusal is drawn here — above the field it was typed in — rather
  // than in passing, where it says nothing about which message it was about. Keyed by the draft, so
  // a refusal about one chat's send is not left standing over the next chat's composer.
  const refusal = useRefusal(draftKey)
  // Picked files still being read, shown as placeholders where they'll land.
  const [preparing, setPreparing] = useState<{ id: string; name: string; image: boolean }[]>([])
  // Files taken moments ago, so a paste and the drop it can also fire add one copy.
  const recent = useRef(new Map<string, number>())
  // A file dragged over the composer, held until it is dropped or leaves.
  const [over, setOver] = useState(false)
  const { open: previewer, update: refresh } = usePreviewer()
  const owner = useId()
  // The key whose draft the text is; until it has loaded nothing is saved over it.
  const [loaded, setLoaded] = useState<string>()
  const stored = useRef("")
  /**
   * Whether this field has been sent from. A draft fills a field nothing has been sent from; once it
   * has, a read that answers late — a device slow enough to send before its own storage did — must not
   * put the words back, and must not put back an older draft the reader had already replaced.
   */
  const sentFrom = useRef(false)
  // Another chat in the same composer starts from its own text, not this one's.
  const [shownKey, setShownKey] = useState(draftKey)
  if (shownKey !== draftKey) {
    setShownKey(draftKey)
    setLoaded(undefined)
    setValue("")
    setAttachments([])
    // A point is the canvas's page, not this chat's: another chat is another place to point at.
    setPoints([])
    setPointing(false)
    // A pick names something in this chat's sentence, and another chat's sentence is another's.
    setMentionsHeld([])
  }
  // A draft that lands after mount fills the field only while it is still empty and unsent from.
  const syncedDraft = useDraftText(draftKey)
  useEffect(() => {
    if (!draftKey || !syncedDraft || loaded !== draftKey) return
    if (stored.current || value || sentFrom.current) return
    stored.current = syncedDraft
    setValue(syncedDraft)
  }, [syncedDraft, draftKey, loaded, value])
  useEffect(() => {
    if (!draftKey) return
    let live = true
    // Another chat's field holds nothing of this one's.
    sentFrom.current = false
    void loadDraft(draftKey).then((text) => {
      if (!live) return
      stored.current = text
      setValue((current) => current || (sentFrom.current ? "" : text))
      setLoaded(draftKey)
    })
    return () => {
      live = false
      // The composer is going, by whatever route: the text is written down here, and a chat already
      // kept as a draft takes it — so leaving by the sidebar or an address saves it, while an empty
      // field leaves that record alone (a send of its own is what retires it).
      void flushDrafts()
        .then(async () => {
          if (!draftKey?.startsWith("c:")) return
          if ((await loadDraft(draftKey)).trim()) await saveDraftToChat(draftKey.slice(2))
        })
        .catch(quietly("Keeping a session's draft"))
    }
  }, [draftKey])
  useEffect(() => {
    if (!draftKey || loaded !== draftKey || value === stored.current) return
    stored.current = value
    saveDraft(draftKey, value)
  }, [value, draftKey, loaded])
  useEffect(() => onDraft?.(value), [value, onDraft])
  // The token whose menu the user closed with Escape: it stays shut until the text changes.
  const [dismissed, setDismissed] = useState(false)
  const [active, setActive] = useState(0)
  // Where the caret is, so the `/` menu follows it rather than the whole field.
  const [caret, setCaret] = useState(0)
  // Where a pick wants the caret, placed once the new text is in the field.
  const caretWanted = useRef<number | null>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const face = useCodeFace()
  // When the last Escape that had nothing else to close was pressed, for the double that clears.
  const lastEscape = useRef<number | null>(null)
  const listId = useId()
  const tagListId = useId()
  const dictationInfo = useDictationInfo(connection)
  const placeLanded = useRef<(landed: string, takeId: TakeId) => void>(() => {})
  const dictation = useChunkedDictation(
    connection,
    joinText(botName, dictationHint ?? ""),
    draftKey,
    dictationWords,
    (take, takeId) => {
      placeLanded.current(take.text, takeId)
      void writeDictation(connection, take)
    },
  )
  const canDictate = dictationInfo?.status === "ready" && canRecord()
  // Where the cursor was when dictation started, and whether the clip goes into the text or is sent.
  const dictationAt = useRef<number | null>(null)
  const dictationSends = useRef(false)
  // A press held past HOLD_MS is push-to-talk: letting go finishes, sliding away cancels.
  const press = useRef<{ x: number; y: number } | null>(null)
  const midRoute = (raw: string, carrying: Attachment[]) =>
    midReply(carrying, {
      steer: steerAsked(sendMode(raw)?.mode, { byDefault: steerByDefault, steerable: canSteer }),
      running: busy,
    })
  const steersNow = (raw: string, carrying: Attachment[]) =>
    !blocked && Boolean(onSteer) && midRoute(raw, carrying) === "steer"

  // A press arms the page, and the tap that answers it is the chip it lands as: the page is let go
  // then, or when the reader presses again or leaves the composer.
  useEffect(() => {
    if (!pointAt || !pointing || blocked) return
    return pointAt.listen((picked) => {
      setPoints((held) => [...held, picked])
      setPointing(false)
    })
  }, [pointAt, pointing, blocked])

  const canSend =
    (value.trim().length > 0 || attachments.length > 0 || points.length > 0) &&
    !blocked &&
    preparing.length === 0
  const steering = steersNow(value, attachments)
  // One press stops everything the session has going, so Send's place is Stop while either works.
  const working = busy || subagentsRunning > 0
  // The press is answered while the run it was made for is this button's job and something is still
  // at work (ADR 0085).
  const [stopAsked, setStopAsked] = useState(false)
  const askedFor = useRef<string | undefined>(undefined)
  /** The latest the press answers for: fifteen seconds from the press, shortened by a quiet reading. */
  const answeredBy = useRef(0)
  const pressStop = () => {
    if (stopAsked) return
    askedFor.current = runId
    answeredBy.current = Date.now() + STOP_ASKED_MS
    setStopAsked(true)
    // The host's answer is what ends a press that asked for nothing — a stop it refused, or a session
    // whose children it had already let go (ADR 0085).
    void Promise.resolve(onStop()).then((asked) => {
      if (asked === false) setStopAsked(false)
    })
  }
  useEffect(() => {
    if (!stopAsked) return
    // A different run is the button's job now; a run that simply ended is not another one.
    if (runId !== undefined && runId !== askedFor.current) {
      setStopAsked(false)
      return
    }
    // Nothing at work is believed only after a read of the children could have said otherwise — and
    // only ever believed earlier, never later: a read that began before the press can land after it,
    // and re-arming on that stale "still running" pinned the button for another fifteen seconds.
    const now = Date.now()
    if (!working) answeredBy.current = Math.min(answeredBy.current, now + STOP_SETTLED_MS)
    const timer = window.setTimeout(
      () => setStopAsked(false),
      Math.max(0, answeredBy.current - now),
    )
    return () => window.clearTimeout(timer)
  }, [stopAsked, runId, working])

  // The menu follows the caret: a `/` or an `@` that begins a word opens one, wherever in the message
  // it is. A caret sits in one token or none, so exactly one list can stand at a time.
  const token = slashToken(value, caret)
  const tag = plain || !mentionable ? null : mentionToken(value, caret)
  const skills = useSkills(connection, !plain && Boolean(token) && !blocked)
  const offered = useMentionRows(
    mentionable?.bot,
    mentionable?.here,
    !plain && Boolean(tag) && !blocked,
  )
  const tagRows = tag ? rankMentions(offered, tag.query, MENU_ROWS) : []
  const skillItems: SlashItem[] =
    skills.status === "ok"
      ? runnableSkills(skills.skills).map((skill) => ({ kind: "skill", ...skill }))
      : []
  const slashItems =
    plain || !token
      ? []
      : rankSlashItems([...localCommands(), ...(busy ? SEND_COMMANDS : []), ...skillItems], token)
  // Escape closes a menu until the text changes: any edit opens it again, whichever token it types.
  const slashOpen =
    !plain &&
    token !== null &&
    !dismissed &&
    !blocked &&
    (slashItems.length > 0 || skills.status !== "ok")
  // The `/` menu opens while its host read is out; a mention's rows are this device's own, so a
  // query that matches none of them has nothing to stand over and no menu opens.
  const mentionOpen = !plain && Boolean(tag) && !dismissed && !blocked && tagRows.length > 0
  const menu: "slash" | "mention" | null = slashOpen ? "slash" : mentionOpen ? "mention" : null
  const shown = menu === "mention" ? tagRows : slashItems
  const openId = menu === "mention" ? tagListId : listId
  const activeIndex = Math.min(active, Math.max(shown.length - 1, 0))
  // The caret follows the field. A pick places it (`caretWanted`); anything else that writes the
  // value — a restored draft, dictation, a message handed back after a failed send — leaves it
  // where the field put it, so the menu tracks the text the user is in and not where the mirror
  // last saw them (a draft opening with `/` must not offer to clear itself).
  useEffect(() => {
    const field = textarea.current
    if (!field || field.value !== value) return
    const wanted = caretWanted.current
    caretWanted.current = null
    if (wanted !== null) {
      field.focus()
      field.setSelectionRange(wanted, wanted)
      if (wanted !== caret) setCaret(wanted)
      return
    }
    if (field.selectionStart !== caret) setCaret(field.selectionStart)
  }, [value, caret])

  const runCommand = (command: LocalCommand) => {
    setValue("")
    void Promise.resolve(onCommand?.(command)).catch(() => {
      setValue((current) => current || `/${command}`)
    })
  }

  const pick = (item: SlashItem) => {
    // A command does something on the press, so a pick runs it there; a skill's name lands in the
    // field instead, for the words the user types after it.
    if (item.kind === "command" && !isSendMode(item.name)) return runCommand(item.name)
    if (!token) return
    const next =
      item.kind === "command" && isSendMode(item.name)
        ? pickSendMode(value, token, item.name)
        : pickItem(value, token, item.name)
    caretWanted.current = next.caret
    setDismissed(false)
    setValue(next.text)
  }

  const pickTag = (row: MentionRow) => {
    if (!tag) return
    const next = pickMention(value, tag, row.name)
    caretWanted.current = next.caret
    setDismissed(false)
    setValue(next.text)
    // One entry per thing picked, whatever else the sentence goes on to say: a name picked twice is
    // one mention, and its id is the newest row it was picked from.
    setMentionsHeld((held) => [
      ...held.filter((one) => !(one.kind === row.kind && one.id === row.id)),
      { name: row.name, kind: row.kind, id: row.id },
    ])
  }

  const submitText = (raw: string) => {
    const text = plain ? raw : (sendMode(raw)?.text ?? raw)
    if (!text.trim() && !attachments.length && !points.length) return
    const sent = attachments
    const steer = !plain && steersNow(raw, sent)
    // A pick rides the message it was made for only while its name still stands in the words:
    // deleting the name is the reader taking it back. A point rides the same message, so the two go
    // on in the order every reader peels them — the words, the point lines, then the mentions. A
    // steer is a nudge at the reply already running, so it carries neither.
    const live = mentionsHeld.filter((mention) => text.includes(`@${mention.name}`))
    const marked = steer ? text : markRequest({ text, points, mentions: live })
    const carried = steer ? [] : points
    const carriedPicks = steer ? [] : live
    // The field is retired as the words leave it: the draft kept while they were typed goes now, and
    // nothing that read an older draft before the press may fill the field with it again. The copy
    // saved on the chat's record is the send's to retire once the host has taken the turn.
    sentFrom.current = true
    stored.current = ""
    // Queued like any keystroke and flushed on the same terms (`flushDrafts` on hide, on leaving the
    // field and on its timer), so a field opened again reads nothing of what was sent.
    if (draftKey) saveDraft(draftKey, "")
    setValue("")
    setAttachments([])
    if (carried.length) setPoints([])
    setMentionsHeld([])
    setPointing(false)
    // The write starts here, so the words of the last refusal go with it: a second refusal replaces
    // the first rather than standing beside it.
    refusal.clear()
    const go = () => (steer ? onSteer!(text, sent) : (busy ? onQueue : onSend)(marked, sent))
    // Hand the message back if it never made it into the chat, unless something new was added.
    void Promise.resolve(go()).then(
      () => setRefused({}),
      (error: unknown) => {
        setValue((current) => current || raw)
        setAttachments((current) => (current.length ? current : sent))
        setPoints((current) => (current.length ? current : carried))
        setMentionsHeld((current) => (current.length ? current : carriedPicks))
        // A file the Host refused is the one thing here worth interrupting for: the tile that
        // carries it turns red, and the Host's own sentence — the limit it names — is drawn on it.
        // The notice above the field is not asked to repeat what the tile already says.
        if (error instanceof AttachmentError) {
          const message =
            error.message || `Couldn't send ${sent.length > 1 ? "a file" : "that file"}.`
          if (error.attachmentId)
            return setRefused((current) => ({ ...current, [error.attachmentId!]: message }))
          // A sentence about no one file — a host with no route to store them, said by the send
          // itself — has no tile to land on, so it is drawn above the field like any other refusal of
          // the send rather than dropped.
          return refusal.refuse({ ok: false, said: message })
        }
        // Anything else is about the send itself, and is drawn above the field it was typed in.
        refusal.refuse(failed(error, "Couldn't send your message."))
      },
    )
  }

  // `picked` is a file chosen on purpose, which lands however recently it was taken.
  const addFiles = async (files: File[], picked = false) => {
    // A paste and the drop the browser can also fire carry the same file, which lands once.
    const added = fresh(files, recent.current, Date.now(), { repeat: !picked })
    if (!added.length) return
    let placeholders: { id: string; name: string; image: boolean }[] = []
    const { attachments: prepared, refusals } = await prepareIntake(added, {
      held: attachments,
      reserved: preparing.length,
      readsImages: imagesAvailable,
      route: filesFeature,
      maxAttachments,
      onTake: (take) => {
        placeholders = take.map((file) => ({
          id: randomId(),
          name: file.name,
          image: file.type.startsWith("image/"),
        }))
        setPreparing((current) => [...current, ...placeholders])
      },
    })
    for (const refusal of refusals) tell.error(refusal.message)
    if (prepared.length)
      setAttachments((current) =>
        [...current, ...prepared].slice(0, maxAttachments ?? MAX_ATTACHMENTS),
      )
    setPreparing((current) => current.filter((one) => !placeholders.some((p) => p.id === one.id)))
    textarea.current?.focus()
  }

  // A pasted photo or file is the same intake as a picked one, and never a send.
  const pasted = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!files) return
    const data = event.clipboardData
    // `files` and `items` can each carry a file, and the same one twice; `fresh` takes it once.
    const taken = [...(data?.files ?? [])]
    for (const item of data?.items ?? [])
      if (item.kind === "file") {
        const file = item.getAsFile()
        if (file) taken.push(file)
      }
    if (!taken.length) return
    event.preventDefault()
    void addFiles(taken)
  }

  const dragging = (event: DragEvent<HTMLFormElement>) => {
    if (!files || !Array.from(event.dataTransfer?.types ?? []).includes("Files")) return
    event.preventDefault()
    setOver(true)
  }

  const dropped = (event: DragEvent<HTMLFormElement>) => {
    if (!files) return
    const taken = [...(event.dataTransfer?.files ?? [])]
    // Text dragged into the field is the field's own drop; only files are taken here.
    if (!taken.length) return
    event.preventDefault()
    setOver(false)
    void addFiles(taken)
  }

  const removeAttachment = (attachment: Attachment) => {
    setAttachments((current) => current.filter((a) => a.id !== attachment.id))
    setRefused((current) => {
      if (!(attachment.id in current)) return current
      const { [attachment.id]: _, ...rest } = current
      return rest
    })
  }

  // A staged file's bytes exist only on this device: the previewer draws them from their own URL,
  // which is the one place an object URL is still what a file is read from.
  const staged = (attachment: Attachment): PreviewItem =>
    previewItem(
      {
        key: attachment.id,
        kind: mediaKind(attachment.type, attachment.name),
        cell: drawnCell(attachment.type, attachment.name),
        name: attachment.name,
        type: attachment.type,
        size: attachment.size,
        src: canPreview(attachment) ? attachmentUrl(attachment) : undefined,
        state: "ready",
      },
      { width: attachment.width, height: attachment.height },
    )
  const media = attachments.filter(
    (attachment) => drawnCell(attachment.type, attachment.name) !== "file",
  )
  // A tap that means "look at this" opens the screen's own Previewer, here as in the thread; a file
  // the Previewer can't draw is handed to the platform instead.
  const open = (attachment: Attachment) => {
    if (!canPreview(attachment)) {
      void openAttachment(null, attachment)
      return
    }
    previewer(
      {
        items: media.map(staged),
        index: media.findIndex((one) => one.id === attachment.id),
        onRemove: (shown) => setAttachments((current) => current.filter((a) => a.id !== shown.key)),
      },
      owner,
    )
  }

  const stagedKeys = media.map((one) => one.id).join("\n")
  const stagedNow = useRef(media)
  useEffect(() => {
    stagedNow.current = media
  })
  useEffect(() => {
    refresh(owner, stagedNow.current.map(staged))
  }, [owner, stagedKeys, refresh])

  // Only a chat drawn beside a canvas's page offers this: the press arms the page, and the chip it
  // answers with rides the next message. It is asked for in the `+` sheet, where the other ways to
  // add context are, rather than as a fourth control on the toolbar's own row. A provider that names
  // `onArm` is a screen whose page is somewhere else — the phone's edit screen — so the press sends
  // the reader there and leaves this composer's own press alone: nothing here is armed to wait for.
  const point =
    pointAt && !blocked
      ? {
          armed: pointing,
          onArm: () => (pointAt.onArm ? pointAt.onArm() : setPointing((was) => !was)),
        }
      : undefined

  const attach = files ? (
    <AttachMenu
      disabled={blocked}
      filesFeature={filesFeature}
      imagesAvailable={imagesAvailable}
      onAdd={(picked) => void addFiles(picked, true)}
      session={session}
      point={point}
    />
  ) : null

  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    const command = plain ? null : localCommand(value)
    if (command && !disabled) return runCommand(command.command)
    if (!canSend) return
    submitText(value)
    textarea.current?.focus()
  }

  const placeDictation = (landed: string, takeId: TakeId) => {
    if (dictationSends.current) {
      const text = joinText(value, landed)
      if (blocked) setValue(text)
      else submitText(text)
      return
    }
    setValue((current) => {
      const at = Math.min(dictationAt.current ?? current.length, current.length)
      const before = current.slice(0, at)
      const after = current.slice(at)
      const middle = joinText(landed)
      return `${before}${before && !/\s$/.test(before) ? " " : ""}${middle}${after && !/^\s/.test(after) ? " " : ""}${after}`
    })
    waitInserted(takeId)
    setTimeout(() => textarea.current?.focus())
  }

  // Send and Stop hold the bar for the same bound: the one the bot's host states (ADR 0074).
  const endDictation = async (send: boolean) => {
    dictationSends.current = send
    await dictation.finish(send ? "send" : "stop")
  }

  placeLanded.current = placeDictation

  const retryDictation = async () => {
    dictationAt.current ??= dictation.anchor()
    try {
      await dictation.retry()
    } catch (error) {
      tell.error(error instanceof Error ? error.message : "Couldn't start the microphone.")
    }
  }

  const startDictation = () => {
    dictationAt.current = textarea.current?.selectionStart ?? null
    dictationSends.current = false
    dictation
      .start(dictationAt.current)
      .catch((error: unknown) =>
        tell.error(error instanceof Error ? error.message : "Couldn't start the microphone."),
      )
  }

  const pressMic = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    press.current = { x: event.clientX, y: event.clientY }
    const up = (end: globalThis.PointerEvent) => {
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", up)
      const start = press.current
      press.current = null
      const since = dictation.recordingSince()
      // A tap, or a hold that ended while the mic was still being asked for, keeps recording, and
      // so does a press the browser took over (a scroll): the bar's own buttons end it then.
      if (!start || since === null || end.type === "pointercancel") return
      if (Date.now() - since < HOLD_MS) return
      const away = Math.hypot(end.clientX - start.x, end.clientY - start.y) > SLIDE_CANCEL_PX
      if (away) dictation.cancel()
      else void endDictation(false)
    }
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)
    startDictation()
  }

  if (dictation.status !== "idle") {
    return (
      <div className={COLUMN}>
        <VoiceBar
          status={dictation.status}
          levels={dictation.levels}
          startedAt={dictation.startedAt}
          failure={dictation.failure}
          onCancel={dictation.cancel}
          onStop={() => void endDictation(false)}
          onSend={() => void endDictation(true)}
          onRetry={() => void retryDictation()}
        />
      </div>
    )
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return
    if (menu && shown.length > 0) {
      const count = shown.length
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault()
        setActive((activeIndex + (event.key === "ArrowDown" ? 1 : count - 1)) % count)
        return
      }
      if (
        (event.key === "Enter" && !event.shiftKey && !isSendChord(event.nativeEvent)) ||
        event.key === "Tab"
      ) {
        event.preventDefault()
        if (menu === "mention") pickTag(tagRows[activeIndex])
        else pick(slashItems[activeIndex])
        return
      }
    }
    if (menu && event.key === "Escape") {
      event.preventDefault()
      setDismissed(true)
      lastEscape.current = null
      return
    }
    const field = event.currentTarget
    if (isInterrupt(event.nativeEvent, working, field.selectionStart !== field.selectionEnd)) {
      event.preventDefault()
      pressStop()
      return
    }
    if (event.key === "Escape") {
      const now = Date.now()
      if (isDoubleEscape(lastEscape.current, now) && value) {
        event.preventDefault()
        lastEscape.current = null
        // Deleting through the field keeps its own undo, which setting the value would drop.
        field.select()
        if (!document.execCommand("delete")) setValue("")
        return
      }
      lastEscape.current = now
      // A field with text claims the pair: the first Escape is half of "Escape, Escape — Clear the
      // message", so nothing else may take it, and an Escape the shell closes the thread beside Main
      // with would end the pair before the reader could finish it. An empty field has nothing to
      // clear and lets the key through, which is how Escape puts that thread away.
      if (value) event.preventDefault()
    } else if (event.key !== "Shift" && event.key !== "Control" && event.key !== "Alt") {
      lastEscape.current = null
    }
    if (event.key === "Enter" && enterSends(event.nativeEvent, sendOnEnter)) {
      event.preventDefault()
      submit()
    }
  }

  const controls = (
    <>
      {dictationInfo && canRecord() && !disabled && !canDictate && (
        <MicUnavailable availability={dictationInfo} />
      )}
      {canDictate && !disabled && (
        <InputGroupButton
          type="button"
          variant="ghost"
          size="icon-sm"
          className="size-11 touch-none rounded-full select-none"
          onPointerDown={pressMic}
          onClick={(event) => {
            // Keyboard presses have no pointer; a pointer press already started.
            if (keyboardClick(event)) startDictation()
          }}
          onContextMenu={(event) => event.preventDefault()}
          aria-label="Voice"
        >
          <MicIcon />
        </InputGroupButton>
      )}
      {stopAsked || (working && !canSend) ? (
        // Left enabled rather than disabled, so a keyboard reader keeps their place and hears the
        // new label; `pressStop` is what refuses the second press.
        <InputGroupButton
          type="button"
          variant="secondary"
          size="icon-sm"
          className="size-11 rounded-full"
          aria-label={stopAsked ? "Stopping" : "Stop"}
          onClick={pressStop}
        >
          {stopAsked ? <Spinner aria-hidden /> : <SquareIcon className="fill-current" />}
        </InputGroupButton>
      ) : (
        <InputGroupButton
          type="submit"
          variant="default"
          size="icon-sm"
          className="size-11 rounded-full"
          disabled={!canSend}
          aria-label="Send"
        >
          <ArrowUpIcon />
        </InputGroupButton>
      )}
    </>
  )

  return (
    <form
      onSubmit={submit}
      onDragOver={dragging}
      onDragLeave={() => setOver(false)}
      onDrop={dropped}
      className={`${COLUMN} relative`}
    >
      {menu === "slash" && (
        <SlashMenu
          id={listId}
          items={slashItems}
          active={activeIndex}
          status={skills.status}
          onPick={pick}
          onActive={setActive}
        />
      )}
      {menu === "mention" && (
        <MentionMenu
          id={tagListId}
          rows={tagRows}
          active={activeIndex}
          onPick={pickTag}
          onActive={setActive}
        />
      )}
      {points.length + attachments.length + preparing.length > 0 && (
        // Room on the right so the last tile's remove button isn't cut off.
        <div className="-mt-3 mb-2 flex gap-2.5 overflow-x-auto pt-3 pr-4 pl-1">
          {points.map((one, at) => (
            <PointChip
              key={`${one.selector}-${at}`}
              point={one}
              draft
              className="shrink-0 self-center"
              onRemove={() => setPoints((held) => held.filter((_, index) => index !== at))}
            />
          ))}
          {attachments.map((attachment) => (
            <AttachmentTile
              key={attachment.id}
              attachment={attachment}
              refused={refused[attachment.id]}
              onOpen={() => open(attachment)}
              onRemove={() => removeAttachment(attachment)}
            />
          ))}
          {preparing.map((item) => (
            <AttachmentTile key={item.id} attachment={{ ...item, type: "", size: 0 }} preparing />
          ))}
        </div>
      )}
      <Refusal hold={refusal} className="mb-2" />
      <InputGroup
        className={cn(
          "bg-background shadow-lg shadow-black/5 has-data-[align=block-end]:rounded-[1.75rem] has-[textarea]:rounded-[1.75rem] dark:bg-input/30",
          over && "ring-2 ring-ring/40",
        )}
      >
        {notice}
        <InputGroupTextarea
          ref={textarea}
          value={value}
          onChange={(event) => {
            setValue(event.target.value)
            const at = event.target.selectionStart ?? event.target.value.length
            setCaret(at)
            setActive(0)
            // An Escape belongs to the text it was pressed on: editing is the user asking for the
            // menu back, whether they typed in the token, cleared it or replaced the whole message.
            setDismissed(false)
          }}
          // A caret moved without a keystroke — a click, an arrow key — moves the menu with it.
          onSelect={(event) => setCaret(event.currentTarget.selectionStart ?? 0)}
          onPaste={pasted}
          onKeyDown={onKeyDown}
          enterKeyHint={sendOnEnter ? "send" : "enter"}
          role={menu ? "combobox" : undefined}
          aria-expanded={menu ? true : undefined}
          aria-controls={menu ? openId : undefined}
          aria-autocomplete={menu ? "list" : undefined}
          aria-activedescendant={menu && shown.length ? optionId(openId, activeIndex) : undefined}
          placeholder={
            placeholder ??
            (disabled
              ? "Connect to Hermes in Settings first"
              : busy
                ? steering
                  ? "Steer the response…"
                  : "Queue a message…"
                : `Message ${botName}…`)
          }
          disabled={disabled}
          rows={1}
          className={cn("max-h-48 min-h-12 px-5 pt-4 pb-2 text-base md:text-[15px]", face)}
          aria-label="Message"
        />
        <InputGroupAddon
          align="block-end"
          className="gap-1 px-2.5 pt-0 pb-1.5"
          onClick={(event) => {
            // Clicks in a pop-up its buttons open (the model list) bubble up the React tree too.
            if (event.currentTarget.contains(event.target as Node)) textarea.current?.focus()
          }}
        >
          {attach}
          {model}
          <span className="flex-1" />
          {controls}
        </InputGroupAddon>
      </InputGroup>
    </form>
  )
}

function MicUnavailable({
  availability,
}: {
  availability: DictationAvailability & { recheck: () => void }
}) {
  const mic = (
    <InputGroupButton
      type="button"
      variant="ghost"
      size="icon-sm"
      className="size-11 rounded-full text-muted-foreground opacity-50"
      disabled={availability.status === "checking"}
      aria-label="Speech-to-text unavailable"
    >
      <MicIcon />
    </InputGroupButton>
  )
  if (availability.status === "checking") return mic
  return (
    <Popover
      onOpenChange={(open) => {
        if (open && availability.status === "failed") availability.recheck()
      }}
    >
      <PopoverTrigger render={mic} />
      <PopoverContent side="top" align="end">
        {availability.status === "off"
          ? availability.reason
          : "Couldn't check with Hermes whether speech-to-text is on. Try again later."}
      </PopoverContent>
    </Popover>
  )
}
