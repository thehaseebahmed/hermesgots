import { useSyncExternalStore } from "react"
import { liveQuery } from "dexie"

import { botIdOf } from "@/components/bots"
import {
  ACCOUNT_SYNC_MS,
  CHATS_MERGE_WAIT_MS,
  HEARD_EVERY_MS,
  READ_TIMEOUT_MS,
} from "@/lib/freshness"
import { noteFailure, quietly } from "@/lib/report"
import { createSignal } from "@/lib/store"
import { connectionKey } from "@/lib/connection"
import { equal } from "@/lib/equal"
import { onWake } from "@/lib/wake"
import { syncsAccount, type SyncTrigger } from "@/lib/sync-scope"
import { heldBack, pullWindow } from "@/lib/sync-window"
import { within } from "@/lib/within"
import {
  getDoc,
  loadAccount,
  putDoc,
  signedOut,
  signOut as identitySignOut,
  watchAccount,
  type Account,
} from "@/lib/account"
import { hasPluginFeature, mergeChatList } from "@/lib/hermes"
import { adoptDraft, carriesSavedDraft, draftKey } from "@/lib/drafts"
import { adoptSessionMode } from "@/lib/workspace"
import {
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  adoptAppearance,
  botTombstones,
  chatTombstones,
  db,
  deleteConversation,
  deleteProfile,
  getSettings,
  promptTombstones,
  pruneMissionShares,
  saveSettings,
  sessionMode,
  writeRoomRow,
  type Appearance,
  type Conversation,
  type MissionShareRow,
  type Profile,
  type Settings,
} from "@/lib/db"
import { mergeDocs, type Doc, type Entry } from "@/lib/merge"
import { localChoices, type CodeChoiceValue } from "@/lib/code-choice"
import { readStateSnapshot } from "@/lib/read-state"
import { flushReads, keepsReads, readReads, sendReads } from "@/lib/read-host"
import { syncRegistry } from "@/lib/registry"
import { seatingBots } from "@/lib/rooms"
import { markResume } from "@/lib/resume-trace"
import { DEFAULT_SIDEBAR_LAYOUT } from "@/lib/sidebar-layout"
import {
  generateDataKey,
  hasPasskeys,
  lockDown,
  newRecoveryCode,
  newInbox,
  newVault,
  openInbox,
  passkeyWrapper,
  recoveryWrapper,
  seal,
  unlockWithPasskey,
  unlockWithRecoveryCode,
  unseal,
  type Sealed,
  type Vault,
} from "@/lib/vault"

/**
 * Syncs bots, the appearance record and the chat list (titles, Hermes session ids and context use,
 * not messages). Bots come from the registry and the sealed `bots` document; the Appearance fields
 * from the `settings` document, which every device merges on `appearanceAt`; each bot's chat list
 * lives with the Gots plugin on its own Hermes server. A **read status is not carried here at all**:
 * it lives on the host that owns the item (`read-host.ts`, ADR 0254). Everything sent to Netlify is
 * sealed with the account's data key, and each document's associated data names its owner and slot,
 * so the server can't swap one document for another.
 */

/**
 * What each device keeps for itself: the registry's copies, what it looks up from models.dev, and the
 * speech model its own host reported — none of which a newer lookup here may push over a rename made
 * on another device.
 */
const LOCAL_BOT_FIELDS = [
  "disabled",
  "seenAt",
  "pluginVersion",
  "hermesProfile",
  "contextWindow",
  "contextModel",
  "imageInput",
] as const
type BotValue = Omit<Profile, "id" | "updatedAt" | (typeof LOCAL_BOT_FIELDS)[number]>
const CHAT_FIELDS = [
  "title",
  "titleEdited",
  "hermesSessionId",
  "createdAt",
  "updatedAt",
  "projectId",
  "afk",
  // A routine's run: the marker and the line a delivery writes onto its record, since a run's words
  // are in the run's session and not in a chat of the app's making.
  "routine",
  "line",
  // The plugin works in this chat rather than the reader having asked for it: a row no list draws,
  // and one the app still opens at its own address (`Conversation.hidden`).
  "hidden",
  "resolvedAt",
  // Read-only legacy: the mark a session was archived with before `archived` was its name
  // (ADR 0235). Still carried so a device from before this build merges as it did.
  "discardedAt",
  "draftAt",
  "draftText",
  "opener",
  "openerAt",
  "mode",
  "modelChoice",
  "muted",
  "pinned",
  // The reader's marks on a row of a bot's own list: when the pin was made, which is its place in the
  // pinned group, and whether it is archived out of the list (`chat-marks.ts` is the only writer).
  "pinnedAt",
  "archived",
  "main",
  "room",
  "canvasId",
] as const
type ChatValue = Pick<Conversation, (typeof CHAT_FIELDS)[number]>

/**
 * A room's marks as its record carries them, and as the wire spells them: the reader's pin and when it
 * was made, the reader's archive, and `marksAt`, the clock all of them were last written at (ADR 0157).
 *
 * This is the record's shape and not the row's — `db.ts` maps it to and from the row, whose own field
 * for the clock is `roomMarksAt`, because a row's field says which record carries it. Every field is
 * always spelled: a projection has no way to say "no opinion" about a mark, so a record that left one
 * out would read as silence and an unpin or an unarchive would never travel — and `pinnedAt` is a
 * number, `0` where the room is not pinned, since the wire has no `undefined`.
 */
interface RoomMarks {
  pinned: boolean
  pinnedAt: number
  archived: boolean
  /** The clock the marks were made at, which the row keeps as `roomMarksAt` (`db.ts`). */
  marksAt: number
}

/**
 * One record of a bot's chat list: a chat's own fields, or a room's marks alone — which is all a
 * room's record may carry, since a room is never stored as a chat. The plugin's store and this
 * module's `applyChats` both read which kind a record is, and a marks record is written under the
 * room's own id, which is how the plugin lays it back over the room it names.
 */
type SyncedValue = Partial<ChatValue> & { roomMarks?: RoomMarks }

/** Whether the bot's Gots plugin answered the last chat list sync. */
export type ChatStore = "plugin" | "unreachable"

export interface SyncState {
  account: Account
  vault: "unknown" | "missing" | "locked" | "unlocked"
  passkeys: boolean
  /** The chat lists are merging. It ends when the bots that answer have, not when a dead one times out. */
  syncingChats: boolean
  /** The account documents — bots, the appearance switches, the prompt library — are being read or written. */
  syncingAccount: boolean
  error?: string
  syncedAt?: number
  /** By profile id; missing until the bot's server has answered. */
  chatStores: Record<string, ChatStore>
  /**
   * By profile id: how many of a bot's code sessions the merge left on its host until the reader asks
   * for them, so a screen can offer the press without asking the host.
   */
  heldChats: Record<string, number>
  /** Why the last registry read failed, if it did. */
  registryError?: string
}

let state: SyncState = {
  account: { status: "loading" },
  vault: "unknown",
  passkeys: false,
  syncingChats: false,
  syncingAccount: false,
  chatStores: {},
  heldChats: {},
}
const stateSignal = createSignal()

function setState(patch: Partial<SyncState>) {
  state = { ...state, ...patch }
  stateSignal.notify()
}

export function useSyncState() {
  return useSyncExternalStore(stateSignal.subscribe, () => state)
}

/**
 * One bot's chat-store answer, and nothing else of the sync state: a bar that draws presence asks
 * for its bot's answer alone, so a pass that changed another bot's does not redraw it (ADR 0196).
 * A screen with no bot to ask about — a session's bar — passes `undefined` and reads nothing.
 */
export function useChatStore(id: string | undefined): ChatStore | undefined {
  return useSyncExternalStore(stateSignal.subscribe, () => (id ? state.chatStores[id] : undefined))
}

let remoteVault: { vault: Vault; etag?: string } | null = null
/** The extractable data key, held in memory only right after an unlock, to add more passkeys. */
let sessionKey: CryptoKey | undefined

function userId() {
  return state.account.status === "signed-in" ? state.account.accountId : undefined
}

async function localKey() {
  const id = userId()
  const stored = await db.vault.get("key")
  return stored && stored.userId === id ? stored.key : undefined
}

function inboxAad() {
  return `gots:${userId()}:inbox`
}

/** The account's inbox public key, which link codes carry the fingerprint of. */
export function inboxPublic() {
  return remoteVault?.vault.inbox?.publicKey
}

/** This device's copy of the inbox's private key, for opening bot records plugins publish. */
export async function inboxKey() {
  const stored = await db.vault.get("inbox")
  const current = remoteVault?.vault.inbox?.keyId
  if (!stored || stored.userId !== userId()) return undefined
  return !current || stored.keyId === current ? stored : undefined
}

/** Gives a vault from before the inbox one, and keeps this device's copy of its private key. */
async function ensureInbox(dataKey: CryptoKey) {
  const id = userId()
  if (!id) return
  for (let attempt = 0; attempt < 3 && remoteVault; attempt++) {
    const { vault, etag } = remoteVault
    if (vault.inbox) {
      const stored = await inboxKey()
      if (stored?.keyId === vault.inbox.keyId) return
      const key = await openInbox(dataKey, vault.inbox, inboxAad())
      await db.vault.put({ id: "inbox", userId: id, key, keyId: vault.inbox.keyId })
      return
    }
    const { inbox, privateKey } = await newInbox(dataKey, inboxAad())
    if (await putDoc("vault", { ...vault, inbox }, etag)) {
      await db.vault.put({ id: "inbox", userId: id, key: privateKey, keyId: inbox.keyId })
      await refreshVault()
      return
    }
    // Another device wrote first, maybe with its own inbox; take whichever is there now.
    await refreshVault()
  }
}

async function refreshVault() {
  const doc = await getDoc<Vault>("vault")
  remoteVault = doc && { vault: doc.data, etag: doc.etag }
  const unlocked = Boolean(doc && (await localKey()))
  setState({
    vault: !doc ? "missing" : unlocked ? "unlocked" : "locked",
    passkeys: Boolean(doc && hasPasskeys(doc.data)),
  })
}

/**
 * Writes the vault with `change` applied, reading it fresh for each attempt: another device may
 * have written first (the etag then fails the put), and the vault is left fresh either way so the
 * next caller doesn't write over a stale one. False means every attempt lost the race.
 */
async function writeVault(change: (vault: Vault) => Vault, attempts = 3) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (!remoteVault) return false
    const { vault, etag } = remoteVault
    if (await putDoc("vault", change(vault), etag)) {
      await refreshVault()
      return true
    }
    await refreshVault()
  }
  return false
}

async function keep(dataKey: CryptoKey) {
  const id = userId()
  if (!id) throw new Error("Sign in first.")
  sessionKey = dataKey
  await db.vault.put({ id: "key", userId: id, key: await lockDown(dataKey) })
  setState({ vault: "unlocked", error: undefined })
  void syncNow()
}

function passkeyUser() {
  if (state.account.status !== "signed-in") throw new Error("Sign in first.")
  const { user, accountId } = state.account
  const name = user.email ?? user.name ?? "Gots"
  return { id: accountId, name, displayName: user.name ?? name }
}

/** A first run held in memory until its recovery code has been copied. */
export interface PendingSetup {
  recoveryCode: string
  /** Adds this device's passkey to the vault about to be written. Cancelling changes nothing. */
  addPasskey: () => Promise<void>
  /** Writes the vault, its inbox and this device's key. */
  confirm: () => Promise<void>
}

/**
 * First-time setup: a new data key wrapped by a recovery code. Nothing reaches the server until
 * `confirm`, so a tab closed on the code screen leaves no vault wrapped by a code nobody saw — the
 * device simply starts again. The optional passkey joins the same in-memory vault for the same
 * reason: a prompt the user can cancel can never stop setup or strand the account.
 */
export async function setUpSync(): Promise<PendingSetup> {
  const dataKey = await generateDataKey()
  const vault = newVault()
  const recoveryCode = newRecoveryCode()
  vault.wrappers.push(await recoveryWrapper(dataKey, recoveryCode))
  const { inbox, privateKey } = await newInbox(dataKey, inboxAad())
  vault.inbox = inbox
  return {
    recoveryCode,
    addPasskey: async () => {
      vault.wrappers.push(await passkeyWrapper(dataKey, vault, passkeyUser()))
    },
    confirm: async () => {
      if (!(await putDoc("vault", vault))) {
        await refreshVault()
        throw new Error("Sync was already set up from another device. Unlock it instead.")
      }
      await refreshVault()
      await db.vault.put({ id: "inbox", userId: userId()!, key: privateKey, keyId: inbox.keyId })
      await keep(dataKey)
    },
  }
}

/** Whether this device holds the key (or a passkey to unwrap it), so it can mint a new code. */
export function canRotateRecoveryCode() {
  return Boolean(sessionKey) || state.passkeys
}

/**
 * Mints a new recovery code: the new wrapper is written first and the old ones are dropped only
 * from `confirm`, once the user has copied it. A save that fails halfway therefore leaves both
 * codes working rather than leaving the account with neither.
 */
export async function rotateRecoveryCode(currentCode?: string) {
  if (!remoteVault) throw new Error("Sync isn't set up yet.")
  const dataKey =
    sessionKey ??
    (state.passkeys
      ? await unlockWithPasskey(remoteVault.vault)
      : currentCode
        ? await unlockWithRecoveryCode(remoteVault.vault, currentCode)
        : undefined)
  if (!dataKey) throw new Error("Enter your current recovery code.")
  sessionKey = dataKey
  const code = newRecoveryCode()
  const wrapper = await recoveryWrapper(dataKey, code)
  const added = await writeVault((vault) => ({ ...vault, wrappers: [...vault.wrappers, wrapper] }))
  if (!added) throw new Error("Couldn't save the new recovery code. Try again.")
  return {
    code,
    confirm: async () => {
      await writeVault((vault) => ({
        ...vault,
        wrappers: vault.wrappers.filter((w) => w.kind !== "recovery" || w.iv === wrapper.iv),
      }))
    },
  }
}

export async function unlockSyncWithPasskey() {
  if (!remoteVault) throw new Error("Sync isn't set up yet.")
  await keep(await unlockWithPasskey(remoteVault.vault))
}

export async function unlockSyncWithRecoveryCode(code: string) {
  if (!remoteVault) throw new Error("Sync isn't set up yet.")
  await keep(await unlockWithRecoveryCode(remoteVault.vault, code))
}

/** Adds this device's passkey. Needs the key in memory, or another passkey to unwrap it again. */
export async function addPasskey() {
  if (!remoteVault) throw new Error("Sync isn't set up yet.")
  const dataKey = sessionKey ?? (await unlockWithPasskey(remoteVault.vault))
  sessionKey = dataKey
  // Minted once, outside the write: the prompt is a user's, not a retry's.
  const wrapper = await passkeyWrapper(dataKey, remoteVault.vault, passkeyUser())
  const added = await writeVault((vault) => ({ ...vault, wrappers: [...vault.wrappers, wrapper] }))
  if (!added) throw new Error("Couldn't save the passkey. Try again.")
}

export function canAddPasskey() {
  return Boolean(sessionKey) || state.passkeys
}

export async function signOut() {
  await identitySignOut().catch(() => undefined)
  sessionKey = undefined
  remoteVault = null
  await db.vault.clear()
  // What the last account's merges held is not the next account's: the counts and the windows this
  // launch opened go with the session they were read for.
  openedWindows.clear()
  setState({
    account: signedOut(),
    vault: "unknown",
    passkeys: false,
    error: undefined,
    heldChats: {},
  })
}

/** Forgets the key on this device, for "Clear local data". */
export function forgetLocalKey() {
  sessionKey = undefined
  setState({ vault: state.vault === "unlocked" ? "locked" : state.vault })
}

// Documents

async function readDoc<T>(key: CryptoKey, name: string) {
  const doc = await getDoc<Sealed>(name)
  if (!doc) return { entries: {} as Doc<T>, etag: undefined }
  const entries = await unseal<Doc<T>>(key, doc.data, `gots:${userId()}:${name}`)
  return { entries, etag: doc.etag }
}

async function writeDoc<T>(key: CryptoKey, name: string, entries: Doc<T>, etag?: string) {
  return putDoc(name, await seal(key, entries, `gots:${userId()}:${name}`), etag)
}

/**
 * Pulls a document, merges it with this device's records and writes it back if this device had
 * anything newer. Retries when another device wrote in between.
 */
async function syncDoc<T>(
  key: CryptoKey,
  name: string,
  local: (remote: Doc<T>) => Promise<Doc<T>>,
  apply: (pull: [string, Entry<T>][], remote: Doc<T>) => Promise<void>,
  /** The records a document still needs, where it outlives some: the rest are dropped on write. */
  keep?: (entry: Entry<T>) => boolean,
) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const remote = await readDoc<T>(key, name)
    const mergedDoc = mergeDocs(remote.entries, await local(remote.entries))
    let { merged, pull, changed } = mergedDoc
    if (keep) {
      const before = Object.keys(merged).length
      merged = Object.fromEntries(Object.entries(merged).filter(([, entry]) => keep(entry)))
      pull = pull.filter(([, entry]) => keep(entry))
      changed ||= Object.keys(merged).length < before
    }
    if (changed && !(await writeDoc(key, name, merged, remote.etag))) continue
    await apply(pull, remote.entries)
    return merged
  }
  throw new Error("Another device kept changing the same data. Try again.")
}

function botValue({ id: _id, updatedAt: _updatedAt, ...profile }: Profile): BotValue {
  const value: Partial<Profile> = { ...profile }
  for (const field of LOCAL_BOT_FIELDS) delete value[field]
  return value as BotValue
}

async function localBots(): Promise<Doc<BotValue>> {
  const doc: Doc<BotValue> = {}
  for (const profile of await db.profiles.toArray()) {
    doc[profile.id] = { at: profile.updatedAt, value: botValue(profile) }
  }
  for (const tombstone of await botTombstones()) {
    doc[tombstone.profileId] = { at: tombstone.deletedAt, deleted: true }
  }
  return doc
}

/** The bot a fresh install seeds, untouched: a new device drops it for the synced ones. */
async function pristineSeed() {
  const profiles = await db.profiles.toArray()
  if (profiles.length !== 1) return undefined
  const [profile] = profiles
  const untouched =
    profile.updatedAt === profile.createdAt &&
    profile.name === DEFAULT_PROFILE.name &&
    profile.baseUrl === DEFAULT_PROFILE.baseUrl &&
    profile.apiKey === DEFAULT_PROFILE.apiKey &&
    profile.model === DEFAULT_PROFILE.model &&
    (await db.conversations.where("profileId").equals(profile.id).count()) === 0
  return untouched ? profile : undefined
}

/** True while the only bot is the untouched seed, so first-run setup still has work to do. */
export async function needsBotSetup() {
  return Boolean(await pristineSeed())
}

async function syncBots(key: CryptoKey) {
  const seed = await pristineSeed()
  const hasBots = (doc: Doc<BotValue>) => Object.values(doc).some((entry) => !entry.deleted)
  const merged = await syncDoc<BotValue>(
    key,
    "bots",
    async () => {
      const doc = await localBots()
      // The untouched seed is only a placeholder until a bot links; other devices have their own.
      if (seed) delete doc[seed.id]
      return doc
    },
    async (pull, remote) => {
      for (const [id, entry] of pull) {
        if (entry.deleted) {
          if (await db.profiles.get(id)) await deleteProfile(id, { remote: true })
        } else if (entry.value) {
          await db.transaction("rw", db.profiles, db.tombstones, async () => {
            const current = await db.profiles.get(id)
            const local = Object.fromEntries(LOCAL_BOT_FIELDS.map((f) => [f, current?.[f]]))
            await db.profiles.put({
              ...entry.value!,
              ...local,
              botId: botIdOf(entry.value!.botId),
              id,
              updatedAt: entry.at,
            } as Profile)
            await db.tombstones.delete(`bot:${id}`)
          })
        }
      }
      if (seed && hasBots(remote)) await deleteProfile(seed.id, { remote: true })
    },
  )
  // Pushed deletions live on in the merged document; the row that says so can go.
  for (const tombstone of await botTombstones()) {
    if (merged[tombstone.profileId]?.at !== tombstone.deletedAt) continue
    await db.tombstones.delete(tombstone.id)
  }
}

/**
 * One entry of the account's prompt library, as the `prompts` document holds it: the name it is
 * found by, the tags it is searched with, and the body a pick copies into a project's Prompt.
 */
interface PromptValue {
  name: string
  tags: string[]
  body: string
}

async function localPrompts(): Promise<Doc<PromptValue>> {
  const doc: Doc<PromptValue> = {}
  for (const entry of await db.prompts.toArray()) {
    const { name, tags, body } = entry
    doc[entry.id] = { at: entry.updatedAt, value: { name, tags, body } }
  }
  for (const tombstone of await promptTombstones()) {
    doc[tombstone.entryId] = { at: tombstone.deletedAt, deleted: true }
  }
  return doc
}

/**
 * The account's prompts, merged record by record like the bots: two devices editing different
 * entries never fight, and a deletion is a tombstone that outlives the row. Two devices editing the
 * same entry keep the later clock, the last-write-wins a bot's own rename already has.
 */
async function syncPrompts(key: CryptoKey) {
  try {
    const merged = await syncDoc<PromptValue>(key, "prompts", localPrompts, async (pull) => {
      for (const [id, entry] of pull) {
        if (entry.deleted) {
          if (await db.prompts.get(id)) await db.prompts.delete(id)
        } else if (entry.value) {
          await db.transaction("rw", db.prompts, db.tombstones, async () => {
            await db.prompts.put({ ...entry.value!, id, updatedAt: entry.at })
            await db.tombstones.delete(`prompt:${id}`)
          })
        }
      }
    })
    // A deletion this device pushed lives on in the document; the row itself needn't be named again.
    for (const tombstone of await promptTombstones()) {
      if (merged[tombstone.entryId]?.at === tombstone.deletedAt)
        await db.tombstones.delete(tombstone.id)
    }
  } catch (error) {
    // A sync function that doesn't know this document yet — a newer app against an older deployment
    // — mustn't take the bots and the chat lists down with it, so it is noted and goes by.
    noteFailure("Syncing the prompt library", error)
  }
}

const DAY_MS = 86_400_000

/** A mission link as the `shares` document holds it: the row, less its id, change clock and deletion. */
type ShareValue = Omit<MissionShareRow, "id" | "updatedAt" | "deletedAt">

async function localShares(): Promise<Doc<ShareValue>> {
  const doc: Doc<ShareValue> = {}
  for (const { id, updatedAt, deletedAt, ...value } of await db.missionShares.toArray())
    doc[id] = deletedAt
      ? // A deletion carries when the link would have lapsed, and not its key or its token.
        { at: updatedAt, deleted: true, value: { ...value, link: "", deleteToken: "" } }
      : { at: updatedAt, value }
  return doc
}

/**
 * The `shares` document: the links the account made to its missions, with the key in each link and
 * the token that takes it down, sealed like every document so the store reads none of it. A link
 * taken down travels as a deletion that still names when the link would have lapsed. A lapsed link
 * is never pulled onto a device, and is dropped from the document only a day after it lapsed, so two
 * devices whose clocks disagree by minutes never rewrite the document at each other.
 */
async function syncShares(key: CryptoKey) {
  try {
    const now = Date.now()
    await pruneMissionShares(now)
    await syncDoc<ShareValue>(
      key,
      "shares",
      localShares,
      async (pull) => {
        const rows = pull.flatMap(([id, entry]) =>
          entry.value && entry.value.expiresAt > now
            ? [
                {
                  ...entry.value,
                  id,
                  updatedAt: entry.at,
                  ...(entry.deleted ? { deletedAt: entry.at } : {}),
                },
              ]
            : [],
        )
        if (rows.length) await db.missionShares.bulkPut(rows)
      },
      (entry) => !entry.value || entry.value.expiresAt > now - DAY_MS,
    )
  } catch (error) {
    // A deployment that doesn't know this document yet keeps each device's links where they are.
    noteFailure("Syncing share links", error)
  }
}

/**
 * The `code` document: the coding choice the account remembers — the project a session was last
 * started in on a bot, and that project's last set of repositories — one record per choice, merged at
 * its own clock like the prompts. A record this build doesn't know, a coding setting a later build
 * wrote, is not in this device's copy of the document and so is never dropped by a write; a choice
 * made on another device comes down and the start screen opens on it.
 *
 * A deployment that doesn't know the document yet is a refusal like any other: the choice stands on
 * the device that made it, and the documents beside it in the pass still land.
 */
async function syncCode(key: CryptoKey) {
  await syncDoc<CodeChoiceValue>(
    key,
    "code",
    async () => localChoices(await db.codeChoices.toArray()),
    async (pull) => {
      for (const [id, entry] of pull) {
        if (entry.value) await db.codeChoices.put({ id, at: entry.at, ...entry.value })
      }
    },
  ).catch(quietly("Syncing the coding choices"))
}

/** The bots this launch has already given the statuses it holds, and read their hosts back. */
const readsSeeded = new Set<string>()

/**
 * Takes the bot's read statuses, and gives it the ones this device already held — once a launch.
 *
 * The give is what carries an upgrade's history: a status read while the account's document was the
 * only carrier is on this device and nowhere else, so without it the other devices' dots for those
 * items would never clear. It is the ids this device can place without asking anyone — its chats,
 * which its own store holds — and a canvas, a meeting or a mission is sent the next time it is
 * opened, which is the next time its dot can be seen. It runs in the chat lane, where the bot has
 * answered and a bot that never will is already bounded (ADR 0254).
 */
async function seedReads(profile: Profile) {
  if (readsSeeded.has(profile.id)) return
  readsSeeded.add(profile.id)
  const held = readStateSnapshot()
  if (Object.keys(held).length) {
    const reads: Record<string, number> = {}
    for (const chat of await db.conversations.where("profileId").equals(profile.id).toArray()) {
      const at = held[chat.id]
      if (at) reads[chat.id] = at
    }
    if (Object.keys(reads).length) sendReads(profile, reads)
  }
  await readReads(profile)
}

/**
 * The `settings` document's one record: the Appearance fields as `APPEARANCE_FIELDS` names them, by
 * hand, so adding one to that list fails to compile here. Nothing else on this device's settings row
 * is in it — a pill, a sort, a keyboard answer is how this device is read, not a fact about the
 * account (ADR 0078, ADR 0145) — and that naming is what keeps them here: a field nothing names
 * cannot be carried, so a per-bot chat filter never crosses a device, and nothing has to promise it
 * won't. `appearanceAt` is 0 until the user changes a switch here, so a choice made on another device
 * wins until then.
 *
 * It is the document's only record now: a device still running a build with the retired chat threads
 * record writes it beside this one, and this build neither reads nor re-adopts it. Exported for the
 * case that reads the record without unsealing a document, since it is the one place the list of
 * fields that cross devices is spelled — sync's fingerprint reads it for the same reason.
 */
export function syncedAppearance(settings: Settings): Doc<Appearance> {
  const {
    appearanceAt,
    steerByDefault,
    breakReminders,
    navShortcuts,
    showThoughts,
    sidebarLayout,
  } = settings
  return {
    appearance: {
      at: appearanceAt ?? 0,
      value: {
        steerByDefault: steerByDefault ?? DEFAULT_SETTINGS.steerByDefault,
        breakReminders: breakReminders ?? DEFAULT_SETTINGS.breakReminders,
        navShortcuts: navShortcuts ?? DEFAULT_SETTINGS.navShortcuts,
        showThoughts: showThoughts ?? DEFAULT_SETTINGS.showThoughts,
        sidebarLayout: sidebarLayout ?? DEFAULT_SIDEBAR_LAYOUT,
      },
    },
  }
}

async function syncAppearance(key: CryptoKey) {
  try {
    await syncDoc<Appearance>(
      key,
      "settings",
      async () => syncedAppearance(await getSettings()),
      async (pull) => {
        for (const [, entry] of pull) {
          if (entry.value && typeof entry.value === "object")
            await adoptAppearance(entry.value, entry.at)
        }
      },
    )
  } catch (error) {
    // The switches aren't worth the bots, the registry and every chat list this pass carries, so a
    // settings document this deployment doesn't know yet, or a plain failure, is noted and goes by.
    noteFailure("Syncing the appearance switches", error)
  }
}

// A plugin older than the draft_text feature rejects a record over its 16 KB cap, failing the whole
// merge, so a saved draft's text only goes to a plugin that advertises the feature, and never in a
// record over 64 KB.
const DRAFT_RECORD_CAP = 64 * 1024
const encoder = new TextEncoder()

async function localChats(
  profileId: string,
  { drafts, marks }: { drafts: boolean; marks: boolean },
): Promise<Doc<SyncedValue>> {
  const doc: Doc<SyncedValue> = {}
  // A room is the Host's rather than any bot's, so the rooms whose marks this bot may carry are read
  // apart from its own chats — and only where the plugin can lay them back over the room, which is
  // what `room_marks` says it can (ADR 0157). The bots are read with them, since a room's roster is
  // the one rule for who seats it (ADR 0115), and one read answers that for every room here.
  if (marks) {
    const bots = new Map((await db.profiles.toArray()).map((bot) => [bot.id, bot]))
    for (const room of await db.conversations.filter((chat) => Boolean(chat.room)).toArray()) {
      const record = markRecord(room, bots, profileId)
      if (record) doc[room.id] = record
    }
  }
  for (const c of await db.conversations.where("profileId").equals(profileId).toArray()) {
    // A room is the Host's, projected into every read of its list: it is never stored as a chat, so
    // it is never carried back as one (ADR 0116) — its marks went in above, as a record of their own.
    if (c.room) continue
    const value = Object.fromEntries(CHAT_FIELDS.map((field) => [field, c[field]])) as ChatValue
    if (
      !carriesSavedDraft(value) ||
      !drafts ||
      encoder.encode(JSON.stringify(value)).length > DRAFT_RECORD_CAP
    )
      delete value.draftText
    doc[c.id] = { at: c.changedAt, value }
  }
  for (const tombstone of await chatTombstones()) {
    if (tombstone.profileId !== profileId) continue
    doc[tombstone.id.slice("chat:".length)] = { at: tombstone.deletedAt, deleted: true }
  }
  return doc
}

/**
 * The one record a room posts into its Host's chat store, or nothing: the room of a row this bot's
 * roster does not seat is no bot's to carry, and a room the reader has never marked has no mark to
 * send (ADR 0157).
 *
 * It is written at the clock of the mark, so the store keeps the newest record it is given, and under
 * the room's own id, so the plugin can lay it back over the room it projects (ADR 0157). It names no
 * chat's field: the plugin's store reads such a record as a room's marks by this key alone, and
 * `applyChats` reads a row that names `room` as a room — a record of marks that carried a title as
 * well would be a chat of the marks.
 */
function markRecord(
  chat: Conversation,
  bots: Map<string, Profile>,
  profileId: string,
): Entry<SyncedValue> | undefined {
  const room = chat.room
  // The row keeps the clock as `roomMarksAt` and the wire names it `marksAt`: the record is written at
  // that clock, so the store keeps the newest one it is given (`db.ts` maps it back).
  const marksAt = chat.roomMarksAt
  if (!room || !marksAt) return undefined
  const seated = seatingBots(room, chat, bots)
  if (!seated.some((bot) => bot.id === profileId)) return undefined
  return {
    at: marksAt,
    value: {
      roomMarks: {
        pinned: Boolean(chat.pinned),
        pinnedAt: chat.pinnedAt ?? 0,
        archived: Boolean(chat.archived),
        marksAt,
      },
    },
  }
}

/**
 * Whether a record says what this device already holds: the clock it was written at, and every field
 * it names. A field it leaves out has no opinion, which is what the write would do with it as well —
 * comparing it against the row's own value would read every chat with a pinned model or a live
 * composer as changed, for ever.
 */
function sameChat(existing: Conversation, synced: Record<string, unknown>, at: number) {
  return (
    existing.changedAt === at &&
    CHAT_FIELDS.every((field) => !(field in synced) || equal(existing[field], synced[field]))
  )
}

async function applyChats(profileId: string, pull: [string, Entry<SyncedValue>][]) {
  for (const [id, entry] of pull) {
    const existing = await db.conversations.get(id)
    // Two bots on one server share its chat list; each chat stays with the bot that has it. A room
    // belongs to its Host rather than to a bot, so any of its bots may carry the record: the one
    // that first merged the row may be turned off, and the Host's rename or disband still has to
    // land through another (ADR 0115).
    if (existing && !existing.room && existing.profileId !== profileId) continue
    // A room's record is a row of its own kind: its clock, its name and its roster are the Host's,
    // and the rest of the row is this device's (ADR 0157, ADR 0123), so it goes through the one
    // writer that knows which fields a record may say.
    if (existing?.room ?? entry.value?.room) {
      await writeRoomRow(id, entry, profileId)
      continue
    }
    if (entry.deleted) {
      if (existing) await deleteConversation(id, { remote: true })
    } else if (entry.value) {
      const value = entry.value
      // Field by field, so a record that dropped one (a reopened session) clears it here too.
      const synced = Object.fromEntries(CHAT_FIELDS.map((field) => [field, value[field]]))
      // Except the chat's model: a record naming none has nothing to say about it, because every
      // choice made here writes either a pick or the Default row's marker. Clearing it would lose
      // the pin, and the next merge would carry the loss back to the plugin as well.
      if (value.modelChoice === undefined) delete synced.modelChoice
      if (!carriesSavedDraft(value)) delete synced.draftText
      // A mode written on another device is read the way this app reads one, so a word nothing
      // knows lands as Accept edits rather than as a grant this device never asked for.
      const mode = value.mode === undefined ? undefined : sessionMode(value.mode)
      if (mode !== undefined) synced.mode = mode
      if (!existing || !sameChat(existing, synced, entry.at))
        await db.transaction("rw", db.conversations, db.tombstones, async () => {
          await db.conversations.put({
            ...(await db.conversations.get(id)),
            ...synced,
            id,
            profileId,
            changedAt: entry.at,
          } as Conversation)
          await db.tombstones.delete(`chat:${id}`)
        })
      if (carriesSavedDraft(entry.value)) await adoptDraft(draftKey(id), entry.value.draftText)
      // A pick made on another device follows the session here, and out to the plugin.
      if (mode && mode !== existing?.mode) await adoptSessionMode(id, mode)
    }
  }
}

/** Drops tombstones the merged list now carries. */
async function settleChatTombstones(profileId: string, merged: Doc<SyncedValue>) {
  for (const tombstone of await chatTombstones()) {
    if (tombstone.profileId !== profileId) continue
    const id = tombstone.id.slice("chat:".length)
    if (merged[id]?.at === tombstone.deletedAt) await db.tombstones.delete(tombstone.id)
  }
}

/**
 * Merges the bot's chat list with its plugin's; the merged list, or undefined when the bot's server
 * didn't answer. Only the host read can say the bot is away — a local read that fails is this
 * device's problem and leaves the pass, rather than being blamed on the server.
 */
async function mergePluginChats(profile: Profile) {
  // The two features one merge reads: whether a saved draft may travel, and whether the plugin can lay
  // a room's marks back over the room they belong to. Without the second it may store a record but not
  // read one, so a room's pin stays on the device that made it, exactly as ADR 0157 has it.
  const [drafts, marks, reads] = await Promise.all([
    hasPluginFeature(profile, "draft_text"),
    hasPluginFeature(profile, "room_marks"),
    // Asked through `read-host`, which remembers the answer: a read of one of this bot's items is
    // sent only to a host that keeps read statuses at all.
    keepsReads(profile),
  ])
  const local = await localChats(profile.id, { drafts, marks })
  try {
    const merged = await mergeChatList(profile, local, AbortSignal.timeout(READ_TIMEOUT_MS))
    markResume("chats-merge-end", { requests: 1 })
    // The read statuses this bot's host keeps: a launch gives it the ones this device held and
    // takes back what the account's other devices read, once, beside the merge it already makes.
    if (reads) void seedReads(profile).catch(quietly(`Reading ${profile.name}'s statuses`))
    // A room the Host has retired is gone whatever clock this device marked it at: a deletion is a room
    // taken away, not a room with new marks, so it is nothing for a mark's clock to out-rank. Left in,
    // a mark made after the Host's disband would shadow the deletion on every merge and stand a row
    // here for a room nothing owns (ADR 0157; the earlier row carried no record that could).
    if (marks)
      for (const id of Object.keys(merged))
        if (merged[id].deleted && local[id]?.value?.roomMarks) delete local[id]
    return { local, merged }
  } catch (error) {
    noteFailure(`Syncing ${profile.name}'s chats`, error)
    return undefined
  }
}

async function fingerprint() {
  const [profiles, count, newest, tombstones, settings, shares] = await Promise.all([
    db.profiles.toArray(),
    db.conversations.count(),
    db.conversations.orderBy("changedAt").last(),
    db.tombstones.count(),
    getSettings(),
    db.missionShares.toArray(),
  ])
  const bots = profiles.map((p) => `${p.id}@${p.updatedAt}`).join(",")
  // The appearance clause is the record this device would write, not a list of fields read as bits:
  // one place says what crosses devices, so a member named there cannot be flattened to `1` here.
  const appearance = JSON.stringify(syncedAppearance(settings).appearance.value)
  return `${bots}|${count}@${newest?.changedAt ?? 0}|${tombstones}|${settings.onboarded}|${appearance}@${settings.appearanceAt ?? 0}|prompts@${settings.promptsAt ?? 0}|shares@${shares.length}@${Math.max(0, ...shares.map((share) => share.updatedAt))}`
}

let chatLane: Promise<void> | undefined
let accountLane: Promise<void> | undefined
/** Chat lists asked for again while their lane ran: every bot, or only those named. */
let againChats: "all" | Set<string> | undefined
let againAccount = false
/** When the account documents last completed, on this launch only, so a fresh launch reads them. */
let accountSyncedAt: number | undefined
/** The account documents' failure, for the completion that reports it and puts it in `state.error`. */
let accountError: string | undefined
let syncedFingerprint = ""
/** The merges still out, so a pass that takes over for one more doesn't ask a bot twice. */
const merging = new Map<string, Promise<Awaited<ReturnType<typeof mergePluginChats>>>>()

/**
 * The bots whose window the reader has opened: their merges apply every code session, however old.
 * Remembered for this launch only, because what the press brought in is on the device from then on.
 */
const openedWindows = new Set<string>()

/** What a request covers: the chat lists, and the account documents too. */
interface SyncAsk {
  chats: boolean
  account: boolean
}

/** The data key, when this device holds one: without it the account's documents can't be read. */
async function currentKey() {
  return state.vault === "unlocked" ? await localKey() : undefined
}

/** Marks chat lists for one more merge once the pass running now has finished. */
function againChatList(only?: Set<string>) {
  if (againChats === "all" || !only) againChats = "all"
  else if (againChats) for (const id of only) againChats.add(id)
  else againChats = new Set(only)
}

/** The bots the next pass covers, clearing the ask: every bot, or only those named. */
function takeAgainChats() {
  const only = againChats === "all" ? undefined : againChats
  againChats = undefined
  return only
}

/** One bot's merge, shared with a pass that asks for it while it's still out. */
function mergeOnce(profile: Profile) {
  const started = merging.get(profile.id)
  if (started) return started
  const work = mergePluginChats(profile).finally(() => merging.delete(profile.id))
  merging.set(profile.id, work)
  return work
}

/**
 * The chat lists: every bot's, merged side by side, and once more if anything asked for them while
 * this pass ran. Its failures stay here — a bot's server being away is `chatStores`' news, not the
 * account's.
 */
function startChatLane(only?: Set<string>) {
  if (chatLane) {
    againChatList(only)
    return chatLane
  }
  setState({ syncingChats: true })
  const run = async () => {
    for (let ids = only; ;) {
      await syncChatLists(ids)
      // What the merge pulled in isn't a change of this device's to push back.
      syncedFingerprint = await fingerprint()
      if (!againChats) break
      ids = takeAgainChats()
    }
  }
  chatLane = run()
    .catch(quietly("Syncing the chat lists"))
    .finally(() => {
      chatLane = undefined
      setState({ syncingChats: false })
      // Asked for in the breath between the loop ending and this: it still gets its pass.
      if (againChats) void startChatLane(takeAgainChats())
    })
  return chatLane
}

/**
 * The account documents, on their own lane so a slow or failing Netlify can't stand between a
 * return to the app and the chat lists. A bot the registry adds during the pass had no chat list
 * when the chat lane read its bots, so its own list is merged before this ends.
 */
function startAccountLane(key: CryptoKey | undefined) {
  if (accountLane) {
    againAccount = true
    return accountLane
  }
  setState({ syncingAccount: true })
  const run = async () => {
    for (;;) {
      const added = key ? await syncAccountDocs(key) : []
      if (key) accountSyncedAt = Date.now()
      if (added.length) await startChatLane(new Set(added))
      if (!againAccount) break
      againAccount = false
    }
  }
  accountLane = run()
    .catch((error) => {
      accountError = error instanceof Error ? error.message : "Sync failed"
    })
    .finally(() => {
      accountLane = undefined
      setState({ syncingAccount: false })
      if (againAccount) {
        againAccount = false
        void startAccountLane(key)
      }
    })
  return accountLane
}

/**
 * Runs what a request covers. `trigger` is set by a request that is a whole sync — a return to the
 * app, or a change made here — so the trace marks it once, and never for the chat-list-only asks a
 * stream's events make.
 */
async function requestSync(ask: SyncAsk, trigger?: SyncTrigger, only?: Set<string>) {
  if (trigger) markResume("sync-start")
  // A return inside the account documents' freshness reads the chat lists alone.
  const readsAccount =
    ask.account &&
    (!trigger ||
      syncsAccount({
        trigger,
        lastSyncedAt: accountSyncedAt,
        now: Date.now(),
        every: ACCOUNT_SYNC_MS,
      }))
  const key = await currentKey()
  // A lane that is free starts now and one that is running takes this for once more, so the ask
  // never becomes a second pass: it's the lane's own state, not a decision taken outside it.
  if (ask.chats) startChatLane(only)
  if (readsAccount) startAccountLane(key)
  await Promise.all([ask.chats ? chatLane : undefined, readsAccount ? accountLane : undefined])
  await finishSync(key, readsAccount)
  if (trigger) markResume("sync-end")
}

/** Reports a sync with nothing left running. A request still working reports its own. */
async function finishSync(key: CryptoKey | undefined, readDocuments: boolean) {
  if (chatLane || accountLane) return
  if (readDocuments) {
    const error = accountError
    accountError = undefined
    if (error) return setState({ error })
  }
  syncedFingerprint = await fingerprint()
  // Last synced is a whole sync's: a chat list merged on its own says nothing about the documents.
  if (!key || !readDocuments) return
  const syncedAt = Date.now()
  await saveSettings({ syncedAt })
  setState({ error: undefined, syncedAt })
}

/** Merges each bot's chat list with its plugin's: every bot's, or only those `only` names. */
async function syncChatLists(only?: Set<string>) {
  const seed = await pristineSeed()
  // Turned off: nothing checks on it. Without a key, Hermes keeps no session for our ids.
  const profiles = (await db.profiles.toArray()).filter(
    (p) => !p.disabled && p.apiKey && p.id !== seed?.id && (!only || only.has(p.id)),
  )
  // One group per server: bots on one server share its list, so they merge side by side and apply
  // in the order they were added, and a server that never answers holds up only its own bots.
  const groups = new Map<string, Profile[]>()
  for (const profile of profiles) {
    const members = groups.get(connectionKey(profile))
    if (members) members.push(profile)
    else groups.set(connectionKey(profile), [profile])
  }
  // What the rows say, written once the pass stops waiting rather than once per bot, and once more
  // for a bot that lands later: its rows are here, so it is no longer news that it was out.
  const stores = { ...state.chatStores }
  // The bots this pass heard, written in one go when it reports rather than once each: the write is
  // the pass's, so a live query over the bots re-runs once instead of once per row.
  const heard: Profile[] = []
  let reported = false
  const report = async (late: boolean) => {
    reported = true
    await markHeard(heard.splice(0))
    // Merged over what the state holds, since a later pass may have answered while this one waited.
    setState({ chatStores: { ...state.chatStores, ...stores } })
    // A merge that landed after the pass ended pulled rows in; they aren't ours to push back.
    if (late) syncedFingerprint = await fingerprint()
  }
  const passes = [...groups.values()].map(async (members) => {
    const merged = await Promise.all(members.map(mergeOnce))
    for (const [i, profile] of members.entries()) {
      const answer = merged[i] ? "plugin" : "unreachable"
      if (stores[profile.id] !== answer) stores[profile.id] = answer
      if (merged[i]) heard.push(profile)
      await applyChatList(profile, merged[i])
    }
    if (reported) await report(true)
  })
  // A bot still out after this is left to land on its own: the pass reports what answered.
  const settled = Promise.allSettled(passes).then((results) => {
    for (const result of results)
      if (result.status === "rejected") noteFailure("Applying the chat lists", result.reason)
  })
  // The pass holds the sync for `CHATS_MERGE_WAIT_MS` at most, whatever the bots' hosts are doing.
  await within(settled, CHATS_MERGE_WAIT_MS)
  if (!reported) await report(false)
}

/**
 * Notes that this device heard the pass's bots — the time a bot that is away says, and what a
 * screen's dot is read against. One write for the whole pass, and each bot kept to once a minute: a
 * pass a few seconds later would repaint every row it just merged. Never pushed back: `seenAt` is
 * this device's alone.
 */
async function markHeard(profiles: Profile[]) {
  const now = Date.now()
  const due = profiles.filter((bot) => !bot.seenAt || now - bot.seenAt >= HEARD_EVERY_MS)
  if (!due.length) return
  await db.profiles
    .where("id")
    .anyOf(due.map((bot) => bot.id))
    .modify({ seenAt: now })
}

/**
 * Applies one bot's answer: the rows the window keeps, then its tombstones. A device that has just
 * signed in to a long account must not fill with its oldest sessions first.
 */
async function applyChatList(
  profile: Profile,
  result: Awaited<ReturnType<typeof mergePluginChats>>,
) {
  if (!result) return
  const pull = mergeDocs(result.merged, result.local).pull
  const now = Date.now()
  const open = openedWindows.has(profile.id)
  // Asked only about the records the rule would otherwise hold: a primary-key read over the bot's
  // whole store on every merge would be the cost this change exists to remove, on the read side.
  const candidates = pull.filter(([id, entry]) => heldBack(id, entry, { now, open }))
  const known = candidates.length
    ? new Set(
        await db.conversations
          .where("id")
          .anyOf(candidates.map(([id]) => id))
          .primaryKeys(),
      )
    : undefined
  const { apply, held } = pullWindow(pull, { now, open, known })
  await applyChats(profile.id, apply)
  await settleChatTombstones(profile.id, result.merged)
  // What waits is the screen's to offer: written only when it moved, so a pass that held the same
  // count wakes no list.
  if ((state.heldChats[profile.id] ?? 0) !== held)
    setState({ heldChats: { ...state.heldChats, [profile.id]: held } })
}

/** The account documents: what every device shares, and the registry that names its bots. */
async function syncAccountDocs(key: CryptoKey) {
  await ensureInbox(key)
  // Bots, the appearance switches, the prompt library, the read statuses, the share links and the
  // coding choices are separate documents, so they go side by side; the registry read follows, since
  // it wants the inbox key.
  await Promise.all([
    syncBots(key),
    syncAppearance(key),
    syncPrompts(key),
    syncShares(key),
    syncCode(key),
  ])
  markResume("account-docs-end")
  const added = await pullRegistry()
  markResume("registry-end")
  return added
}

/**
 * Reads the registry, answering the bots it added; once a linked bot is in, the untouched seed bot
 * makes way for it.
 */
async function pullRegistry(): Promise<string[]> {
  // Looked for first: once linked bots are in, the seed is no longer the only bot.
  const seed = await pristineSeed()
  const known = new Set((await db.profiles.toArray()).map((profile) => profile.id))
  try {
    await syncRegistry()
    setState({ registryError: undefined })
  } catch (error) {
    setState({ registryError: error instanceof Error ? error.message : "Couldn't refresh bots" })
    return []
  }
  if (seed && (await db.profiles.filter((p) => Boolean(p.hostId)).count())) {
    await deleteProfile(seed.id, { remote: true })
  }
  return (await db.profiles.toArray()).map((profile) => profile.id).filter((id) => !known.has(id))
}

/** Reads the registry now, for screens that wait on a bot to link. */
export async function refreshBots() {
  if (state.vault !== "unlocked") return
  // A device holding the data key but not the inbox's copy can't open any bot record; the sync pass
  // stores it, but its failure only shows in Settings, which setup hides. Here it is the screen's.
  try {
    const key = await currentKey()
    if (key && !(await inboxKey())) await ensureInbox(key)
  } catch (error) {
    setState({ registryError: error instanceof Error ? error.message : "Couldn't open the inbox" })
    return
  }
  await pullRegistry()
}

/**
 * Merges the chat lists of these bots only, for a server whose plugin said its list changed. The
 * pass already sent its merge before that change, so one that is running takes this for once more.
 */
export function syncChatsOf(botIds: string[]): Promise<void> {
  return requestSync({ chats: true, account: false }, undefined, new Set(botIds))
}

/**
 * Opens the window for these bots and merges them again: the sessions the merge held are still on
 * their hosts, and the merge is what writes them. Answers whether every one of them did — a host that
 * is away answers nothing, and its rows stay where they were.
 */
export async function loadOlderChats(botIds: string[]): Promise<boolean> {
  for (const id of botIds) openedWindows.add(id)
  await requestSync({ chats: true, account: false }, undefined, new Set(botIds))
  return botIds.every((id) => state.chatStores[id] === "plugin")
}

/** A whole sync: the account documents and the chat lists, for a change made here, a sign-in, or
 * the Settings button. Never waits on how recently the documents were read. */
export function syncNow(): Promise<void> {
  return requestSync({ chats: true, account: true }, "full")
}

/**
 * A return to the app: the chat lists at once, and the account documents beside them only once
 * they're stale, so Netlify can't stand between the return and the chats. `onWake` asks for this
 * after a while away or when the network comes back; a flick away and back is left to the stream,
 * whose connection never closed.
 */
export function wakeSync(): Promise<void> {
  return requestSync({ chats: true, account: true }, "wake")
}

let started = false

/** Signs in from a GitHub redirect if there is one, then keeps this device in sync. */
export async function startSync() {
  if (started) return
  started = true
  const settings = await getSettings()
  setState({ syncedAt: settings.syncedAt })
  const onAccount = async (account: Account) => {
    setState({ account })
    // Another account's documents are read at once, throttle or no throttle.
    accountSyncedAt = undefined
    if (account.status !== "signed-in") return
    try {
      await refreshVault()
      void syncNow()
    } catch (error) {
      // A key already on this device keeps the app usable while the sync function is unreachable.
      const unlocked = Boolean(await localKey())
      setState({
        vault: unlocked ? "unlocked" : state.vault,
        error: error instanceof Error ? error.message : "Sync failed",
      })
    }
  }
  await onAccount(await loadAccount())
  if (state.account.status !== "unavailable") {
    watchAccount((account) => {
      const before = userId()
      const after = account.status === "signed-in" ? account.accountId : undefined
      // Token refreshes re-announce the same user; only a change of user matters here.
      if (before !== after) void onAccount(account)
    })
  }
  // Chat lists on the plugin need no account.
  void syncNow()

  let timer: number | undefined
  liveQuery(fingerprint).subscribe((value) => {
    if (value === syncedFingerprint) return
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void syncNow(), 1500)
  })
  onWake(() => void wakeSync())
  // A read waits `BATCH_MS` for the ones beside it, and the page can go before that: what is queued
  // is sent as the page is left, so a reader who opens a chat and leaves has cleared its dot elsewhere
  // (ADR 0254). A request that still loses its race is on this device, and the next launch's seed
  // carries it.
  window.addEventListener("pagehide", () => void flushReads())
}
