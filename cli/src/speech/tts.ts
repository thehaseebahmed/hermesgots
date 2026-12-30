/**
 * A reply block read aloud in this machine's own voice: the engine the host's platform ships, or
 * the voice tools already on PATH, and the contract's refusals (`talk.py`'s `spoken`).
 *
 * The words go to the engine on stdin through `execFile`, never a shell or an argument, so a block
 * holding shell syntax or a leading dash is spoken as written, and `ps` never lists it. The engine writes a WAV into a temporary
 * folder that is deleted however the call ends, and the bytes come back with the type they are.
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
export const SPOKEN_TYPE = "audio/wav"

export const NO_VOICE = "This host has no voice to answer with."
export const NOTHING_TO_SAY = "There are no words to speak."
export const TOO_MUCH = "That is more words than one press speaks."
export const BAD_TEXT = "The words weren't text."

export type SpeakErrorCode = "nothing_to_say" | "too_much" | "no_voice" | "bad_text"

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

/** The first voice tool on PATH, or null when this machine has none. */
export function findVoiceEngine(
  options: { platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv } = {},
): VoiceEngine | null {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const dirs = (env.PATH ?? "").split(path.delimiter).filter(Boolean)
  for (const name of voiceCandidates(platform)) {
    for (const dir of dirs) {
      const full = path.join(dir, name)
      try {
        if (!statSync(full).isFile()) continue
        accessSync(full, constants.X_OK)
        return { name, path: full }
      } catch {
        // Not this directory: keep looking.
      }
    }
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

async function runEngine(engine: VoiceEngine, args: string[], words: string): Promise<void> {
  const running = execFileAsync(engine.path, args, { timeout: 60_000 })
  // An engine that exits before it reads breaks the pipe; its exit is the failure to report.
  running.child.stdin?.on("error", () => {})
  running.child.stdin?.end(words)
  await running
}

/** Speaks one block of reply text, answering WAV bytes and their type. */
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
  const dir = await mkdtemp(path.join(options.tmpDir ?? os.tmpdir(), "gots-tts-"))
  const outputPath = path.join(dir, "speech.wav")
  try {
    try {
      await runEngine(engine, engineArgs(engine.name, outputPath, voice), said)
    } catch {
      throw new SpeakError("no_voice", NO_VOICE, 503)
    }
    try {
      return { audio: await readFile(outputPath), type: SPOKEN_TYPE }
    } catch {
      throw new SpeakError("no_voice", NO_VOICE, 503)
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}
