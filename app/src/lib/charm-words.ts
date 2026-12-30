/** What the charm's settings say about it — its words, kept apart so they are tested alone. */
import { CharmUpdateReason, CharmUpdateState, type CharmUpdateStatus } from "./charm-protocol.ts"
import { CharmCode, codeWords, type CharmBattery } from "./charm-protocol.ts"
import { compareVersions } from "./version-compare.ts"
import { formatBytes } from "./attachment-caps.ts"
import { formatDate } from "./format.ts"
export interface CharmSeen {
  name: string
  syncedAt?: number
}

export const CHARM = "Charm"

/**
 * The row naming the bot whose Charm screen reads the reader's takes, and the sheet it opens. The
 * noun is about the capture rather than the bot: a take may become a to-do, a note, a draft or a
 * research mission, so what the row names is what the bot reads. The plugin's routes, tables and
 * feature slug say takes too, since the screen and the record are one thing.
 */
export const TAKES_TITLE = "Takes"

/** The row's line under the title: whether one is paired, and when it last took the bot. */
export function charmSubtitle(charm: CharmSeen | null, now = Date.now()) {
  if (!charm) return "Not paired"
  if (!charm.syncedAt) return `${charm.name} · Never synced`
  return `${charm.name} · Synced ${since(charm.syncedAt, now)}`
}

function since(at: number, now: number) {
  const minutes = Math.round((now - at) / 60_000)
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  return new Date(at).toLocaleDateString()
}

/**
 * Under the pet mode switch. The pet is the one bot the charm holds, and the row beneath names it,
 * so this line says what the switch does rather than repeating the name it sits above.
 */
export function petSubtitle(on: boolean, botName?: string) {
  if (!on) return "Your bot only, as it is now"
  return botName ? "Lives on the charm" : "No bot on the charm yet"
}

/**
 * One fact the page has read from the charm: an ask that is still out, an ask that finished without an
 * answer, and what an answer said. `last` is what an earlier read found — still true of the charm
 * while the phone cannot reach it, so a level or a link it named once is not lost the moment a later
 * ask goes unanswered: away is not amnesia.
 */
export type CharmRead<T> =
  { state: "reading" } | { state: "failed"; last?: T } | { state: "read"; value: T }

/** What a read holds: the answer, or the one an earlier read found before this one failed. */
export function readValue<T>(read: CharmRead<T>): T | undefined {
  if (read.state === "read") return read.value
  return read.state === "failed" ? read.last : undefined
}

/** A read that finished without an answer, keeping what an earlier one found. */
export function readFailed<T>(read: CharmRead<T>): CharmRead<T> {
  const last = readValue(read)
  return last === undefined ? { state: "failed" } : { state: "failed", last }
}

/** Where the charm's firmware download has got to, in one line. */
export function updateWords(update: CharmUpdateStatus | null | undefined): string {
  if (!update || update.state === CharmUpdateState.Idle) return "No update running"
  if (update.state === CharmUpdateState.Downloading) return `Downloading… ${update.percent}%`
  if (update.state === CharmUpdateState.Ready) return "Ready: the charm is restarting"
  return `Update failed: ${updateReasonWords(update.reason)}`
}

/**
 * What the charm's own version read has said. Its firmware may predate the ask — a board to flash by
 * cable once, never a failure — and a link that never opened is another fact again.
 */
export type CharmRunning =
  /** The ask is out; nothing has answered it yet. */
  | { state: "reading" }
  /** The link did not open: not the charm having nothing to say. */
  | { state: "unreachable" }
  /** Its firmware predates the version ask: the first update is by cable. */
  | { state: "too-old" }
  | { state: "says"; version: string }

/**
 * What the Firmware row has read: the build the charm runs and the one the package publishes.
 * `answered` says whether the host's read is over, so nothing published is a refusal to say rather
 * than a wait.
 */
export interface CharmFirmwareSeen {
  running: CharmRunning
  published?: string
  answered: boolean
}

/**
 * The row's line: both versions when they can be compared, otherwise the one fact worth saying.
 */
export function firmwareWords({ running, published, answered }: CharmFirmwareSeen): string {
  if (running.state === "unreachable")
    return published
      ? `${published} published · couldn't reach the charm`
      : "Couldn't reach the charm"
  if (running.state === "too-old")
    return "This charm can't say which version it runs — the first update is by cable"
  if (!answered)
    return running.state === "says" ? `Charm ${running.version}` : "Reading the versions…"
  if (!published)
    return running.state === "says"
      ? `Charm ${running.version} · couldn't check for a newer one`
      : "Couldn't check for a newer one"
  if (running.state === "reading") return `${published} published · the charm didn't say`
  const order = compareVersions(running.version, published)
  if (order === null) return `Charm ${running.version} · can't tell if ${published} is newer`
  if (order === 0) return `Charm ${running.version} · up to date`
  return order < 0
    ? `Charm ${running.version} · ${published} available`
    : `Charm ${running.version} · newer than ${published}`
}

/** Whether the row offers the published image: only ever a version ahead of the charm's own. */
export function firmwareOffers({ running, published, answered }: CharmFirmwareSeen): boolean {
  if (!answered || !published || running.state !== "says") return false
  return compareVersions(running.version, published) === -1
}

/** A file a reader picked that cannot fit a slot, refused here rather than a minute into a stream. */
export const FILE_TOO_BIG = "That file is larger than a slot, so the charm could not hold it."

/** The bytes the host served are not the ones the version it named describes. */
export const PUBLISHED_CHANGED =
  "The published image isn't the one the version names — it may have been replaced. Try again."

/**
 * The offer's What's-new row, and the sheet it opens: the release's own words, the image's size and
 * the build date under them. The row is drawn only where a release names notes — or where the host
 * refused them and said why — so a sheet with nothing to say is never offered.
 */
export const NOTES_TITLE = "What's new"

/** The sheet's size line: the package's own byte count, in the app's one way of saying bytes. */
export function notesSizeWords(size: number): string {
  return `Size ${formatBytes(size)}`
}

/**
 * The sheet's build-date line, where the release names one. A date this app cannot read draws no
 * line at all rather than a broken one — the notes are worth reading without it, and the host leaves
 * an unreadable one off too.
 */
export function builtWords(built: string): string | null {
  const at = new Date(built)
  if (Number.isNaN(at.getTime())) return null
  return `Built ${formatDate(at)}`
}

/**
 * In the What's-new sheet, under the release's notes: the image published there is the ordinary,
 * unsealed build, so it is safe over the air; a sealed charm is the one that refuses it, and the
 * charm's own reason is what the row draws when it does. It is said here because the sheet is where
 * a reader is about to install.
 */
export const FIRMWARE_CAPTION =
  "The published image is the everyday build, not a sealed one: it installs over the air on any charm whose flash isn't sealed. A sealed charm refuses it, and says so in its own words."

/**
 * In the same sheet: the charm checks the bytes against the SHA-256 the walk handed it before it
 * writes the slot, so a tag that moved in the registry is refused by the charm rather than trusted
 * by its URL.
 */
export const FIRMWARE_CHECKED =
  "The charm checks the image against the SHA-256 it was given before it writes the slot."

/** The row's word that an image went, while the charm is still coming back. */
export const FIRMWARE_SENT = "Sent. The charm is restarting on it."

/** The row's word when the charm never answered on the build it was sent. */
export const FIRMWARE_NOT_BACK = "The charm didn't come back on the new build."

/**
 * Under the walk's title while it runs. The send is driven by its own promise rather than by the
 * screen, so stepping back leaves the update going — and the Firmware row is where a reader who
 * left reads the rest of it. Said before the steps, while there is still time to use it.
 */
export const FIRMWARE_LEAVE =
  "You can leave this screen — the charm keeps going, and the Firmware row on the charm's page follows it."

/**
 * Under every failure the update screen draws, the sure path: a cable. The over-the-air hop is the
 * one this app made sound, but a charm that keeps cancelling — the builds already in the field,
 * whose refusals name no position — can always be flashed by cable, and a reader who has met the
 * same failure twice should not meet it a third time. The row opens the sheet whose sentences are
 * below, rather than printing one sentence that promises a way it never names.
 */
export const CABLE_TITLE = "Flash it by cable"

/**
 * The cable path, in three sentences a reader can act on: what the charm's own cancel means, what
 * the path needs of them, and where the flasher and its steps are. Each stands on its own — the
 * sheet's third sentence hands the reader to the repository row under it.
 */
export const CABLE_WORDS = [
  "When the charm cancels, it stopped the write itself: the new image never reached the slot, so the charm still runs the build it came on.",
  "This way needs neither Bluetooth nor this app — a cable and a computer are all it takes.",
  "The flasher, the port it listens on and the steps live in the charm firmware's repository, which the row below opens.",
]

/** The sheet's own row: the firmware's repository, opened outside the app. */
export const REPO_ROW = "Open the firmware repository"

/**
 * The firmware's repository root, not a path inside it: a path rots as the tree moves, and a
 * repository does not. Where the flasher, its port and its steps are is that repository's business.
 */
export const FIRMWARE_REPO = "https://github.com/gotsfather/hermesgots-charm"

/** The line under the step the walk stopped at, so a reader sees which of the three failed. */
export const STEP_STOPPED = "The update stopped here."

/**
 * The failure card's way into the charm's log. The route behind it is drawn only while this
 * device's Developer switch is on, so the row is drawn on the same condition — a row without it
 * would bounce the reader straight back to the menu.
 */
export const CHARM_LOG = "Read the charm's log"

/** The Downloading step's line: the bytes that have landed, of the whole the length named. */
export function downloadWords(progress: { received: number; total: number }): string {
  if (progress.total <= 0) return formatBytes(progress.received)
  const percent = Math.round((progress.received / progress.total) * 100)
  return `${percent}% of ${formatBytes(progress.total)}`
}

/**
 * The update screen's end: the build the charm came back on, as its own answer read it — and, when
 * the charm named the build it started on and that build is another, the one it came from. A walk
 * that landed on a build with no start to compare it against still changed something, so it says so
 * without a `from` clause it never read; only a walk that provably landed on the build it began on
 * says one build, since only that walk has no change to read.
 */
export function firmwareDoneWords(was: string | null, version: string): string {
  if (was === version) return `The charm runs ${version}.`
  return was === null ? `Updated to ${version}.` : `Updated to ${version} from ${was}.`
}

/**
 * The upload's line for a charm that never says it holds the whole image it was sent: the last
 * byte went out with no answer of its own, so the charm's own count is the only yes there is — and
 * a charm wedged but alive would otherwise be waited on without an end.
 */
export const FIRMWARE_NOT_HELD = "The charm didn't say it had the whole image."

/** The update screen's line when the host's read names no image to send. */
export const FIRMWARE_NOT_PUBLISHED =
  "This host isn't offering a firmware image. A file can still be sent."

/** Why a download failed, as the charm's code means it. */
export function updateReasonWords(reason: number): string {
  switch (reason) {
    case CharmUpdateReason.BadHash:
      return "the image didn't match its SHA-256"
    case CharmUpdateReason.TooBig:
      return "the image is too big"
    case CharmUpdateReason.WriteFailed:
      return "the charm couldn't write it"
    case CharmUpdateReason.Cancelled:
      return "it was cancelled"
    case CharmUpdateReason.WrongScheme:
      // The charm refuses an image built for the other kind of board, and one that states no kind
      // at all: the phone says which, because "the charm didn't say why" would read as a fault.
      return "that image was built for a different kind of charm"
    default:
      return "the charm didn't say why"
  }
}

/** Under the double-tap switch: what two taps do, and what is left when they do nothing. */
export function doubleTapSubtitle(on: boolean) {
  return on ? "Two taps on the glass wake it" : "Only the buttons wake it"
}

/** The quiet row's value, in the charm's own words: the window the reader chose. */
export const quietWords = (seconds: number) => `${seconds} seconds`

/** The title of the row a reader reads before they change it. */
export const QUIET_TITLE = "Stays lit for"

/**
 * The battery row: the level, the charger and how old the reading is. "Not read yet" is a reading
 * nobody has asked for; "Unknown" is a charm that could not read its own charge, which is not 0%.
 * A reading with no age — the update offer's own, asked as the screen opens — says the level and
 * the charger alone.
 */
export function batteryWords(battery: CharmBattery | undefined, now = Date.now()) {
  if (!battery) return "Not read yet"
  if (battery.percent < 0) return "Unknown"
  const charge = `${battery.percent}%${battery.charging ? " · Charging" : ""}`
  return battery.at === undefined ? charge : `${charge} · ${since(battery.at, now)}`
}

/** The offer's instruction row: the link the image goes over works at a hand's length. */
export const KEEP_CLOSE = "Keep the phone near the charm"

/** Under the offer's doors while the gate is shut: the one thing to do before it opens. */
export const CHARGE_FIRST = "Charge the charm above 20% before updating."

/**
 * Whether the charm's charge keeps the offer's doors shut: below 20% and not charging, SwitchBot's
 * own rule. A percent of -1 is a charm that could not read its own charge, and a missing answer is
 * no fact at all, so neither ever blocks — an update is offered on what the charm said, never on
 * what it did not.
 */
export function chargeBlocks(battery: CharmBattery | undefined): boolean {
  if (!battery || battery.percent < 0) return false
  return battery.percent < 20 && !battery.charging
}

/**
 * Under the battery row's title. The level itself is the status row's line, so this row says what a
 * tap does, and a failure is the only thing it says over that.
 */
/**
 * A refusal in the row's own words. BadMessage on a settings or battery op is a charm that never
 * heard of it — its firmware is older than this app — and saying "the charm didn't understand the
 * sync" of a switch would send the reader looking at the wrong thing. `tail` is the row's own next
 * step once the firmware is updated, for the row that has one to add.
 */
export function refusalWords(code: number, tail = "") {
  if (code === CharmCode.BadMessage)
    return `This charm's firmware is older than the app — update it${tail}`
  return codeWords(code)
}
