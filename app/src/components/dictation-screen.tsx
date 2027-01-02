/**
 * Dictation, as the Bubble board draws it: Settings › Dictation's Bubble card over its History
 * section at each moment the board shows — off with the four Android grants, turning on at its
 * last step, on with the Bot row and History below, and the Transcription Bot sheet. A story
 * wrapper over the real card, sheet and history entry sheet, with a seeded phone's answers. The Mac
 * app's moments draw its Hold to dictate card, its Key sheet and the overlay a held key shows.
 */
import { ArrowLeftIcon } from "lucide-react"
import { useState } from "react"

import {
  BotBubbleSheet,
  BubbleCard,
  VoiceInputWarning,
  type BubblePickHost,
} from "./bubble-card"
import { DictationEntrySheet, type DictationSheetItem } from "./dictation-history"
import { HoldCard, HoldKeyRecorder } from "./hold-card"
import { HoldOverlayView } from "./hold-overlay-view"
import { LocalModelSheet } from "./local-model-sheet"
import { Presence } from "./presence"
import type { BubbleGrant, BubbleState } from "@/lib/bubble-setup"
import type { HoldPermission, HoldPermissions, HoldSettings } from "@/lib/desktop-dictation"
import type { HoldFrames } from "@/lib/hold-frame"
import {
  chosenModelId,
  cleanupName,
  localModel,
  selectableModel,
  type LocalModelId,
  type LocalModelsState,
} from "@/lib/local-model"
import { byDay } from "@/lib/dictation-history"
import { countWords } from "@/lib/dictation-take"
import type { BubbleFrame } from "@/lib/bubble-frame"
import type { Face } from "@/lib/face"

type BubbleStart =
  | "off"
  | "setup"
  | "on"
  | "grant"
  | "resize"
  | "pick"
  | "local"
  | "empty"
  | "missing"
  | "models"
  | "smart"
  | "nosmart"
  | "changed"
  | "unchanged"
  | "voice"

/** The Mac app's moments: its Hold to dictate card, and the overlay a held key shows. */
type HoldStart =
  | "hold"
  | "hold-allow"
  | "hold-restart"
  | "hold-key"
  | "hold-dune"
  | "hold-compact"
  | "hold-resize"
  | "hold-resize-compact"
  | "hold-bot"
  | "hold-apple"

export type DictationStart = BubbleStart | HoldStart

const isHold = (start: DictationStart): start is HoldStart => start.startsWith("hold")

const HERMES: Face = {
  hue: 150,
  tone: "solid",
  lobes: 7,
  turn: 0.1,
  eyes: "pill",
  finish: "matte",
}
const SCOUT: Face = {
  hue: 290,
  tone: "solid",
  lobes: 7,
  turn: 0.3,
  eyes: "oval",
  finish: "chalk",
}
const ATLAS: Face = {
  hue: 240,
  tone: "solid",
  lobes: 6,
  turn: 0.6,
  eyes: "dot",
  finish: "neon",
}

const HOSTS: BubblePickHost[] = [
  {
    name: "home-server",
    bots: [
      { id: "hermes", name: "Hermes", face: HERMES, speech: "local/whisper-large-v3" },
      {
        id: "scout",
        name: "Scout",
        face: SCOUT,
        speech: "groq/whisper-large-v3-turbo",
      },
    ],
  },
  {
    name: "work-vps",
    bots: [{ id: "atlas", name: "Atlas", face: ATLAS, speech: "Dictation off" }],
  },
]

const MODELS: LocalModelsState = {
  recommended: "full",
  selected: null,
  models: [
    { id: "full", phase: "missing" },
    { id: "lite", phase: "missing" },
    { id: "peel", phase: "missing" },
    { id: "smart", phase: "missing" },
  ],
  cleanup: "normal",
}

const READY: LocalModelsState = {
  recommended: "full",
  selected: "full",
  models: [
    { id: "full", phase: "ready" },
    { id: "lite", phase: "missing" },
    { id: "peel", phase: "missing" },
    { id: "smart", phase: "ready" },
  ],
  cleanup: "smart",
}

/** A Mac on macOS 26: Apple Speech beside the downloaded models, chosen. */
const MAC_APPLE: LocalModelsState = {
  recommended: "full",
  selected: "apple",
  models: [
    { id: "full", phase: "missing" },
    { id: "lite", phase: "ready" },
    { id: "smart", phase: "missing" },
    { id: "apple", phase: "ready" },
  ],
  cleanup: "normal",
}

const LITE: LocalModelsState = {
  recommended: "lite",
  selected: "lite",
  models: [
    { id: "full", phase: "missing" },
    { id: "lite", phase: "ready" },
    { id: "peel", phase: "missing" },
    { id: "smart", phase: "missing" },
  ],
  cleanup: "normal",
}

const STATE: Record<
  BubbleStart,
  { state: BubbleState; asking: BubbleGrant | null; bot: string; models: LocalModelsState }
> = {
  off: {
    state: {
      enabled: false,
      running: false,
      localTranscription: false,
      microphone: true,
      overlay: false,
      accessibility: false,
      battery: false,
    },
    asking: null,
    bot: "Hermes",
    models: MODELS,
  },
  setup: {
    state: {
      enabled: false,
      running: false,
      localTranscription: false,
      microphone: true,
      overlay: true,
      accessibility: true,
      battery: false,
    },
    asking: "battery",
    bot: "Hermes",
    models: MODELS,
  },
  on: {
    state: {
      enabled: true,
      running: true,
      localTranscription: false,
      microphone: true,
      overlay: true,
      accessibility: true,
      battery: true,
    },
    asking: null,
    bot: "Hermes",
    models: READY,
  },
  grant: {
    state: {
      enabled: true,
      running: true,
      localTranscription: false,
      microphone: true,
      overlay: true,
      accessibility: false,
      battery: true,
    },
    asking: null,
    bot: "Hermes",
    models: READY,
  },
  resize: {
    state: {
      enabled: true,
      running: true,
      localTranscription: false,
      microphone: true,
      overlay: true,
      accessibility: true,
      battery: true,
    },
    asking: null,
    bot: "Hermes",
    models: READY,
  },
  pick: {
    state: {
      enabled: true,
      running: true,
      localTranscription: false,
      microphone: true,
      overlay: true,
      accessibility: true,
      battery: true,
    },
    asking: null,
    bot: "Hermes",
    models: READY,
  },
  local: {
    state: {
      enabled: true,
      running: true,
      localTranscription: true,
      microphone: true,
      overlay: true,
      accessibility: true,
      battery: true,
    },
    asking: null,
    bot: "Hermes",
    models: READY,
  },
  empty: {
    state: {
      enabled: true,
      running: true,
      localTranscription: true,
      microphone: true,
      overlay: true,
      accessibility: true,
      battery: true,
    },
    asking: null,
    bot: "Hermes",
    models: MODELS,
  },
  missing: {
    state: {
      enabled: true,
      running: true,
      localTranscription: true,
      microphone: true,
      overlay: true,
      accessibility: true,
      battery: true,
    },
    asking: null,
    bot: "Hermes",
    models: MODELS,
  },
  models: {
    state: {
      enabled: true,
      running: true,
      localTranscription: true,
      microphone: true,
      overlay: true,
      accessibility: true,
      battery: true,
    },
    asking: null,
    bot: "Hermes",
    models: LITE,
  },
  smart: {
    state: {
      enabled: true,
      running: true,
      localTranscription: true,
      microphone: true,
      overlay: true,
      accessibility: true,
      battery: true,
    },
    asking: null,
    bot: "Hermes",
    models: READY,
  },
  nosmart: {
    state: {
      enabled: true,
      running: true,
      localTranscription: true,
      microphone: true,
      overlay: true,
      accessibility: true,
      battery: true,
    },
    asking: null,
    bot: "Hermes",
    models: READY,
  },
  // The two History moments open one take's sheet over the card as it looks with Smart chosen.
  changed: {
    state: {
      enabled: true,
      running: true,
      localTranscription: true,
      microphone: true,
      overlay: true,
      accessibility: true,
      battery: true,
    },
    asking: null,
    bot: "Hermes",
    models: READY,
  },
  unchanged: {
    state: {
      enabled: true,
      running: true,
      localTranscription: true,
      microphone: true,
      overlay: true,
      accessibility: true,
      battery: true,
    },
    asking: null,
    bot: "Hermes",
    models: READY,
  },
  voice: {
    state: {
      enabled: true,
      running: true,
      localTranscription: false,
      microphone: true,
      overlay: true,
      accessibility: true,
      battery: true,
    },
    asking: null,
    bot: "Hermes",
    models: READY,
  },
}

const FACES: Record<string, { name: string; face: Face }> = {
  Hermes: { name: "Hermes", face: HERMES },
  Scout: { name: "Scout", face: SCOUT },
}

const NOW = Date.now()
const HOUR = 3_600_000
const DAY = 24 * HOUR

function readyModel(state: LocalModelsState, id: LocalModelId): LocalModelsState {
  return {
    ...state,
    models: state.models.map((one) => (one.id === id ? { id, phase: "ready" } : one)),
  }
}

function missingModel(state: LocalModelsState, id: LocalModelId): LocalModelsState {
  return {
    ...state,
    models: state.models.map((one) => (one.id === id ? { id, phase: "missing" } : one)),
  }
}

function history(
  id: string,
  bot: string,
  text: string,
  ago: number,
  extra: Partial<DictationSheetItem["row"]> = {},
): DictationSheetItem {
  return {
    bot: { name: bot },
    row: {
      id,
      text,
      words: countWords(text),
      ms: 4_200,
      at: NOW - ago,
      seenAt: NOW - ago,
      ...extra,
    },
  }
}

const HISTORY: DictationSheetItem[] = [
  history("h0", "Hermes", "Testing one, two, three.", 20 * 60_000, {
    // Smart cleanup answered this one with the words it was given: the sheet says it ran and that
    // there was nothing to change.
    heard: "Testing one, two, three.",
    level: "smart",
    cleaned: false,
    provider: "Local",
    model: "Fluid Speech Pro",
  }),
  history(
    "h1",
    "Hermes",
    "Remind me to call the dentist tomorrow morning and reschedule the cleaning for next week.",
    HOUR,
    {
      heard:
        "remind me to call the dentist tomorrow morning and reschedule the cleaning for next week",
      level: "medium",
      cleaned: true,
      provider: "groq",
      model: "whisper-large-v3",
    },
  ),
  history(
    "h2",
    "Scout",
    "Send Maya the invoice for the November work and copy the accountant.",
    2 * HOUR,
    {
      heard: "Send Maya the invoice for the November work and copy the accountant.",
      provider: "Local",
      model: "Fluid Speech Pro",
    },
  ),
  history("h3", "Hermes", "Add oat milk and coffee beans to the shopping list.", DAY + HOUR),
  history(
    "h4",
    "Hermes",
    "Move my 3pm with Tom to Thursday at 10, then book the train to Bristol.",
    2 * DAY,
    { level: "light", cleaned: false },
  ),
  history("h5", "Scout", "Book a table for four at seven on Friday.", 3 * DAY),
]

export function DictationScreen({ start }: { start: DictationStart }) {
  return isHold(start) ? <HoldBoard start={start} /> : <BubbleBoard start={start} />
}

/** History under the card, every bot's takes by day, as the page draws it on a phone and a Mac. */
function BoardHistory({ onOpen }: { onOpen: (item: DictationSheetItem) => void }) {
  const groups = byDay(
    HISTORY.map((item) => ({ item, at: item.row.at, seenAt: item.row.seenAt })),
    NOW,
  )
  return (
    <div className="mt-5 flex flex-col gap-5">
      {groups.map((group) => (
        <section key={group.key} className="flex flex-col gap-1.5">
          <h3 className="px-5 text-[13px] font-semibold text-muted-foreground">{group.label}</h3>
          <div className="flex flex-col divide-y divide-border overflow-hidden rounded-[20px] bg-card ring-1 ring-border">
            {group.rows.map(({ item }) => (
              <button
                key={item.row.id}
                type="button"
                onClick={() => onOpen(item)}
                className="flex min-h-[60px] flex-col items-start gap-1 bg-transparent px-4 py-3 text-left hover:bg-accent"
              >
                <span className="line-clamp-2 text-base">{item.row.text}</span>
                <span className="text-[13px] text-muted-foreground">
                  {item.bot.name} · {item.row.words} words
                </span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

/** The page's bar, the same on the phone's page and the Mac's. */
function DictationBar() {
  return (
    <header className="flex h-15 shrink-0 items-center gap-2 px-2">
      <button
        type="button"
        aria-label="Back to Settings"
        className="inline-flex size-11 items-center justify-center rounded-full hover:bg-accent"
      >
        <ArrowLeftIcon className="size-[22px]" />
      </button>
      <h2 className="text-xl font-semibold tracking-[-0.01em]">Dictation</h2>
    </header>
  )
}

const HELD_WORDS = ["Move", "the", "standup", "to", "ten", "and", "tell", "the", "team"]
const HELD_LEVELS = [0.2, 0.5, 0.8, 0.4, 0.65, 0.3, 0.9, 0.55, 0.35, 0.7, 0.45, 0.25]

/**
 * The Mac app's Dictation page: the Hold to dictate card on, with its Key sheet or with what macOS
 * still has to allow, and the overlay a held key shows over whatever app is in front, in each look.
 */
function HoldBoard({ start }: { start: HoldStart }) {
  const [settings, setSettings] = useState<HoldSettings>({
    enabled: true,
    key: ["AltRight"],
    look: start === "hold-compact" || start === "hold-resize-compact" ? "compact" : "dune",
    localTranscription: start !== "hold-bot",
  })
  const [permissions, setPermissions] = useState<HoldPermissions>({
    accessibility: start !== "hold-allow" && start !== "hold-restart",
    inputMonitoring: start !== "hold-allow" && start !== "hold-restart",
  })
  const [asked, setAsked] = useState<HoldPermission[]>(
    start === "hold-restart" ? ["inputMonitoring"] : [],
  )
  const [frames, setFrames] = useState<HoldFrames>({
    dune: { zoom: 0.6, transparency: 0.3 },
    compact: { zoom: 0.8, transparency: 0 },
  })
  const [recordingKey, setRecordingKey] = useState(start === "hold-key")
  const [openEntry, setOpenEntry] = useState<DictationSheetItem | null>(null)
  const [modelPick, setModelPick] = useState(start === "hold-apple")
  const [models, setModels] = useState(start === "hold-apple" ? MAC_APPLE : LITE)
  const [botPick, setBotPick] = useState(false)
  const [bot, setBot] = useState("Hermes")
  const held = start === "hold-dune" || start === "hold-compact"
  return (
    <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-background text-foreground">
      <DictationBar />
      <div className="flex flex-1 flex-col gap-3 overflow-auto px-4 pt-1 pb-6">
        <div className="mx-auto flex w-full max-w-[600px] flex-col">
          <HoldCard
            settings={settings}
            permissions={permissions}
            localTranscription={settings.localTranscription}
            botName={bot}
            modelName={localModel(chosenModelId(models) ?? undefined)?.title ?? "Not selected"}
            cleanupName={cleanupName(models, true)}
            smartCleanup
            onLocalTranscription={(on) =>
              setSettings((now) => ({ ...now, localTranscription: on }))
            }
            onPickBot={() => setBotPick(true)}
            onToggle={(enabled) => setSettings((now) => ({ ...now, enabled }))}
            asked={asked}
            onAllow={(which) =>
              // Accessibility is read live and hears the key too, so the shell reports both at
              // once; Input Monitoring waits for a restart.
              which === "accessibility"
                ? setPermissions({ accessibility: true, inputMonitoring: true })
                : setAsked((now) => (now.includes(which) ? now : [...now, which]))
            }
            onRestart={() => setPermissions({ accessibility: true, inputMonitoring: true })}
            onPickKey={() => setRecordingKey(true)}
            onLook={(look) => setSettings((now) => ({ ...now, look }))}
            frames={frames}
            onFrame={(look, frame) => setFrames((now) => ({ ...now, [look]: frame }))}
            resizing={start === "hold-resize" || start === "hold-resize-compact"}
            onPickModel={() => setModelPick(true)}
            onPickCleanup={() => setModelPick(true)}
          />
          <BoardHistory onOpen={setOpenEntry} />
        </div>
      </div>
      {held && (
        <HoldOverlayView
          look={settings.look}
          phase="listening"
          words={HELD_WORDS}
          levels={HELD_LEVELS}
          startedAt={NOW - 7000}
          target={start === "hold-dune" ? { name: "Notes" } : null}
        />
      )}
      <Presence>
        {recordingKey && (
          <HoldKeyRecorder
            chosen={settings.key}
            start={start === "hold-key" ? ["ControlLeft", "Space"] : undefined}
            onPick={(key) => {
              setSettings((now) => ({ ...now, key }))
              setRecordingKey(false)
            }}
            onClose={() => setRecordingKey(false)}
          />
        )}
      </Presence>
      <Presence>
        {botPick && (
          <BotBubbleSheet
            hosts={HOSTS}
            chosenId={bot === "Hermes" ? "hermes" : bot === "Scout" ? "scout" : "atlas"}
            onPick={(picked) => {
              setBot(picked.name)
              setBotPick(false)
            }}
            onClose={() => setBotPick(false)}
          />
        )}
      </Presence>
      <Presence>
        {openEntry && (
          <DictationEntrySheet
            item={openEntry}
            onClose={() => setOpenEntry(null)}
            onDelete={async () => setOpenEntry(null)}
          />
        )}
      </Presence>
      <Presence>
        {modelPick && (
          <LocalModelSheet
            state={models}
            smartCleanup
            onPick={(id) => {
              if (id === "smart" || !selectableModel(models, id)) return
              setModels({ ...models, selected: id })
              setModelPick(false)
            }}
            onCleanup={(mode) => {
              if (mode === "smart" && !selectableModel(models, "smart")) return
              setModels({ ...models, cleanup: mode })
            }}
            onDownload={(id) => setModels(readyModel(models, id))}
            onDelete={(id) =>
              setModels({
                ...missingModel(models, id),
                cleanup: id === "smart" ? "normal" : models.cleanup,
              })
            }
            onClose={() => setModelPick(false)}
          />
        )}
      </Presence>
    </div>
  )
}

function BubbleBoard({ start }: { start: BubbleStart }) {
  const seed = STATE[start]
  const [state, setState] = useState(seed.state)
  const [asking, setAsking] = useState(seed.asking)
  const [picking, setPicking] = useState(start === "pick")
  const [modelPick, setModelPick] = useState(
    start === "models" || start === "missing" || start === "smart" || start === "nosmart",
  )
  const smartCleanup = start !== "nosmart"
  const [models, setModels] = useState(seed.models)
  const [bot, setBot] = useState(seed.bot)
  const [frame, setFrame] = useState<BubbleFrame>({ size: 1.15, transparency: 0.3 })
  // The two History moments start with one take's sheet open, so the screenshot is of the sheet.
  const opened = start === "unchanged" ? "h0" : start === "changed" ? "h1" : undefined
  const [openEntry, setOpenEntry] = useState<DictationSheetItem | null>(
    HISTORY.find((item) => item.row.id === opened) ?? null,
  )
  return (
    <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-background text-foreground">
      <DictationBar />
      <div className="flex flex-1 flex-col gap-3 overflow-auto px-4 pt-1 pb-6">
        <div className="mx-auto flex w-full max-w-[600px] flex-col">
          {start === "voice" && (
            <div className="mb-5">
              <VoiceInputWarning voice="Not chosen" onOpen={() => undefined} />
            </div>
          )}
          <BubbleCard
            state={state}
            bot={FACES[bot]}
            modelName={localModel(chosenModelId(models) ?? undefined)?.title ?? "Not selected"}
            cleanupName={cleanupName(models, smartCleanup)}
            smartCleanup={smartCleanup}
            asking={asking}
            onToggle={(on) => {
              setState((now) => ({ ...now, enabled: on }))
              setAsking(null)
            }}
            onLocalTranscription={(on) => setState((now) => ({ ...now, localTranscription: on }))}
            onPickModel={() => setModelPick(true)}
            onPickCleanup={() => setModelPick(true)}
            onGrant={(grant) => {
              if (asking !== grant) return
              const next = { ...state, [grant]: true } as BubbleState
              setState(next)
              if (next.overlay && next.accessibility && next.microphone) setAsking(null)
              else if (grant === "overlay") setAsking("accessibility")
            }}
            onNotNow={() => setAsking(null)}
            onPickBot={() => setPicking(true)}
            frame={frame}
            onFrame={setFrame}
            resizing={start === "resize"}
          />
          <BoardHistory onOpen={setOpenEntry} />
        </div>
      </div>
      <Presence>
        {picking && (
          <BotBubbleSheet
            hosts={HOSTS}
            chosenId={bot === "Hermes" ? "hermes" : bot === "Scout" ? "scout" : "atlas"}
            onPick={(picked) => {
              setBot(picked.name)
              setPicking(false)
            }}
            onClose={() => setPicking(false)}
          />
        )}
      </Presence>
      <Presence>
        {modelPick && (
          <LocalModelSheet
            state={models}
            smartCleanup={smartCleanup}
            onPick={(id) => {
              if (id === "smart" || !selectableModel(models, id)) return
              setModels({ ...models, selected: id })
              setModelPick(false)
            }}
            onCleanup={(mode) => {
              if (mode === "smart" && (!smartCleanup || !selectableModel(models, "smart"))) return
              setModels({ ...models, cleanup: mode })
            }}
            onDownload={(id) => setModels(readyModel(models, id))}
            onDelete={(id) =>
              setModels({
                ...missingModel(models, id),
                cleanup: id === "smart" ? "normal" : models.cleanup,
              })
            }
            onClose={() => setModelPick(false)}
          />
        )}
      </Presence>
      <Presence>
        {openEntry && (
          <DictationEntrySheet
            item={openEntry}
            onClose={() => setOpenEntry(null)}
            onDelete={async () => setOpenEntry(null)}
          />
        )}
      </Presence>
    </div>
  )
}
