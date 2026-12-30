/** Settings › Developer › Dictation test: the form, a test running, finished and stopped, one sample's replies, and making a sample from a recording, a dictation or typed words. */
import type { Meta, StoryObj } from "@storybook/react-vite"
import { useState } from "react"

import {
  EMPTY_TEST,
  type DictationTest,
  type OwnSample,
  type TestDraft,
} from "@/lib/dictation-test"
import { BUILT_IN_SAMPLES, SAMPLE_SETS } from "@/lib/dictation-test-samples"
import type { LocalModelsState } from "@/lib/local-model"
import { BOTS } from "./bots"
import { RecordSheet, SampleForm, SamplesSheet, TakesSheet } from "./dictation-samples"
import { DictationForm, DictationTestView, SampleSheet } from "./dictation-test"
// What the four models really answered to the built-in samples, run by the Mac's engine on Linux.
import replies from "./dictation-test-replies.json"
import { HubScope } from "./hub-scope"

const meta = {
  title: "Redesign/Molecules/Dictation test",
  parameters: { layout: "padded" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const noop = () => undefined
const NOW = new Date(2026, 11, 25, 15, 0).getTime()

const OWN: OwnSample[] = [
  {
    id: "own-1",
    createdAt: NOW - 60_000,
    heard: "so tell Bilal the walls are ready no wait the doors are ready",
    said: "So tell Bilal the walls are ready, no wait, the doors are ready.",
    wanted: "Tell Bilal the doors are ready.",
    audioMs: 6_400,
    country: "Pakistan",
    language: "Urdu",
  },
  {
    id: "own-2",
    createdAt: NOW - 120_000,
    heard: "um send the invoice on the 3rd",
    wanted: "Send the invoice on the 3rd.",
  },
]

const STATE: LocalModelsState = {
  recommended: "full",
  selected: "lite",
  models: [
    { id: "full", phase: "missing" },
    { id: "lite", phase: "ready" },
    { id: "smart", phase: "ready" },
  ],
  cleanup: "smart",
  smartEngine: "muesli",
  engines: [
    { id: "muesli", phase: "ready" },
    { id: "coot", phase: "ready" },
    { id: "emberon", phase: "downloading", progress: 42 },
    { id: "speakoflow", phase: "missing" },
  ],
}

const FINISHED: DictationTest = {
  id: "t1",
  createdAt: NOW,
  state: "finished",
  cleaners: ["muesli", "coot", "emberon", "speakoflow"],
  hearers: ["full", "lite"],
  samples: [...BUILT_IN_SAMPLES, { ...OWN[0] }],
  cleaned: {
    muesli: { ...replies.muesli, "own-1": { text: "Tell Bilal the doors are ready.", ms: 540 } },
    coot: { ...replies.coot, "own-1": { text: "Tell Bilal the doors are ready.", ms: 610 } },
    emberon: {
      ...replies.emberon,
      "own-1": { text: "So tell Bilal the walls are ready, the doors are ready.", ms: 220 },
    },
    speakoflow: {
      ...replies.speakoflow,
      "own-1": { text: "So tell Bilal the doors are ready.", ms: 480 },
    },
  },
  heard: {
    full: {
      "own-1": {
        text: "So tell Bilal the walls are ready, no wait, the doors are ready.",
        ms: 1_400,
      },
    },
    lite: {
      "own-1": {
        text: "So tell Billy the walls are ready, no wait, the doors are ready.",
        ms: 800,
      },
    },
  },
  broken: {},
}

/** The first `n` replies of a model, as a test part way through holds them. */
const some = (all: Record<string, { text: string; ms: number }>, n: number) =>
  Object.fromEntries(Object.entries(all).slice(0, n))

const RUNNING: DictationTest = {
  ...FINISHED,
  state: "running",
  hearers: [],
  samples: BUILT_IN_SAMPLES,
  cleaned: { muesli: replies.muesli, coot: some(replies.coot, 15) },
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <HubScope bot={BOTS[0]} className="mx-auto flex w-[600px] max-w-full flex-col gap-6">
      {children}
    </HubScope>
  )
}

function Form({ own = OWN, state = STATE }: { own?: OwnSample[]; state?: LocalModelsState }) {
  const [draft, setDraft] = useState<TestDraft>(EMPTY_TEST)
  return (
    <DictationForm
      draft={draft}
      state={state}
      builtIn={BUILT_IN_SAMPLES.length}
      own={own.length}
      recordings={own.filter((one) => one.audioMs).length}
      onDraft={setDraft}
      onSamples={noop}
      onDownload={noop}
      onRemove={noop}
      onStart={noop}
    />
  )
}

const view = (latest: DictationTest, earlier: DictationTest[] = []) => (
  <Page>
    <DictationTestView
      latest={latest}
      earlier={earlier}
      form={null}
      onSample={noop}
      onNew={noop}
      onStop={noop}
      onRemove={noop}
      onOpen={noop}
    />
  </Page>
)

/** Before the first test: no samples of the reader's own, one model on the device. */
export const First: Story = {
  render: () => (
    <Page>
      <Form
        own={[]}
        state={{
          ...STATE,
          engines: STATE.engines?.map((one) => ({
            id: one.id,
            phase: one.id === "muesli" ? "ready" : "missing",
          })),
        }}
      />
    </Page>
  ),
}

/** The reader's own samples beside the built-in ones, a recording among them, and a download running. */
export const New: Story = {
  render: () => (
    <Page>
      <Form />
    </Page>
  ),
}

export const Running: Story = { render: () => view(RUNNING) }

export const Finished: Story = {
  render: () => view(FINISHED, [{ ...RUNNING, id: "t0", state: "stopped" }]),
}

/** A model that couldn't load says why, and the rest are still compared. */
export const ModelBroken: Story = {
  render: () =>
    view({
      ...FINISHED,
      cleaned: { muesli: FINISHED.cleaned.muesli, coot: FINISHED.cleaned.coot },
      broken: {
        emberon: "Unable to load the model.",
        speakoflow: "Download SpeakoFlow Mini 0.8B first.",
      },
    }),
}

/** Only transcription models, with no Smart model on the device: they are what the test compares. */
export const HearingOnly: Story = {
  render: () => view({ ...FINISHED, cleaners: [], cleaned: {}, samples: [OWN[0]] }),
}

/** No model beat typing the words as they were heard. */
export const NoneBetter: Story = {
  render: () =>
    view({
      ...FINISHED,
      hearers: [],
      cleaners: ["emberon"],
      samples: BUILT_IN_SAMPLES.filter(
        (one) => one.heard.toLowerCase() === one.wanted.toLowerCase(),
      ),
    }),
}

/** A sample with sound, opened: each model's words marked against the answer. */
export const Sample: Story = {
  render: () => (
    <Page>
      <SampleSheet test={FINISHED} sample={OWN[0]} sets={SAMPLE_SETS} onClose={noop} />
    </Page>
  ),
}

/** A built-in sample, credited to the set it came from. */
export const BuiltInSample: Story = {
  render: () => (
    <Page>
      <SampleSheet
        test={FINISHED}
        sample={BUILT_IN_SAMPLES[16]}
        sets={SAMPLE_SETS}
        onClose={noop}
      />
    </Page>
  ),
}

export const MySamples: Story = {
  render: () => (
    <Page>
      <SamplesSheet
        samples={OWN}
        onOpen={noop}
        onRecord={noop}
        onFile={noop}
        onTakes={noop}
        onWrite={noop}
        onClose={noop}
      />
    </Page>
  ),
}

/** No transcription model yet, so sound can't be used. */
export const MySamplesNoModel: Story = {
  render: () => (
    <Page>
      <SamplesSheet
        samples={[]}
        noModel
        onOpen={noop}
        onRecord={noop}
        onFile={noop}
        onTakes={noop}
        onWrite={noop}
        onClose={noop}
      />
    </Page>
  ),
}

export const Recording: Story = {
  render: () => (
    <Page>
      <RecordSheet
        levels={Array.from({ length: 32 }, (_, i) => Math.abs(Math.sin(i * 0.9)) * 0.8)}
        since={NOW}
        onStop={noop}
        onClose={noop}
      />
    </Page>
  ),
}

export const RecentDictations: Story = {
  render: () => (
    <Page>
      <TakesSheet
        takes={[
          { key: "a", heard: "um can you move the standup to ten", when: "Dec 25, 2:10 PM" },
          { key: "b", heard: "tell Sara the build is green", when: "Dec 25, 11:32 AM" },
        ]}
        onPick={noop}
        onClose={noop}
      />
    </Page>
  ),
}

/** A recording's answer: a model's first try, there to be corrected. */
export const NewSample: Story = {
  render: () => (
    <Page>
      <SampleForm
        draft={{
          heard: OWN[0].heard,
          said: OWN[0].said,
          wanted: OWN[0].wanted,
          country: "Pakistan",
          language: "Urdu",
        }}
        sound={new Uint8Array(44)}
        onDraft={noop}
        onSave={noop}
        onClose={noop}
      />
    </Page>
  ),
}

export const WriteSample: Story = {
  render: () => (
    <Page>
      <SampleForm
        draft={{ heard: "", wanted: "", country: "", language: "" }}
        onDraft={noop}
        onSave={noop}
        onClose={noop}
      />
    </Page>
  ),
}
