/**
 * The charm's captures, taken and posted: what the phone does with the audio a press left on the
 * charm's flash, and the day rules the note reads those captures by. Four ops and one characteristic
 * of the charm's; the routes over them — `POST takes`, `GET takes?day=`, `POST takes/header?day=`
 * and `POST takes/{id}/act` — are `hermes.ts`'s, so a day's traffic goes where every other call to a
 * bot's host goes.
 *
 * The rule the whole module is built around is that a capture is freed only once a host has the
 * words: `Ack` buys a resume place and frees nothing, so a phone that dies mid-upload leaves the take
 * on the charm, and a host that refuses one leaves it there too. The charm holds its own bytes until
 * `Landed`, which is why a take spoken into a broken host is spoken again rather than lost.
 *
 * The other two rules are the day note's, and they live here rather than on the host because they
 * are read off what an entry already carries: its own instant and its own offset. A day is that
 * clock read as a date, midnight to midnight — so a take at 02:30 belongs to the day it was spoken
 * on — and an entry never moves day because a reader's phone is somewhere else. The host keeps the
 * same rule over its rows (`plugin/takes.py`), and only shared cases keep the two in step.
 *
 * Pure of the radio: the link is an object with the four ops' answers and the frames they notify, so
 * a test drives the whole sequence over a fake charm (`scripts/test-charm-drain.mjs`), and `charm.ts`
 * hands it the one link it opened. The post is a callback for the same reason, and so is the place
 * store: nothing here reaches the host or Dexie, and `scripts/test-takes.mjs` runs the day's rules
 * as a pure rule.
 */
import {
  CharmCode,
  ackMessage,
  drainMessage,
  entriesMessage,
  landedMessage,
  parseEntries,
  parseStatus,
  type CharmEntry,
  type CharmFrames,
} from "./charm-protocol.ts"
import { CharmRefused } from "./charm-sync.ts"
import { muxOggOpus } from "./ogg-opus.ts"

/**
 * The listings one run asks for: four entries an answer, so eight asks take thirty-two captures at
 * one moment. Past that the rest wait for the next moment — a store that full is a phone left away
 * for a week, and holding the radio for a hundred takes is not what an app opening should do.
 */
const MOST_LISTINGS = 8

/**
 * The times one take is posted. A link that dropped is worth a second go; a host that answered is
 * not, so a refusal is never retried.
 */
const ATTEMPTS = 2

/**
 * The frames one ack buys — the charm's own `kWindowFrames`, on the firmware's side. The charm sends a
 * window and then nothing until the phone says where it is, so this is a stall it waits on: an ack
 * per notification would be a hundred control writes for one window's worth of audio.
 */
const CHARM_WINDOW_FRAMES = 1000

/** What the drain needs of the charm: its four ops answered, and the frames they notify. */
export interface TakeLink {
  /** Writes one control message and answers the notification the charm sent back. */
  ask(message: Uint8Array): Promise<DataView>
  /** The next notification of frames, waiting for the charm to send one. */
  frames(): Promise<CharmFrames>
}

/** One capture as the host hears it: the file, when it was spoken, and where this phone was. */
export interface Take {
  /** Epoch seconds at the press: the charm's clock, or this phone's when the charm had none. */
  at: number
  /** Whether `at` is this phone's clock rather than the charm's, which the host's row says. */
  stamped: boolean
  /** Minutes east of UTC where this phone is, so the entry lands on the day it was spoken. */
  offset: number
  /** How long the audio is, as the charm measured it. */
  ms: number
  /** The whole take as one Ogg Opus file, which this muxer built over its own buffer. */
  audio: Uint8Array<ArrayBuffer>
}

/**
 * Where a capture's frames wait between two drains: the frames this phone already holds of one entry,
 * by `takePlaceKey`. The frames go with the place because a resume without them would post the
 * take's tail as if it were the whole take — the phone holds no audio of its own, so what it read
 * is the only copy it will ever have of those frames.
 */
export interface TakePlaces {
  /** The frames this phone holds of one capture, or undefined where it holds none. */
  held(key: string): Promise<Uint8Array[] | undefined>
  /** Keeps the frames a drain holds, so a phone that stops resumes at the place it got to. */
  keep(key: string, frames: Uint8Array[]): Promise<void>
  /** The host has the take, so nothing is left to resume. */
  forget(key: string): Promise<void>
}

/** The place one capture's read is filed under: its own id and instant, which no other entry shares. */
export const takePlaceKey = (entry: Pick<CharmEntry, "id" | "at">) => `${entry.id}@${entry.at}`

/** What one run left behind: the entries the host took, and the one it would not. */
export interface TakeRun {
  /** The captures the host heard, which the charm has let go. */
  landed: number
  /** The entry still on the charm because no host would hear it, or null when none was left. */
  left: number | null
}

/**
 * What a host made of one take: it has the words, or it answered that it would not hear them — an
 * answer a retry would only repeat, so the take stays on the charm. A call that never reached the
 * host at all throws instead, which the drain reads as a link worth one more go; the two are apart
 * because a refusal is the host's decision and a dropped link is nobody's.
 */
export type TakeAnswer = "heard" | "refused"

/** Sends one take to the host: its answer, or a throw for a call that never landed. */
export type TakePost = (take: Take) => Promise<TakeAnswer>

/**
 * Every capture the charm holds, taken in turn: ask what waits, drain each entry window by window,
 * mux it, post it, and let it go once the host has answered. `now` is the phone's clock, handed in so
 * a test pins the stamp and the offset a take is posted with; `places` is where the frames of a
 * capture half-read are kept, so the next drain resumes at the place this one stopped.
 *
 * A take the host would not hear ends the run: the entry stays on the charm and so does every entry
 * after it, since a host that refused one will refuse the next the same way, and the next moment
 * finds them all where they were.
 */
export async function drainTake(
  link: TakeLink,
  post: TakePost,
  places: TakePlaces,
  now: () => Date = () => new Date(),
): Promise<TakeRun> {
  const run: TakeRun = { landed: 0, left: null }
  for (let listing = 0; listing < MOST_LISTINGS; listing++) {
    const entries = await listEntries(link)
    if (entries.length === 0) return run
    for (const entry of entries) {
      if (!(await takeEntry(link, entry, post, now(), places))) {
        run.left = entry.id
        return run
      }
      run.landed++
    }
  }
  return run
}

/**
 * What the charm is holding, oldest first. `BadMessage` is a charm whose firmware predates the block:
 * it has no captures to hand over, which is no failure to draw, and the page's other reads go on.
 */
async function listEntries(link: TakeLink): Promise<CharmEntry[]> {
  const answer = await link.ask(entriesMessage())
  const status = parseStatus(answer)
  if (status.code === CharmCode.BadMessage) return []
  if (status.code !== CharmCode.Ok) throw new CharmRefused(status.code)
  const entries = parseEntries(answer)
  if (!entries) throw new Error("The charm's capture listing was too short")
  return entries
}

/** One entry, from the first frame to its last: drained, muxed, posted, and let go if it landed. */
async function takeEntry(
  link: TakeLink,
  entry: CharmEntry,
  post: TakePost,
  now: Date,
  places: TakePlaces,
): Promise<boolean> {
  const frames = await framesOf(link, entry, places)
  // A charm never linked to a clock holds an instant of 0: the phone stamps the take at this drain,
  // and says it did, so the host's row can tell the phone's clock from a charm's. The offset is this
  // draining phone's rather than the charm's — the charm carries none — which is what puts a stamped
  // take on a day rather than at 1970.
  const stamped = entry.at === 0
  const at = stamped ? Math.floor(now.getTime() / 1000) : entry.at
  const take: Take = {
    at,
    stamped,
    offset: -now.getTimezoneOffset(),
    ms: entry.ms,
    audio: muxOggOpus(frames),
  }
  for (let attempt = 1; ; attempt++) {
    let answer: TakeAnswer
    try {
      answer = await post(take)
    } catch {
      // A call that never landed is worth the one other go a phone's link usually needs; a second
      // failure is the take's to keep, and the next moment is its retry.
      if (attempt >= ATTEMPTS) return false
      continue
    }
    // The host's own refusal is an answer, and one a retry would only repeat.
    if (answer === "refused") return false
    break
  }
  // The words are the host's now, and only now may the charm free its bytes.
  const landed = parseStatus(await link.ask(landedMessage()))
  if (landed.code !== CharmCode.Ok) throw new CharmRefused(landed.code)
  await places.forget(takePlaceKey(entry))
  return true
}

/**
 * Every frame of one entry, in order, from the place this phone already holds to its last. A
 * notification that starts past the place is one the link lost — `firstSeq` is there to name exactly
 * which — so the take is asked for again from where the phone is rather than skipping ahead; one
 * that starts behind it is the charm sending again what an ack overtook, and only its unseen tail is
 * kept.
 *
 * What the phone holds is kept as it grows, so a drain that stops here is resumed at that place and
 * not at the entry's first frame. An ack goes out when a whole window has been held since the last
 * one — a thousand frames, which is what the charm sends before it waits — and once more when the
 * take is whole: the charm answers each before it sends again, so an ack per notification would be a
 * control write between every ten frames.
 */
async function framesOf(
  link: TakeLink,
  entry: CharmEntry,
  places: TakePlaces,
): Promise<Uint8Array[]> {
  const key = takePlaceKey(entry)
  // A row longer than the entry it names is an entry the charm has since replaced: no place at all.
  const kept = await places.held(key)
  const frames = kept && kept.length <= entry.frames ? [...kept] : []
  let acked = frames.length
  await openDrain(link, entry.id, frames.length)
  let windows = 0
  while (frames.length < entry.frames) {
    // Each window carries at least one frame, so a take never needs more windows than it has frames:
    // a link that has answered more than that is repeating itself, and a phone that spun on it would
    // hold the radio until something else took it away.
    if (++windows > entry.frames) throw new Error("The charm stopped sending the capture")
    const window = await link.frames()
    if (window.entry !== entry.id || window.firstSeq > frames.length) {
      await openDrain(link, entry.id, frames.length)
      acked = frames.length
      continue
    }
    const held = Math.max(0, frames.length - window.firstSeq)
    for (const frame of window.frames.slice(held)) frames.push(frame)
    // Kept before the ack, so the place the charm is told is a place this phone can still resume from.
    await places.keep(key, frames)
    if (frames.length === entry.frames || frames.length - acked >= CHARM_WINDOW_FRAMES) {
      const status = parseStatus(await link.ask(ackMessage(frames.length)))
      if (status.code !== CharmCode.Ok) throw new CharmRefused(status.code)
      acked = frames.length
    }
  }
  return frames
}

/** Opens the drain: this entry, from this frame on. The charm's window starts over at that place. */
async function openDrain(link: TakeLink, id: number, from: number) {
  const status = parseStatus(await link.ask(drainMessage(id, from)))
  if (status.code !== CharmCode.Ok) throw new CharmRefused(status.code)
}

/**
 * An act as the reading names it: a user to-do, a bot to-do, a note, a draft or a mission. `todo` is
 * the kind a reading stored before the split carries, drawn from what its row holds.
 */
export interface TakeAct {
  kind: "todo" | "user_todo" | "bot_todo" | "note" | "draft" | "mission"
  text: string
  /** A note's heading, when the reading gave one. */
  title?: string
  /**
   * What became of the act. A user to-do keeps its own outcome — adding, added, else failed — and a
   * bot to-do's is the word its session answered on the read: working, waiting, done or stopped,
   * derived by the host every time and never stored, so a card cannot go stale.
   */
  state?: "adding" | "added" | "failed" | "working" | "waiting" | "done" | "stopped"
  /** The app a user to-do went into, in 64 characters, as the host cut it. */
  where?: string
  /** A user to-do's description in that app, drawn under its title. */
  description?: string
  /** The failure's one line, when nothing added it. */
  error?: string
  /** The id and address the to-do app gave the item, when it has one. */
  id?: string
  url?: string
  /** The chat a draft was left in, for a draft. */
  chat?: string
  /** A bot to-do or a mission waits for the reader's tap; the acts done as it lands never do. */
  waiting?: boolean
  /** The mission a tap started, kept on the entry as its outcome. */
  mission?: string
  /** The session a bot to-do's tap made, kept on the entry as its outcome. */
  session?: string
  /** The reader put the proposal down, so nothing is waiting and nothing was spent. */
  dismissed?: boolean
}

/** What the bot made of one take: the one call's validated answer. */
export interface TakeReading {
  title: string
  gist: string
  acts: TakeAct[]
}

/**
 * One take as the day note draws it, read off the host's row. The day is not among its fields:
 * it is `dayOf`'s answer, worked out from `at` and `offset`, so no stored key can disagree with it.
 */
export interface TakeEntry {
  id: string
  /** Epoch seconds, on the charm's clock or — where `stamped` — this phone's. */
  at: number
  /** Minutes east of UTC where the entry was spoken, which is the offset its day is read in. */
  offset: number
  ms: number
  stamped: boolean
  state: "hearing" | "heard" | "read"
  transcript: string | null
  reading: TakeReading | null
  error: string | null
  created_at: number
  updated_at: number
}

/** The instant as the wall clock it was spoken at, which is the clock the day rule reads. */
const ownClock = (entry: Pick<TakeEntry, "at" | "offset">) =>
  new Date((entry.at + entry.offset * 60) * 1000)

const two = (value: number) => String(value).padStart(2, "0")

/**
 * The day note an entry belongs to: its own instant in its own offset, read as a calendar date —
 * midnight to midnight, so a take at 02:30 belongs to the day it was spoken on. Its own offset is
 * the only one consulted, never this phone's, so a take cannot move day because it is read
 * somewhere else.
 */
export function dayOf(entry: Pick<TakeEntry, "at" | "offset">): string {
  return ownClock(entry).toISOString().slice(0, 10)
}

/** The entry's wall clock where it was spoken, as the row reads it: `09:12`. */
export function clockOf(entry: Pick<TakeEntry, "at" | "offset">): string {
  const moment = ownClock(entry)
  return `${two(moment.getUTCHours())}:${two(moment.getUTCMinutes())}`
}

/**
 * The day note a phone at `now` opens on: its own date in its own offset, so a reader just past
 * midnight opens the morning they are in rather than the evening that led to it.
 */
export function todayKey(now: Date = new Date()): string {
  return dayOf({ at: Math.floor(now.getTime() / 1000), offset: -now.getTimezoneOffset() })
}

/** Whether a value is a day key this note can read: `YYYY-MM-DD`, and a real date. */
export function isDayKey(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const moment = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(moment.getTime()) && moment.toISOString().slice(0, 10) === value
}

export function shiftDay(key: string, days: number): string {
  const moment = new Date(`${key}T00:00:00Z`)
  moment.setUTCDate(moment.getUTCDate() + days)
  return moment.toISOString().slice(0, 10)
}

/** A profile, as far as picking the reader is concerned: never reached for anything but its id. */
export interface TakeReader {
  id: string
  disabled?: boolean
}

/**
 * The bot whose day note this device reads: the one Settings → Charm names, else the bot the app is
 * on, else the first one still enabled. A pick whose bot has gone, or been turned off, falls back
 * rather than leaving the note with nowhere to read — the setting is a preference, not a promise
 * that the bot is still here.
 */
export function takeBotOf<Bot extends TakeReader>(
  bots: readonly Bot[],
  settings: { activeProfileId?: string; takeBotId?: string },
): Bot | undefined {
  const usable = (id: string | undefined) => {
    const found = id ? bots.find((bot) => bot.id === id) : undefined
    return found && !found.disabled ? found : undefined
  }
  return (
    usable(settings.takeBotId) ??
    usable(settings.activeProfileId) ??
    bots.find((bot) => !bot.disabled)
  )
}
