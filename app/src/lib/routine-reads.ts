/**
 * The routines reads door: one bot's routines, read through `cron.ts` and held with the bot and the
 * connection it was read for. It turns a failure into the refusal's own words and the plugin-missing
 * flag, keeps one answer per bot and connection stamped with both, and answers the read again for one
 * bot or for all of them. No screen reaches Hermes's client for a routine itself, and no screen keeps
 * a read of its own: the answers live here for the app's life, the way `features.ts` holds what each
 * connection's plugin said.
 *
 * A read that fails keeps the jobs the last one landed for the same bot, so a refresh that could not
 * be answered draws over what was there rather than blanking it — the behaviour the page has always
 * had. A bot re-linked to another server is a different read: its answer is held under the key it was
 * read at, so a screen asking the new host draws nothing of the old host's jobs, and an answer still
 * out for the old host can never land on the new one.
 */
import { useMemo } from "react"

import { connectionKey } from "@/lib/connection"
import { refusalWords, syncCron, type CronState, type CronSync } from "@/lib/cron"
import type { Profile } from "@/lib/db"
import { noteRoutineState } from "@/lib/routine-dot"
import { createStore } from "@/lib/store"

/**
 * What a 404 from Hermes's jobs route means where the reader is: the route is not on this host at
 * all. It is the sentence a read's refusal is drawn in, and the one a card's write is refused in.
 */
export const MISSING_JOBS = "This Hermes version can't list routines yet."

/** One read of a bot's routines, held with the bot and connection it was read for. */
export interface RoutineRead {
  profileId: string
  /** The connection (`connectionKey`) the answer came from: a re-linked bot's old answer is not it. */
  connection: string
  cron?: CronState
  /** The sentence a failed read is drawn in. */
  error: string | null
  /** The host has no Gots plugin at all, which is drawn as its own page rather than a refusal. */
  pluginMissing: boolean
  /** How the ledger half answered, where the jobs half did: a failed ledger keeps its jobs. */
  ledger?: CronSync["ledger"]
}

/** The key an answer is held under: the bot it was read for, and the connection it came from. */
const keyOf = (profileId: string, connection: string) => `${profileId}\n${connection}`

/**
 * Every answer this device holds, by bot and connection. Replaced rather than mutated, so a screen
 * subscribed to it is handed a new map.
 */
const held = createStore<ReadonlyMap<string, RoutineRead>>(new Map())

/**
 * The read each key is on. Asking again bumps it, so a read that began before the ask and lands after
 * it writes nothing: it answers the question the later ask replaced, and a slow host can never put an
 * older answer over a newer one.
 */
const generations = new Map<string, number>()

const generationOf = (key: string) => generations.get(key) ?? 0

/** One bot's routines as its host answered, or the words it refused in. */
async function readRoutine(profile: Profile): Promise<RoutineRead> {
  const connection = connectionKey(profile)
  try {
    const sync = await syncCron(profile)
    // What this read just answered is what the sidebar's Routines dot wears (ADR 0201): the record
    // is the one place the screen and the row agree, and this is the screen's half of it. The jobs
    // are reported whether or not the ledger could be read.
    noteRoutineState(profile.id, sync.jobs)
    return {
      profileId: profile.id,
      connection,
      // A missing plugin has no jobs to draw — its absence is the section's whole story — while a
      // failed ledger still has the jobs its read answered, so those rows stand.
      cron: sync.ledger === "missing" ? undefined : { jobs: sync.jobs, runs: sync.runs },
      error: null,
      pluginMissing: sync.ledger === "missing",
      ledger: sync.ledger,
    }
  } catch (reason) {
    return {
      profileId: profile.id,
      connection,
      error: refusalWords(reason, MISSING_JOBS),
      // A jobs refusal is not a missing plugin: the ledger was never the half that refused.
      pluginMissing: false,
    }
  }
}

/**
 * Ask one bot's host again, and answer with what it said. The answer lands on its own, under that bot
 * and connection, and only where no later ask for the same key has overtaken it — so one bot's read
 * never holds out another's, and a slow answer never draws over a newer one.
 */
export function askRoutine(profile: Profile): Promise<RoutineRead> {
  const connection = connectionKey(profile)
  const key = keyOf(profile.id, connection)
  const generation = generationOf(key) + 1
  generations.set(key, generation)
  return readRoutine(profile).then((answer) => {
    if (generation !== generationOf(key)) return answer
    const answers = new Map(held.get())
    const last = answers.get(key)
    // A read that failed keeps the jobs the bot's last answer landed, and how that ledger half
    // answered, so a refresh's failure says its own line rather than the ledger's.
    const kept = answer.error !== null ? last : undefined
    answers.set(key, {
      ...answer,
      cron: kept?.cron ?? answer.cron,
      ledger: answer.ledger ?? kept?.ledger,
    })
    held.set(answers)
    return answer
  })
}

/** Ask every bot's host again, each one landing on its own — one host never holds another. */
export function askAll(profiles: readonly Profile[]): Promise<void> {
  return Promise.all(profiles.map(askRoutine)).then(() => undefined)
}

/**
 * The answers, as a screen draws them: this subscribes the screen to the door's own store, so an
 * answer landing draws it again with no read state of the screen's own. `of` is the same function
 * until an answer lands, so a memo that depends on it holds between renders.
 */
export function useRoutineReads(): {
  /** The answer held for this bot at this connection; another host's answer is not it. */
  of(profileId: string, connection: string): RoutineRead | undefined
} {
  const answers = held.use()
  return useMemo(
    () => ({
      of: (profileId: string, connection: string) => answers.get(keyOf(profileId, connection)),
    }),
    [answers],
  )
}

/**
 * Let go of every answer this device holds. The bots' records were replaced under the door — a link
 * to another device, a device reseeded — and an answer read for a bot that is gone is no answer for
 * the one standing there now.
 */
export function forgetRoutineReads() {
  generations.clear()
  held.set(new Map())
}
