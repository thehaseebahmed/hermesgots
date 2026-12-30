/**
 * Settings › Developer › Dictation test: reads this phone's or Mac's models and samples, and carries
 * the test on while the page is open (ADR 0343). Leaving stops it after the sample in hand, and coming
 * back picks it up there.
 */
import { useLiveQuery } from "dexie-react-hooks"
import { useCallback, useEffect, useRef, useState } from "react"

import { samplesOf, wavBytes } from "@/chat-next/local-audio"
import { LocalTake } from "@/chat-next/local-take"
import { micError } from "@/chat-next/take"
import {
  RecordSheet,
  SampleForm,
  SamplesSheet,
  TakesSheet,
  type SampleDraft,
  type TakeChoice,
} from "@/components/dictation-samples"
import {
  DictationForm,
  DictationResults,
  DictationTestView,
  SampleSheet,
} from "@/components/dictation-test"
import { Presence } from "@/components/presence"
import { AskOnce, BottomSheet } from "@/components/sheets"
import { hasBubbleHost } from "@/lib/bubble-config"
import { db } from "@/lib/db"
import { orderOf } from "@/lib/dictation-history"
import {
  EMPTY_TEST,
  pickedModels,
  samplesFor,
  suggester,
  type OwnSample,
  type TestDraft,
  type TestSample,
} from "@/lib/dictation-test"
import {
  liveDictationTestBridge,
  type DictationTestBridge,
  type TestModelId,
} from "@/lib/dictation-test-bridge"
import { hearRecording, runTest, startTest, stopTest } from "@/lib/dictation-test-run"
import { BUILT_IN_SAMPLES, SAMPLE_SETS } from "@/lib/dictation-test-samples"
import {
  dropSample,
  keepSample,
  lengthOf,
  MAX_SAMPLE_MS,
  ownSamples,
  readSound,
} from "@/lib/dictation-test-store"
import { listDictations } from "@/lib/dictations-host"
import { momentWords } from "@/lib/format"
import type { LocalModelsState } from "@/lib/local-model"
import { liveLocalModelBridge } from "@/lib/local-model-bridge"
import { useAllProfiles } from "@/lib/shared-records"
import { tell } from "@/lib/tell"
import { randomId } from "@/lib/utils"
import { spoken } from "@/lib/words"

const words = (error: unknown) => spoken(error, "Something went wrong.")

/** The state with a model just asked for drawn as downloading, unless the device says more. */
function marked(state: LocalModelsState, model: TestModelId): LocalModelsState {
  const mark = <T extends { id: string; phase: string }>(list: T[], id: string) =>
    list.map((one) =>
      one.id === id && one.phase === "missing" ? { ...one, phase: "downloading" as const } : one,
    )
  return {
    ...state,
    models: mark(state.models, model),
    engines: mark(state.engines ?? [], model.replace("smart:", "")),
  }
}

/** This device's models, read again while one downloads. */
function useTestModels(bridge: DictationTestBridge) {
  const [state, setState] = useState<LocalModelsState>()
  const [starting, setStarting] = useState<TestModelId>()
  const refresh = useCallback(
    () =>
      bridge.state().then(
        (next) => next && setState(next),
        () => undefined,
      ),
    [bridge],
  )
  const moving =
    Boolean(starting) ||
    [...(state?.engines ?? []), ...(state?.models ?? [])].some((one) => one.phase === "downloading")
  useEffect(() => {
    void refresh()
    if (!moving) return
    const timer = setInterval(() => void refresh(), 800)
    return () => clearInterval(timer)
  }, [refresh, moving])
  const download = async (model: TestModelId) => {
    setStarting(model)
    try {
      await bridge.download(model)
    } catch (error) {
      tell.error(words(error))
    } finally {
      await refresh()
      // The Mac answers once the download is over, and the phone before its first tick is written.
      setTimeout(() => setStarting((now) => (now === model ? undefined : now)), 2_000)
    }
  }
  const remove = async (model: TestModelId) => {
    setStarting((now) => (now === model ? undefined : now))
    try {
      await bridge.remove(model)
    } catch (error) {
      tell.error(words(error))
    }
    await refresh()
  }
  return { state: state && starting ? marked(state, starting) : state, download, remove }
}

/** A sample being made or changed: what the form holds and the sound behind it. */
interface Making {
  id: string
  createdAt: number
  editing: boolean
  draft: SampleDraft
  sound?: Uint8Array
  /** New sound, kept with the sample. */
  recorded?: Float32Array
  suggesting?: boolean
}

type Sheet = "form" | "samples" | "record" | "takes"

export function DictationTestSettings({
  bridge = liveDictationTestBridge,
}: {
  bridge?: DictationTestBridge
}) {
  const tests = useLiveQuery(() => db.dictationTests.orderBy("createdAt").reverse().toArray(), [])
  const own = useLiveQuery(ownSamples, [])
  const { state, download, remove } = useTestModels(bridge)
  const [draft, setDraft] = useState<TestDraft>(EMPTY_TEST)
  const [sheet, setSheet] = useState<Sheet>()
  const [making, setMaking] = useState<Making>()
  const [openedId, setOpenedId] = useState<string>()
  const [reading, setReading] = useState<{ testId: string; sample: TestSample }>()
  const [asking, setAsking] = useState<string>()
  const [error, setError] = useState<string>()
  const file = useRef<HTMLInputElement>(null)

  const latest = tests?.[0]
  const runningId = latest?.state === "running" ? latest.id : undefined
  useEffect(() => {
    if (!runningId) return
    const page = new AbortController()
    void runTest(runningId, bridge, page.signal)
    return () => page.abort()
  }, [runningId, bridge])

  if (!tests || !own || !state) return null

  const picked = pickedModels(draft, state)
  const hearer =
    state.selected && state.models.some((one) => one.id === state.selected && one.phase === "ready")
      ? state.selected
      : pickedModels(EMPTY_TEST, state).hearers[0]

  const start = async () => {
    setError(undefined)
    try {
      const source = own.length ? draft.source : "built-in"
      await startTest(samplesFor(source, BUILT_IN_SAMPLES, own), picked.cleaners, picked.hearers)
      setSheet(undefined)
    } catch (failed) {
      setError(words(failed))
    }
  }

  /** Opens the form on words just heard, with a model's try at them as the first answer. */
  const make = async (heard: string, recorded?: Float32Array, sound?: Uint8Array) => {
    const id = randomId()
    const engine = heard
      ? suggester(pickedModels(EMPTY_TEST, state).cleaners, own.length)
      : undefined
    setMaking({
      id,
      createdAt: Date.now(),
      editing: false,
      recorded,
      sound,
      suggesting: Boolean(engine),
      draft: {
        heard,
        wanted: engine ? "" : heard,
        ...(recorded && { said: heard }),
        // Most people's samples are all their own, so who spoke carries over.
        country: own[0]?.country ?? "",
        language: own[0]?.language ?? "",
      },
    })
    if (!engine) return
    // A test running holds the models; the reader's own words are the first answer then.
    const reply = runningId ? undefined : await bridge.clean(engine, heard).catch(() => undefined)
    if (!runningId) void bridge.done().catch(() => {})
    setMaking((now) =>
      now?.id === id
        ? { ...now, suggesting: false, draft: { ...now.draft, wanted: reply?.text ?? heard } }
        : now,
    )
  }

  /** Turns a finished recording or file into a sample's words, then opens the form. */
  const hear = async (recorded: Float32Array) => {
    if (!hearer) return
    const heard = await hearRecording(bridge, hearer, recorded)
    if (!heard.text) throw new Error("No words were heard.")
    await make(heard.text, recorded, wavBytes(recorded))
  }

  const edit = async (sample: OwnSample) => {
    const sound = await db.dictationAudio.get(sample.id)
    setMaking({
      id: sample.id,
      createdAt: sample.createdAt,
      editing: true,
      sound: sound?.wav,
      draft: {
        heard: sample.heard,
        wanted: sample.wanted,
        said: sample.said,
        country: sample.country ?? "",
        language: sample.language ?? "",
      },
    })
  }

  const save = async () => {
    if (!making) return
    const { draft: made, recorded, sound } = making
    const text = (value: string | undefined) => value?.trim() || undefined
    const said = text(made.said)
    const country = text(made.country)
    const language = text(made.language)
    const audioMs = recorded ? lengthOf(recorded) : sound && lengthOf(samplesOf(sound))
    try {
      await keepSample(
        {
          id: making.id,
          createdAt: making.createdAt,
          heard: made.heard.trim(),
          wanted: made.wanted.trim(),
          ...(said && { said }),
          ...(audioMs !== undefined && { audioMs }),
          ...(country && { country }),
          ...(language && { language }),
        },
        recorded,
      )
      setMaking(undefined)
      setSheet("samples")
    } catch (failed) {
      tell.error(words(failed))
    }
  }

  const form = (
    <DictationForm
      draft={draft}
      state={state}
      builtIn={BUILT_IN_SAMPLES.length}
      own={own.length}
      recordings={own.filter((one) => one.audioMs !== undefined).length}
      busy={Boolean(runningId)}
      error={error}
      onDraft={setDraft}
      onSamples={() => setSheet("samples")}
      onDownload={(model) => void download(model)}
      onRemove={(model) => void remove(model)}
      onStart={() => void start()}
    />
  )
  const opened = tests.find((one) => one.id === openedId)
  const read = reading && tests.find((one) => one.id === reading.testId)
  const over = Boolean(making || reading)
  const back = () => setSheet("samples")
  return (
    <>
      <DictationTestView
        latest={latest}
        earlier={tests.slice(1)}
        form={form}
        onSample={(test, sample) => setReading({ testId: test.id, sample })}
        onNew={() => setSheet("form")}
        onStop={() => latest && void stopTest(latest.id)}
        onRemove={() => latest && setAsking(latest.id)}
        onOpen={setOpenedId}
      />
      <input
        ref={file}
        type="file"
        accept="audio/*"
        hidden
        onChange={(event) => {
          const chosen = event.target.files?.[0]
          event.target.value = ""
          if (!chosen) return
          void readSound(chosen)
            .then(hear)
            .catch((failed: unknown) => tell.error(words(failed)))
        }}
      />
      <Presence>
        {sheet === "form" && latest && (
          <BottomSheet label="New test" onClose={() => setSheet(undefined)}>
            {form}
          </BottomSheet>
        )}
      </Presence>
      <Presence>
        {sheet === "samples" && !over && (
          <SamplesSheet
            samples={own}
            noModel={!hearer}
            onOpen={(sample) => void edit(sample)}
            onRecord={() => setSheet("record")}
            onFile={() => file.current?.click()}
            onTakes={() => setSheet("takes")}
            onWrite={() => void make("")}
            onClose={() => setSheet(latest ? "form" : undefined)}
          />
        )}
      </Presence>
      <Presence>
        {sheet === "record" && !over && <Recorder onClose={back} onRecorded={hear} />}
      </Presence>
      <Presence>
        {sheet === "takes" && !over && (
          <RecentTakes onClose={back} onPick={(take) => void make(take.heard)} />
        )}
      </Presence>
      <Presence>
        {making && (
          <SampleForm
            draft={making.draft}
            editing={making.editing}
            sound={making.sound}
            suggesting={making.suggesting}
            onDraft={(change) =>
              setMaking((now) => now && { ...now, draft: { ...now.draft, ...change } })
            }
            onSave={() => void save()}
            onDelete={
              making.editing
                ? () => {
                    void dropSample(making.id)
                    setMaking(undefined)
                    back()
                  }
                : undefined
            }
            onClose={() => {
              setMaking(undefined)
              back()
            }}
          />
        )}
      </Presence>
      <Presence>
        {opened && !reading && (
          <BottomSheet label="Earlier test" onClose={() => setOpenedId(undefined)}>
            <DictationResults
              test={opened}
              onSample={(sample) => setReading({ testId: opened.id, sample })}
              onRemove={() => setAsking(opened.id)}
            />
          </BottomSheet>
        )}
      </Presence>
      <Presence>
        {read && reading && (
          <SampleSheet
            test={read}
            sample={reading.sample}
            sets={SAMPLE_SETS}
            onClose={() => setReading(undefined)}
          />
        )}
      </Presence>
      <Presence>
        {asking && (
          <AskOnce
            title="Delete this test?"
            body="Its results go from this device."
            yes="Delete"
            no="Keep"
            onYes={() => {
              void db.dictationTests.delete(asking)
              setAsking(undefined)
              setOpenedId(undefined)
            }}
            onNo={() => setAsking(undefined)}
          />
        )}
      </Presence>
    </>
  )
}

/** Opens the mic for as long as its sheet is up. The words are written down once it stops. */
function Recorder({
  onRecorded,
  onClose,
}: {
  onRecorded: (sound: Float32Array) => Promise<void>
  onClose: () => void
}) {
  const [levels, setLevels] = useState<number[]>()
  const [since, setSince] = useState<number>()
  const [hearing, setHearing] = useState(false)
  const take = useRef<LocalTake>(undefined)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => {
    // Only the sound is wanted: it is heard whole afterwards, the way the test will hear it.
    const recorder = new LocalTake(
      { ...liveLocalModelBridge, transcribe: async () => ({ text: "" }) },
      setLevels,
    )
    take.current = recorder
    let live = true
    recorder.start().then(
      () => live && setSince(Date.now()),
      (failed: unknown) => {
        if (!live) return
        tell.error(micError(failed))
        close.current()
      },
    )
    return () => {
      live = false
      void recorder.cancel()
    }
  }, [])
  const stop = useCallback(async () => {
    const recorder = take.current
    if (!recorder) return
    setHearing(true)
    try {
      await recorder.finish()
      await onRecorded(recorder.audio())
    } catch (failed) {
      tell.error(words(failed))
      close.current()
    }
  }, [onRecorded])
  const stopNow = useRef(stop)
  useEffect(() => {
    stopNow.current = stop
  })
  useEffect(() => {
    if (since === undefined) return
    const timer = setTimeout(() => void stopNow.current(), MAX_SAMPLE_MS)
    return () => clearTimeout(timer)
  }, [since])
  return (
    <RecordSheet
      levels={levels}
      since={since}
      hearing={hearing}
      onStop={() => void stop()}
      onClose={onClose}
    />
  )
}

const TAKE_MOMENT: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
}
const RECENT_TAKES = 30

/** The dictation log's newest rows from every bot's host, a host that is away left out. */
function RecentTakes({
  onPick,
  onClose,
}: {
  onPick: (take: TakeChoice) => void
  onClose: () => void
}) {
  const profiles = useAllProfiles()
  const [takes, setTakes] = useState<TakeChoice[]>()
  useEffect(() => {
    if (!profiles) return
    const page = new AbortController()
    void Promise.all(
      profiles
        .filter((bot) => !bot.disabled && hasBubbleHost(bot))
        .map((bot) =>
          listDictations(
            { baseUrl: bot.baseUrl, apiKey: bot.apiKey },
            { limit: RECENT_TAKES, signal: page.signal },
          )
            .then((rows) => rows.map((row) => ({ row, key: `${bot.id}:${row.id}` })))
            .catch(() => []),
        ),
    ).then((lists) => {
      if (page.signal.aborted) return
      setTakes(
        lists
          .flat()
          .sort((a, b) => orderOf(b.row) - orderOf(a.row))
          .flatMap(({ row, key }) =>
            row.heard
              ? [{ key, heard: row.heard, when: momentWords(row.at, undefined, TAKE_MOMENT) }]
              : [],
          )
          .slice(0, RECENT_TAKES),
      )
    })
    return () => page.abort()
  }, [profiles])
  return <TakesSheet takes={takes} onPick={onPick} onClose={onClose} />
}
