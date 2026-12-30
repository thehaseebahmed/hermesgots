/**
 * A reply block read aloud in this machine's own voice: the engine the host's platform ships, or
 * the voice tools already on PATH, and the contract's refusals (`talk.py`'s `spoken`).
 *
 * The words go to the engine on stdin through `execFile`, never a shell or an argument, so a block
 * holding shell syntax or a leading dash is spoken as written, and `ps` never lists it. The engine
 * writes a WAV into a temporary folder that is deleted however the call ends, ffmpeg makes it an
 * MP3 where the host has one, and the bytes come back with the type they are.
 */
import { execFile } from "node:child_process"
import { accessSync, constants, statSync } from "node:fs"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"

const execFileAsync = promisify(execFile)

/** What one press speaks, matching the plugin's `SPEAK_MAX_CHARS`. */
export const SPEAK_MAX_CHARS = 4000
/** A body bound above the largest valid block plus whitespace, so trim happens before the count. */
export const SPEAK_MAX_BODY_BYTES = 64 * 1024
const WAV_TYPE = "audio/wav"
const MP3_TYPE = "audio/mpeg"

/** Both tools share this, since the app stops waiting for an answer after 60 seconds. */
const SPEAK_DEADLINE_MS = 50_000

export const NO_VOICE = "This host has no voice to answer with."
export const VOICE_FAILED = "This host's voice couldn't speak that."
export const NOTHING_TO_SAY = "There are no words to speak."
export const TOO_MUCH = "That is more words than one press speaks."
export const BAD_TEXT = "The words weren't text."

export type SpeakErrorCode =
  "nothing_to_say" | "too_much" | "no_voice" | "voice_failed" | "bad_text"

export class SpeakError extends Error {
  readonly status: number
  readonly code: SpeakErrorCode

  constructor(code: SpeakErrorCode, message: string, status: number) {
    super(message)
    this.name = "SpeakError"
    this.code = code
    this.status = status
  }
}

export interface VoiceEngine {
  name: string
  path: string
}

export interface SpeakOptions {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  /** The parent folder the temporary file is made in; the OS's temp folder by default. */
  tmpDir?: string
  /** How long the engine and ffmpeg have between them. */
  deadlineMs?: number
}

export interface Spoken {
  audio: Uint8Array
  type: string
}

export type SpeakFn = (text: string) => Promise<Spoken>

/** The engines this platform speaks with, in the order they are preferred. */
export function voiceCandidates(platform: NodeJS.Platform = process.platform): string[] {
  return platform === "darwin" ? ["say"] : ["espeak-ng", "espeak"]
}

/** The full path of an executable on PATH, or null when no directory holds it. */
function findOnPath(name: string, env: NodeJS.ProcessEnv): string | null {
  for (const dir of (env.PATH ?? "").split(path.delimiter).filter(Boolean)) {
    const full = path.join(dir, name)
    try {
      if (!statSync(full).isFile()) continue
      accessSync(full, constants.X_OK)
      return full
    } catch {
      // Not this directory: keep looking.
    }
  }
  return null
}

/** The first voice tool on PATH, or null when this machine has none. */
export function findVoiceEngine(
  options: { platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv } = {},
): VoiceEngine | null {
  const env = options.env ?? process.env
  for (const name of voiceCandidates(options.platform ?? process.platform)) {
    const found = findOnPath(name, env)
    if (found) return { name, path: found }
  }
  return null
}

/** Decodes a `text/plain` body as strict UTF-8, refusing bytes that aren't text. */
export function decodeSaid(data: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data)
  } catch {
    throw new SpeakError("bad_text", BAD_TEXT, 400)
  }
}

function engineArgs(engine: string, outputPath: string, voice: string | undefined): string[] {
  const voiceArgs = voice ? ["-v", voice] : []
  if (engine === "say") {
    return [
      ...voiceArgs,
      "-o",
      outputPath,
      "--file-format=WAVE",
      "--data-format=LEI16@22050",
      "-f",
      "-",
    ]
  }
  return [...voiceArgs, "-w", outputPath, "--stdin"]
}

async function runEngine(
  engine: VoiceEngine,
  args: string[],
  words: string,
  timeout: number,
): Promise<void> {
  const running = execFileAsync(engine.path, args, { timeout })
  // An engine that exits before it reads breaks the pipe; its exit is the failure to report.
  running.child.stdin?.on("error", () => {})
  running.child.stdin?.end(words)
  await running
}

/** The WAV as an MP3 about a seventh its size, or null where ffmpeg is missing or fails. */
async function compressed(
  wavPath: string,
  env: NodeJS.ProcessEnv,
  timeout: number,
): Promise<Uint8Array | null> {
  const ffmpeg = findOnPath("ffmpeg", env)
  if (!ffmpeg || timeout <= 0) return null
  const mp3Path = `${wavPath}.mp3`
  try {
    await execFileAsync(
      ffmpeg,
      ["-nostdin", "-v", "error", "-i", wavPath, "-b:a", "48k", mp3Path],
      { timeout },
    )
    return await readFile(mp3Path)
  } catch {
    return null
  }
}

/** Speaks one block of reply text, answering the sound's bytes and their type. */
export async function speak(text: string, options: SpeakOptions = {}): Promise<Spoken> {
  const said = text.trim()
  if (!said) throw new SpeakError("nothing_to_say", NOTHING_TO_SAY, 422)
  if (Array.from(said).length > SPEAK_MAX_CHARS) {
    throw new SpeakError("too_much", TOO_MUCH, 413)
  }
  const env = options.env ?? process.env
  const engine = findVoiceEngine({ platform: options.platform, env })
  if (!engine) throw new SpeakError("no_voice", NO_VOICE, 503)
  const voice = env.GOTS_TTS_VOICE?.trim() || undefined
  const deadlineMs = options.deadlineMs ?? SPEAK_DEADLINE_MS
  const startedAt = performance.now()
  const dir = await mkdtemp(path.join(options.tmpDir ?? os.tmpdir(), "gots-tts-"))
  const outputPath = path.join(dir, "speech.wav")
  try {
    await runEngine(engine, engineArgs(engine.name, outputPath, voice), said, deadlineMs)
    const mp3 = await compressed(
      outputPath,
      env,
      Math.floor(deadlineMs - (performance.now() - startedAt)),
    )
    if (mp3) return { audio: mp3, type: MP3_TYPE }
    return { audio: await readFile(outputPath), type: WAV_TYPE }
  } catch {
    throw new SpeakError("voice_failed", VOICE_FAILED, 500)
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}
