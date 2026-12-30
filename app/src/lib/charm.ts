/**
 * The Gots Charm on this phone: which one is paired, whether the bot lives there as a pet, a sync of
 * that bot over BLE, its charge, its log and its firmware (Android app only). The charm holds names
 * and pictures; an image passes through this phone on its way to it and is never kept here.
 */
import { BleClient, type BleDevice } from "@capacitor-community/bluetooth-le"
import { Capacitor, registerPlugin } from "@capacitor/core"
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { useSearchParams } from "react-router"
import { useLiveQuery } from "dexie-react-hooks"

import { BOT_MOODS, DEFAULT_MOOD, botImage, type BotMood } from "@/components/bots"
import { findBot } from "@/components/bot"
import { botName } from "@/lib/bot-name"
import { hasServer, serverConfig } from "@/lib/connection"
import {
  forgetTakeRead,
  getSettings,
  keepTakeRead,
  listProfiles,
  takeRead,
  type Profile,
} from "@/lib/db"
import type { PluginServer } from "@/lib/features"
import { CHARM_POLL_MS } from "@/lib/freshness"
import {
  getCharmFirmware,
  type CharmFirmware,
  type HermesConfig,
  hostAnswered,
  postTake,
} from "@/lib/hermes"
import { useHostRecord, type HostRoute } from "@/lib/host-record"
import { isNative } from "@/lib/platform"
import { quietly } from "@/lib/report"
import { registryId } from "@/lib/registry"
import { onReturn } from "@/lib/wake"

import { charmBotId, charmButtons } from "./charm-alert.ts"
import { charmShown } from "./charm-feature.ts"
import {
  type CharmRefusal,
  type FirmwareProgress,
  probeVersion,
  uploadFirmware,
  type UploadOptions,
} from "./charm-firmware.ts"
import { drain, drainSince } from "./charm-log.ts"
import { oneAtATime } from "./charm-queue.ts"
import { readFailed, refusalWords, type CharmRead, type CharmRunning } from "./charm-words.ts"
import {
  CHARM_AUDIO,
  CHARM_CONTROL,
  CHARM_DATA,
  CHARM_SERVICE,
  CHARM_STATUS,
  CharmCode,
  CharmUpdateState,
  batteryMessage,
  busyFill,
  firmwareMessage,
  hexBytes,
  logMessage,
  logSinceMessage,
  logTailMessage,
  parseBattery,
  parseFirmware,
  parseFrames,
  parseLogPage,
  parseLogSince,
  parseStatus,
  parseUpdateStatus,
  rgb565,
  updateStatusMessage,
  type CharmAlertAction,
  type CharmBattery,
  type CharmFrames,
  type CharmLogRow,
  type CharmLogSincePage,
  type CharmBatterySeen,
  type CharmBot,
  type CharmPetChoice,
  type CharmPose,
  type CharmStatus,
  type CharmUpdateStatus,
} from "./charm-protocol.ts"
import { type CharmWake, wakeMessage } from "./charm-protocol.ts"
import {
  CharmRefused,
  syncCharm,
  syncSources,
  withLink,
  type CharmTransport,
  type ClockMemo,
  type SyncProgress,
  type SyncOptions,
} from "./charm-sync.ts"
import {
  drainTake,
  takeBotOf,
  type TakeAnswer,
  type TakePlaces,
  type TakeRun,
  type Take,
} from "./takes.ts"

export interface PairedCharm {
  deviceId: string
  name: string
  /** When the last sync finished, and how many bots it left on the charm. */
  syncedAt?: number
  syncedBots?: number
  /** Pet mode: which bot lives on the charm, and whether it does at all. Off until set. */
  pet?: CharmPetChoice
  /** The glass's own settings, as the reader last chose them here. */
  wake?: CharmWake
  /**
   * The last battery reading the charm gave, and when it gave it: a percentage with no age would be
   * read as the charge right now, and a read taken a day ago is not that.
   */
  battery?: CharmBatterySeen
}

const KEY = "gots.charm"

/** The native sender's registration name, as `MainActivity` registers it. */
const CHARM_PLUGIN = "Charm"

/**
 * The moments a charm draws, as `docs/PROTOCOL.md` names them and the plugin reads them: only the
 * ones that need an action from the reader. A finished run asks for nothing, so it draws no alert.
 */
export type CharmReason = "question" | "approval"

interface CharmBridge {
  save(options: { deviceId: string }): Promise<void>
  forget(): Promise<void>
  alert(options: {
    /** The id the charm holds the bot by, which is what the alert names on the wire. */
    botId: string
    /** The bot's character, whose `curious` art the phone draws the card's face from. */
    character: string
    reason: CharmReason
    subject: string
    /** The words the notice carries: the same title and body the tray entry shows. */
    title: string
    body: string
    /** The buttons the notice draws, at most two: the same labels and ids the tray's own press has. */
    actions: CharmAlertAction[]
  }): Promise<void>
  clear(options: { subject: string }): Promise<void>
}

const Charm = registerPlugin<CharmBridge>(CHARM_PLUGIN)

/** Only the Android app carries the plugin: a browser has no radio and no sender behind it. */
const charmBridge = () => isNative() && Capacitor.isPluginAvailable(CHARM_PLUGIN)

/** The charm draws its picture in a box half the 466 px screen wide. */
export const CHARM_PICTURE_PX = 233
const JPEG_QUALITY = 0.85
const ACCENT = "#7b7d7b"
const ANSWER_MS = 10_000
/** How long the charm may take to notify one window of a capture's frames before it has stopped. */
const WINDOW_MS = 5_000

let paired: PairedCharm | null = read()

/** The last clock a charm kept from this phone, so one errand's run of links writes it once. */
const clockGiven: ClockMemo = { at: Number.NEGATIVE_INFINITY }
const listeners = new Set<() => void>()

function read(): PairedCharm | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "null") as PairedCharm | null
    return value && typeof value.deviceId === "string" ? value : null
  } catch {
    return null
  }
}

function write(next: PairedCharm | null) {
  paired = next
  if (next) localStorage.setItem(KEY, JSON.stringify(next))
  else localStorage.removeItem(KEY)
  for (const listener of listeners) listener()
}

export function usePairedCharm(): PairedCharm | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => paired,
  )
}

/**
 * Whether this app draws the Charm at all — the rule in `charm-feature.ts`, answered for a screen:
 * the Android app with Developer's Charm switch on. `undefined` until the settings have been read, so
 * a reader can wait rather than decide on a frame that has no answer yet: a row drawn there would
 * flicker in later, and a door decided there would bounce the visit that had just arrived.
 */
export function useCharmEnabled(): boolean | undefined {
  const settings = useLiveQuery(getSettings, [])
  if (settings === undefined) return undefined
  return charmShown(charmAvailable(), settings.charm)
}

/** What the Firmware row's facts are read from: the charm's own answers, and nothing of the host's. */
export interface CharmFirmwareApi {
  /** Where the charm's download has got to, asked again after a write or while one runs. */
  updateStatus(): Promise<CharmUpdateStatus>
  /**
   * The build it runs and where its download has got to, off one link: what opening the row asks,
   * since the charm holds one connection and two asks would be two of them.
   */
  snapshot(): Promise<CharmFirmwareSnapshot>
}

/** The radio the firmware's facts are read with, when nothing stands in for it. */
export const FIRMWARE_RADIO: CharmFirmwareApi = {
  updateStatus: charmUpdateStatus,
  snapshot: charmFirmwareSnapshot,
}

/**
 * What the Firmware row is drawn from: the build the charm says it runs, the package's own record of
 * what its host publishes, and where this charm's download has got to. The row draws these rather
 * than reading them, so wherever on the page it stands it asks the charm nothing.
 */
export interface CharmFirmwareFacts {
  /** The charm's own answer about the build it runs. */
  running: CharmRunning
  /** The version the host publishes, where it answered with one. */
  published?: string
  /** Whether the host's read is over: nothing published is its refusal, not a wait. */
  answered: boolean
  /** The host's own sentence where its read was refused, or null where it answered. */
  checkSaid: string | null
  /** The charm's download, as it last answered. */
  update: CharmRead<CharmUpdateStatus>
  /** The download asked again, since a write the charm kept may have moved it. */
  read: () => Promise<CharmUpdateStatus | undefined>
}

/**
 * The firmware's facts, read in one place: the page reads them, and the row drawing them asks
 * nothing of the charm. A poll in each of two rows would put two asks on one link, so this is asked
 * once by the page and the facts ride down to the row — a section with a poll of its own is how two
 * asks reach one link.
 */
export function useCharmFirmware(
  /** The radio to ask, or null where no charm is paired and there is nothing to ask. */
  api: CharmFirmwareApi | null = FIRMWARE_RADIO,
  /** The bot whose host publishes the firmware: the row's read of it is that host's record. */
  profile: PluginServer,
): CharmFirmwareFacts {
  const [update, setUpdate] = useState<CharmRead<CharmUpdateStatus>>({ state: "reading" })
  /** Which build the charm runs, as its own answer says. */
  const [running, setRunning] = useState<CharmRunning>({ state: "reading" })
  const [watching, setWatching] = useState(false)
  /**
   * What the host says `latest` holds, as one of its own records: read when the row opens, kept for
   * its next open, and read again when a merge may have moved the tag. A plugin older than the route
   * answers nothing, and the row says it couldn't check.
   */
  const firmware = useHostRecord(api ? profile : undefined, PUBLISHED_FIRMWARE, undefined)
  const seen = firmware.value
  const published = seen?.state === "published" ? seen.firmware : undefined

  /**
   * Where the charm's download has got to, asked when the row opens and again after each write. A
   * failed ask keeps what an earlier one found — the charm is out of reach, not empty — and says why,
   * since refused, disconnected and timed out are three facts rather than one silence.
   */
  const read = useCallback(
    () =>
      api
        ? api.updateStatus().then(
            (value) => {
              setUpdate({ state: "read", value })
              return value
            },
            (reason: unknown) => {
              quietly("reading the charm's download")(reason)
              setUpdate(readFailed)
              return undefined
            },
          )
        : Promise.resolve(undefined),
    [api],
  )

  /**
   * The charm's own answers when the row opens, off one link: a firmware that can't say its version
   * stays unsaid rather than guessed, and a link that never opened is its own fact. What the
   * package publishes is the host's record above, read alongside it.
   */
  useEffect(() => {
    if (!api) return
    void api.snapshot().then(
      (found) => {
        setRunning(
          found.version === null ? { state: "too-old" } : { state: "says", version: found.version },
        )
        // A download already running when the row opens is followed to its end, as one it started was.
        if (found.update) setUpdate({ state: "read", value: found.update })
        else setUpdate(readFailed)
        if (found.update?.state === CharmUpdateState.Downloading) setWatching(true)
      },
      (reason: unknown) => {
        // The link did not open, so neither answer came back: each fact says so in its own way.
        quietly("reading the charm's firmware")(reason)
        setRunning({ state: "unreachable" })
        setUpdate(readFailed)
      },
    )
  }, [api])

  // A download that is running is asked where it has got to until it stops running.
  useEffect(() => {
    if (!api || !watching) return
    const radio = api
    let live = true
    const timer = setInterval(() => {
      void radio
        .updateStatus()
        .then((next) => {
          if (!live) return
          setUpdate({ state: "read", value: next })
          if (next.state !== CharmUpdateState.Downloading) setWatching(false)
        })
        .catch((reason: unknown) => {
          if (!live) return
          // The charm stopped answering: the poll ends, and what it last said is still what it said.
          quietly("reading the charm's download")(reason)
          setUpdate((before) => readFailed(before))
          setWatching(false)
        })
    }, CHARM_POLL_MS)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [watching, api])

  return {
    running,
    published: published?.version,
    answered: firmware.settled,
    checkSaid: seen?.state === "refused" ? seen.said : null,
    update,
    read,
  }
}

/**
 * The update screen's Done hands the charm's page one sync through `?sync=1`: a build just landed,
 * so the bot and the pet are owed again. The parameter is cleared with a
 * replace before the sync runs and the run goes through a ref, so a redraw finds nothing to read.
 *
 * `busy` is what keeps the return from being a promise nobody keeps: a page already sending drops a
 * second send, so this waits with the parameter still in the URL rather than run one into the void.
 */
export function useReturnSync({
  ready,
  busy = false,
  onSync,
}: {
  ready: boolean
  /** Whether the page is running something of its own: the sync it would start would be dropped. */
  busy?: boolean
  onSync: () => void
}) {
  const [params, setParams] = useSearchParams()
  const returned = params.get("sync") === "1"
  const ran = useRef(false)
  useEffect(() => {
    if (!ready || busy || !returned || ran.current) return
    ran.current = true
    // Cleared before the run: the parameter still in the URL when this page redraws would be a
    // second return, and the sync would go twice. Only this parameter goes — the address may carry
    // something else, and a return is not a reason to drop what the reader arrived with.
    const left = new URLSearchParams(params)
    left.delete("sync")
    setParams(left, { replace: true })
    onSync()
  }, [ready, busy, returned, onSync, setParams, params])
}

/** Only the Android app has a radio to reach the charm with. */
export const charmAvailable = () => isNative()

let initialized = false
async function ready() {
  if (initialized) return
  // The charm is found by its service UUID; the scan is never used for location.
  await BleClient.initialize({ androidNeverForLocation: true })
  initialized = true
  if (!(await BleClient.isEnabled())) await BleClient.requestEnable()
}

/** Shows the system's device picker, filtered to charms, and keeps the one chosen. */
export async function pairCharm(): Promise<PairedCharm> {
  await ready()
  const device: BleDevice = await BleClient.requestDevice({
    services: [CHARM_SERVICE],
    optionalServices: [CHARM_SERVICE],
  })
  // Bonding asks for the passkey the charm shows; once bonded, later syncs need nothing. Pairing
  // runs no op of its own, so this link carries the bond — and the clock every link carries.
  await withLink(
    () => openTransport(device.deviceId),
    async () => {},
    { clock: clockGiven },
  )
  const next = { deviceId: device.deviceId, name: device.name ?? "Gots Charm" }
  write(next)
  await keepCharm(next.deviceId)
  return next
}

/**
 * The phone is told which charm to write to, so a push can reach it with the app closed: the page's
 * own store is a WebView's, and nothing native reads it. Every failure is quiet — a charm that is
 * paired and won't be written to is still a charm the reader paired.
 */
async function keepCharm(deviceId: string) {
  if (!charmBridge()) return
  await Charm.save({ deviceId }).catch(quietly("saving the charm on the phone"))
}

export function forgetCharm() {
  write(null)
  if (charmBridge()) void Charm.forget().catch(quietly("forgetting the charm on the phone"))
}

/**
 * The bot settled: the alert keyed by this session goes, and the charm goes back to its carousel.
 *
 * Asked where the reader answers a prompt, because the account's own clear fan-out skips the device
 * that answered (`plugin/push.py`). A page with no session, a phone with no charm paired and an app
 * with no plugin behind it all ask nothing — the charm is already where this would leave it.
 */
export function clearCharm(session: string | null | undefined) {
  const subject = session?.trim()
  if (!subject || !charmBridge()) return
  void Charm.clear({ subject }).catch(quietly("clearing the charm's alert"))
}

/** Turns pet mode on or off, or changes the bot that is the pet. The next sync carries it over. */
export function setCharmPet(pet: CharmPetChoice) {
  if (paired) write({ ...paired, pet })
}

/**
 * A bot's charm picture: one pose on black, as a square JPEG for the round screen. The quality is
 * the caller's where the picture has a bound of its own — an alert's face is 32 KB and a bot's
 * picture is 200 KB — and the app's own everywhere else.
 */
export async function charmPicture(
  botId: string,
  mood: BotMood = DEFAULT_MOOD,
  px = CHARM_PICTURE_PX,
  quality = JPEG_QUALITY,
): Promise<Uint8Array> {
  const image = new Image()
  image.src = botImage(findBot(botId), mood)
  await image.decode()
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = px
  const context = canvas.getContext("2d")
  if (!context) throw new Error("Couldn't draw the bot's picture")
  context.fillStyle = "#000"
  context.fillRect(0, 0, px, px)
  // Leave a margin so the round screen never clips the character.
  const inset = Math.round(px * 0.06)
  context.drawImage(image, inset, inset, px - 2 * inset, px - 2 * inset)
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", quality),
  )
  if (!blob) throw new Error("Couldn't make the bot's picture")
  return new Uint8Array(await blob.arrayBuffer())
}

// The pictures are the character's, so they never go stale and one set serves every sync.
const poseSets = new Map<string, Promise<CharmPose[]>>()

/**
 * The pet's pictures: one for each mood the app draws. A mood with no art of its own is left to the
 * charm's fallbacks, which is why hungry, sad and the rest are not sent.
 */
export function charmPoses(botId: string): Promise<CharmPose[]> {
  const known = poseSets.get(botId)
  if (known) return known
  const set = Promise.all(
    BOT_MOODS.map(async ({ id }) => ({ mood: id, image: await charmPicture(botId, id) })),
  )
  poseSets.set(botId, set)
  return set
}

/**
 * The id a bot's charm entry carries. The registry's when it answers — that is the id a push names
 * and an alert is matched against — and the bot's own when it doesn't, because a charm sync must
 * not fail because the registry is away: the bots still sync, under the id they had before.
 */
async function charmIdFor(bot: Profile): Promise<string> {
  const held = await registryId(bot).catch(() => undefined)
  return charmBotId(bot.id, held)
}

/** What the charm gets for this phone's one bot: a name and two pictures. */
export async function charmBot(profile: Profile): Promise<CharmBot> {
  // The two pictures a bot announces: the face the carousel draws and the one an alert draws, which
  // is `curious` — "Waiting on you" in the app's moods.
  const [image, waiting] = await Promise.all([
    charmPicture(profile.botId, DEFAULT_MOOD),
    charmPicture(profile.botId, "curious"),
  ])
  return {
    // The id a push names, so an alert for this bot matches the entry the charm holds.
    id: await charmIdFor(profile),
    name: botName(profile),
    accent: rgb565(ACCENT),
    image,
    waiting,
  }
}

/** The BLE side of a sync: control writes answered by status notifications, in order. */
interface CharmLink extends CharmTransport {
  /** Writes one control message and answers the notification with the bytes the charm sent. */
  ask(message: Uint8Array): Promise<DataView>
  /** The next window of a capture's frames, as the audio characteristic notifies them. */
  frames(): Promise<CharmFrames>
  /** The charm's refusal of a data write just made, latched from its Busy notice and read once. */
  refusal(): CharmRefusal | null
  close(): Promise<void>
}

async function openTransport(deviceId: string): Promise<CharmLink> {
  let pending: { resolve: (answer: DataView) => void; reject: (e: Error) => void } | null = null
  let dropped = false
  let latched: CharmRefusal | null = null
  /**
   * The windows of a capture's frames, as they arrive: the charm sends them ahead of the ack that
   * moves its window, so what the drain has not asked for yet waits here rather than being lost.
   */
  const windows: CharmFrames[] = []
  let wanting: { resolve: (window: CharmFrames) => void; reject: (error: Error) => void } | null =
    null
  await BleClient.connect(deviceId, () => {
    dropped = true
    pending?.reject(new Error("The charm went out of reach"))
    pending = null
    wanting?.reject(new Error("The charm went out of reach"))
    wanting = null
  })
  const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  try {
    // Already bonded resolves at once; a charm that lost its bond asks for the passkey again.
    await BleClient.createBond(deviceId, { timeout: 60_000 })
    await BleClient.startNotifications(deviceId, CHARM_SERVICE, CHARM_STATUS, (answer) => {
      // A `Busy` for op 0 is the charm refusing the data write just made, whether or not an ask
      // is waiting. The notice's extra, when it carries one, is the fill's offset — where the
      // charm is waiting for the image to resume — and a charm from before the fix sends the
      // four bytes alone, which reads as a fill of null.
      if (
        answer.byteLength >= 3 &&
        answer.getUint8(1) === CharmCode.Busy &&
        answer.getUint8(2) === 0
      )
        latched = { fill: busyFill(answer) }
      const waiting = pending
      pending = null
      waiting?.resolve(answer)
    })
  } catch (error) {
    await BleClient.disconnect(deviceId).catch(() => {})
    throw error
  }
  const mtu = await BleClient.getMtu(deviceId).catch(() => 23)
  /**
   * The captures' characteristic, which only a charm with the take block has. It is subscribed on
   * the first `frames()` ask rather than at link-up, so a battery read or a toggle never pays for a
   * block it does not use; a charm older than the block answers that ask with its refusal, which is
   * the drain's to see rather than a silence swallowed here. A notification the parser cannot read
   * is dropped — the next window's `firstSeq` names the gap, and the drain asks again from what it
   * holds.
   */
  let listening: Promise<void> | undefined
  const listen = () => {
    listening ??= BleClient.startNotifications(deviceId, CHARM_SERVICE, CHARM_AUDIO, (bytes) => {
      const window = parseFrames(bytes)
      if (!window) return
      const waiting = wanting
      wanting = null
      if (waiting) waiting.resolve(window)
      else windows.push(window)
    }).catch((error) => {
      // A refused or dropped subscription is the ask's failure, not the link's: the next ask tries
      // again, and a drain whose charm has no capture block is the one that hears about it.
      listening = undefined
      throw error instanceof Error ? error : new Error(String(error))
    })
    return listening
  }
  const ask = (message: Uint8Array) => {
    if (dropped) return Promise.reject(new Error("The charm went out of reach"))
    return new Promise<DataView>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending = null
        reject(new Error("The charm stopped answering"))
      }, ANSWER_MS)
      pending = {
        resolve: (answer) => (clearTimeout(timer), resolve(answer)),
        reject: (e) => (clearTimeout(timer), reject(e)),
      }
      BleClient.write(deviceId, CHARM_SERVICE, CHARM_CONTROL, view(message)).catch((error) => {
        pending = null
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      })
    })
  }
  return {
    mtu,
    // A sync's answers are a status and nothing more; a network ask's answer carries its own extra.
    control: async (message) => parseStatus(await ask(message)),
    ask,
    async frames() {
      await listen()
      const queued = windows.shift()
      if (queued) return queued
      if (dropped) throw new Error("The charm went out of reach")
      return new Promise<CharmFrames>((resolve, reject) => {
        // The charm sends a window in a burst, so silence is a charm that stopped rather than one
        // still thinking: a recording owns the link, and a drain waits it out on the next visit.
        const timer = setTimeout(() => {
          wanting = null
          reject(new Error("The charm stopped sending the capture"))
        }, WINDOW_MS)
        wanting = {
          resolve: (window) => (clearTimeout(timer), resolve(window)),
          reject: (error) => (clearTimeout(timer), reject(error)),
        }
      })
    },
    refusal() {
      const was = latched
      latched = null
      return was
    },
    data(chunk) {
      return BleClient.writeWithoutResponse(deviceId, CHARM_SERVICE, CHARM_DATA, view(chunk))
    },
    async close() {
      await BleClient.stopNotifications(deviceId, CHARM_SERVICE, CHARM_STATUS).catch(() => {})
      await BleClient.stopNotifications(deviceId, CHARM_SERVICE, CHARM_AUDIO).catch(() => {})
      await BleClient.disconnect(deviceId).catch(() => {})
    },
  }
}

/** Sends this phone's one bot to the paired charm; the charm keeps it with the phone away. */
export async function syncToCharm(
  bot: CharmBot,
  onProgress?: (progress: SyncProgress) => void,
  options: SyncOptions = {},
): Promise<SyncProgress> {
  const charm = paired
  if (!charm) throw new Error("No charm paired")
  return withCharm(async (link) => {
    const result = await syncCharm(link, syncSources(bot), onProgress, options)
    if (paired?.deviceId === charm.deviceId) {
      write({ ...paired, syncedAt: Date.now(), syncedBots: result.total })
      // Said again after every sync: the page's store and the phone's can part ways (an app's data
      // cleared, a charm forgotten in Android's Bluetooth settings) and the next push must still
      // find the charm this sync just reached.
      await keepCharm(charm.deviceId)
    }
    return result
  })
}

/**
 * One control ask on a link the caller already holds: the write, and its answer read as a status
 * and its bytes. A caller with two messages asks both here rather than opening a second link.
 */
async function askOn(link: CharmLink, message: Uint8Array) {
  const bytes = await link.ask(message)
  return { status: parseStatus(bytes), bytes }
}

/**
 * One control ask on a link of its own: pair-connect, write the one op, read its answer, close. The
 * network ops are each a single write, so each gets its own link rather than holding one open the
 * way a sync does.
 */
async function askCharm(message: Uint8Array): Promise<{ status: CharmStatus; bytes: DataView }> {
  return withCharm((link) => askOn(link, message))
}

/**
 * Arms or releases the charm's copy of its log, answering whether the charm is keeping one now. The
 * ask is the only thing that arms it: a window opens at this write and closes by itself a minute after
 * this phone leaves the link, so a page that closes does not have to be trusted to close it.
 */
export async function setCharmLog(on: boolean): Promise<boolean> {
  const { status, bytes } = await askCharm(logMessage(on))
  if (status.code !== CharmCode.Ok) throw new CharmRefused(status.code)
  return bytes.byteLength > 5 ? bytes.getUint8(5) === 1 : on
}

/**
 * The charm's log, oldest row first, as the ring wrapped it: one link for the whole drain, since a
 * full ring read a page per link is a dozen connect-and-close cycles, and the charm's own log keeps
 * filling while they run. `drain` decides where each ask counts from and where the ring ends.
 */
export async function charmLog(): Promise<CharmLogRow[]> {
  return withCharm((link) =>
    drain(async (from) => {
      const bytes = await link.ask(logTailMessage(from))
      const status = parseStatus(bytes)
      if (status.code !== CharmCode.Ok) throw new CharmRefused(status.code)
      const answered = parseLogPage(bytes)
      if (!answered) throw new Error("The charm's log answer was too short")
      return answered
    }),
  )
}

/**
 * The charm's log from a row this phone already holds: the pages carrying the rows after `from`, on
 * one link for the whole read. Null is a charm older than the op, which answers `BadMessage` to the
 * first ask and has no book to keep; any other refusal is thrown as every other read throws one, and
 * `drainSince` decides where each ask counts from and where the ring ends.
 */
export async function charmLogSince(from: number): Promise<CharmLogSincePage[] | null> {
  return withCharm((link) =>
    drainSince(async (at) => {
      const bytes = await link.ask(logSinceMessage(at))
      const status = parseStatus(bytes)
      if (status.code === CharmCode.BadMessage) return null
      if (status.code !== CharmCode.Ok) throw new CharmRefused(status.code)
      const answered = parseLogSince(bytes)
      if (!answered) throw new Error("The charm's log answer was too short")
      return answered
    }, from),
  )
}

/** Where the charm's firmware download has got to. */
export async function charmUpdateStatus(): Promise<CharmUpdateStatus> {
  const { status, bytes } = await askCharm(updateStatusMessage())
  if (status.code !== CharmCode.Ok) throw new CharmRefused(status.code)
  const update = parseUpdateStatus(bytes)
  if (!update) throw new Error("The charm's update answer was too short")
  return update
}

/**
 * The charm's two firmware answers as one read: the build it runs and where its download has got
 * to, over a link opened once. The charm holds one connection at a time, so a caller wanting both —
 * the row that draws them — costs one link rather than two.
 */
export interface CharmFirmwareSnapshot {
  /** The build the charm says it runs; null for a firmware too old to have the ask. */
  version: string | null
  /** Where its download has got to, or null for a charm that refused the ask. */
  update: CharmUpdateStatus | null
}

/**
 * Both answers, on one link. A refusal of the download's ask is the charm's own answer and ends
 * that read, not the whole one: a firmware too old to know `UpdateStatus` is exactly the one to
 * offer an update, and its refusal must not take the build it just said with it. A link that does
 * not open, or goes under the second write, still fails the whole read — the charm is out of reach,
 * which is one fact about both answers rather than two.
 */
export async function charmFirmwareSnapshot(): Promise<CharmFirmwareSnapshot> {
  return withCharm(async (link) => {
    const version = parseFirmware((await askOn(link, firmwareMessage())).bytes)
    const download = await askOn(link, updateStatusMessage())
    if (download.status.code !== CharmCode.Ok) return { version, update: null }
    return { version, update: parseUpdateStatus(download.bytes) }
  })
}

/**
 * Which firmware the charm runs, like `0.1.0`, or null for a charm whose own firmware predates the
 * ask. Null is a charm to offer its first update by cable, not a failure to draw.
 */
export async function charmFirmwareVersion(): Promise<string | null> {
  const { bytes } = await askCharm(firmwareMessage())
  return parseFirmware(bytes)
}

/**
 * Sends the charm a whole firmware image over one link — the begin, every byte, the end — and
 * answers where it got to. One link for the lot, as a sync holds one for its duration: a megabyte
 * is minutes, and every answer rides on the same notification queue.
 */
export async function uploadCharmFirmware(
  image: Uint8Array,
  sha256Hex: string,
  onProgress?: (progress: FirmwareProgress) => void,
  options: UploadOptions = {},
): Promise<FirmwareProgress> {
  // Read here, so a hash that is not one is refused before a connection is opened.
  const sha256 = hexBytes(sha256Hex)
  return withCharm(async (link) => {
    // Which wire the charm speaks, asked once per attempt: a charm still on the last version takes
    // this image in that version, and its four payloads never changed — only the leading byte has.
    const version = await probeVersion(link)
    return uploadFirmware(link, image, sha256, onProgress, { ...options, version })
  })
}

/**
 * What the host says about the firmware GitHub Packages publishes as `latest`: the package's own
 * answer, or the sentence it refused with. The charm cannot reach a registry that asks for a token,
 * so which image exists is a thing the phone asks the server it already talks to; a refusal — no
 * package yet, a token without `read:packages` — is that host's answer too, in its own words.
 */
export type PublishedFirmware =
  { state: "published"; firmware: CharmFirmware } | { state: "refused"; said: string }

/**
 * The published firmware as one of the host's own records: read when the row opens, kept for its
 * next open, and read again when a merge may have moved the tag. The plugin advertises the route as
 * `charm_firmware`, so a host older than it offers no published version at all.
 */
export const PUBLISHED_FIRMWARE: HostRoute<PublishedFirmware | undefined> = {
  feature: "charm_firmware",
  label: "the published charm firmware",
  read: async (server, signal) => {
    try {
      return { state: "published", firmware: await getCharmFirmware(server, signal) }
    } catch (error) {
      // A read that ran out of time never reached an answer: the record's own failed state says
      // that, rather than the row drawing a timeout as the host's refusal.
      if (error instanceof DOMException) throw error
      return { state: "refused", said: said(error) }
    }
  },
}

/** A host's sentence about a read it refused, or the one line that stands in for a bare throw. */
const said = (error: unknown) =>
  error instanceof Error && error.message ? error.message : "The host couldn't be read."

/**
 * The host a charm's firmware is read from: the row's own bot, since a charm's firmware is one
 * host's answer — the one that holds the registry token.
 */
export function hostForActiveBot(profile: PluginServer): HermesConfig {
  if (!hasServer(profile))
    throw new Error("Add a bot first: the charm's firmware is published on its host.")
  return serverConfig(profile)
}

/** What a test alert is keyed by: no session's, so it clears only when the reader dismisses it. */
export const TEST_ALERT_SUBJECT = "test-alert"

/** The two moments a charm can be made to draw, as its card's own words. */
export type TestAlertReason = "approval" | "question"

/**
 * Settings → Charm's test row, and Developer's Charm tests: one of the two moments, for the first
 * bot the charm holds, written the way a push writes it.
 *
 * The words are the ones a real notice carries — an approval's title, body and its pair of buttons
 * (`LABELS` in `plugin/answers.py`), and a question's, which carries none — so what the charm draws
 * for a test is what it draws for a push.
 */
export async function sendTestAlert(bot: Profile, reason: TestAlertReason = "approval") {
  if (!charmBridge()) throw new Error("A test alert needs the Android app")
  const approval = reason === "approval"
  await Charm.alert({
    botId: await charmIdFor(bot),
    // The character's own art, which the phone draws the card's face from with the app closed.
    character: bot.botId,
    reason,
    subject: `${TEST_ALERT_SUBJECT}-${reason}`,
    title: approval ? "Test alert" : "Nova has a question",
    body: approval
      ? "Waiting for your approval"
      : "Which region should the migration run in, eu-west or us-east?",
    // An approval's notice carries the pair the tray draws, so the charm draws and answers through
    // the buttons a real push draws; a question's carries none, so the card draws only the handoff.
    actions: approval
      ? charmButtons([{ label: "Allow once" }, { label: "Deny" }])
      : charmButtons([]),
  })
}

/**
 * The glass's own settings, sent at once in a connection of their own rather than saved up for a
 * sync — a switch that waited for the next sync would look broken until the reader synced. The
 * phone's copy is written first so the switch stays where the reader put it; the send's failure is
 * the row's to say, and a second tap on the switch tries again.
 */
export async function setCharmWake(wake: CharmWake): Promise<void> {
  if (paired) write({ ...paired, wake })
  const { status } = await askCharm(wakeMessage(wake)).catch(rethrowOlderFirmware)
  if (status.code !== CharmCode.Ok) throw new Error(refusalWords(status.code))
}

/** Asks the charm what its battery is, and keeps the answer with its age. */
export async function readCharmBattery(): Promise<CharmBattery | undefined> {
  const { status, bytes } = await askCharm(batteryMessage()).catch(rethrowOlderFirmware)
  if (status.code !== CharmCode.Ok) throw new Error(refusalWords(status.code))
  const reading = parseBattery(bytes)
  if (reading && paired) write({ ...paired, battery: { ...reading, at: Date.now() } })
  return reading ?? undefined
}

/** A charm that does not know the op is a charm whose firmware is older than this app. */
function rethrowOlderFirmware(error: unknown): never {
  if (error instanceof CharmRefused) throw new Error(refusalWords(error.code))
  throw error
}

/**
 * Where a drain keeps the frames it has read but not posted: the device's own row per capture, so a
 * phone that stops mid-take resumes at the frame it got to instead of reading the capture again.
 */
const takePlaces: TakePlaces = {
  held: takeRead,
  keep: keepTakeRead,
  forget: forgetTakeRead,
}

/**
 * One take to the bot that reads its day, as the drain reads an answer: `hermes.ts` sends it through
 * the one request path, and a host that answered and said no is that answer rather than a failed
 * call — so the drain leaves the take on the charm instead of retrying what the host refused.
 */
async function postToBot(host: HermesConfig, take: Take): Promise<TakeAnswer> {
  try {
    await postTake(host, take)
    return "heard"
  } catch (error) {
    if (hostAnswered(error)) return "refused"
    throw error
  }
}

/**
 * The captures the charm is holding, taken and posted. Null when there is nothing to take them
 * with — no radio, no charm paired, no bot with a host — so a browser asks nothing and a phone with
 * no charm does no work.
 */
async function drainCharmTake(): Promise<TakeRun | null> {
  if (!charmAvailable() || !paired) return null
  // The bot Settings → Charm names is the one whose host the day note reads, so it is the one a
  // capture is filed on: the bot in focus would file days the note never draws.
  const bot = takeBotOf(await listProfiles(), await getSettings())
  if (!bot || !hasServer(bot)) return null
  const host = serverConfig(bot)
  // The post goes through the network log like every other call to a bot's host.
  return withCharm((link) => drainTake(link, (take) => postToBot(host, take), takePlaces))
}

/**
 * The capture the app takes when it opens, as `main.tsx` asks for it: a take spoken on a walk waits
 * on the charm until the phone is next near it. It asks Developer Settings' Charm switch first and
 * reads nothing where the switch is off — hiding the charm's screens and still reading its takes
 * would be the charm running with nowhere to say so (`charm-feature.ts`). The return is watched
 * before the switch is asked, so a switch turned on while the app is open starts reading at the next
 * return rather than at the next launch.
 */
export async function startCharmCapture() {
  watchReturns()
  // A settings read that fails is no switch, and the app's opening is no place for a rejection.
  const settings = await getSettings().catch(() => undefined)
  if (!charmShown(charmAvailable(), settings?.charm)) return
  await startCharmTake()
}

let watchingReturns = false

/**
 * The app's return to the foreground as one more moment a capture runs. Registered once however many
 * callers ask, and through the capture that asks the switch — off means the charm is read at neither
 * moment, and on means it is read at both.
 */
function watchReturns() {
  if (watchingReturns) return
  watchingReturns = true
  onReturn(() => void startCharmCapture())
}

/**
 * The three moments a drain runs at: the app opening, the charm's page opening, and the app's return
 * to the foreground. The return is registered once however many pages ask, and the radio's own queue
 * keeps two callers from opening a link over each other. A run that fails leaves every capture on the
 * charm — the next moment is its retry, and the charm's glass says what it holds until then — so the
 * failure is noted in the console and nothing else.
 */
export function startCharmTake(): Promise<void> {
  watchReturns()
  return drainCharmTake().then(() => {}, quietly("sending the charm's takes"))
}

/**
 * One link to the charm, opened the one way there is: `openTransport`, which also bonds. The clock
 * and the close are `withLink`'s, in the sync module, where a test can drive them.
 */
async function withCharm<T>(run: (link: CharmLink) => Promise<T>): Promise<T> {
  const charm = paired
  if (!charm) throw new Error("No charm paired")
  // A second caller waits for this link to close rather than connecting over it: the charm holds
  // one, and its `close()` disconnects the device whoever opened it.
  return oneAtATime(async () => {
    await ready()
    return withLink(() => openTransport(charm.deviceId), run, { clock: clockGiven })
  })
}
