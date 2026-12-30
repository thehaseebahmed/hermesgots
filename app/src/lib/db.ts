import Dexie, { type EntityTable, type Table, type Transaction } from "dexie"

import type { Agent } from "@/chat-next/agents"
import type { Queued } from "@/chat-next/api"
import type { Part, Row, Turn } from "@/chat-next/fold"
import { BOTS, LEGACY_BOT_IDS, botIdOf } from "@/components/bots"
import { carriesPart } from "@/lib/attachment-caps"
import { botsByName } from "@/lib/bot-name"
import type { Canvas, CanvasRecord } from "@/lib/canvases"
import { CANVAS_PATH, type CanvasPill } from "@/lib/canvas-list"
import type { CanvasDoc } from "@/lib/canvas-bridge"
import { removeCanvasWidgetCatalog, syncCanvasWidgetBot } from "@/lib/canvas-widget-native"
import type { CheckReport } from "@/lib/check-report"
import type { ChatFilter } from "@/lib/chat-list"
import type { HeldForm } from "@/lib/clarify-form"
import type { CodeChoiceRow } from "@/lib/code-choice"
import type { CodePill } from "@/lib/code-filter"
import type { ProjectFilter } from "./project-list"
import { connectionKey, hasServer } from "@/lib/connection"
import { equal } from "@/lib/equal"
import { CHATS_PATH, CODE_PATH, PROJECTS_PATH } from "@/lib/list-screens"
import { mediaKeyPrefix } from "@/lib/media-key"
import { forgetRead } from "@/lib/read-marks"
import { forgetReadState } from "@/lib/read-state"
import type { Compaction, ModelChange, ProviderUsage, Skill, Tidied } from "@/lib/hermes"
import type { PromptEntry } from "@/lib/prompt-library"
import {
  DEFAULT_SIDEBAR_LAYOUT,
  isSidebarLayoutRecord,
  type SidebarLayoutRecord,
} from "@/lib/sidebar-layout"
import type { SpeechSettings } from "@/lib/speech"
import type { ReasoningRun } from "@/lib/thinking"
import { randomId } from "@/lib/utils"

export type ThemePreference = "system" | "light" | "dark"

import type { CanvasPoint } from "@/lib/point-marker"
import type { SortDir } from "@/lib/sort"
import type { BotSection } from "@/lib/section-bot"

export type BotSort = "recent" | "waiting" | "name" | "added"

export type LibrarySort = "date" | "name"

export type KeptPill = ChatFilter | CodePill | ProjectFilter | CanvasPill

export interface Settings {
  id: "settings"
  /** A message sent while a reply runs steers it, instead of waiting in the queue. */
  steerByDefault?: boolean
  /** Reminds phone users to put the app away while a bot chat or code session runs. On by default. */
  breakReminders?: boolean
  /** Alt+1 to Alt+9 start a new chat with the bot added in that place. Off by default. */
  navShortcuts?: boolean
  /**
   * Whether a reply's thinking reads at all: inside the work row's sheet, where it fell. Shown by
   * default, and it follows the account like the switches above — a reader who does not want the
   * working-out hides it on every device (ADR 0206). Off, no thought is drawn anywhere in a thread,
   * and a row that would hold only thinking is not drawn at all.
   */
  showThoughts?: boolean
  /**
   * The sidebar's arrangement — the rows put away and the order they are drawn — which follows the
   * account like the switches above. The empty record is today's sidebar (`sidebar-layout.ts`).
   */
  sidebarLayout?: SidebarLayoutRecord
  /**
   * Enter sends the message instead of starting a new line; off by default, and then Ctrl+Enter
   * sends. Local, and never in `APPEARANCE_FIELDS`: it describes this device's keyboard, so a phone
   * and a laptop answer it separately (ADR 0078).
   */
  sendOnEnter?: boolean
  /** The clock on this device's copy of the appearance record: a change made here, or one pulled. */
  appearanceAt?: number
  /**
   * The clock on this device's own edits to the account's prompt library — a save, a rename or a
   * delete. Sync's fingerprint reads this instead of the entries, so an edit asks for a pass without
   * every body being read and cloned on each one.
   */
  promptsAt?: number
  /**
   * The clock on this device's reads of items — a chat's or session's thread, a mission, a meeting.
   * Sync's fingerprint reads this rather than the statuses, so a read asks for a pass without the
   * whole status store being read and compared on each one.
   */
  /** Shows the Developer section in Settings (tapping the version five times). */
  developer?: boolean
  /**
   * Hides the app's three **list screens** — **Chat**, **Projects** and **Code** — from the sidebar,
   * from their addresses and from every way back or out that would land one: a visit to one lands
   * Home instead (`list-screens.ts`). Developer, local, **on by default** — the smaller app is what
   * a device draws until someone asks for the three lists — and never in `APPEARANCE_FIELDS`: a phone
   * that wants one and a laptop that wants the other are two devices' answers.
   */
  hideListScreens?: boolean
  /**
   * Meetings: add a recording or transcript and read the host's notes. Labs, local, and off by
   * default until the reader turns it on in Developer Settings.
   */
  meetings?: boolean
  /**
   * Draws each progress reminder a thread would drop as a row of its own, opening the note the host
   * wrote (`progress-reminder.ts`, ADR 0068). Developer, local, off by default.
   */
  showProgressReminders?: boolean
  /**
   * Offers the model picker in the composer, and lets a chat's pick name the model its runs use
   * (`composer-model-picker.ts`, ADR 0193). Developer, local, off by default: off, a composer draws
   * no picker and every run names no model, so Hermes runs the one it is configured with. Local and
   * never in `APPEARANCE_FIELDS`: whether picking is offered is this device's own answer, so a phone
   * and a laptop answer the switch separately.
   */
  composerModelPicker?: boolean
  /**
   * Draws AFK — a project's options row and its pop-up, Code's AFK pill and a bot's Coding page
   * (`afk-mode.ts`, ADR 0254). Developer, local, **off by default** — AFK is hidden for now, and a
   * device draws none of it until a developer turns the switch on — and never in
   * `APPEARANCE_FIELDS`: whether AFK is drawn is this device's own answer, so a phone and a laptop
   * answer the switch separately. A project already left to work is untouched by it.
   */
  afk?: boolean
  /**
   * Whether a reply types its words out word by word (`reveal.ts`, ADR 0203). Developer, local, **on
   * by default** — off, every reply stands whole on the render it arrives, which is the experience a
   * developer tries out before deciding anything about the pace (`typing-animation.ts`, ADR 0262) —
   * and never in `APPEARANCE_FIELDS`: how a reply arrives is this device's own answer, so a phone and
   * a laptop answer the switch separately. It decides the pace alone: every word is drawn either way,
   * and the cards a reply puts around its words wait for them only while they are being paced.
   */
  typingAnimation?: boolean
  /** Whether all linked Hermes hosts are automatically added to each other as Hermes peers. */
  syncHostPeers?: boolean
  /**
   * Records this device's own requests to each bot's host — how long each took, what it answered and
   * how it ended — for the Network log screen (`net-log.ts`, ADR 0086). Developer, local, off by
   * default: nothing is measured or written until it is on.
   */
  netLog?: boolean
  /**
   * Draws the Charm: its Settings row and section, the firmware screen, the Developer page's Charm
   * rows, the Inbox row and `/day` behind it — and, off, stops the capture `main.tsx` starts on open.
   * Developer, local, off by default: a charm is shown and read only where someone has asked for it
   * (`charm-feature.ts`).
   */
  charm?: boolean
  /**
   * How the bot-threads sidebar orders the bots — the key it ranks by and the arrow it reads in;
   * unset is `recent`, newest first (ADR 0091). Local.
   */
  botSort?: BotSort
  botSortDir?: SortDir
  /** Whether the sidebar is shrunk to icons on tablet and wider; unset is expanded. Local. */
  sidebarCollapsed?: boolean
  /**
   * Whether a canvas's chat lane is folded away at a display's width, where the page and the chat stand
   * side by side. Local, like the sidebar's collapse beside it: which panes this reader keeps open is
   * how this device is being read, not a fact about the account.
   */
  canvasChatHidden?: boolean
  /** How the Library tab orders folders and files; unset is newest first. Local. */
  librarySort?: LibrarySort
  librarySortDir?: SortDir
  /**
   * The pill each list narrows its rows by, keyed by the list's own address (`/chat`, `/code`,
   * `/projects`, `/canvas`), with a key that has no entry reading as the list's first pill. Local,
   * like the sorts beside it: a filter is how this device is being read, not a fact about the
   * account (ADR 0145). Per list, because a pill pressed in one list says nothing about another —
   * and on the settings row rather than in a record of its own because sync carries an appearance
   * record named by hand from `APPEARANCE_FIELDS`, so nothing else on this row can reach another
   * device.
   */
  chatFilters?: Record<string, KeptPill>
  /**
   * The bot each section's own picker last picked (Research, Meetings, Canvas), keyed by `BotSection`; a
   * section with no entry, or whose bot is gone or turned off, opens on the first bot its picker
   * lists (`section-bot.ts`). Local, like the filters beside it, and apart from `activeProfileId` so
   * a pick in one section moves no other.
   */
  sectionBots?: Partial<Record<BotSection, string>>
  activeProfileId?: string
  /** The bot the Bubble hears with; chat navigation never moves it. */
  bubbleProfileId?: string
  /**
   * The bot whose day note reads the reader's takes; unset falls back to the bot the app is on,
   * then the first one enabled. Local, since the day itself lives on that bot's host (`takes.ts`,
   * `takes-bot.ts`).
   */
  takeBotId?: string
  /** When sync last finished without an error. */
  syncedAt?: number
  /** Finished the first-run setup. */
  onboarded?: boolean
  /** Soft-wrap in tool output; unset until the user flips it (wrapped by default). */
  wrapToolOutput?: boolean
  /** This device's Web Push identity, local only: its id, its VAPID key pair and whether it's on. */
  push?: { device: string; vapidKey: string; vapidPublic: string; on: boolean }
  /** The Android app's push identity, local only: Firebase gives the token, this is its device id. */
  fcm?: { device: string; on: boolean; trying?: boolean }
  /**
   * How the Android app is notified where the user picked: unset is the build's default, Firebase
   * where the APK has it and ntfy where it doesn't (`push-transport.ts`). Local only.
   */
  pushTransport?: "firebase" | "ntfy"
  /**
   * Whether this phone is notified over ntfy. The target — server, topic, token — is each bot's own,
   * held by its host, so a second phone reads it from there; local only.
   */
  ntfyOn?: boolean
  /** Which categories of push this device wants; unset ones follow `PUSH_CATEGORIES`. Local only. */
  pushCategories?: Partial<Record<string, boolean>>
}

/**
 * The Appearance fields, which follow the account: the three switches and the sidebar's layout.
 * The colour mode isn't one of them, since next-themes keeps it on the device. Sync carries them as
 * the `settings` document's `appearance` record and the fingerprint watches them, so this list is
 * the one place that says which fields that record holds. A device switch the account carries
 * without being an Appearance one — Developer's **Chat threads** — rides a record of its own
 * instead, so its clock is its own.
 */
export const APPEARANCE_FIELDS = [
  "steerByDefault",
  "breakReminders",
  "navShortcuts",
  "showThoughts",
  "sidebarLayout",
] as const

/** Those fields as sync reads them, present rather than optional, so a read needs no fallback. */
export type Appearance = Required<Pick<Settings, (typeof APPEARANCE_FIELDS)[number]>>

/**
 * The list and the record name the same members, said as a value whose type is the record's: a
 * field added to one of them alone is a `pnpm typecheck` failure here — an excess property — rather
 * than a switch that sync drops, or a member the record promises and no field holds. Nothing reads
 * this; the type is the whole point.
 */
export const APPEARANCE_NAMES = {
  steerByDefault: "steerByDefault",
  breakReminders: "breakReminders",
  navShortcuts: "navShortcuts",
  showThoughts: "showThoughts",
  sidebarLayout: "sidebarLayout",
} satisfies { [Field in keyof Appearance]: Field }

/** A Hermes profile Gots can talk to. Its Gots plugin registers it (see `registry.ts`). */
export interface Profile {
  id: string
  name: string
  baseUrl: string
  apiKey: string
  model: string
  /** Which of the bot characters represents this profile. */
  botId: string
  /** The window the bot holds for its model, written automatically when the model is looked up. */
  contextWindow?: number
  /** `provider/model` the held window is for; another model's window is never shown for it. */
  contextModel?: string
  /** Whether the model takes images, per models.dev; unset when it doesn't list the model. */
  imageInput?: boolean
  /** The model new turns run on when a chat hasn't picked its own; unset runs the host's. */
  modelChoice?: ModelChoice
  /** The last few models picked on this bot, newest first, for switching back quickly. */
  recentModels?: ModelChoice[]
  /** The names and words its dictation is written with, sent with the start of every take. Synced. */
  vocabulary?: string[]
  /** The linked host that registered it; unset for a bot added by hand before linking. */
  hostId?: string
  /**
   * The Hermes profile this bot is, as its host's sealed registry record names it: a room's members
   * are profiles, so the members a room can seat are picked by this name. `name` can't stand in for
   * it — the default profile is named "Hermes" there — and a `/p/<profile>` address only carries the
   * name a bot was reached at. Unset for a bot added by hand, which cannot be seated until its host
   * registers it. Local only: the registry is its source.
   */
  hermesProfile?: string
  /** Its pushes are muted: nothing it says reaches any device. Synced; the plugin holds the mute. */
  muted?: boolean
  /** Turned off in the app: hidden, and nothing checks on it. Local copy of the registry's flag. */
  disabled?: boolean
  /**
   * When this device's chat-list pass last heard the bot's host answer — the pass's own answer,
   * written here at most once a minute. Local only: it is this device's record of what its own pass
   * saw, never the account's, and the dot itself reads the answer the pass is holding.
   */
  seenAt?: number
  /** The Gots plugin version its host last reported. Local only. */
  pluginVersion?: string
  /** The host's main model as last read by any device, shown while it's read again. */
  hostModel?: ModelChoice
  /** The provider's account-usage windows, local only; read from the Gots plugin. */
  providerUsage?: ProviderUsage
  /** A dismissed limit-notice key (provider + window label + reset), local only. */
  limitDismissed?: string
  createdAt: number
  /** Last change to the config, the clock sync merges on. */
  updatedAt: number
}

/** One of the models a Hermes host is configured for. */
export interface ModelChoice {
  provider: string
  model: string
}

export interface Conversation {
  id: string
  profileId: string
  title: string
  /** Renamed by the user, so Hermes's title never replaces it. */
  titleEdited?: boolean
  /**
   * The canvas this chat belongs to, when it is a canvas's own session (ADR 0113). It keeps the
   * chat out of every list and off Main's cards, and its address opens the canvas instead.
   */
  canvasId?: string
  /** Client-minted id sent as `X-Hermes-Session-Id` so Hermes keeps one session per chat. */
  hermesSessionId: string
  createdAt: number
  updatedAt: number
  /**
   * The moment this chat last held **news**: one of its runs stopped — it ended, successfully or
   * not, or it stopped to ask the reader something — and nothing else (`chat-news.ts`, ADR 0267).
   *
   * Local only and never merged: it is this device's note of what its host said, and a chat's dot
   * reads it against the read point. `updatedAt` stays the clock that orders and ages the row, so a
   * send moves that and leaves this where it was.
   */
  newsAt?: number
  /** Last change to anything sync carries (title included), the clock it merges on. */
  changedAt: number
  /**
   * Set while Hermes holds older transcript rows than this device loaded: the oldest loaded row's
   * id and, per numbering, how far from the newest end the next read starts. Hermes numbers the
   * live transcript per row and the display read per logical message, so the two can't share an
   * offset; the display read is only ever entered at its own newest end, so it carries none.
   *
   * `kind` is absent on a cursor written before the walk named its numbering — every released build
   * wrote that shape — and an absent kind is the live transcript's, because that is the only thing a
   * cursor could have been then.
   */
  olderThan?: { kind?: "live"; id: number; offset: number } | { kind: "archive"; id: number }
  /**
   * The session's latest model call, as the Gots plugin recorded it: its prompt tokens, the
   * model that ran it, and the window Hermes compresses against. Local only; every device reads it
   * from the plugin.
   */
  liveContext?: { tokens: number; window?: number; model?: string }
  /**
   * Every model this chat's calls ran on, oldest first, as the Gots plugin recorded them, so its
   * thread can show where the model changed. Local only; every device reads the same list.
   */
  modelChanges?: ModelChange[]
  /**
   * When the host compacted this chat's context, oldest first, so its thread can mark where. Local
   * only; every device reads the same list.
   */
  compactions?: Compaction[]
  /** Newest Hermes transcript row this device has caught up to. Local only; never synced. */
  hermesTip?: number
  /**
   * Whether the replies this device folded were folded with *Show progress reminders* on. A display
   * choice of this device, so it is local and never synced; a chat whose value differs from the
   * setting is folded again on its next open, as far as the catch-up's page bound reaches, which is
   * how the switch reaches a thread already kept (`history.ts`, ADR 0068).
   */
  remindersFolded?: boolean
  /**
   * The agent's own todo list (its `todo_list` tool), the progress the plugin worked out with it, and
   * when this device last set it. Local only; every device reads it from the Gots plugin.
   */
  todos?: { revision: number; items: Todo[]; progress?: TodoProgress; at: number }
  /** A model the user picked for this chat from its host's configured ones; unset runs the bot's. */
  modelChoice?: ModelChoice
  /** The Hermes Project this chat is a session of (works in its own worktree). */
  projectId?: string
  /**
   * Started by AFK to work one of its project's tasks, on the host. Synced through the chat record
   * the plugin publishes, so every device marks the session the same; the user's own sessions never
   * carry it.
   */
  afk?: boolean
  /**
   * A routine's run, as a plugin older than ADR 0210 published it: one record per run, whose session
   * is the run's own. No list draws one any more — a run is the routines section's — so the marker
   * is read for one thing: an old `/c/routine-…` address lands on the run's screen instead of
   * opening a chat that never was one.
   */
  routine?: boolean
  /**
   * The plugin works in this chat rather than the reader having asked for it: `charm-user-todos` is
   * where a bot adds a take's to-dos. The host writes the marker once with the record, so no list
   * draws a row for it — a chat nobody asked for is a row of noise, and its replies are the bot
   * talking to itself. It still opens at its own address (`/s/<session>`), which is what a reader
   * following a bot to-do's link gets.
   */
  hidden?: boolean
  /**
   * The first line of what landed here, for a row whose line this device can't read from a message of
   * its own: a plugin older than ADR 0210 wrote a routine run's onto its record, since the run's words
   * are in the run's session and not in that record. Synced with the record, like `afk`.
   */
  line?: string
  /** When the user saved the session as a draft. Synced, so the plugin's cleanup spares it. */
  draftAt?: number
  /**
   * The unsent text of a chat the user saved as a draft (`draftAt`). Synced, so the draft is picked
   * up on another device and after a reinstall; a composer nobody saved keeps its text on the
   * device that typed it (`db.drafts`), never here.
   */
  draftText?: string
  /**
   * The message this thread began with, and when it was sent, as the host recorded it when it made
   * the thread (ADR 0090). Synced through the chat record, so a device that has never opened the
   * thread still draws its card's bubble and stands the card at that message's time.
   */
  opener?: string
  openerAt?: number
  /** Marked done by the user, or by the plugin once its pull request merged; the composer gives way until it's reopened. */
  resolvedAt?: number
  /**
   * The mark a session was put away with before its archive had the archive's own name (ADR 0235):
   * read as `archived` everywhere, never written by this build, and dropped by an unarchive.
   */
  discardedAt?: number
  /** Its pushes are muted. Synced through the chat list, which is where the plugin reads it. */
  muted?: boolean
  /**
   * Held above the Code list's status groups (ADR 0103), and at the top of a bot's own list, in the
   * order `pinnedAt` gives. Synced through the chat record; a session that is not pinned carries no
   * field.
   */
  pinned?: boolean
  /**
   * When the reader pinned it, which is the order the pinned group is drawn in — the earliest pin on
   * top, the last at its bottom. Synced beside `pinned`; a pin written before the app kept a clock
   * carries none and reads as the earliest, so nothing stored is migrated to gain one.
   */
  pinnedAt?: number
  /**
   * Archived by the reader: out of every Code pill, band, count and search until it is unarchived,
   * and out of a Hermes surface too, where the host took the flag (ADR 0159). One archive for a chat
   * and a code session (ADR 0235). Synced like `pinned`, and archiving takes the pin with it in the
   * same write, so no pin is left behind from a list that could never turn it off (`chat-marks.ts`).
   */
  archived?: boolean
  /** The bot's Main thread: its permanent chat, which can't be deleted or archived. Synced. */
  main?: boolean
  /** Permission mode. The plugin holds it live; the user's saved pick also travels in the chat record. */
  mode?: SessionMode
  /**
   * The project folder paths chosen when the session was started: carried to its first workspace
   * call and asked for until the host has made a worktree, since the trees it made are the
   * session's set from then on. Local only; never synced.
   */
  startRepos?: string[]
  /**
   * The session's worktrees (one per repo of the project, all on `branch`), from the plugin, and
   * the line that tells the agent where they are. Local only; no path reaches the UI.
   */
  worktree?: { branch: string; repos: { name: string; branch: string }[]; instructions: string }
  /**
   * A plan-mode turn finished and the plan awaits the user. Local only; the plugin holds it.
   */
  planPending?: boolean
  /** The newest plan the plugin saved, `plans/<file>.md` under the project's folder. Local only. */
  planFile?: string
  /**
   * Why the session can't take another turn (a repo it works in was removed from the project, or
   * the project is archived), from the plugin. Local only.
   */
  blocked?: string
  /**
   * Every pull request from the session's branches, newest first, the ones it already finished
   * included, and when they were last read. Local only.
   */
  prs?: PullRequestRef[]
  /**
   * How many files the session filed in its library, and when they were counted. Local only;
   * every device reads them from the Gots plugin.
   */
  library?: { count: number; at: number }
  /**
   * The Host's room this row is, where it is one (ADR 0115): the id the Host knows it by and the
   * members it seats. A room's words are read from the Host, so nothing of its transcript is on the
   * row; `profileId` says only which bot carried the record onto this device.
   */
  room?: Room
  /**
   * What the room's log this device holds ends addressed to the user for: the sequence that asks,
   * and the member that ends on `@user`. A reading of the page this device holds, so the list says
   * a room needs the user without opening it; only a room carries it, and it never syncs.
   */
  roomNeeds?: RoomNeeds
  /**
   * The newest Host sequence this device has drawn of the room: its read mark (ADR 0116), advanced
   * by the room's own screen. The row's needs-you mark stands until it reaches `roomNeeds.seq`.
   * Local only, and only a room carries it.
   */
  roomSeenSeq?: number
  /**
   * When the reader last pinned or archived this **room**, on this device's clock. A room's marks are
   * the reader's and the Host's room has no field for them (ADR 0157), so they travel as a record of
   * their own in the Host's chat store, and this is the clock that record is written at and merged
   * by: one whose mark clock does not beat the row's leaves its marks alone (ADR 0157).
   *
   * The row names it for the record that carries it — every other field of a row says which record it
   * belongs to as well — while the wire inside that record calls the same clock `marksAt`
   * (`RoomRecordValue`, and `RoomMarks` in `sync.ts`). It is no chat's field — it rides only the
   * record the app posts, and is not in `CHAT_FIELDS` — and only a room carries it, since a chat's
   * marks ride its own record, on `changedAt`.
   */
  roomMarksAt?: number
}

/**
 * A room's page as the chat list reads it: what the newest reply in it asks for, and the record's
 * own clock this reading was taken at, so a room whose row hasn't moved is not read again.
 */
export interface RoomNeeds {
  at: number
  seq?: number
  memberId?: string
  name?: string
}

/**
 * A room as the chat list carries it: the Host's own id, and the members it seats. A member's
 * `profile` is the Hermes profile it is, which is how the bot that answers for the room is found.
 */
export interface Room {
  id: string
  members: RoomMember[]
}

/** One of a room's members: who it is, under which handle the room addresses it, and its profile. */
export interface RoomMember {
  memberId?: string
  profile?: string
  handle?: string
  displayName?: string
}

/**
 * What a room's stored file is, as the Host's store names it: a picture, a PDF, or anything else.
 * The Host's three, and no more — a store that grew a fourth kind still reaches a screen as a file,
 * which is the row that hands it over.
 */
export type RoomKind = "image" | "pdf" | "file"

/**
 * A file a room's message carries, in the words the plugin's seam hands over (`plugin/rooms.py`):
 * the Host's store's own five fields, which is exactly what a message's manifest is sent back as.
 * The bytes are never here — the Host's room store is the only place a room's file lives — so a
 * screen draws one through an address the plugin signs.
 */
export interface RoomAttachment {
  attachmentId: string
  kind: RoomKind
  name: string
  size: number
  mime: string
}

/**
 * One row of a room's log, in the words the plugin's seam hands over (`plugin/rooms.py`) and in the
 * words the device keeps: the Host's own sequence, who spoke, and the little a room's screen draws.
 * The Host's coordinates never reach here — a room is a conversation, not a session — and `reason`
 * rides the row only for the notices that say why a round ended (`room-log.ts` reads it).
 */
export interface RoomEvent {
  seq: number
  eventId: string
  kind: string
  text?: string
  /** The member the row is about: a reply's speaker, or the member a turn's row belongs to. */
  memberId?: string
  /** The label the log was written with, which outlives a roster that changed after it. */
  name?: string
  status?: string
  reason?: string
  error?: string
  /** The files the message carried, in the order they were sent; absent where it carried none. */
  attachments?: RoomAttachment[]
}

/** How much a project session may do without asking. */
export const MODES = ["accept_edits", "auto", "plan"] as const

export type SessionMode = (typeof MODES)[number]

/**
 * The mode a session runs in when its record names none: Auto, the mode that grants the agent its
 * autonomy without a prompt. A screen shows Accept edits in Auto's place where the plugin cannot
 * answer for it, and an unrecognised mode stays Accept edits; neither is this constant.
 */
export const DEFAULT_MODE: SessionMode = "auto"

/**
 * A session's mode as the app works with it, from whatever its record holds. An absent mode takes
 * `DEFAULT_MODE`, Auto, which grants autonomy; a value the app does not recognise is Accept edits,
 * since an unknown mode must never grant it; sessions made before 0.42 stored Theseus as a mode of
 * its own, and those read as Auto. This is the raw-record reader: a record may hold what another
 * plugin version wrote, so a mode the app cannot read is treated as no grant rather than trusted.
 */
export function sessionMode(mode: unknown): SessionMode {
  if (mode === "theseus") return "auto"
  if (mode === "auto" || mode === "plan") return mode
  return mode == null ? DEFAULT_MODE : "accept_edits"
}

/**
 * The mode a screen shows for a session: the record's mode read the way the app reads it, so a name
 * older builds wrote shows as Auto and one nothing knows shows as Accept edits, and Auto shows as
 * Accept edits where nothing answers for it. Screens pass what the record holds; this settles it.
 */
export function shownMode(mode: unknown, autoAvailable: boolean): SessionMode {
  const settled = sessionMode(mode)
  return settled === "auto" && !autoAvailable ? "accept_edits" : settled
}

export type PrState = "open" | "draft" | "merged" | "closed"

export type PrChecks = "success" | "failure" | "pending"

export interface PullRequestRef {
  /** `user/repo`. */
  repo: string
  number: number
  title: string
  state: PrState
  /** The head commit's check runs and statuses; null when it has none. */
  checks: PrChecks | null
  url: string | null
  /** Epoch ms when GitHub merged it; undefined until a host that reports it answers. */
  mergedAt?: number
  at: number
}

// The live states and the test live apart from the schema, so the pure rules can ask them
// (`pull-state.ts`); they are re-exported here, where the rest of the app finds them.
export { LIVE_PR_STATES, prIsLive } from "@/lib/pull-state"

/** A pull request's identity among a session's: what GitHub closes, and what a list keys it by. */
export const prKey = (pr: Pick<PullRequestRef, "repo" | "number">) => `${pr.repo}#${pr.number}`

/** A session's pull requests, newest number first. */
export const byNewestPr = (a: PullRequestRef, b: PullRequestRef) =>
  b.number - a.number || a.repo.localeCompare(b.repo)

export type TodoStatus = "pending" | "in_progress" | "completed" | "cancelled"

export interface Todo {
  id: string
  content: string
  status: TodoStatus
  /** Another item's id, making this one its subtask. */
  parent?: string
  /** How far it sits under its parents, as the plugin worked it out; 0 when it is a root. */
  depth: number
}

/** A todo list's progress, as the plugin worked it out: a cancelled item counts for neither. */
export interface TodoProgress {
  done: number
  total: number
}

/** How deep a subtask may indent, the same cap the plugin states each item's depth under. */
export const MAX_TODO_DEPTH = 3

export interface ToolEvent {
  toolCallId: string
  tool: string
  emoji?: string
  label: string
  /** `refused` is a call a hook or the reader turned back before it ran (ADR 0098). */
  status: "running" | "completed" | "failed" | "refused"
  startedAt: number
  endedAt?: number
  /** Length of the reply text when the tool started, so it renders where it happened. */
  contentOffset?: number
  /** What the call returned (a preview while streaming). */
  result?: string
  /**
   * How the call ended is not known yet: the run's stream completed it with an empty preview and
   * its result is still to come, or the thread's unfinished last turn holds no result row for it — a
   * held thread opened again is drawn from rows read while it was still under way.
   */
  unsettled?: true
  /**
   * The action the call's arguments named, lower-cased ("list", "ship") — or `spawn` where they set
   * a subagent to work. The transcript parse stamps both, where the arguments are in hand; a live
   * stream stamps only the control words the host's preview names, so a spawn's arrives with the
   * transcript. Absent on a call whose arguments named none, and on every row stored before it was
   * stamped — a delegation's card-or-row decision and a pull request's or cron call's words are read
   * from it (ADR 0053).
   */
  action?: string
  /** Why it failed, read from the whole result before it was clipped. */
  error?: string
  /** Lines a file edit added and removed, counted from the transcript (the stream's preview is cut short). */
  added?: number
  removed?: number
  /** The call made a new file. */
  created?: boolean
}

export type ApprovalChoice = "once" | "session" | "always" | "deny"

export interface ApprovalRequest {
  runId: string
  command?: string
  description?: string
  choices: ApprovalChoice[]
  /** Reply length and time when Hermes asked, so the thread can place the card where it happened. */
  contentOffset?: number
  requestedAt?: number
  /** Hermes's own time for the request, which tells one request from an identical later one. */
  askedAt?: number
  /** Set once the user answers (or the turn ends without an answer). */
  resolved?: ApprovalChoice | "expired"
}

export interface ClarifyQuestion {
  id: string
  question: string
  /** Pickable answers, the first one recommended; none for an open-ended question. */
  choices?: string[]
  multiSelect?: boolean
}

/** A choice or typed text per question id, a list for multi-select, null for a skipped one. */
export type ClarifyAnswers = Record<string, string | string[] | null>

/** The agent's questions (Hermes's `clarify` tool, served by the Gots plugin). */
export interface ClarifyRequest {
  runId: string
  clarifyId: string
  questions: ClarifyQuestion[]
  /** Set once the user answers (or the turn ends without an answer). */
  resolved?:
    | { answers: ClarifyAnswers; outcome: "submitted" | "cancelled" | "timed_out" | "undelivered" }
    | "expired"
}

export interface MessageStats {
  tokens: number
  estimated: boolean
  /** Left out when tools ran: the turn's time then includes tool execution. */
  tokensPerSecond?: number
  durationMs: number
  /** Hermes's prompt tokens for the turn, summed over every model call in it. */
  promptTokens?: number
  toolsUsed?: boolean
}

/** A photo or file the user added to a message. */
export interface Attachment {
  id: string
  name: string
  /** MIME type. */
  type: string
  size: number
  /** This file is a picture: the tile draws it as one, whatever road its bytes take. */
  image: boolean
  /**
   * A photo the host's row named and this thread draws: not a file the user attached, so it never
   * rides back out as a marker.
   */
  host?: true
  /** The file the user chose (or the scaled copy that stands in for it), on this device only: the
   * host's transcript doesn't keep it. */
  blob?: Blob
  /**
   * The bytes the model is sent in the message itself, where it is sent any: present means this
   * attachment rides inline. A photo scaled for the model carries the scaled copy, and one that
   * needed no scaling carries the file. The host keeps `blob`; this is only the part a request
   * carries and, for a photo a browser can't draw, the preview.
   */
  inline?: Blob
  /** A photo's own size, so a viewer can hold its box before it's read. */
  width?: number
  height?: number
  /** Where the Gots plugin saved it on the Hermes host. */
  path?: string
}

/** Something the user added to a reply while it ran, which Hermes handed the agent mid-turn. */
export interface Steer {
  id: string
  text: string
  /** The files it was sent with, where it carried any. */
  files?: Attachment[]
  /** Where in the reply's text it was sent, so it sits there in the thread. */
  contentOffset: number
  /** Calls drawn above it, as a compaction's seam counts them; absent before the app kept one. */
  toolsBefore?: number
  at: number
}

/** Where the host compacted the context inside a reply: the line the reply is drawn split at. */
export interface Seam {
  id: string
  /** The summary's own row, which the host's record of the compaction names. */
  row: number
  /** Where in the reply's text it fell, and how many of its calls had run, so it sits there. */
  contentOffset: number
  toolsBefore: number
  /** The summary row's own time, which is the time the host recorded the compaction at. */
  at: number
}

/** `queued` is a user message waiting for the current reply to finish. */
export type MessageStatus = "queued" | "streaming" | "done" | "error" | "stopped"

/**
 * A progress reminder a thread keeps behind *Show progress reminders* (`progress-reminder.ts`,
 * ADR 0068): the note the host wrote, in the place among the reply's parts the refused call held.
 * It is not a tool call — never in the group, never counted — so it is a row of its own.
 */
export interface ProgressReminder {
  /** The note exactly as the host wrote it, its pinned opening first. */
  note: string
  /** Length of the reply text when the refused call was made, so it renders where it happened. */
  contentOffset: number
  /** Calls drawn before it, which is what keeps it ahead of or behind a call of the same row. */
  toolsBefore: number
}

export interface Message {
  id: string
  conversationId: string
  role: "user" | "assistant"
  content: string
  attachments?: Attachment[]
  /** The elements of a canvas's page the message points at, read off its marker lines. */
  points?: CanvasPoint[]
  /**
   * The pre-runs shape of a reply's thinking: one string for the whole turn. Nothing writes it any
   * more — `chat.ts` and `history.ts` fill `reasoningRuns`, and a row that still carries this one is
   * folded into a single run at the top when it is read (`runsOf` in `thinking.ts`).
   */
  reasoning?: string
  /**
   * A reply's thinking, in runs: one per contiguous stretch between tool calls, anchored to the call
   * that broke it. Each run keeps the span this device watched it think, on this device only.
   */
  reasoningRuns?: ReasoningRun[]
  tools?: ToolEvent[]
  /**
   * Progress reminders folded in behind *Show progress reminders*, at the places their refused calls
   * held. Kept apart from `tools` so the group beside them counts only calls that ran (ADR 0068).
   */
  reminders?: ProgressReminder[]
  /**
   * A canvas build's check report. Such a row is `role: "user"` with empty `content`: the fold
   * (`chat-next/messages.ts`) derives it from the host's report row, and no host writes it.
   */
  checkReport?: CheckReport
  approval?: ApprovalRequest
  clarify?: ClarifyRequest
  /** A reply's steers, in order. */
  steers?: Steer[]
  /** The compactions that fell inside this reply, from the transcript. */
  seams?: Seam[]
  status: MessageStatus
  /** Latest `hermes.status` text while streaming, or the error text. */
  statusText?: string
  /** The model this device started the turn with, when the chat had one picked. Local only. */
  model?: string
  stats?: MessageStats
  createdAt: number
  /** The Hermes transcript row a user message was matched to, once the device has seen it. */
  hermesRowId?: number
  /**
   * A routine's message: the bot said it while working, not in a turn of this chat (ADR 0081). The
   * fold sets it from the row's display kind, and the chip it carries is drawn only where the host's
   * `sessions/{id}/routines` names the run behind it.
   */
  routine?: boolean
  /**
   * When that row was written, on the host's clock. A compaction re-emits the carried tail under fresh
   * row ids with their times untouched, so this, not the row id, is what identifies a turn the device
   * already holds when a later catch-up meets it again.
   */
  hermesAt?: number
  /** The run behind a reply and its last event seen, so a dropped stream can pick up again. */
  runId?: string
  runSeq?: number
  /** A queued message the Gots plugin holds, which starts it on the host when the run ends. */
  hostQueued?: boolean
  /** The plugin holds the queue until the user sends: a stopped or refused run came before it. */
  queuePaused?: boolean
}

/**
 * A local deletion sync hasn't pushed yet. One table holds every kind, and the id says which: a bot's
 * is `bot:<profileId>`, a chat's `chat:<conversationId>` and a library entry's `prompt:<entryId>`.
 * A bot and a chat belong to a profile, so their tombstones carry it — the sync's readers go by it —
 * while an entry is the account's rather than a bot's, which is why only that kind has none. The
 * shape is what keeps the profile there: a `bot:` or `chat:` tombstone without one doesn't compile,
 * rather than syncing to nothing.
 */
interface TombstoneOf<Id extends string> {
  id: Id
  deletedAt: number
}

/** A bot's deletion, named by the bot it deletes; its id is the profile's. */
export interface BotTombstone extends TombstoneOf<`bot:${string}`> {
  profileId: string
}

/** A chat's deletion, named by the chat; the profile it belonged to rides along. */
export interface ChatTombstone extends TombstoneOf<`chat:${string}`> {
  profileId: string
}

/** A prompt library entry's deletion: the account's, so it names no bot. */
export interface PromptTombstone extends TombstoneOf<`prompt:${string}`> {
  profileId?: never
}

export type Tombstone = BotTombstone | ChatTombstone | PromptTombstone

/** Whether a tombstone is a bot's: the id it carries is what says which kind a row is. */
function isBotTombstone(row: Tombstone): row is BotTombstone {
  return row.id.startsWith("bot:")
}

/** Whether a tombstone is a chat's, read the same way. */
function isChatTombstone(row: Tombstone): row is ChatTombstone {
  return row.id.startsWith("chat:")
}

/** Whether a tombstone is a prompt library entry's, read the same way. */
function isPromptTombstone(row: Tombstone): row is PromptTombstone {
  return row.id.startsWith("prompt:")
}

/**
 * The bot tombstones this device still holds. One table keeps every kind, so a reader narrows by the
 * id it reads — and from there on the record's profile is a `string`, not something to guard again.
 */
export async function botTombstones(): Promise<BotTombstone[]> {
  const rows = await db.tombstones.where("id").startsWith("bot:").toArray()
  return rows.filter(isBotTombstone)
}

/** The chat tombstones, each with the profile its chat belonged to. */
export async function chatTombstones(): Promise<ChatTombstone[]> {
  const rows = await db.tombstones.where("id").startsWith("chat:").toArray()
  return rows.filter(isChatTombstone)
}

/** One prompt tombstone as its callers need it: the row to delete, the entry it names, when. */
export interface PromptTombstoneEntry {
  id: `prompt:${string}`
  entryId: string
  deletedAt: number
}

/** The prompt library entry tombstones, the prefix that names them read here rather than by each. */
export async function promptTombstones(): Promise<PromptTombstoneEntry[]> {
  const rows = await db.tombstones.where("id").startsWith("prompt:").toArray()
  return rows.filter(isPromptTombstone).map((tombstone) => ({
    id: tombstone.id,
    entryId: tombstone.id.slice("prompt:".length),
    deletedAt: tombstone.deletedAt,
  }))
}

/**
 * This device's copy of the sync key, and of the inbox's private key, each imported non-extractable
 * so script can use but not read it.
 */
export interface VaultKey {
  id: "key" | "inbox"
  userId: string
  key: CryptoKey
  /** The inbox's key id, to tell a rotated inbox apart. */
  keyId?: string
}

/**
 * Unsent composer text, kept on this device only: `c:<conversation id>` for a chat or session,
 * `new` for the new chat screen and `new:<profile id>` for a bot's new thread.
 */
export interface Draft {
  id: string
  text: string
  at: number
}

/** A Piece of a recording, cut at a pause: its audio, and how long it ran (ADR 0060). */
export interface DictationPiece {
  blob: Blob
  ms?: number
}

/**
 * A recording not yet turned into text, kept on this device under its composer's draft key, so a
 * reload, a failed host or leaving the chat doesn't lose it.
 */
export interface SavedDictation {
  id: string
  pieces: DictationPiece[]
  at: number
  /**
   * What made the take: `stream` is a value older builds wrote for a take heard while it was
   * spoken, and this build no longer writes it.
   */
  kind?: "pieces" | "stream"
  /** Where the caret was when the take began, so a restored take lands where it was left. */
  caret?: number
  /**
   * The Take id the host knows this recording by, missing on a row written before the field existed.
   * A take its device abandoned — a reload, a crash — is still held there, and a host hears one take
   * per bot, so the page that finds this recording takes that take away before anything else names
   * one (ADR 0074).
   */
  take?: string
}

/**
 * One dictation as the device's mirror holds it: the words a take landed, on the bot that heard
 * them. The bot's host is the durable copy (`plugin/dictations.py`); this row is what the Dictation
 * screen reads, so opening it never waits on a host (ADR 0060).
 */
export interface DictationRecord extends Tidied {
  id: string
  /** The `connectionKey` of the bot that heard it. */
  connection: string
  /** The words as they landed in the composer, after Cleanup. */
  text: string
  /**
   * The words as the host heard them, before Cleanup — the take's pieces joined, so the sheet can set
   * the two texts beside each other (ADR 0062). Kept on every take; missing on a row written before
   * the field existed, and on one whose host is too old to keep it.
   */
  heard?: string
  words: number
  /** How long the words took to say, with the pauses left out. */
  ms: number
  /** When the words landed, on this device's clock: what the sheet draws. */
  at: number
  /**
   * When its bot's host heard the take, on the host's clock — the fingerprint's numbers and a clear's
   * stamp are read on it, so a wrong device clock cannot misplace a row (ADR 0060). Missing until the
   * host has answered for the row.
   */
  seenAt?: number
  /**
   * The instant the row is ordered and grouped by: `seenAt` once the host has answered, its own `at`
   * until then. Stored rather than computed because it is what the History tab's index reads.
   */
  loggedAt: number
  /** Whether its bot's host holds a copy; a take written while a host was away is re-posted. */
  posted?: boolean
  /**
   * Whether its bot's host refused the take itself — a 400 or a 413 on the words. A refusal is
   * final, so a row marked here is never posted again: the same bytes would be refused every time.
   */
  rejected?: boolean
}

/** The totals a bot's host last reported, kept so the screen and the menu row draw offline. */
export interface DictationStats {
  /** The bot's `connectionKey`. */
  id: string
  words: number
  ms: number
  count: number
  /** When that host last had its log cleared, so this device can drop what is gone. */
  clearedAt: number
}

/**
 * The last speech payload this device read from a bot's host, kept per connection so the
 * Speech-to-text page draws its rows before a fresh answer lands and the Bots tab's line names the
 * model that host last reported (ADR 0082). It is this device's own copy: nothing syncs it, and one
 * bot's answer is only ever drawn on that bot's screens.
 */
export interface HostCacheRow {
  /** `<connectionKey>\n<route>`: one bot's host, one settings page's answer. */
  key: string
  value: unknown
}

export interface SpeechCacheRow {
  /** The `connectionKey` of the bot whose host answered. */
  key: string
  /** The host's speech settings, as `readSpeech` read them at the time. */
  speech: SpeechSettings
}

/**
 * The frames of one charm capture this phone has read but not yet posted, kept so a drain that
 * stopped — the app closed, the link gone — resumes at the place it got to rather than asking the
 * charm for the capture again from its first frame (`takes.ts`). A phone holds no audio of its own,
 * so the frames are kept with the place: a resume without them would post the take's tail as a whole
 * take. Keyed by the entry's own id and instant, which no other capture shares; the row goes the
 * moment `Landed` is sent, so what is here is a take still on the charm.
 */
export interface TakeReadRow {
  /** `takePlaceKey`: the charm's entry id and the instant it was spoken. */
  key: string
  /** The frames this phone holds, in order, from the entry's first. */
  frames: Uint8Array[]
}

/**
 * A meeting being recorded in the app, kept on the device as it records (a chunk every few
 * seconds), so a page closed mid-meeting loses at most the last few seconds. It goes once the host
 * has the recording, or when the user discards it.
 */
export interface SavedMeetingRecording {
  id: string
  profileId: string
  projectId?: string
  /** The recorder's MIME type, without parameters. */
  type: string
  chunks: Blob[]
  /** How long it has run, with the pauses left out. */
  ms: number
  startedAt: number
  at: number
}

/** The models.dev catalog cached on this device: the registry, its ETag and when it was fetched. */
export interface ModelsDevCatalog {
  id: "catalog"
  /** The registry itself; its shape lives in `models.ts`. */
  data: unknown
  etag: string
  fetchedAt: number
}

/** The skills one bot last listed, kept so the composer's `/` menu opens on them (`skills.ts`). */
export interface CachedSkills {
  /** The connection the list belongs to (one bot's server and key). */
  id: string
  skills: Skill[]
}

/**
 * A default for every appearance field and switch that has one, so reading one never needs a
 * fallback. `APPEARANCE_FIELDS` is what says which of them the account carries; this record is only
 * what a device starts from — which is why the one switch that stays on the device is named here
 * beside them and absent there.
 */
export const DEFAULT_SETTINGS: Settings & Appearance & Required<Pick<Settings, "sendOnEnter">> = {
  id: "settings",
  steerByDefault: false,
  breakReminders: true,
  navShortcuts: false,
  showThoughts: true,
  sidebarLayout: DEFAULT_SIDEBAR_LAYOUT,
  sendOnEnter: false,
}

export const DEFAULT_PROFILE = {
  name: "Hermes",
  baseUrl: "http://localhost:8642/v1",
  apiKey: "",
  model: "hermes-agent",
}

/**
 * A row of a Hermes session's transcript as chat-next read it (ADR 0110): `live` from the
 * transcript, `archive` from the read that holds what a compaction took out of it too. `pos` is the
 * row's place in that read, which is the conversation's order rather than the ids'.
 */
export interface SessionRow {
  session: string
  set: "live" | "archive"
  id: number
  pos: number
  row: Row
}

/**
 * A file this device sent into a session, kept by the path the host saved it at: the transcript
 * holds only the marker, so these bytes are what draws the photo while the host is away.
 */
export interface SentFile {
  session: string
  path: string
  blob: Blob
}

/** What chat-next keeps of a session beside its rows; what the page is doing is never kept. */
export interface SessionState {
  session: string
  /** The children the session delegated to, as the plugin last listed them. */
  agents?: Agent[]
  /** The reader asked for the rows a compaction archived, so later reads fold them in. */
  archived?: boolean
  /** The live rows held are the newest ones: the older pages of the transcript are not all read. */
  partial?: boolean
  /** The turn this device streamed, until the host's transcript replaces it. */
  live?: LiveTurn
  /** What the turns this device watched cost, by the id of the row that opened each. */
  stats?: Record<string, MessageStats>
  /**
   * The thinking the turns this device watched thought, by the id of the row that opened each: the
   * runs as they arrived, each with the span this device measured. A transcript carries no timings,
   * and a host may keep none of the words either, so this is what a thread reopened on this device
   * draws its thinking from (ADR 0038). Never synced, and only the newest turns are held: the
   * record is written whole on every flush.
   */
  thinking?: Record<string, ReasoningRun[]>
  /**
   * What a run this device followed failed with, by the id of the row that opened the turn: the
   * host's own account of it — a provider refusing the key, a usage limit reached — which its
   * transcript notice does not carry. Kept on the device so a thread reopened on this one still
   * reads why the turn failed.
   */
  failures?: Record<string, string>
  /** What the plugin holds for the session, as it last listed it. */
  queue?: { items: Queued[]; paused: boolean }
  /** Messages a send could not get to the host, kept until one is sent again or taken back. */
  unsent?: Unsent[]
  /** The steers this device sent that the transcript has no row for yet (`ThreadState.steering`). */
  steering?: SentSteer[]
  /** The queued messages the plugin started as runs still going (`ThreadState.started`). */
  started?: (Queued & { run: string })[]
  /**
   * The results the page wrote onto calls the host's stream carries none for — a clarify's answer —
   * by the id of the call. Kept on the device so a thread reopened on this one still reads the
   * answer while the transcript has no row for it yet.
   */
  answers?: Record<string, string>
  /**
   * The form a call's card took ahead of the host's one-question-at-a-time prompts, with the run that
   * asked it and the card's own key for the call. Kept on the device so a chat left and opened again
   * — a phone that stepped out mid-call — answers the rest of the call's questions from the form the
   * reader already filled in, rather than asking for them again one visit at a time (ADR 0174). The
   * marker it keeps is the one the host's own answer confirmed (`HeldForm.delivered`), never the send
   * that was in flight when the page went: that one is not known to have landed, and honouring it
   * would leave the asked question unanswerable from this device until the run ended.
   */
  clarifyForm?: HeldForm
}

/**
 * A message a send could not get to the host (ADR 0071): the words, the files that went with them,
 * and when they were first sent — which is where it stands in the thread. It belongs to this
 * device: never written to the host's transcript, and never synced.
 */
/** A steer this device sent, as the reply draws it: the send it settles by is always named. */
export type SentSteer = Extract<Part, { kind: "steer" }> & {
  send: string
  /** How far the reply had gone at the press, in words and calls: where the steer stands in it. */
  reached?: { chars: number; calls: number }
}

export interface Unsent {
  id: string
  text: string
  attachments: Attachment[]
  at: number
}

/** A streamed turn: a new one after the transcript's, or the transcript's last one drawn again. */
export interface LiveTurn {
  turn: Turn
  replaces: boolean
  /**
   * A run joined from its start replays its events from nothing: until the replay holds as many calls
   * and as many words as the transcript's copy of the turn did when it joined, that copy stays drawn.
   */
  replay?: {
    calls: number
    chars: number
    /**
     * The turn as it stood at the join, where the transcript holds no copy of it — one this device
     * sent and the host has written no row for yet — drawn in that copy's place.
     */
    copy?: Turn
  }
}

/** chat-next's tables, so a test can give each device a database of its own (ADR 0110). */
export const SESSION_STORES = {
  sessionRows: "[session+set+id], [session+set+pos]",
  sessionStates: "session",
  sentFiles: "[session+path]",
}

export type SessionDb = Dexie & {
  sessionRows: Table<SessionRow, [string, string, number]>
  sessionStates: EntityTable<SessionState, "session">
  sentFiles: Table<SentFile, [string, string]>
}

/**
 * A file a thread has drawn, kept on this device: a photo's bytes, or the first frame of a clip.
 * A URL the host signed runs out in minutes, so what a cell drew is drawn again from here — no
 * mint, no network, and the same picture with the host away or the app left open for an hour. The
 * key is the bot's server, what the row is for, and the path on the host, so two bots never share
 * one file's bytes; `at` is the moment it was last drawn, which is the order it is let go of in.
 */
export interface MediaCacheRow {
  key: string
  blob: Blob
  /** What the bytes are: the type the host serves them as. */
  type: string
  /** How many bytes they are, which is what the cache is bounded by. */
  size: number
  at: number
}

/**
 * The signed-in account's picture, kept on this device so the sidebar's strip draws it with no
 * network: the address Identity names is a host's, and an open that can't reach Identity has the
 * token's claims and no address at all. The key is the account the sign-in resolved to — the id
 * every sealed document is keyed by — so a copy is never drawn for another person, and a second
 * provider of the same person finds the same face; `url` is the address it was read from, which is
 * how a changed face is told from the held one.
 */
export interface AccountPictureRow {
  key: string
  url: string
  blob: Blob
}

/**
 * One call this device made to a bot's host, as the network log keeps it (`net-log.ts`, ADR 0086):
 * the route the app names it by, the bots whose server it went to, and how it ended. Nothing the
 * request carried is here — no address, no key, no body, no message text — so a row is safe to copy.
 */
export interface NetRequest {
  id: string
  /** When it was asked, on this device's clock. */
  at: number
  /** The bots whose server answered it; a stream several bots share names them all. */
  bots: string[]
  /** The app's own name for the route, such as `GET sessions/:id/messages`. */
  route: string
  /** Milliseconds until the host's answer began. */
  ms: number
  /** The status the host answered with, where it answered with one. */
  status?: number
  /** How it ended: an answer, a refusal, no answer at all, no answer in time, or this device stopping. */
  ending: "answered" | "refused" | "network" | "timeout" | "stopped"
  /** This request opened a stream. */
  stream?: true
  /** Milliseconds to the stream's first frame, once it arrived. */
  frame?: number
  /** Milliseconds from the send to the reply's first words, on a message this device sent. */
  words?: number
}

/**
 * One row of a room's log as this device read it (ADR 0116): the row the seam handed over, and the
 * room it belongs to. The Host's own sequence is the key's second part, so a delta merges by
 * sequence and a page read again writes nothing new, and a reload draws what it drew before without
 * asking the Host for it. A room's words are never synced — the Host's log is the only copy — so
 * this is this device's page of it, bounded and dropped with the room.
 */
export interface RoomLogRow extends RoomEvent {
  roomId: string
}

/**
 * A canvas's compiled classes, kept on this device (`canvas-css.ts`): the row is named by the
 * canvas, its version and the build, and `at` is when it was written, which is what rows are pruned
 * by.
 */
export interface CanvasCssRow {
  key: string
  css: string
  at: number
}

/**
 * What this device last read of a bot's canvases, so a canvas opens with the host away (ADR 0113):
 * one row for the list and one for each canvas read, carrying the page its record points at,
 * its version, the tools it declared and its own data. It is this device's copy — nothing syncs it —
 * and it goes with the bot whose host answered it.
 */
export interface CanvasCacheRow {
  /** `<connectionKey>\ncanvases` for the list, `<connectionKey>\n<canvasId>` for one canvas. */
  key: string
  connection: string
  /**
   * The canvas this row holds, indexed so a canvas opened from a cold app finds its bot and its copy
   * without a sweep of every bot — which a host that isn't answering could never finish. Unset on a
   * list row.
   */
  canvasId?: string
  /** The list's records, as the host answered them: no page and no tools, which a listing omits — the
   * shape a list keeps (`CanvasRecord`). */
  canvases?: CanvasRecord[]
  /** One canvas with the page and the tools its last read or write left. Its documents are rows of
   * their own (`canvasDocs`), so a canvas of five thousand is never one row of the cache. */
  canvas?: Canvas
}

/**
 * One document of a canvas's data, as this device keeps it (`canvas-docs.ts`): a row of its own, so a
 * canvas of five thousand documents is five thousand rows read a page at a time rather than one array
 * read whole.
 *
 * `key` is `<connection>\n<canvasId>\n<collection>\n<id>` — the host's own order, a collection and
 * then an id — so a canvas's rows are a range of the primary key and no read has to filter one.
 * `generation` names the sweep that last wrote the row: only a completed sweep prunes, and it prunes
 * what it did not write, so a document this sweep saw keeps the generation it was written under.
 */
export interface CanvasDocRow {
  key: string
  connection: string
  canvasId: string
  collection: string
  id: string
  doc: unknown
  at: number
  /**
   * What the document costs this device — its collection, its id and its JSON in bytes — weighed when
   * the row was written (`canvasDocBytes`). The budget sums these instead of encoding every document
   * again, so the field is the row's own and never a total across rows. Unset only on a row nothing has
   * rewritten since v44 stamped the table — a hand-seeded one is the case that lasts — which `bytesOf`
   * weighs as it reads it.
   */
  bytes?: number
  generation: number
  /** This device's own write, which no host answer has come back for (ADR 0149). */
  pending?: boolean
}

/**
 * Where a sweep of a canvas had walked to when it was cut: the collection, and the last id of it the
 * sweep finished. A sweep reads a canvas a page at a time, so a place is what lets the next one carry
 * on instead of starting the canvas again.
 */
export interface CanvasSweepPlace {
  collection: string
  after: string | null
}

/**
 * What a canvas's sweeps left (`canvas-docs.ts`): the generation the last one wrote under, when one
 * last reached its last page, and how fresh the data it saw was. `completeAt` is the one thing that
 * says a canvas is wholly read — a sweep that was cut leaves it where it was.
 */
export interface CanvasSweepRow {
  key: string
  connection: string
  canvasId: string
  generation: number
  /** Unset while no sweep of this canvas has ever reached its last page. */
  completeAt?: number
  /** When the sweep under way began: unset before one begins, and cleared by the one that finishes. */
  startedAt?: number
  /**
   * Where a sweep that was cut had walked to: the collection it was in, and the last id of it the
   * sweep finished. The next sweep of the canvas starts there rather than at the canvas's first page,
   * and the sweep that completes clears it. It rides the mark beside `startedAt`, since a canvas whose
   * sweep is under way is the one a place belongs to.
   */
  cursor?: CanvasSweepPlace
  /** The newest clock among the documents the completed sweep saw, which is the record's `docs_at`. */
  docsAt?: number
  /**
   * When a screen last had this canvas open on this device (`canvas-docs.ts`'s `noteOpened`), on the
   * device's own clock: the fact an eviction picks its victims by. Not an index, so the store's schema
   * is unchanged and Dexie keeps it as it keeps `docsAt` — a property of the row, no version of its own.
   */
  openedAt?: number
}

/** The key one document's row is filed under, which is also the order a canvas's rows are read in. */
export const canvasDocKey = (
  connection: string,
  canvasId: string,
  collection: string,
  id: string,
) => `${connection}\n${canvasId}\n${collection}\n${id}`

const encoder = new TextEncoder()

/**
 * What one document costs this device (`CanvasDocRow.bytes`): the UTF-8 bytes its collection, its id and
 * its document's JSON take — the measure a catalogue counts a canvas's `bytes` in, without the fixed
 * envelope it adds for the keys a read carries.
 *
 * The rule is the row's, held here beside the row it describes, because three places need the same
 * number: the write that files the row, the upgrade that stamps a row written before the field existed,
 * and a budget pass over a row from before it. One measure, so a device's total is the same number
 * however its rows got there.
 */
export const canvasDocBytes = (collection: string, id: string, doc: unknown) =>
  encoder.encode(collection).byteLength +
  encoder.encode(id).byteLength +
  encoder.encode(JSON.stringify(doc) ?? "").byteLength

/**
 * A page's write its host never heard, kept until it does (`canvas-outbox.ts`, ADR 0149): the call
 * as the page made it, and where that call stands in this canvas's queue.
 *
 * `seq` is the queue's own counter rather than a clock, so two writes in one millisecond still have
 * an order and a device whose clock moved backwards cannot send them the wrong way round. One row a
 * document, so a second write to the same one replaces the first, and a remove replaces the put it
 * follows.
 */
export interface CanvasOutboxRow {
  /** `<connection>\n<canvasId>\n<collection>\n<docId>` — the document, so a row is one document. */
  id: string
  connection: string
  canvasId: string
  /** Where the write stands in its canvas's queue: the smallest is sent first. */
  seq: number
  collection: string
  /** The document the write names. */
  docId: string
  method: "put" | "remove"
  /** What a put carries; a remove carries none. */
  doc?: unknown
  /**
   * What the row weighs on the queue's own bound (`OUTBOX_BYTES` in `canvas-outbox.ts`), on the measure
   * a document's row is kept by (`canvasDocBytes`). Written with the row so a bound pass doesn't encode
   * every queued document again; a row from before the field existed is weighed as it is read.
   */
  bytes?: number
}

/** The key one queued write is filed under, which is also what makes it one row a document. */
export const canvasOutboxKey = (
  connection: string,
  canvasId: string,
  collection: string,
  docId: string,
) => `${connection}\n${canvasId}\n${collection}\n${docId}`

export const db = new Dexie("gots") as Dexie & {
  settings: EntityTable<Settings, "id">
  profiles: EntityTable<Profile, "id">
  conversations: EntityTable<Conversation, "id">
  messages: EntityTable<Message, "id">
  tombstones: EntityTable<Tombstone, "id">
  vault: EntityTable<VaultKey, "id">
  drafts: EntityTable<Draft, "id">
  modelsDevCatalog: EntityTable<ModelsDevCatalog, "id">
  dictations: EntityTable<SavedDictation, "id">
  dictationLog: EntityTable<DictationRecord, "id">
  dictationStats: EntityTable<DictationStats, "id">
  skills: EntityTable<CachedSkills, "id">
  meetingRecordings: EntityTable<SavedMeetingRecording, "id">
  prompts: EntityTable<PromptEntry, "id">
  codeChoices: EntityTable<CodeChoiceRow, "id">
  sessionRows: SessionDb["sessionRows"]
  sessionStates: SessionDb["sessionStates"]
  sentFiles: SessionDb["sentFiles"]
  mediaCache: EntityTable<MediaCacheRow, "key">
  accountPicture: EntityTable<AccountPictureRow, "key">
  speechCache: EntityTable<SpeechCacheRow, "key">
  takeReads: EntityTable<TakeReadRow, "key">
  hostCache: EntityTable<HostCacheRow, "key">
  netLog: EntityTable<NetRequest, "id">
  roomLog: Table<RoomLogRow, [string, number]>
  canvasCss: EntityTable<CanvasCssRow, "key">
  canvasCache: EntityTable<CanvasCacheRow, "key">
  canvasDocs: EntityTable<CanvasDocRow, "key">
  canvasSweeps: EntityTable<CanvasSweepRow, "key">
  canvasOutbox: EntityTable<CanvasOutboxRow, "id">
  missionShares: EntityTable<MissionShareRow, "id">
}

/**
 * A link made to a delivered mission (`mission-shares.ts`). The key after the `#` and the token that
 * deletes it exist nowhere but the account, so the rows travel in the sealed `shares` document: any of
 * the account's devices can copy a link again or take it down early, and a link lapses by itself
 * either way. A link taken down stays as a row with `deletedAt` until it lapses, so the deletion
 * reaches the other devices rather than the link coming back from them.
 */
export interface MissionShareRow {
  /** The share's id on the share store. */
  id: string
  missionId: string
  profileId: string
  /** The mission's title when the link was made, which Research's list of links names it by. */
  title?: string
  /** The whole link, its key in the fragment. */
  link: string
  deleteToken: string
  createdAt: number
  expiresAt: number
  /** The row's change clock: when it was made, or taken down. */
  updatedAt: number
  /** When the link was taken down, where it was. */
  deletedAt?: number
}

/** The messages store as this device declares it, so a test can stand a database up at an old version. */
export const MESSAGE_STORES =
  "id, conversationId, [conversationId+createdAt], status, [conversationId+role], [conversationId+status]"

db.version(1).stores({
  settings: "id",
  conversations: "id, updatedAt",
  messages: "id, conversationId, [conversationId+createdAt]",
})

/** Random bot image, unique among `taken` until all of them are in use. */
export function pickBotId(taken: string[]) {
  const free = BOTS.filter((bot) => !taken.includes(bot.id))
  const pool = free.length ? free : BOTS
  return pool[Math.floor(Math.random() * pool.length)].id
}

function newProfile(
  fields: Partial<Omit<Profile, "id" | "createdAt" | "updatedAt">>,
  taken: string[],
): Profile {
  const now = Date.now()
  return {
    ...DEFAULT_PROFILE,
    botId: pickBotId(taken),
    ...fields,
    id: randomId(),
    createdAt: now,
    updatedAt: now,
  }
}

async function seedProfile(tx: Transaction) {
  const settings = await tx.table("settings").get("settings")
  const profile = newProfile(
    {
      baseUrl: settings?.baseUrl ?? DEFAULT_PROFILE.baseUrl,
      apiKey: settings?.apiKey ?? DEFAULT_PROFILE.apiKey,
      model: settings?.model ?? DEFAULT_PROFILE.model,
    },
    [],
  )
  await tx.table("profiles").add(profile)
  return profile
}

// v2: the single connection in settings becomes the first profile and owns every existing chat.
db.version(2)
  .stores({
    profiles: "id, createdAt",
    conversations: "id, updatedAt, [profileId+updatedAt]",
  })
  .upgrade(async (tx) => {
    const profile = await seedProfile(tx)
    await tx.table("conversations").toCollection().modify({ profileId: profile.id })
    await tx
      .table("settings")
      .toCollection()
      .modify((settings: Record<string, unknown>) => {
        delete settings.baseUrl
        delete settings.apiKey
        delete settings.model
        settings.activeProfileId = profile.id
      })
  })

// v3: the bot characters were redrawn with new ids; map each old one onto a distinct new one.
db.version(3).upgrade((tx) =>
  tx
    .table("profiles")
    .toCollection()
    .modify((profile: Profile) => {
      profile.botId = LEGACY_BOT_IDS[profile.botId] ?? profile.botId
    }),
)

// v4: cron run history, grouped by profile and job.
db.version(4).stores({
  cronRuns: "id, profileId, [profileId+jobId+startedAt]",
})

// v5: change clocks and deletion tombstones for sync, and this device's sync key.
db.version(5)
  .stores({ tombstones: "id", vault: "id" })
  .upgrade(async (tx) => {
    await tx
      .table("profiles")
      .toCollection()
      .modify((profile: Profile) => {
        profile.updatedAt ??= profile.createdAt
      })
    await tx
      .table("conversations")
      .toCollection()
      .modify((conversation: Conversation) => {
        conversation.changedAt ??= conversation.updatedAt
      })
  })

// v6: run history comes from the Gots plugin on the Hermes server, not from each device.
db.version(6).stores({ cronRuns: null })

// v7: project sessions, listed per project.
db.version(7).stores({ conversations: "id, updatedAt, [profileId+updatedAt], projectId" })

// v8: every bot keeps its chats on its Gots plugin, so the per-bot flag for it goes.
db.version(8).upgrade((tx) =>
  tx
    .table("profiles")
    .toCollection()
    .modify((profile: Record<string, unknown>) => {
      delete profile.pluginChats
    }),
)

// v9: every composer keeps its unsent text, so drafts get their own table.
db.version(9)
  .stores({ drafts: "id" })
  .upgrade(async (tx) => {
    const conversations = tx.table("conversations")
    const left = await conversations.filter((c) => typeof c.draft === "string").toArray()
    await tx
      .table("drafts")
      .bulkPut(
        left
          .filter((c) => c.draft.trim())
          .map((c) => ({ id: `c:${c.id}`, text: c.draft, at: Date.now() })),
      )
    await conversations
      .filter((c) => "draft" in c)
      .modify((conversation: Record<string, unknown>) => {
        delete conversation.draft
      })
  })

// v10: the models.dev catalog is cached on the device, with a 24-hour freshness window.
db.version(10).stores({ modelsDevCatalog: "id" })

// v11: BenchLM rankings cached on the device, with a 24-hour freshness window.
db.version(11).stores({ codingRankings: "id" })

// v12: a recording waiting for its text is kept, under its composer's draft key.
db.version(12).stores({ dictations: "id" })

// v13: indexes for what was found by reading every row: streaming replies at launch, a chat by its
// Hermes session (push taps, change events), a thread's replies by role, and the newest change.
db.version(13).stores({
  conversations: "id, updatedAt, [profileId+updatedAt], projectId, hermesSessionId, changedAt",
  messages: MESSAGE_STORES,
})

// v14: BenchLM overall rankings replace the coding cache. The coding table is dropped; the cache is
// disposable (24-hour TTL), so the next picker open refetches the overall payload.
db.version(14).stores({ codingRankings: null, overallRankings: "id" })

// v15: a todo list carries the progress and the depths the plugin worked out with it. A list stored
// before that has neither, and nothing here may work them out, so it goes: the next read brings the
// list back with them.
db.version(15).upgrade((tx) =>
  tx
    .table("conversations")
    .filter((conversation: Record<string, unknown>) => "todos" in conversation)
    .modify((conversation: Record<string, unknown>) => {
      delete conversation.todos
    }),
)

// v16: the skills the bot last listed, so the composer's `/` menu opens on them offline.
db.version(16).stores({ skills: "id" })

// v17: a chat always shows the agent's work, so the switch that hid it goes from the settings row
// rather than riding along in every save.
db.version(17).upgrade((tx) =>
  tx
    .table("settings")
    .filter((settings: Record<string, unknown>) => "simplifiedChats" in settings)
    .modify((settings: Record<string, unknown>) => {
      delete settings.simplifiedChats
    }),
)

// v18: a meeting recorded in the app is kept on the device while it records.
db.version(18).stores({ meetingRecordings: "id" })

// v19: the message the host is deciding on is triaging, not routing — the same state, named for the
// decision the host made. The field is indexed, so the rows a closed page left behind are read
// through that index and rewritten. Triage is gone now, and this upgrade stays because a device
// that has not opened since v19 still holds the old name.
db.version(19).upgrade((tx) =>
  tx.table("messages").where("status").equals("routing").modify({ status: "triaging" }),
)

// v20: a Main row made before the flag existed read as a plain thread and took Main's whole
// behaviour with it — the shape a real device dump showed on two of four bots.
db.version(20).upgrade((tx) =>
  tx
    .table("conversations")
    .filter(
      (conversation: Record<string, unknown>) =>
        typeof conversation.id === "string" &&
        conversation.id.startsWith("main-") &&
        !conversation.main,
    )
    .modify({ main: true }),
)

// v21: a reply's thinking is kept in runs, one per stretch between tool calls, so the thread can
// draw each where it happened. A row from before runs kept it in one string: it is folded into a
// single run at the top, and the old key stays beside it — the read fold is what makes the shape
// change, this pass only spares a device the work for rows it already has.
db.version(21).upgrade((tx) =>
  tx
    .table("messages")
    .filter(
      (message: Record<string, unknown>) =>
        typeof message.reasoning === "string" && !message.reasoningRuns,
    )
    .modify((message: Record<string, unknown>) => {
      message.reasoningRuns = [{ text: message.reasoning as string }]
    }),
)

// v22: the account's prompts, kept where the bots are and synced as a document of their own.
db.version(22).stores({ prompts: "id" })

/**
 * Settings keys this build retired: a row an older build wrote, or one another device still runs
 * and syncs, can carry them. Dexie v23 takes them out of every row, and each save takes them out
 * again — a save re-puts the row it reads, so without that a dead key would outlive its screen.
 * `botThreads` and `legacyChat` are the old layout switches: bot threads became the default, and the
 * flat chat list is gone, so a row that still says `legacyChat` says nothing and is shed the same
 * way.
 * `chatNext` is the chat screen's old switch: a chat now opens on chat-next whenever its bot can be
 * called, so a row that still says `chatNext` decides nothing. `chatThreads` and its clock are the
 * account's old "may a bot start a thread" record: a chat is a plain chat now, so the pair decides
 * nothing, and leaving it behind would keep a switch this build has lost alive on every save.
 * `rambleBotId` is the bot Settings → Charm picked before the screen and the record took their true
 * names; v56 hands it to `takeBotId`, and the key goes so no later save carries it.
 * `labs` and `canvas` are the Labs master switch and Canvas's own switch: the mark is a label now
 * and Canvas runs always (ADR 0199), so a row that still says either says nothing.
 * `botChatV1` is the retired Bot Chat v1 layout switch: the app draws only Home and Chat now, so a
 * row that still says it says nothing.
 */
const RETIRED_SETTINGS_KEYS = [
  "foldThinkingByDefault",
  "botThreads",
  "legacyChat",
  "chatNext",
  "chatThreads",
  "chatThreadsAt",
  "rambleBotId",
  "labs",
  "canvas",
  "botChatV1",
] as const

// v23: "Fold thinking by default" is retired — a reply's thinking opens in a sheet now, so nothing
// opens on its own and there is nothing left to fold. The key goes from every device's settings
// row: a save re-puts the row it reads, so leaving it behind would carry the dead switch for no
// one, and a record another device pushes can still name it — `adoptAppearance` takes only the
// fields this build knows.
db.version(23).upgrade((tx) =>
  tx
    .table("settings")
    .filter((row: Record<string, unknown>) => RETIRED_SETTINGS_KEYS.some((key) => key in row))
    .modify((row: Record<string, unknown>) => {
      for (const key of RETIRED_SETTINGS_KEYS) delete row[key]
    }),
)

// v24: a subagent's delivery is not a message in the thread (ADR 0052). The rows an earlier build
// drew for one are bookkeeping — the finding is read in its sub-thread — and nothing else names
// them, so they go rather than being migrated.
db.version(24).upgrade((tx) =>
  tx
    .table("messages")
    .filter((message: Record<string, unknown>) => message.subagent !== undefined)
    .delete(),
)

// v25: the Dictation screen's mirror of what each bot's host holds, and the totals it last reported
// (ADR 0060). Both are new tables, so nothing older has to be moved into them.
db.version(25).stores({
  dictationLog: "id, at, connection",
  dictationStats: "id",
})
// v26: the log is ordered, paged and grouped by when its host heard a take rather than by when a
// device's clock says it was said, so a clock that is wrong cannot misplace a row or hide one behind
// a page (ADR 0060). A row written before this keeps the place it had: its own `at` was the order.
db.version(26)
  .stores({ dictationLog: "id, at, connection, loggedAt" })
  .upgrade((tx) =>
    tx
      .table<DictationRecord>("dictationLog")
      .toCollection()
      .modify((row) => {
        row.loggedAt = row.at
      }),
  )
// v27: the log keeps the index every read uses and drops the one no read can — `at` is compared in
// memory only, so every write to the take path paid to update an index nothing read.
db.version(27).stores({ dictationLog: "id, connection, loggedAt" })

db.version(28).stores({
  sessionRows: SESSION_STORES.sessionRows,
  sessionStates: SESSION_STORES.sessionStates,
})
// v29: the files this device sent into a session, kept to draw them with the host away.
db.version(29).stores({ sentFiles: SESSION_STORES.sentFiles })
// v30: what a thread has drawn, kept on the device — a photo's bytes and a clip's first frame —
// so a page opened again, or left open past the URL it holds, draws them without the host (ADR 0075).
db.version(30).stores({ mediaCache: "key, at" })
// v31: the last speech answer each bot's host gave this device, so the Speech-to-text page draws its
// rows at once rather than a page of blank space, and the Bots line names the model it last read
// (ADR 0082). A new table: nothing older has to be moved into it. The speech model a bot used to
// carry was that answer's only remembered part, and it is deleted rather than left behind: `botValue`
// syncs every field it isn't told to keep, so a dead one would travel to the account document.
db.version(31)
  .stores({ speechCache: "key" })
  .upgrade((tx) =>
    tx
      .table<Profile & { speechModel?: string }>("profiles")
      .toCollection()
      .modify((profile) => {
        delete profile.speechModel
      }),
  )

// v32: this device's own requests to each bot's host, for the screen behind Developer's Network log.
db.version(32).stores({ netLog: "id, at, *bots, ending" })

// v33: a saved draft carries its text to another device; a composer nobody saved keeps its text on
// the device that typed it. Rows a build before this one mirrored for a live composer still hold a
// copy, so it goes; a saved draft's copy stays.
db.version(33).upgrade((tx) =>
  tx
    .table<Conversation>("conversations")
    .toCollection()
    // Only a row the upgrade can change is rewritten; Dexie puts back every row it visits otherwise.
    .filter((conversation) => conversation.draftText !== undefined && !conversation.draftAt)
    .modify((conversation) => {
      delete conversation.draftText
    }),
)

// v34: the apps a bot's host listed and the pages read from it, kept on the device so an app opens
// with the host away. A new table: nothing older has to be moved into it.
db.version(34).stores({ appCache: "key, connection" })

const rodeInlineBeforeV35 = (attachment: Attachment) =>
  Boolean(attachment.image && !carriesPart(attachment) && attachment.blob)

const withInlinePart = (attachment: Attachment): Attachment =>
  rodeInlineBeforeV35(attachment) ? { ...attachment, inline: attachment.blob } : attachment

// v35: an attachment's `image` says only that the file is a picture, and the presence of its inline
// part says the model is sent the bytes. Every row a build before this one wrote used the flag for
// both, so the photos it stored are given the part they rode with — a message sent again from such a
// row would otherwise reach the model as a marker alone. Only the rows the upgrade can change are
// rewritten; Dexie puts back every row it visits otherwise. Both tables are read at once, inside the
// one transaction the upgrade already runs in.
db.version(35).upgrade(async (tx) => {
  const photos = async () => {
    const messages = tx.table<Message>("messages")
    const chats = await tx.table<Conversation>("conversations").toCollection().primaryKeys()
    for (const chat of chats)
      await messages
        .where("[conversationId+role]")
        .equals([chat, "user"])
        .filter((message) => Boolean(message.attachments?.some(rodeInlineBeforeV35)))
        .modify((message) => {
          message.attachments = message.attachments?.map(withInlinePart)
        })
  }
  const unsent = async () =>
    tx
      .table<SessionState>("sessionStates")
      .toCollection()
      .filter((state) =>
        Boolean(state.unsent?.some((row) => row.attachments?.some(rodeInlineBeforeV35))),
      )
      .modify((state) => {
        state.unsent = state.unsent?.map((row) => ({
          ...row,
          attachments: row.attachments?.map(withInlinePart),
        }))
      })
  await Promise.all([photos(), unsent()])
})

db.version(36).stores({ appCache: null })

// v37: a room's transcript, as this device read it from its Host (ADR 0116). A new table: a room's
// page is read from the Host and kept once drawn, so nothing older has to be moved into it.
db.version(37).stores({ roomLog: "[roomId+seq], roomId" })

// v38: the classes each canvas version compiled to, so a page opened again is drawn from a read
// rather than a compile. A new table: nothing older has to be moved into it.
db.version(38).stores({ canvasCss: "key, at" })

// v39: the canvases a bot's host listed and the pages read from it, kept on this device so a canvas
// opens with the host away. A new table: nothing older has to be moved into it.
db.version(39).stores({ canvasCache: "key, connection, canvasId" })
// v40: a chat's streaming turn is read by the chat and its status together — Share asks it of the
// chat it is about to open — so the pair is indexed rather than the status set filtered in JS.
db.version(40).stores({ messages: MESSAGE_STORES })
// v41: the last answer each bot's host gave a Settings > Bot page, one row per connection and route
// (ADR 0132), so a page opens on it before a fresh read lands. A new table: nothing older moves.
db.version(41).stores({ hostCache: "key" })

/**
 * v42: a canvas's documents as rows of their own, and the mark its sweeps leave, so a canvas of five
 * thousand documents is swept a page at a time rather than answered as one array — the cap a canvas's
 * whole data had to stay under was the size of one answer.
 *
 * The copy this device already kept held each canvas's documents as an array. The upgrade moves each
 * document into a row of its own, filed under the host's own order, and the array goes: a row per
 * document is what a page reads and a sweep writes, and a field holding both would be two copies of
 * the same documents drifting apart. The moved rows are written under generation 0 and no sweep mark
 * is made — the array a device kept was cut at the old 1 MB cap, so it is no evidence that a canvas
 * was ever read whole, and its first completed sweep is what may treat a document as gone.
 */
db.version(42)
  .stores({
    canvasDocs: "key, connection, canvasId, [canvasId+collection]",
    canvasSweeps: "key, canvasId",
  })
  .upgrade(async (tx) => {
    const cache = tx.table<CanvasCacheRow>("canvasCache")
    const docs = tx.table<CanvasDocRow>("canvasDocs")
    const rows: CanvasDocRow[] = []
    const canvases: CanvasCacheRow[] = []
    for (const row of await cache.toArray()) {
      if (!row.canvas) continue
      const { data, ...canvas } = row.canvas as Canvas & { data?: CanvasDoc[] }
      const canvasId = row.canvasId ?? row.canvas.id
      for (const one of data ?? [])
        rows.push({
          key: canvasDocKey(row.connection, canvasId, one.collection, one.id),
          connection: row.connection,
          canvasId,
          collection: one.collection,
          id: one.id,
          doc: one.doc,
          at: one.at,
          generation: 0,
        })
      canvases.push({ ...row, canvasId, canvas: canvas as Canvas })
    }
    if (rows.length) await docs.bulkPut(rows)
    if (canvases.length) await cache.bulkPut(canvases)
  })

/**
 * v43: a page's write, kept when its bot is away and sent when it returns (ADR 0149). A new table:
 * nothing older has to be moved into it, and a queue row is this device's own — a device that never
 * had one has nothing waiting.
 */
db.version(43).stores({ canvasOutbox: "id, canvasId, [canvasId+seq], connection" })

/**
 * v44: the index a page of a canvas's documents is read on, `[canvasId+collection+id]`, and the weight
 * each row already holds.
 *
 * A page is a keyset on the id — the order the rows are already filed in — so the read starts at the id
 * a caller holds and stops after the rows it asked for, rather than carrying a collection to cut a page
 * out of it. The weight is `canvasDocBytes`: a v42 or v43 row has no field for it, and a row that is
 * never rewritten would otherwise be weighed on every budget pass for the life of the device. The
 * upgrade stamps it once, over the rows as they stand; nothing else about a row moves.
 */
db.version(44)
  .stores({
    canvasDocs: "key, connection, canvasId, [canvasId+collection], [canvasId+collection+id]",
  })
  .upgrade(async (tx) => {
    const docs = tx.table<CanvasDocRow>("canvasDocs")
    const stamped: CanvasDocRow[] = []
    await docs.each((row) => {
      if (row.bytes === undefined) {
        stamped.push({ ...row, bytes: canvasDocBytes(row.collection, row.id, row.doc) })
      }
    })
    if (stamped.length) await docs.bulkPut(stamped)
  })

/**
 * v45: the indexes nothing reads, gone. `canvasDocs` is read by its key, by `connection` (a bot that
 * goes takes its copies with it) and by the two collection indexes a page and a collection read
 * through; the plain `canvasId` index answered no query — every read of one canvas's rows is a range
 * of the key or one of those two — and `canvasSweeps` is read by its key alone, so its `canvasId`
 * index is gone with it. Restating both stores is what drops the indexes; no row moves, and the
 * columns the rows carry stay as they are.
 */
db.version(45).stores({
  canvasDocs: "key, connection, [canvasId+collection], [canvasId+collection+id]",
  canvasSweeps: "key",
})

/**
 * v46: the setting that recorded each bot's move off the legacy chat document, gone with the move.
 * A bot's chat list lives only with its plugin now, so no device has a bot to read once from Netlify
 * and `Settings.movedChats` is a list nothing asks. The field is deleted rather than left behind:
 * every save writes the settings row whole, but a row nobody rewrites would hold the list forever.
 */
db.version(46).upgrade((tx) =>
  tx
    .table("settings")
    .filter((settings: Record<string, unknown>) => "movedChats" in settings)
    .modify((settings: Record<string, unknown>) => {
      delete settings.movedChats
    }),
)

/**
 * v47: a bot's list keeps its own pill. The single `chatFilter` a build before this one kept was every
 * bot's — pressing Rooms in one list pressed it in all of them — so it seeds every bot that exists,
 * which is what each of their lists showed a moment before, and the key goes rather than being left
 * beside the map for a reader to fall back to. A bot added later has no entry and opens on All.
 *
 * The key stays out of `RETIRED_SETTINGS_KEYS`: nothing can write it again — a build older than this
 * one cannot open the database — so listing it would only re-delete a key this upgrade has already
 * taken.
 */
db.version(47).upgrade(async (tx) => {
  const settings = tx.table("settings")
  const row = (await settings.get("settings")) as Record<string, unknown> | undefined
  if (!row || !("chatFilter" in row)) return
  const { chatFilter, ...rest } = row
  const bots = (await tx.table("profiles").toCollection().primaryKeys()) as string[]
  await settings.put({
    ...rest,
    chatFilters: Object.fromEntries(bots.map((id) => [id, chatFilter])),
  })
})

/**
 * v48: the BenchLM rankings ship with the build, so the table this device cached them in goes
 * (`src/lib/rankings-data.ts`). Nothing reads a row any more — the payload arrives with the app —
 * so the cache has nothing left to serve, and dropping the store takes the rows a device still
 * holds with it.
 */
db.version(48).stores({ overallRankings: null })

/**
 * v49: the eight one-picture characters were replaced by posed ones, so a bot that wore one now
 * wears the character that took its shape (`LEGACY_BOT_IDS`). A device that syncs later, or a bot
 * record another device wrote before it updated, is mapped the same way where it lands (`botIdOf`),
 * so no path leaves a bot with a picture that is gone.
 */
db.version(49).upgrade((tx) =>
  tx
    .table("profiles")
    .toCollection()
    .modify((profile: Profile) => {
      profile.botId = botIdOf(profile.botId)
    }),
)

/**
 * v50: a Main this build does not publish. Main is the host's canonical Bot Chat now, resolved and laid
 * over the list answers by the plugin, so a record an older build wrote under a `main-*` id is no Main
 * at all — the flag it carries is cleared, and the record stays as an ordinary side chat with its
 * history. Only ids of that shape lose the flag: a Main this build holds is keyed by its bot and the
 * session (`chats.main_id` in the plugin), which a device that has crossed this upgrade holds without
 * ever running it again — and one that crosses it late is told again by the projection, which dates the
 * flag past the record it lays it on whenever the store's copy does not carry it yet (ADR 0160).
 *
 * Nothing else about these records moves: they keep their title, their messages, their marks and their
 * drafts, and one that the host's Bot Chat has since replaced is simply a conversation of the bot's.
 */
db.version(50).upgrade((tx) =>
  tx
    .table("conversations")
    .filter(
      (conversation: Record<string, unknown>) =>
        typeof conversation.id === "string" &&
        conversation.id.startsWith("main-") &&
        "main" in conversation,
    )
    .modify((conversation: Record<string, unknown>) => {
      delete conversation.main
    }),
)

/**
 * v51: the Mains v50 stripped by mistake. The plugin keys today's Main `main-<bot>-<session>`, an id
 * v50's filter matched too, and the host's copy still carries the flag at the record's own clock — so
 * no merge ever pulled it back (a merge takes only a strictly newer record, on both sides). Every
 * `main-*` record without the flag has its change clock rewound, so the host's copy wins the next
 * merge and says which record is Main: the device cannot, since a bot can hold more than one.
 */
db.version(51).upgrade((tx) =>
  tx
    .table("conversations")
    .filter(
      (conversation: Record<string, unknown>) =>
        typeof conversation.id === "string" &&
        conversation.id.startsWith("main-") &&
        !conversation.main,
    )
    .modify({ changedAt: 0 }),
)

/**
 * v52: a canvas opened on a phone that has never drawn it. The chat a canvas was made with is the
 * record that names it and the bot holding it, so it is an index probe rather than a sweep of every
 * bot before the canvas can be read (`canvases.ts`'s `botHolding`) — and a sweep is what could call
 * a canvas gone before its own read was ever made.
 */
db.version(52).stores({
  conversations:
    "id, updatedAt, [profileId+updatedAt], projectId, hermesSessionId, changedAt, canvasId",
})

/**
 * v54: the frames of a capture a drain read but never posted. Every drain asked its charm for the
 * capture from the first frame, so a phone that stopped mid-take — the app closed, the link gone —
 * read the whole capture again on the next launch; `takeReads` keeps what it got to, keyed by the
 * entry's own id and instant, so the next drain resumes there. No other store moves. The store is
 * declared here rather than at 53, where it was first made under the old word: a device that made
 * one there holds frames of a capture it can ask its charm for again, so the name it really has is
 * the one this build creates.
 */
db.version(54).stores({ takeReads: "key" })

/**
 * v55: the store v53 held under the old word. A device that crossed v53 carries `rambleReads` with
 * the frames of a capture in it, and this build names no such table: Dexie's own schema diff is what
 * drops an undeclared store, and this says so rather than leaving the drop to be reasoned out — so
 * the audio goes and `clearAllData`, which empties the tables this build has, need not know it. No
 * other store moves.
 */
db.version(55).stores({ rambleReads: null })

/**
 * v56: the bot a Charm reads is `takeBotId` now. The screen and the record took their true names,
 * and the key Settings → Charm wrote is `rambleBotId`, so a phone that picked one there would fall
 * back to the bot the app happens to be on rather than reading the bot the reader chose. The pick
 * moves to the new key — a row that already names one keeps it, since the new key is this build's
 * own — and the old key goes with it: a save re-puts the whole row, so leaving it there would carry
 * a key nothing reads onto every device the account holds. No store moves.
 */
db.version(56).upgrade((tx) =>
  tx
    .table("settings")
    .filter((row: Record<string, unknown>) => "rambleBotId" in row)
    .modify((row: Record<string, unknown>) => {
      if (row.takeBotId === undefined) row.takeBotId = row.rambleBotId
      delete row.rambleBotId
    }),
)

/**
 * v57: the flat chat list is deleted, so the switch that drew it is retired. Nothing reads
 * `legacyChat` any more — a device that turned it on lands on the app's new UX like every other — and
 * leaving the key behind would keep a dead switch on every save and every account record that
 * adopted this device's appearance. The key goes, and a later save would take it anyway. No store
 * moves.
 */
db.version(57).upgrade((tx) =>
  tx
    .table("settings")
    .filter((row: Record<string, unknown>) => "legacyChat" in row)
    .modify((row: Record<string, unknown>) => {
      delete row.legacyChat
    }),
)

/**
 * v58: the Code list holds no sort. `codeSort` and `codeSortDir` went with the control that wrote
 * them — the list ranks by last activity and offers nothing else (ADR 0190) — so a device that had
 * picked Title or Created carries two strings nothing reads: a save re-puts the whole row, so leaving
 * them there would take them to every device the account holds. No store moves.
 */
db.version(58).upgrade((tx) =>
  tx
    .table("settings")
    .filter((row: Record<string, unknown>) => "codeSort" in row || "codeSortDir" in row)
    .modify((row: Record<string, unknown>) => {
      delete row.codeSort
      delete row.codeSortDir
    }),
)

/** v59: the account's links to delivered missions, read by mission. */
db.version(59).stores({ missionShares: "id, missionId" })

/** v60: the account's links read by when they lapse, so a list reads only the live ones. */
db.version(60).stores({ missionShares: "id, missionId, expiresAt" })

/**
 * v61: the Labs master switch and Canvas's own switch are retired (ADR 0199) — the mark is a label
 * and Canvas runs always, so `labs` and `canvas` decide nothing. A dead key outlives the page it
 * belonged to, and a record another device pushes can still name it, so both leave the settings row
 * rather than sitting there waiting to be read again. No store moves.
 */
db.version(61).upgrade((tx) =>
  tx
    .table("settings")
    .filter((row: Record<string, unknown>) => "labs" in row || "canvas" in row)
    .modify((row: Record<string, unknown>) => {
      delete row.labs
      delete row.canvas
    }),
)

/**
 * v62: the account's picture, kept on this device so the sidebar's strip draws it with no network
 * (`account-picture.tsx`). One row per account signed in, its key the account id, so a copy is never
 * drawn for another person. A device that never signed in holds nothing here.
 */
db.version(62).stores({ accountPicture: "key" })

/** The app list addresses — the only keys a list's filter is ever kept under now. */
const APP_LIST_FILTER_KEYS = new Set([CHATS_PATH, CODE_PATH, PROJECTS_PATH, CANVAS_PATH])

/** The surviving entries of a `chatFilters` map, or `undefined` where the value holds no map. */
const appListFilters = (filters: unknown): Record<string, unknown> | undefined => {
  if (filters === null || typeof filters !== "object") return undefined
  return Object.fromEntries(
    Object.entries(filters as Record<string, unknown>).filter(([key]) =>
      APP_LIST_FILTER_KEYS.has(key),
    ),
  )
}

/**
 * v63: Bot Chat v1 is retired, so `botChatV1` decides nothing and leaves the settings row. Only its
 * Side Chat List wrote per-bot `chatFilters` entries, and no surviving list reads them, so every key
 * that is not an app list address goes too; the app list-address filters stay. No store moves.
 */
db.version(63).upgrade((tx) =>
  tx
    .table("settings")
    .filter((row: Record<string, unknown>) => {
      if ("botChatV1" in row) return true
      const kept = appListFilters(row.chatFilters)
      return (
        kept !== undefined &&
        Object.keys(kept).length !== Object.keys(row.chatFilters as object).length
      )
    })
    .modify((row: Record<string, unknown>) => {
      delete row.botChatV1
      const kept = appListFilters(row.chatFilters)
      if (kept === undefined) return
      if (Object.keys(kept).length) row.chatFilters = kept
      else delete row.chatFilters
    }),
)

/** A lapsed link's row has nothing left to do, a taken-down one's included. */
export const pruneMissionShares = (now = Date.now()) =>
  db.missionShares.where("expiresAt").belowOrEqual(now).delete()

/**
 * v59: the remembered coding choice — the last project a session was started in on a bot, and that
 * project's last set of repositories — is a store of its own, the record's key its id. It is one
 * store rather than a field on the settings row because it syncs as the `code` document, record by
 * record, and a row a later build writes there is one this build cannot name and must leave alone.
 * Nothing about the conversations row changes.
 */
db.version(59).stores({ codeChoices: "id" })

/**
 * How many rows of one room's log this device keeps: the page a reader can scroll back through.
 * A room's log lives on its Host and is read by sequence, so a page is what a screen needs and no
 * more — without a bound, every fold and every read mark would pay for the room's whole history.
 */
export const ROOM_LOG_ROWS = 500

db.on("populate", (tx) => seedProfile(tx))

/**
 * The chat this device holds for a Hermes session, if it has one. A tapped notification names the
 * session; the row it opens is this device's own, so the answer is an index probe and nothing else.
 * The id alone, so a screen watching it for changes answers the same string until the row really
 * moves, rather than a fresh copy of the whole conversation on every write to it.
 */
export async function chatIdForSession(sessionId: string) {
  const [id] = await db.conversations.where("hermesSessionId").equals(sessionId).primaryKeys()
  return id
}

/** The capture's frames this phone read before it stopped, or undefined where it holds none. */
export async function takeRead(key: string): Promise<Uint8Array[] | undefined> {
  return (await db.takeReads.get(key))?.frames
}

/**
 * Keeps the frames a drain holds of one capture. Written as the read grows, so the place the charm
 * is acked to is always a place this device can resume from; the row goes when the take lands.
 */
export async function keepTakeRead(key: string, frames: Uint8Array[]) {
  await db.takeReads.put({ key, frames })
}

/** The host has the take: there is no place left to resume from. */
export async function forgetTakeRead(key: string) {
  await db.takeReads.delete(key)
}

export async function getSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...(await db.settings.get("settings")) }
}

/**
 * Writes part of this device's settings row. Its read and its put are one transaction, because the put
 * carries the whole row: two writers whose reads both landed before either write — a pill and an
 * appearance switch, say — would otherwise undo each other's field. A caller already inside a
 * transaction on this table joins it rather than opening a second.
 */
export async function saveSettings(patch: Partial<Omit<Settings, "id">>) {
  await db.transaction("rw", db.settings, async () => {
    const stored = await db.settings.get("settings")
    // Every screen reads settings live, so a write that changes nothing would wake them all.
    const changed =
      !stored ||
      (Object.keys(patch) as (keyof typeof patch)[]).some(
        (key) => JSON.stringify(stored[key]) !== JSON.stringify(patch[key]),
      )
    if (!changed) return
    const row = { ...DEFAULT_SETTINGS, ...stored, ...patch, id: "settings" } as Settings &
      Record<string, unknown>
    // `stored` can carry a key nothing reads, written by an older build or pushed by a device
    // running one: the save puts the whole row, so the retired key goes here too.
    for (const key of RETIRED_SETTINGS_KEYS) delete row[key]
    await db.settings.put(row)
  })
}

/** Saves an appearance field; the clock moves so sync carries the change to the account's devices. */
export async function saveAppearance(patch: Partial<Appearance>) {
  await saveSettings({ ...patch, appearanceAt: Date.now() })
}

/** The settings row's clocks: fields whose whole job is to move so sync's fingerprint sees a change. */
type SettingsClock = "appearanceAt" | "promptsAt"

/**
 * Moves one of the settings row's clocks, and never back: the moment it is handed, or past the clock
 * it finds — a read or an edit older than the clock already held still asks sync for a pass, since
 * the fingerprint compares the clock and not what it stands for. The read and the put are one
 * transaction, as `saveSettings`'s own patch is, so two writers cannot lose each other's move.
 */
export async function bumpClock(field: SettingsClock, at: number) {
  await db.transaction("rw", db.settings, async () => {
    const current = (await getSettings())[field]
    const patch: Partial<Omit<Settings, "id">> = {}
    patch[field] = Math.max(at, (current ?? 0) + 1)
    await saveSettings(patch)
  })
}

/** The pill this device keeps for one list, or undefined where it has never pressed one. */
export async function chatFilterOf(key: string) {
  const { chatFilters = {} } = await getSettings()
  return chatFilters[key]
}

/**
 * Keeps the pill pressed in one list, and only that list's: the map is read and put back inside one
 * transaction, so two lists pressed at the same moment cannot lose each other's entry. `key` is the
 * list's own address — `/chat`, `/code`, `/projects` or `/canvas` — and what is stored there is only
 * ever read back against the pills that list draws. A filter is this device's reading of a list, never
 * a fact about the account, so nothing here is named in sync's `settings` document (ADR 0145).
 *
 * Pressing the pill already kept writes nothing: every screen reads settings live, and a value that
 * cannot change is no reason to redraw them all.
 */
export async function saveChatFilter(key: string, filter: KeptPill) {
  await db.transaction("rw", db.settings, async () => {
    const { chatFilters = {} } = await getSettings()
    if (chatFilters[key] === filter) return
    await saveSettings({ chatFilters: { ...chatFilters, [key]: filter } })
  })
}

/** The bot one section's picker last picked on this device, or undefined where it never picked. */
export async function sectionBotOf(section: BotSection) {
  const { sectionBots = {} } = await getSettings()
  return sectionBots[section]
}

/**
 * Keeps the bot one section's picker picked, read and put back in one transaction like a filter. Each
 * tap is one write, and `saveSettings` skips it where the bot is already the section's.
 */
export async function saveSectionBot(section: BotSection, profileId: string) {
  await db.transaction("rw", db.settings, async () => {
    const { sectionBots = {} } = await getSettings()
    await saveSettings({ sectionBots: { ...sectionBots, [section]: profileId } })
  })
}

/** Drops a gone bot from every section that picked it, so one added again is not picked unasked. */
export async function forgetSectionBot(profileId: string) {
  await db.transaction("rw", db.settings, async () => {
    const { sectionBots = {} } = await getSettings()
    const kept = Object.fromEntries(
      Object.entries(sectionBots).filter(([, id]) => id !== profileId),
    )
    if (Object.keys(kept).length === Object.keys(sectionBots).length) return
    await saveSettings({ sectionBots: kept })
  })
}

/**
 * Takes the appearance record another device wrote, clock and all, so this one doesn't push it back.
 * A record can name a member this build doesn't have — one that was retired, or one from a newer
 * build — and writing that name back would put a field nothing reads in this device's settings row.
 * A member is kept only where its value is a real one: a switch is a boolean, and the sidebar's layout
 * a record this build's shape test accepts (`isSidebarLayoutRecord`, beside the record it reads) — a
 * value with no `order`, or an `order` that is no list of ids, is no record to keep, and dropping it
 * here is what keeps the sidebar from being mounted on one its rule would have to throw on. Which
 * shape number a record's own version names, and what its ids mean, stay the layout rule's to say.
 */
export async function adoptAppearance(
  value: Partial<Record<keyof Appearance, unknown>>,
  at: number,
) {
  const known: Partial<Record<keyof Appearance, unknown>> = {}
  for (const field of APPEARANCE_FIELDS) {
    const next = value[field]
    // The one member whose shape is this build's own to read, through the predicate beside its record.
    if (field === "sidebarLayout") {
      if (isSidebarLayoutRecord(next)) known[field] = next
      continue
    }
    const shape = typeof DEFAULT_SETTINGS[field]
    // `typeof` calls `null` and an array an object, so a member whose default is a record is held to
    // an object that is neither: a layout another build wrote as `[]` is no record this one reads.
    const shaped =
      typeof next === shape && (shape !== "object" || (next !== null && !Array.isArray(next)))
    if (shaped) known[field] = next
  }
  // `known` holds the values whose shape was just checked against the default, which is what the
  // appearance record's own type says of them.
  await saveSettings({ ...(known as Partial<Appearance>), appearanceAt: at })
}

export async function listProfiles() {
  return db.profiles.orderBy("createdAt").toArray()
}

/** The bots the app shows and checks on: every one not turned off. */
export async function listEnabledProfiles() {
  return (await listProfiles()).filter((profile) => !profile.disabled)
}

/** The bots it can actually ask: turned on, and with a server to ask. */
export async function listReachableProfiles() {
  return (await listEnabledProfiles()).filter(hasServer)
}

/** The selected profile, falling back to the oldest one that's turned on. */
export async function getActiveProfile(): Promise<Profile | undefined> {
  const { activeProfileId } = await getSettings()
  const active = activeProfileId ? await db.profiles.get(activeProfileId) : undefined
  if (active && !active.disabled) return active
  const profiles = await listProfiles()
  return profiles.find((profile) => !profile.disabled) ?? active ?? profiles[0]
}

/**
 * The bot a new chat opens on: the stored active bot while this device still offers it, else the
 * first enabled bot in the picker's order — by name, as every list of bots runs (ADR 0258).
 * `getActiveProfile` is left as it is: its oldest-record fallback is what the screens that ask it
 * want, while a new chat opens on the first one a reader would see.
 */
export async function getOpeningBot(): Promise<Profile | undefined> {
  const { activeProfileId } = await getSettings()
  const profiles = await listProfiles()
  const active = activeProfileId ? profiles.find((one) => one.id === activeProfileId) : undefined
  if (active && !active.disabled) return active
  // Ordered as `useBotOptions` orders them, so a new chat opens on the bot the picker draws first.
  return botsByName(profiles.filter((profile) => !profile.disabled))[0]
}

/** The Bubble's own bot; the selected bot answers until one is pinned or when the pinned one is gone. */
export async function getBubbleProfile(): Promise<Profile | undefined> {
  const { bubbleProfileId } = await getSettings()
  const own = bubbleProfileId ? await db.profiles.get(bubbleProfileId) : undefined
  if (own && !own.disabled) return own
  return getActiveProfile()
}

export async function setBubbleProfile(id: string) {
  await saveSettings({ bubbleProfileId: id })
}

/** Pins `id` as the Bubble's bot unless one is pinned, so a fallback is never written over a pick. */
export async function pinBubbleProfile(id: string) {
  await db.transaction("rw", db.settings, async () => {
    if (!(await getSettings()).bubbleProfileId) await setBubbleProfile(id)
  })
}

export async function setActiveProfile(id: string) {
  await saveSettings({ activeProfileId: id })
}

export async function addProfile(
  fields: Partial<Omit<Profile, "id" | "createdAt" | "updatedAt">> = {},
) {
  const taken = (await db.profiles.toArray()).map((profile) => profile.botId)
  const profile = newProfile(fields, taken)
  await db.profiles.add(profile)
  return profile
}

export async function updateProfile(id: string, patch: Partial<Omit<Profile, "id">>) {
  const before = await db.profiles.get(id)
  await db.profiles.update(id, { ...patch, updatedAt: Date.now() })
  // A bot moved to another address or key can't reach the canvases kept under the old one, and nothing
  // would ever prune them: they go, and the next read fills the new connection's rows.
  const after = await db.profiles.get(id)
  if (before && after && connectionKey(before) !== connectionKey(after)) {
    await forgetCanvases(connectionKey(before), id)
    // The host's answers — its info and its projects — are keyed by the connection the bot was
    // reached at, and nothing would ever prune the old one: they go the same way, for the same reason.
    await forgetHostCache(connectionKey(before), id)
    void syncCanvasWidgetBot(after)
  }
}

/**
 * Drops what this device kept of a connection's host answers, unless another bot still reads them:
 * `hostCache`'s keys are the connection's, so two bots on one server and key share every row.
 */
async function forgetHostCache(key: string, except: string) {
  const twins = await db.profiles
    .filter((other) => other.id !== except && connectionKey(other) === key)
    .count()
  if (twins) return
  await db.hostCache.where("key").startsWith(`${key}\n`).delete()
}

/**
 * Drops the canvases kept under a connection, unless another bot still reads them: the rows are keyed
 * by the server and key a bot is reached at, so two bots on one connection share them.
 */
async function forgetCanvases(key: string, except: string) {
  const twins = await db.profiles
    .filter((other) => other.id !== except && connectionKey(other) === key)
    .count()
  if (twins) return
  await db.canvasCache.where("connection").equals(key).delete()
  // The documents are rows of their own, filed under the same connection: they go with the copies
  // that pointed at them, and a canvas read again fills them from the host.
  await db.canvasDocs.where("connection").equals(key).delete()
  // A write still waiting to be sent goes with them: there is no bot left to send it to, and the
  // connection it was filed under is the one nothing reaches any more.
  await db.canvasOutbox.where("connection").equals(key).delete()
  // A sweep's mark is keyed by the connection first, so it is a range rather than an index — one
  // fewer index to keep, since nothing else reads a mark by its bot.
  await db.canvasSweeps.where("key").startsWith(`${key}\n`).delete()
}

const RECENT_MODELS = 3

/** Puts a model picked on this bot at the top of its recent ones. */
export async function rememberModel(profileId: string, choice: ModelChoice) {
  const profile = await db.profiles.get(profileId)
  if (!profile) return
  const same = (m: ModelChoice) => m.provider === choice.provider && m.model === choice.model
  const recent = profile.recentModels ?? []
  if (recent[0] && same(recent[0])) return
  const recentModels = [choice, ...recent.filter((m) => !same(m))].slice(0, RECENT_MODELS)
  await updateProfile(profileId, { recentModels })
}

/**
 * Deletes a profile and its chats. The last profile can't be deleted, except by `last` (a linked bot
 * that left the registry), which puts a fresh seed in its place. `remote` is a deletion sync pulled
 * from another device, which needs no tombstone of its own.
 */
export async function deleteProfile(id: string, { remote = false, last = false } = {}) {
  const tables = [
    db.profiles,
    db.conversations,
    db.messages,
    db.tombstones,
    db.drafts,
    db.dictations,
    db.dictationLog,
    db.dictationStats,
    db.skills,
    db.meetingRecordings,
    db.mediaCache,
    db.speechCache,
    db.hostCache,
    db.netLog,
    db.roomLog,
    db.canvasCache,
    db.canvasDocs,
    db.canvasSweeps,
    db.canvasOutbox,
    db.settings,
  ]
  return db.transaction("rw", tables, async () => {
    const alone = (await db.profiles.count()) <= 1
    if (alone && !last) return false
    const profile = await db.profiles.get(id)
    const ids = await conversationsOf(id).primaryKeys()
    await db.messages.where("conversationId").anyOf(ids).delete()
    // Unsent text and recordings, the chats' and the bot's new thread's.
    const keys = [...ids.map((chat) => `c:${chat}`), `new:${id}`]
    await db.drafts.bulkDelete(keys)
    await db.dictations.bulkDelete(keys)
    await db.meetingRecordings.filter((recording) => recording.profileId === id).delete()
    // A room's page is keyed by the room, which is the conversation's id: the rows of the chats this
    // bot carried go with them, and a room another of the Host's bots still lists is read again.
    if (ids.length) await db.roomLog.where("roomId").anyOf(ids).delete()
    // The bot's own device state, keyed by its server: a twin bot sharing the connection refills it.
    // Its dictations go with it (ADR 0060) — what its host holds outlives the link, so adding the
    // bot again restores them. The media it drew is the same shape: filed under its server, and
    // drawn again from the host when the bot comes back (ADR 0075).
    if (profile) {
      const key = connectionKey(profile)
      await db.skills.delete(key)
      await db.dictationLog.where("connection").equals(key).delete()
      await db.dictationStats.delete(key)
      await db.mediaCache.where("key").startsWith(mediaKeyPrefix(profile.baseUrl)).delete()
      await db.speechCache.delete(key)
      // The answers this device kept under the connection go with it — unless a twin bot on the same
      // server and key still reads them, since the rows are the connection's rather than the bot's.
      await forgetHostCache(key, id)
      // The pages it answered go with it, unless a twin on the same connection is still here.
      await forgetCanvases(key, id)
      // Its requests go with it: every row that names this bot, including the ones a twin on the same
      // server shares with it.
      await db.netLog.where("bots").equals(id).delete()
    }
    await db.conversations.bulkDelete(ids)
    await db.profiles.delete(id)
    await forgetSectionBot(id)
    if (!remote) await db.tombstones.put({ id: `bot:${id}`, deletedAt: Date.now(), profileId: id })
    if (alone) await db.profiles.add(newProfile({}, []))
    return true
  }).then((deleted) => {
    if (deleted) void removeCanvasWidgetCatalog(id)
    return deleted
  })
}

/** A profile's chats, oldest activity first. */
export function conversationsOf(profileId: string) {
  return db.conversations
    .where("[profileId+updatedAt]")
    .between([profileId, Dexie.minKey], [profileId, Dexie.maxKey])
}

/**
 * The record one bot's list draws as its **Main**: the chat the plugin flags, read off the bot's own
 * chats. Nothing where the bot has none, which is a device that has never met a plugin publishing one —
 * so no screen mints one here. Asked by everything that has to draw the chat a bot's list stands
 * beside: Main's own address, the pane that keeps that list on screen, and the read a badge counts
 * from (`mainChatOf` is the one query under `useBotMain`).
 */
export function mainChatOf(profileId: string) {
  return conversationsOf(profileId)
    .filter((chat) => Boolean(chat.main))
    .first()
}

/**
 * The title a chat wears until something is said in it: what a new one is made with, and what a
 * list that names one reads as "nothing said here yet" — so a menu offering sessions to tag leaves
 * these out rather than listing three rows all called the same thing.
 */
export const NEW_CHAT_TITLE = "New chat"

export async function createConversation(
  profileId: string,
  fields: Partial<
    Pick<Conversation, "title" | "projectId" | "mode" | "modelChoice" | "startRepos">
  > = {},
): Promise<Conversation> {
  const now = Date.now()
  const conversation: Conversation = {
    id: randomId(),
    profileId,
    title: NEW_CHAT_TITLE,
    hermesSessionId: `gots-${randomId()}`,
    createdAt: now,
    updatedAt: now,
    changedAt: now,
    ...fields,
  }
  await db.conversations.add(conversation)
  return conversation
}

/** Every change to a chat's synced fields goes through here so sync sees it. */
export async function updateConversation(
  id: string,
  patch: Partial<Omit<Conversation, "id" | "changedAt">>,
) {
  await db.conversations.update(id, { ...patch, changedAt: Date.now() })
}

export async function deleteConversation(id: string, { remote = false } = {}) {
  const tables = [
    db.conversations,
    db.messages,
    db.tombstones,
    db.drafts,
    db.dictations,
    db.sessionRows,
    db.sessionStates,
    db.sentFiles,
    db.roomLog,
  ]
  const dropped = await db.transaction("rw", tables, async () => {
    const conversation = await db.conversations.get(id)
    // Main goes only when another device says so (`remote`), never from here.
    if (conversation?.main && !remote) return false
    await db.messages.where("conversationId").equals(id).delete()
    if (conversation?.hermesSessionId) await forgetSession(db, conversation.hermesSessionId)
    await db.drafts.delete(`c:${id}`)
    await db.dictations.delete(`c:${id}`)
    // A room's page is held under the room's own id, so a record that goes takes its words with it:
    // a disbanded room would otherwise leave text on a device for a room nothing owns.
    await db.roomLog.where("roomId").equals(id).delete()
    await db.conversations.delete(id)
    if (conversation && !remote) {
      await db.tombstones.put({
        id: `chat:${id}`,
        // Stamped past the record it kills, the way the host's own tombstone is (`chats.tombstone`):
        // the merge keeps only a strictly newer record, and a record written from a host clock ahead
        // of this device's would otherwise outlive the deletion and draw the row again.
        deletedAt: Math.max(Date.now(), conversation.changedAt + 1),
        profileId: conversation.profileId,
      })
    }
    return true
  })
  if (dropped) {
    forgetRead(id)
    forgetReadState(id)
  }
}

/** The record a room's merge or write answers, as the chat list carries it (ADR 0123). */
export interface RoomRecord {
  /** The Host's own clock for the record, in the milliseconds the app counts in. */
  at: number
  deleted?: boolean
  /** The profiles a create added to the making profile's roster to seat its picks (ADR 0129). */
  seated?: string[]
  value?: RoomRecordValue
}

/**
 * One room record's value, as the wire spells it: the Host's own fields, and — laid over them where
 * the plugin projects the room rather than written into the Host's room, which has no field for
 * either — the reader's marks and the clock they were last written at (ADR 0157). All four
 * marks are the record's to name, and they land together.
 *
 * This is the record's shape and not the row's: `writeRoomRow` maps it onto `Conversation`, whose own
 * field for the clock is `roomMarksAt` — a row's field says which record carries it, and the wire
 * keeps the name the plugin reads.
 */
export interface RoomRecordValue {
  title?: string
  createdAt?: number
  updatedAt?: number
  room?: Room
  pinned?: boolean
  pinnedAt?: number
  archived?: boolean
  /** The clock the marks were made at, as the plugin's `roomMarks` names it; the row's `roomMarksAt`. */
  marksAt?: number
}

/** The fields a room's record is allowed to say; every other field on the row is this device's. */
const ROOM_FIELDS = [
  "title",
  "createdAt",
  "updatedAt",
  "room",
] as const satisfies readonly (keyof Conversation)[]

/**
 * The fields a room's marks are, as the row names them and as the record names them — the reader's
 * pin and the clock it is ordered by, the reader's archive, and the clock all of them were last
 * written at, which the two sides spell differently (`roomMarksAt` on the row, `marksAt` on the wire).
 *
 * The two sides part only at the clock — the row keeps it as `roomMarksAt` and the wire names it
 * `marksAt` — so the pairing is stated once here rather than guessed at where the patch is built: a
 * fifth mark cannot be added to one side and missed by the other, and neither side is reached by a
 * cast.
 */
const MARK_FIELDS = [
  ["pinned", "pinned"],
  ["pinnedAt", "pinnedAt"],
  ["archived", "archived"],
  ["roomMarksAt", "marksAt"],
] as const satisfies readonly (readonly [keyof Conversation, keyof RoomRecordValue])[]

/**
 * One room's row, written from the record the plugin projects or a write answers (ADR 0123).
 *
 * A room's record carries the Host's own clock, its name and its roster, and — where the reader
 * marked the room — its pin and its archive, which the plugin lays over the room rather than storing
 * on it (ADR 0157). No chat's field is the record's to say, so the row keeps this device's own: what
 * its log this device holds ends asking for, and the newest sequence it has drawn. A record that is a
 * deletion is the Host's disband arriving (ADR 0116), so the row and the room's page go with it, and no
 * chat tombstone is written: a room is never carried as a chat, so a tombstone would push a deletion
 * for a row the plugin's store never had.
 *
 * One writer, because two would drift: the chat-list merge and a lifecycle write's answer are the same
 * record, so they must leave the same row.
 */
export async function writeRoomRow(id: string, record: RoomRecord, profileId: string) {
  const existing = await db.conversations.get(id)
  if (record.deleted) {
    if (existing) await deleteConversation(id, { remote: true })
    return
  }
  const value = record.value
  if (!value) return
  // Only the fields the record names are written: one it says nothing about is this device's to
  // keep, and writing `undefined` over a room's roster would leave a row that is no longer a room.
  // An empty roster is not a roster either — a Host that answers no members has said nothing about
  // them, and writing `[]` over the seats would cost the room its answering bot (ADR 0115).
  const rosterless = Boolean(existing?.room) && !value.room?.members.length
  const patch: Partial<Conversation> = {}
  const written: (keyof Conversation)[] = []
  for (const field of ROOM_FIELDS) {
    if (value[field] === undefined) continue
    if (field === "room" && rosterless) continue
    Object.assign(patch, { [field]: value[field] })
    written.push(field)
  }
  // A room's marks are compared by their own clock rather than by the record's: the projection is
  // cached, so one that left the Host before the reader's own mark was made says nothing about it, and
  // one naming marks this row already holds is the reader's own record come back.
  if (value.marksAt !== undefined && value.marksAt > (existing?.roomMarksAt ?? 0))
    for (const [field, wire] of MARK_FIELDS) {
      Object.assign(patch, { [field]: value[wire] })
      written.push(field)
    }
  // A room is projected unchanged on every read: writing it again would wake every live query over a
  // chat list for news that nothing happened — and its marks are echoed back the same way.
  const same =
    existing !== undefined &&
    existing.changedAt === record.at &&
    written.every((field) => equal(existing[field], patch[field]))
  if (same) return
  await db.transaction("rw", db.conversations, db.tombstones, async () => {
    await db.conversations.put({
      ...(await db.conversations.get(id)),
      ...patch,
      id,
      profileId,
      changedAt: record.at,
    } as Conversation)
    await db.tombstones.delete(`chat:${id}`)
  })
}

/** Drops what chat-next keeps of a session: both reads of its rows and its state. */
export async function forgetSession(database: SessionDb, session: string) {
  // Every key that opens with the session sorts after `[session]` and before `[session, []]`.
  await database.sessionRows.where("[session+set+id]").between([session], [session, []]).delete()
  await database.sessionStates.delete(session)
  await database.sentFiles.where("[session+path]").between([session], [session, []]).delete()
}

export async function getMessages(conversationId: string) {
  return db.messages
    .where("[conversationId+createdAt]")
    .between([conversationId, Dexie.minKey], [conversationId, Dexie.maxKey])
    .toArray()
}

export const hasWords = (message: Message) => Boolean(message.content.trim())

/** A reply — the only row a question or an approval sits on. */
export const isReply = (message: Message) => message.role === "assistant"

/**
 * The newest message this device holds for a chat, or the newest one `keep` accepts: the one read a
 * list's line, its clock and what it waits on all come from. The ranges over a chat's tail and a
 * session's live rows are written here alone, so every list that reads one reads the same rows.
 */
export async function newestMessage(
  conversationId: string,
  keep: (message: Message) => boolean = hasWords,
) {
  return db.messages
    .where("[conversationId+createdAt]")
    .between([conversationId, Dexie.minKey], [conversationId, Dexie.maxKey])
    .reverse()
    .filter(keep)
    .first()
}

/**
 * The newest row a session's live set holds on this device, or the newest one `keep` accepts — a
 * chat-next chat's tail, which the thread's one writer keeps here and never in `messages` (ADR
 * 0065). Same walk as `newestMessage`, from the newest end, stopping at the first accepted row.
 */
export async function newestSessionRow(session: string, keep: (row: SessionRow["row"]) => boolean) {
  return db.sessionRows
    .where("[session+set+pos]")
    .between([session, "live", Dexie.minKey], [session, "live", Dexie.maxKey])
    .reverse()
    .filter((one) => keep(one.row))
    .first()
}

export async function clearAllData() {
  const tables = [
    db.conversations,
    db.messages,
    db.settings,
    db.profiles,
    db.tombstones,
    db.vault,
    db.drafts,
    db.dictations,
    db.dictationLog,
    db.dictationStats,
    db.skills,
    db.meetingRecordings,
    db.sessionRows,
    db.sessionStates,
    db.sentFiles,
    db.mediaCache,
    db.accountPicture,
    db.speechCache,
    db.takeReads,
    db.hostCache,
    db.netLog,
    db.roomLog,
    db.canvasCss,
    db.canvasCache,
    db.canvasDocs,
    db.canvasSweeps,
    db.canvasOutbox,
    db.codeChoices,
  ]
  await db.transaction("rw", tables, async () => {
    await Promise.all(tables.map((table) => table.clear()))
    await db.profiles.add(newProfile({}, []))
  })
}
