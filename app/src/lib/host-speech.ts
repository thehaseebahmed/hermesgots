import { useCallback, useEffect, useState } from "react"

import { connectionKey } from "@/lib/connection"
import { db } from "@/lib/db"
import { refreshDictationInfo } from "@/lib/dictation"
import { PROBE_TIMEOUT_MS, READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from "@/lib/freshness"
import {
  getSpeechSettings,
  HermesError,
  probeSpeechSettings,
  setSpeechSettings,
  removeSttKey,
  setSttKey,
  setSttSetting,
} from "@/lib/hermes"
import { usePluginFeatureAnswers } from "@/lib/features"
import { cachedSpeechSettings, keepSpeechSettings } from "@/lib/provider-cache"
import { seedsFromCache, useReadAttempt } from "@/lib/read-attempt"
import { noteFailure } from "@/lib/report"
import {
  CLEANUP_LEVELS_FEATURE,
  keepStt,
  readSpeech,
  SPEECH_MODEL,
  SPEECH_PROBE_FEATURE,
  type CleanupLevel,
  type SpeechPick,
  type SpeechPatch,
  type SpeechSettings,
} from "@/lib/speech"
import {
  providerModelKey,
  STT_KEYS,
  STT_SETTINGS,
  type SttSettings as SttSettingsBlock,
  type SttValue,
} from "@/lib/stt-settings"

type Server = { baseUrl: string; apiKey: string }

/** What a screen says where a bot's host never answered its speech read. */
export const READ_FAILED = "Couldn't read this bot's host."

/**
 * The speech settings the host's own answer about whether it can hear a take is made of: the
 * master switch, and the provider it resolves (`dictation.info()` in the plugin reads those two and
 * the model each names). The rest of the page tunes a take's decode or its tidying, so a write of
 * one leaves the composer's mic where it is (ADR 0164).
 */
const HEARD_KEYS = new Set(["stt.enabled", "stt.provider"])

/**
 * The keys that name a model: `stt.local.model`, `stt.groq.model`, `stt.elevenlabs.model_id`. The
 * record names the model the host hears on, which the `stt` block a write answers with cannot say, so
 * a write of one is followed by the read that can (ADR 0132).
 */
const MODEL_KEY = /\.(model|model_id)$/

/**
 * A write of one of those keys, from any screen: the host's own answer about what it can hear has
 * moved, so the composer asks again now rather than on the read it already holds (ADR 0164). The tab
 * that writes them is the host's `stt` config tab (ADR 0234), and this is what keeps a switch flipped
 * there from leaving a chat opened afterwards without its microphone.
 */
export function noteHeardSetting(config: Server, key: string) {
  if (HEARD_KEYS.has(key)) refreshDictationInfo(config)
}

/** The last speech answer a bot's host gave this device, or nothing where it never read one. */
export async function cachedSpeech(key: string): Promise<SpeechSettings | undefined> {
  try {
    const row = await db.speechCache.get(key)
    // Normalised on the way out like every other answer: a copy written by an older build is read
    // by this one's own rules, not drawn in whatever shape it was stored.
    return row ? readSpeech(row.speech) : undefined
  } catch (error) {
    noteFailure("Reading this device's copy of the host's speech settings", error)
    return undefined
  }
}

/**
 * Keeps a host's answer on this device, per bot: it is the copy the next open draws at once, before
 * a fresh read lands. Never synced — one connection's answer is drawn on that bot's screens alone.
 * Written as it arrives rather than compared first: a successful read is a fresh answer by
 * definition, and reading the row back to skip a put costs about what the put does.
 */
async function keepSpeech(config: Server, settings: SpeechSettings) {
  try {
    await db.speechCache.put({ key: connectionKey(config), speech: settings })
  } catch (error) {
    noteFailure("Keeping this host's speech settings", error)
  }
  // The page keeps the answer even where this device could not: a quota or IDB refusal must not
  // make the next screen ask the host again.
  keepSpeechSettings(connectionKey(config), settings)
}

export async function getSpeech(config: Server, signal?: AbortSignal): Promise<SpeechSettings> {
  return kept(config, () => getSpeechSettings(config, signal))
}

/** Asks the host to time its own hearing, and answers the record the picker's rows are drawn from. */
export async function probeSpeech(config: Server, signal?: AbortSignal): Promise<SpeechSettings> {
  return kept(config, () => probeSpeechSettings(config, signal))
}

/** Whether a bot's speech read is still owed, and when it came back empty-handed. */
export type SpeechCheck = "checking" | "failed" | undefined

export async function setSpeech(
  config: Server,
  patch: SpeechPatch,
  signal?: AbortSignal,
): Promise<SpeechSettings> {
  return kept(config, () => setSpeechSettings(config, patch, signal))
}

/** One answer read and kept: every path that asks the host leaves this device its copy. */
async function kept(config: Server, ask: () => Promise<unknown>): Promise<SpeechSettings> {
  const settings = readSpeech(await ask())
  await keepSpeech(config, settings)
  return settings
}

/**
 * What a bot's host hears on, read once: its speech settings, the model it reported, and whether this
 * screen is still owed that answer. The Bots row and the Speech-to-text page both draw from here, so
 * one host is asked once by one path (ADR 0060).
 *
 * The page opens on the last answer this device read — `settings` is the fresh block once it lands,
 * and the cached one under a `stale` page until then, when every row is drawn muted and untappable
 * (ADR 0132). A write while nothing fresh has landed is refused here as well as in the page, so a
 * stale level or model never reaches the host.
 */
export function useSpeech(profile?: Server | null) {
  const baseUrl = profile?.baseUrl ?? ""
  const apiKey = profile?.apiKey ?? ""
  const key = connectionKey({ baseUrl, apiKey })
  const [state, setState] = useState<{ key: string; settings: SpeechSettings }>()
  const [cached, setCached] = useState<{ key: string; settings: SpeechSettings }>()
  const [failed, setFailed] = useState("")
  // One read answers both questions — whether this host has the speech rows at all, and whether it
  // carries the rest of its speech settings, which a host too old for draws the model alone.
  const features = usePluginFeatureAnswers(
    { baseUrl, apiKey },
    {
      speech: SPEECH_MODEL,
      stt: STT_SETTINGS,
      keys: STT_KEYS,
      levels: CLEANUP_LEVELS_FEATURE,
      probe: SPEECH_PROBE_FEATURE,
    },
  )
  const supported = features.speech === "yes"
  const sttSupport = features.stt === "yes"
  const keysSupport = features.keys === "yes"
  // A plugin older than the four levels refuses both writes, so the page doesn't offer them at all.
  const levelsSupport = features.levels === "yes"
  // No probe is ever asked of a host that doesn't take one (ADR 0075).
  const probeSupport = features.probe === "yes"
  const [saving, setSaving] = useState(false)
  // A write's refusal: the host's own sentence, drawn beside the rows rather than as a read's
  // failure, since a write has nothing a retry could re-run.
  const [problem, setProblem] = useState<string | null>(null)
  // The read's own sentence, where the request was refused, never landed, or timed out — and the
  // only failure the page offers to ask again. Keyed by connection so one bot's refusal never
  // stands over the next bot's kept answer.
  const [readProblem, setReadProblem] = useState<{ key: string; message: string } | null>(null)
  const { attempt, landed, landedThrew, release, retry } = useReadAttempt(key)
  // Kept with the connection they belong to, as `failed` is: another bot's probe is not this bot's.
  const [measuring, setMeasuring] = useState("")
  const [measureProblem, setMeasureProblem] = useState<{ key: string; message: string }>()
  // The answer kept for this connection this minute, drawn as fresh: a remount inside the minute
  // asks the host nothing, and a retry below asks whatever is held.
  const keptNow = key ? cachedSpeechSettings(key) : undefined
  const drawn = state?.key === key ? state.settings : keptNow
  // Whether the answer this hook holds is the host's own — or this minute's kept answer — rather
  // than this device's older copy: the one question every guard below and the page's greying ask
  // (ADR 0132, ADR 0268).
  const settled = drawn !== undefined
  // The last answer this device read stands until the fresh one lands, so the page opens on values
  // rather than on blank rows and the Bots line names the model that host last reported.
  const held = cached?.key === key ? cached.settings : undefined
  const settings = settled ? drawn : held
  const model = settings?.model || undefined
  const check: SpeechCheck =
    failed === key ? "failed" : model || settled || !supported || !baseUrl ? undefined : "checking"

  // The copy this device last read, drawn before the read lands: a phone with no signal still shows
  // the page it answered five minutes ago rather than a blank one (ADR 0132). Only the first open
  // seeds from it: a retry asks the host, and seeding again would flicker the values under it.
  useEffect(() => {
    if (!key || !seedsFromCache(attempt)) return
    let cancelled = false
    void cachedSpeech(key).then((settings) => {
      if (cancelled) return
      if (settings) setCached({ key, settings })
      else {
        // The page's kept answer outlived a Dexie write this device refused: put it back when the
        // device can take it, so the next open has its copy again.
        const kept = cachedSpeechSettings(key)
        if (kept) void keepSpeech({ baseUrl, apiKey }, kept)
      }
    })
    return () => {
      cancelled = true
    }
  }, [key, baseUrl, apiKey, attempt])

  useEffect(() => {
    if (!baseUrl || !supported) {
      // Nothing was asked of the host, so nothing is coming: a tap waiting on this attempt stops
      // waiting rather than leaving its control disabled for good.
      release(attempt)
      return
    }
    // Nothing has moved since this host answered: the kept answer is already what the render
    // draws, and asking again would put a loader over settings that are right. A retry asks the
    // host whatever is held, as the model providers' retry does.
    if (attempt === 0 && cachedSpeechSettings(key)) return
    let cancelled = false
    void getSpeech({ baseUrl, apiKey }, AbortSignal.timeout(READ_TIMEOUT_MS))
      .then((settings) => {
        if (cancelled) return
        setState({ key, settings })
        // The read's own sentence goes; a write's refusal is not this read's to clear.
        setFailed("")
        setReadProblem(null)
        landed()
      })
      .catch((error: unknown) => {
        noteFailure("Reading the host's speech model", error)
        if (cancelled) return
        setFailed(key)
        // The host's own sentence where it answered with one; our own where the request never landed.
        setReadProblem({
          key,
          message: error instanceof HermesError && error.status ? error.message : READ_FAILED,
        })
        landedThrew()
      })
    return () => {
      cancelled = true
      release(attempt)
    }
  }, [key, baseUrl, apiKey, supported, attempt, landed, release])

  /** One write's brackets: the page greys while it is out, and the host's words land on it if not. */
  const save = useCallback(async <T>(work: () => Promise<T>): Promise<T | undefined> => {
    setSaving(true)
    setProblem(null)
    try {
      return await work()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
      return undefined
    } finally {
      setSaving(false)
    }
  }, [])

  const write = useCallback(
    async (patch: SpeechPatch) => {
      // Nothing fresh has landed, so what the page holds is this device's copy of an older answer:
      // writing it would send a value the host may have moved past (ADR 0132).
      if (!settled) return false
      const next = await save(() =>
        setSpeech({ baseUrl, apiKey }, patch, AbortSignal.timeout(WRITE_TIMEOUT_MS)),
      )
      if (!next) return false
      const merged = keepStt(next, settings)
      setState({ key, settings: merged })
      await keepSpeech({ baseUrl, apiKey }, merged)
      // A fresh block is the host's word on its own measurement, so a probe that failed before it
      // has nothing left to say.
      setMeasureProblem(undefined)
      return true
    },
    [save, settled, settings, key, baseUrl, apiKey],
  )

  /** The host's fresh `stt` block, kept on the page and on this device: the next open draws it. */
  const landStt = useCallback(
    async (stt: SttSettingsBlock) => {
      const merged = settings ? { ...settings, stt } : undefined
      if (merged) {
        setState({ key, settings: merged })
        await keepSpeech({ baseUrl, apiKey }, merged)
      }
    },
    [settings, key, baseUrl, apiKey],
  )

  /** One speech setting, written on its own: the host answers the whole block it now holds. */
  const writeStt = useCallback(
    async (setting: string, value: SttValue) => {
      if (!settled) return false
      const stt = await save(() =>
        setSttSetting({ baseUrl, apiKey }, setting, value, AbortSignal.timeout(WRITE_TIMEOUT_MS)),
      )
      if (!stt) return false
      // The host's answer is the block it now holds, so the copy this device keeps moves with it:
      // the next open draws the write rather than the answer before it.
      await landStt(stt)
      // The write is this device's own, so the mic follows the switch now rather than at the next
      // read's turn — the answer it is drawn from is one this device keeps for five minutes (ADR
      // 0164). Only a key that answer is made of can move it; the rest tune a take's decode or its
      // tidying and leave the composer where it is.
      if (HEARD_KEYS.has(setting)) refreshDictationInfo({ baseUrl, apiKey })
      // Who hears a take is not in the `stt` block this answers with, so a provider pick is followed
      // by the read that names it: the page greys Cleanup on that route, and must not keep saying the
      // provider the bot has just left (ADR 0132). A model is not in the block either — the record
      // names the one the host hears on — so a model key is followed by the same read.
      if (setting === "stt.provider" || MODEL_KEY.test(setting)) {
        const fresh = await save(() =>
          getSpeech({ baseUrl, apiKey }, AbortSignal.timeout(READ_TIMEOUT_MS)),
        )
        if (fresh) setState({ key, settings: fresh })
      }
      return true
    },
    [save, settled, landStt, key, baseUrl, apiKey],
  )

  /** A provider's API key, set (a string) or removed (`null`); the answer is the block it leaves. */
  const writeKey = useCallback(
    async (provider: string, secret: string | null) => {
      if (!settled) return false
      const stt = await save(() =>
        secret === null
          ? removeSttKey({ baseUrl, apiKey }, provider, AbortSignal.timeout(WRITE_TIMEOUT_MS))
          : setSttKey({ baseUrl, apiKey }, provider, secret, AbortSignal.timeout(WRITE_TIMEOUT_MS)),
      )
      if (!stt) return false
      await landStt(stt)
      return true
    },
    [save, settled, landStt, baseUrl, apiKey],
  )

  /**
   * Asks the host to time its own hearing, once, where it still owes an answer: the picker's rows
   * are read from what comes back, and a host that has already measured is never asked again
   * (ADR 0075). A refusal is the host's own sentence, drawn under the rows rather than as a failure
   * of the page — a probe is an aid to a pick, never the pick itself.
   */
  const measure = useCallback(async () => {
    if (!probeSupport || measuring === key) return
    // Nothing settled is nothing to measure: a page drawing this device's cached copy asks the host
    // nothing, so a stale block never puts it to work timing models for rows nobody may keep.
    const current = settled ? settings : undefined
    // Nothing on disk is a host with nothing to time, and it already says so in `reason`.
    if (!current?.probe?.owed || current.probe.reason) return
    setMeasuring(key)
    setMeasureProblem(undefined)
    try {
      const next = await probeSpeech({ baseUrl, apiKey }, AbortSignal.timeout(PROBE_TIMEOUT_MS))
      const merged = keepStt(next, current)
      setState({ key, settings: merged })
      await keepSpeech({ baseUrl, apiKey }, merged)
    } catch (error) {
      // Only an answer that came back is the host's to say: a status means it refused, and its own
      // sentence is drawn under the rows. A request that never landed is noted and left out of them,
      // since it says nothing about the models.
      if (error instanceof HermesError && error.status)
        setMeasureProblem({ key, message: error.message })
      else noteFailure("Measuring this host's speech models", error)
    } finally {
      setMeasuring((running) => (running === key ? "" : running))
    }
  }, [probeSupport, measuring, settled, settings, key, baseUrl, apiKey])

  /**
   * One pick of who hears a take and on what: the provider first, because the model key belongs to
   * it, and then that provider's model. A provider the host lists one model for writes both in one
   * press; a provider it lists none for writes the provider alone.
   *
   * A host that carries no `stt` block has no keys for `POST stt` to write — the route answers 501
   * there — so its one provider is the local one its record names, and the pick is the record's own
   * `model` field, the route that existed before the block did (ADR 0254).
   */
  const chooseSpeech = useCallback(
    async (provider: string, model: string) => {
      if (!settled) return false
      if (!settings?.stt) return model ? write({ model }) : false
      const already = settings.stt.provider.name === provider
      if (!already && !(await writeStt("stt.provider", provider))) return false
      if (!model) return true
      return writeStt(providerModelKey(provider), model)
    },
    [settled, settings, write, writeStt],
  )

  return {
    /** The host's fresh answer, or this device's cached one until a read lands (ADR 0132). */
    settings,
    /** Whether those values are the cached copy: every row is drawn muted and untappable. */
    stale: !settled && Boolean(held),
    /** Whether a read is out and this device holds nothing to draw in its place: a loader, no rows. */
    loading: supported && !settings && failed !== key,
    model,
    check,
    supported,
    /** The read's own sentence, where the request was refused, never landed, or timed out. */
    readProblem: readProblem?.key === key ? readProblem.message : null,
    /** The same read, asked again — and nothing at all where the last one did not throw. */
    retry,
    /** Whether the host carries the rest of its speech settings on this page (ADR 0063). */
    stt: supported && sttSupport,
    /** Whether the host takes a cleanup level (ADR 0066). */
    levels: supported && levelsSupport,
    /** Whether the host times its own hearing and states it on the rows (ADR 0075). */
    probe: supported && probeSupport,
    /** Whether this bot's probe is out right now, so the picker says what it is waiting on. */
    measuring: measuring === key,
    /** This bot's own sentence for a probe it refused, drawn under the rows rather than as a page failure. */
    measureProblem: measureProblem?.key === key ? measureProblem.message : null,
    saving,
    /** A write's refusal, in the host's own words. */
    problem,
    measure,
    choose: (model: string) => write({ model }),
    chooseSpeech,
    chooseCleanup: (model: SpeechPick | null) => write({ cleanup_model: model }),
    chooseLevel: (level: CleanupLevel) => write({ cleanup_level: level }),
    writeStt,
    keys: supported && sttSupport && keysSupport,
    writeKey,
    /**
     * A `stt` block the host answered, landed on the read this page holds: a provider's key or address
     * written from the form a row opens is the block the host now has, so the section behind draws it
     * without asking the route again (ADR 0264).
     */
    land: landStt,
  }
}

/**
 * What `useSpeech` answers, as the screens read it: one host's speech settings, whether the answer is
 * still owed, and the writes behind the rows. A screen that draws two sections from one host's speech
 * takes the read once and hands this down — one host asked once, and one refusal for the reader to see
 * (a second read of the same route spends the fake host's single refusal in a test, and in the app
 * asks a phone's host for an answer it already holds).
 */
export type SpeechRead = ReturnType<typeof useSpeech>
