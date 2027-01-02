/**
 * The two on-device models Settings › Dictation offers: Cohere Transcribe 2 Nano, which hears a take
 * through llama.cpp/mtmd, and Smart (Muesli Cleanup 0.8B), which tidies its words through llama.cpp.
 * Import-free so the unit tier pins the catalogue and choices without a phone.
 */

export type LocalModelId = "nano" | "smart"

/** What a model is for: hearing the take, or cleaning up the words it heard. */
export type LocalModelKind = "speech" | "cleanup"

/** How a local take's words are tidied before they are typed. */
export type CleanupMode = "normal" | "smart"

export interface LocalModelFile {
  name: string
  bytes: number
  sha256: string
}

export interface LocalModel {
  id: LocalModelId
  kind: LocalModelKind
  title: string
  /** What the model does, in the reader's words; the picker prints it as the model's one static line. */
  detail: string
  sizeLabel: string
  /** The Hugging Face repository the files download from. */
  repo: string
  files: LocalModelFile[]
}

const NANO_REPO = "ggml-org/cohere-transcribe-2.0-nano-GGUF"
const SMART_REPO = "Muesli-HQ/qwen35-0.8b-muesli-cleanup-v12-gguf"

/** Nano's decoder and its audio projector: the two files the llama.cpp speech engine loads. */
export const NANO_MODEL_FILES: LocalModelFile[] = [
  {
    name: "cohere-transcribe-2.0-nano-Q8_0.gguf",
    bytes: 89_564_544,
    sha256: "f74c2d3aad7fd4d21a35d4f073c52f773174f23f08e45714310defbc5ca711b7",
  },
  {
    name: "mmproj-cohere-transcribe-2.0-nano-Q8_0.gguf",
    bytes: 383_457_888,
    sha256: "8d63b09ac86cea21f190e35a3e7dabd0a1357499590fa9c7984c6e72c51ef90c",
  },
]

/** The weights of the Muesli cleanup model. */
export const SMART_MODEL_FILE: LocalModelFile = {
  name: "qwen35-0.8b-muesli-v12-Q4_K_M.gguf",
  bytes: 529_296_832,
  sha256: "3e3eabc91542e66f672230b7361917f5fa3a1e06ace61e8157c7a34d121abf8a",
}

export const LOCAL_MODELS: LocalModel[] = [
  {
    id: "nano",
    kind: "speech",
    title: "Cohere Transcribe 2 Nano",
    detail: "14 languages, verbatim or clean",
    sizeLabel: "0.5 GB",
    repo: NANO_REPO,
    files: NANO_MODEL_FILES,
  },
  {
    id: "smart",
    kind: "cleanup",
    title: "Muesli Cleanup 0.8B",
    detail: "Cleans up filler words and punctuation.",
    sizeLabel: "0.5 GB",
    repo: SMART_REPO,
    files: [SMART_MODEL_FILE],
  },
]

export const SMART_MODEL_ID: LocalModelId = "smart"

/** The transcription models, in the order the picker lists them. */
export const SPEECH_MODELS: LocalModel[] = LOCAL_MODELS.filter((one) => one.kind === "speech")

export function recommendedModelId(_totalMemoryBytes: number): "nano" {
  return "nano"
}

export function localModel(id: string | undefined): LocalModel | undefined {
  return LOCAL_MODELS.find((one) => one.id === id)
}

/**
 * The transcription models a device's picker lists: the ones its own state reports, which is what
 * keeps a row off a device that cannot run it.
 */
export function speechModelsFor(state: LocalModelsState | undefined): LocalModel[] {
  const offered = (one: LocalModel) => !state || Boolean(statusOf(state, one.id))
  return SPEECH_MODELS.filter(offered)
}

/** Every file's byte count summed: what a download's progress bar runs to. */
export function modelBytes(model: LocalModel): number {
  return model.files.reduce((sum, file) => sum + file.bytes, 0)
}

export type LocalModelPhase = "missing" | "downloading" | "ready" | "error"

/** One model's state on the phone, as the card draws it. */
export interface LocalModelStatus {
  id: LocalModelId
  phase: LocalModelPhase
  /** 0–100 while downloading. */
  progress?: number
  error?: string
}

/** What the phone reports to the model card: this phone's pick and each state. */
export interface LocalModelsState {
  recommended: "nano"
  /** The transcription model this phone has chosen, or null where none is chosen. */
  selected: "nano" | null
  models: LocalModelStatus[]
  /** Whether a local take's words are tidied by Smart or typed as heard. */
  cleanup: CleanupMode
}

export function statusOf(state: LocalModelsState | undefined, id: LocalModelId) {
  return state?.models.find((one) => one.id === id)
}

/** The transcription model the phone has chosen and that is downloaded; null until one is. */
export function chosenModelId(state?: LocalModelsState): string | null {
  const id = state?.selected
  if (!id) return null
  return statusOf(state, id)?.phase === "ready" ? id : null
}

/** Whether a model can be chosen: only one already downloaded can be selected. */
export function selectableModel(state: LocalModelsState | undefined, id: LocalModelId): boolean {
  return statusOf(state, id)?.phase === "ready"
}

/** Whether the Smart cleanup model is downloaded and can be turned on. */
export function smartReady(state: LocalModelsState | undefined): boolean {
  return selectableModel(state, SMART_MODEL_ID)
}

/** What tidies a local take right now: Smart only while chosen and on disk. */
export function chosenCleanup(state?: LocalModelsState): CleanupMode {
  return state?.cleanup === "smart" && smartReady(state) ? "smart" : "normal"
}

/** What the Cleanup row reads: Smart when it runs, else Normal. */
export function cleanupName(state?: LocalModelsState): string {
  return chosenCleanup(state) === "smart"
    ? (localModel(SMART_MODEL_ID)?.title ?? "Muesli Cleanup 0.8B")
    : "Normal"
}

/**
 * The line under a model's name in the picker: its size, then its one static line — the same on
 * every phone.
 */
export function pickerDetail(model: LocalModel): string {
  return `${model.sizeLabel} · ${model.detail}`
}

/** A choice made before its model was downloaded, applied when the download lands. */
export interface PendingModels {
  speech?: LocalModelId
  smart?: boolean
}

/** A pending model's name with how far its download has got, or `undefined` once it isn't downloading. */
function downloading(state: LocalModelsState | undefined, id: LocalModelId | undefined) {
  const status = id ? statusOf(state, id) : undefined
  const title = localModel(id)?.title
  return status?.phase === "downloading" && title
    ? `${title} · ${status.progress ?? 0}%`
    : undefined
}

/** What the card's Model row reads: a model still downloading with its percent, else the chosen one. */
export function modelRowValue(state?: LocalModelsState, pending?: PendingModels): string {
  return (
    downloading(state, pending?.speech) ??
    (localModel(chosenModelId(state) ?? undefined)?.title || "Not selected")
  )
}

/** What the card's Cleanup row reads: Smart with its percent while it downloads, else `cleanupName`. */
export function cleanupRowValue(state?: LocalModelsState, pending?: PendingModels): string {
  return downloading(state, pending?.smart ? SMART_MODEL_ID : undefined) ?? cleanupName(state)
}
