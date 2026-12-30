/**
 * The on-device models Settings › Dictation offers: Fluid Speech Pro files from
 * `litert-community/fluid-speech-pro` that transcribe a take, and Smart, which tidies its words, with
 * their sizes and SHA-256 checksums and which transcription set this phone should download. Smart runs
 * Muesli Cleanup 0.8B unless Developer picks Coot Scribe 0.8B, Emberon-2 350M or SpeakoFlow Mini 0.8B (`SMART_ENGINES`). Import-free so the unit tier pins the
 * choice without a phone.
 */

export type LocalModelId = "full" | "lite" | "peel" | "smart" | "apple"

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
  /** What the phone runs it on, or what it does, in the reader's words; the picker prints it as the model's one static line. */
  detail: string
  sizeLabel: string
  /** The Hugging Face repository the files download from. */
  repo: string
  files: LocalModelFile[]
}

const TOKENIZER: LocalModelFile = {
  name: "tokenizer.json",
  bytes: 1_159_960,
  sha256: "45a7f44c5e012cfd09e72b333274370ba7785740d27fb1486364e0bb7bbf8b1a",
}
const DECODER: LocalModelFile = {
  name: "fluid_speech_pro_decoder_i8.tflite",
  bytes: 17_866_768,
  sha256: "f33850b82dc81f16978b13158027d1be708129db09115a4300b76cac68f594be",
}
export const MEL_20S: LocalModelFile = {
  name: "fluid_speech_pro_mel_20s.tflite",
  bytes: 2_252_068,
  sha256: "7684c1444fd4d1dfd6bf51c33d9548312fd2322ead7bcfd269ee3218f45ba28a",
}
export const ENCODER_I8_20S: LocalModelFile = {
  name: "fluid_speech_pro_encoder_20s_i8.tflite",
  bytes: 640_882_528,
  sha256: "4706e10d44c457ad0135e3ac42f73371cea72aeb9fa4122da36ca664f299adcd",
}
export const ENCODER_F16_20S: LocalModelFile = {
  name: "fluid_speech_pro_encoder_20s_f16.tflite",
  bytes: 1_219_256_704,
  sha256: "b11618955cf618bb2a4f6a04bca1bee88db1af50f881fb76f3816d2f3a3ec3cc",
}

/** The weights of the engine behind Smart until Developer picks another: Muesli Cleanup 0.8B. */
export const SMART_MODEL_FILE: LocalModelFile = {
  name: "qwen35-0.8b-muesli-v12-Q4_K_M.gguf",
  bytes: 529_296_832,
  sha256: "3e3eabc91542e66f672230b7361917f5fa3a1e06ace61e8157c7a34d121abf8a",
}

const SPEECH_REPO = "litert-community/fluid-speech-pro"
const SMART_REPO = "Muesli-HQ/qwen35-0.8b-muesli-cleanup-v12-gguf"
const PEEL_REPO = "BananaPeelLabs/peel-listen-1"

/**
 * Peel Listen 1's 71 MB set: the encoder, decoder and joiner ONNX graphs and the 500 pieces they
 * answer in, which the phone fetches from the repository's own `71mb` folder.
 */
const PEEL_FILES: LocalModelFile[] = [
  {
    name: "encoder.int8.onnx",
    bytes: 69_150_050,
    sha256: "1d4aebf88769c32a29b0c57a27b66cb6e857b2816a42543f44715a92bb903299",
  },
  {
    name: "decoder.int8.onnx",
    bytes: 1_317_934,
    sha256: "f563130651337cc46c051b1610feca10c546efe0831d4a9e4add25b896543baa",
  },
  {
    name: "joiner.int8.onnx",
    bytes: 261_395,
    sha256: "7aa80a0f34fc9892ced0786ca352e479462386dba265788535a198fa718b2cb7",
  },
  {
    name: "tokens.txt",
    bytes: 5_180,
    sha256: "a238b7a0fa67aa6be998ca13dd129d69c50639970583e32232dd149e5448210a",
  },
]

/**
 * The speech model sets and the Smart cleanup model this device can download. Smart's row carries
 * the default engine; `smartModelFor` gives it the size of the one Developer picked, whose file and
 * checksum the device keeps (`LocalSttModels.SMART_ENGINES` on a phone, `catalogue.rs` on a Mac).
 */
export const LOCAL_MODELS: LocalModel[] = [
  {
    id: "full",
    kind: "speech",
    title: "Fluid Speech Pro",
    detail: "Slower, more accurate transcription",
    sizeLabel: "1.2 GB",
    repo: SPEECH_REPO,
    files: [MEL_20S, ENCODER_F16_20S, DECODER, TOKENIZER],
  },
  {
    id: "lite",
    kind: "speech",
    title: "Fluid Speech Pro Lite",
    detail: "Faster, good for everyday use",
    sizeLabel: "0.7 GB",
    repo: SPEECH_REPO,
    files: [MEL_20S, ENCODER_I8_20S, DECODER, TOKENIZER],
  },
  {
    id: "peel",
    kind: "speech",
    title: "Peel Listen 1",
    detail: "Experimental: quick, English only",
    sizeLabel: "71 MB",
    repo: PEEL_REPO,
    files: PEEL_FILES,
  },
  {
    id: "smart",
    kind: "cleanup",
    title: "Smart",
    detail: "Cleans up filler words and punctuation.",
    sizeLabel: "0.5 GB",
    repo: SMART_REPO,
    files: [SMART_MODEL_FILE],
  },
]

export const SMART_MODEL_ID: LocalModelId = "smart"

/**
 * Apple Speech: macOS 26's own speech model, which the Mac app offers beside Fluid Speech Pro where
 * the Mac can run it. The system downloads and keeps it, so it has no files of ours and is not in the
 * phone's catalogue; the Model sheet lists it only when the Mac's state does.
 */
export const APPLE_MODEL: LocalModel = {
  id: "apple",
  kind: "speech",
  title: "Apple Speech",
  detail: "Built into macOS",
  sizeLabel: "On this Mac",
  repo: "",
  files: [],
}

/** The transcription models, in the order the picker lists them. */
export const SPEECH_MODELS: LocalModel[] = LOCAL_MODELS.filter((one) => one.kind === "speech")

/** Phones under 8 GB of RAM get the smaller CPU set, which needs far less memory to load. */
export const LITE_UNDER_BYTES = 8 * 1024 ** 3

export function recommendedModelId(totalMemoryBytes: number): "full" | "lite" {
  return totalMemoryBytes > 0 && totalMemoryBytes < LITE_UNDER_BYTES ? "lite" : "full"
}

export function localModel(id: string | undefined): LocalModel | undefined {
  if (id === APPLE_MODEL.id) return APPLE_MODEL
  return LOCAL_MODELS.find((one) => one.id === id)
}

/**
 * The transcription models a device's picker lists: the ones its own state reports, which is what
 * keeps a row off a device that cannot run it. The Mac and Windows shells run the Fluid sets and
 * Apple's model and nothing else, so Peel Listen 1 — the phone's ONNX graphs — is listed only where
 * the phone's plugin answers for it (ADR 0349).
 */
export function speechModelsFor(state: LocalModelsState | undefined): LocalModel[] {
  const offered = (one: LocalModel) => !state || Boolean(statusOf(state, one.id))
  return [...SPEECH_MODELS.filter(offered), ...(offered(APPLE_MODEL) ? [APPLE_MODEL] : [])]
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

/** What the phone reports to the model card: this phone's pick, recommendation and each state. */
export interface LocalModelsState {
  recommended: "full" | "lite"
  /** The transcription model this phone has chosen, or null where none is chosen. */
  selected: "full" | "lite" | "peel" | "apple" | null
  models: LocalModelStatus[]
  /** Whether a local take's words are tidied by the Smart model or typed as heard. */
  cleanup: CleanupMode
  /** Which model stands behind Smart on this device (Developer › Smart model). */
  smartEngine?: SmartEngineId
  /** Every Smart model by its own id, whichever one Smart is on (Developer › Dictation test). */
  engines?: SmartEngineStatus[]
}

export type SmartEngineStatus = Omit<LocalModelStatus, "id"> & { id: SmartEngineId }

/** A model Smart can run, picked in Developer: Smart stays one row wherever a reader sees it. */
export type SmartEngineId = "coot" | "muesli" | "emberon" | "speakoflow"

export interface SmartEngine {
  id: SmartEngineId
  title: string
  detail: string
  sizeLabel: string
}

/** The Smart engines, as the phone's `LocalSttModels.kt` and the Mac's `catalogue.rs` name them; the default, Muesli, first. */
export const SMART_ENGINES: SmartEngine[] = [
  {
    id: "muesli",
    title: "Muesli Cleanup 0.8B",
    detail: "Qwen3.5-0.8B fine-tune, Apache-2.0",
    sizeLabel: "0.5 GB",
  },
  {
    id: "coot",
    title: "Coot Scribe 0.8B",
    detail: "Qwen3.5-0.8B fine-tune, MIT",
    sizeLabel: "0.5 GB",
  },
  {
    id: "emberon",
    title: "Emberon-2 350M",
    detail: "LFM2.5-350M fine-tune, LFM licence",
    sizeLabel: "0.2 GB",
  },
  {
    id: "speakoflow",
    title: "SpeakoFlow Mini 0.8B",
    detail: "Qwen3.5-0.8B fine-tune, Apache-2.0",
    sizeLabel: "0.5 GB",
  },
]

/** The engine `id` names, or Muesli Cleanup for an unknown or unset one. */
export function smartEngine(id: string | undefined): SmartEngine {
  return SMART_ENGINES.find((one) => one.id === id) ?? SMART_ENGINES[0]
}

/** The Smart row as this device draws it: its size follows the engine behind it. */
export function smartModelFor(state: LocalModelsState | undefined): LocalModel | undefined {
  const smart = localModel(SMART_MODEL_ID)
  if (!smart || !state?.smartEngine) return smart
  return { ...smart, sizeLabel: smartEngine(state.smartEngine).sizeLabel }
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

/** What tidies a local take right now: Smart only while its developer switch is on, chosen and on disk. */
export function chosenCleanup(state?: LocalModelsState, smartCleanup = true): CleanupMode {
  return smartCleanup && state?.cleanup === "smart" && smartReady(state) ? "smart" : "normal"
}

/** What the Cleanup row reads: Smart when it runs, else Normal. */
export function cleanupName(state?: LocalModelsState, smartCleanup = true): string {
  return chosenCleanup(state, smartCleanup) === "smart" ? "Smart" : "Normal"
}

/**
 * The line under a model's name in the picker: its size, then its one static line — the same on
 * every phone. The recommendation still exists on the phone, but no screen phrases it.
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
export function cleanupRowValue(
  state?: LocalModelsState,
  smartCleanup = true,
  pending?: PendingModels,
): string {
  return (
    (smartCleanup && pending?.smart ? downloading(state, SMART_MODEL_ID) : undefined) ??
    cleanupName(state, smartCleanup)
  )
}
