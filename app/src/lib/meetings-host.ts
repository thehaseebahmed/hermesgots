/**
 * A bot's meetings on its host: the plugin's `meetings` routes (`plugin/meetings.py`). A recording
 * goes up as byte chunks of the one file, since a slice of an m4a or a wav isn't audio on its own;
 * the host joins them, transcribes and writes the notes with the app closed. Every answer is read by
 * `lib/meeting-plan.ts`.
 */
import { WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { readAnswer } from "@/lib/host-answers"
import { CHUNK_BYTES, audioType, chunkCount } from "@/lib/meeting-text"
import { meetingsOf, oneMeeting, type HostMeeting } from "@/lib/meeting-plan"
import {
  PluginRefused,
  goneIsDone,
  listRoutes,
  mustBe,
  pluginCall,
  pluginBlob,
  pluginFetch,
  type HostConnection,
} from "@/lib/plugin-info"

/** The features each part of Meetings needs from the host's `/info`. */
export const MEETING_FEATURES = {
  /** The place itself: record, upload, the steps and the notes. */
  meetings: "meetings",
  /** Ask about a meeting. */
  ask: "meetings_ask",
  /** A to-do's done mark, kept on the host. */
  done: "meeting_todo_done",
  /** The recording, kept to play back. */
  audio: "meeting_audio",
} as const

const path = listRoutes("meetings")

export async function listMeetings(host: HostConnection, signal?: AbortSignal) {
  const { value } = await readAnswer(host.baseUrl, "meetings", "list", async () =>
    meetingsOf(await pluginCall(host, path(), { signal })),
  )
  return value
}

/** One meeting with its transcript, notes and questions. */
export async function readMeeting(host: HostConnection, id: string, signal?: AbortSignal) {
  const { value } = await readAnswer(host.baseUrl, "meetings", id, async () =>
    mustBe(oneMeeting(await pluginCall(host, path(id), { signal }))),
  )
  return value
}

async function step(host: HostConnection, id: string, action: "finish" | "retry" | "remove") {
  return oneMeeting(
    await pluginCall(host, path(id, `/${action}`), {
      body: {},
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    }),
  )
}

/** Runs a failed step again; the host keeps the parts it has already transcribed. */
export const retryMeeting = (host: HostConnection, id: string) => step(host, id, "retry")

/** Deletes a meeting with its transcript, notes and recording. One already gone counts as done. */
export const removeMeeting = (host: HostConnection, id: string) =>
  goneIsDone(() => step(host, id, "remove"))

/** Starts a meeting from a transcript the app read; the host goes straight to writing it up. */
export async function addTranscript(
  host: HostConnection,
  input: { title: string; projectId?: string; lines: { at: number; text: string }[] },
) {
  return mustBe(
    oneMeeting(
      await pluginCall(host, path(), {
        body: {
          title: input.title,
          project_id: input.projectId || null,
          transcript: input.lines.map(({ at, text }) => ({ at, text })),
        },
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      }),
    ),
  )
}

const CHUNK_TRIES = 3
const CHUNK_TIMEOUT_MS = 120_000

async function sendChunk(host: HostConnection, id: string, n: number, chunk: Blob) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await pluginFetch(host, path(id, `/parts?n=${n}`), {
        body: chunk,
        type: chunk.type || "application/octet-stream",
        signal: AbortSignal.timeout(CHUNK_TIMEOUT_MS),
      })
      await response.body?.cancel().catch(() => undefined)
      return
    } catch (error) {
      // A refusal the host meant (a 4xx) won't change on a second try.
      const meant = error instanceof PluginRefused && error.status < 500
      if (meant || attempt >= CHUNK_TRIES) throw error
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt ** 2))
    }
  }
}

/**
 * Starts a meeting from a recording and sends it in chunks, read with `File.slice` so a long one
 * never sits in memory whole, then has the host start on it. A send that fails takes the half-made
 * meeting away, since nothing would finish it. `onMade` hears the meeting as soon as it exists.
 */
export async function sendRecording(
  host: HostConnection,
  input: { title: string; projectId?: string; file: Blob; name: string },
  on: { made?: (meeting: HostMeeting) => void; sent?: (share: number) => void } = {},
) {
  const total = chunkCount(input.file.size)
  const made = mustBe(
    oneMeeting(
      await pluginCall(host, path(), {
        body: { title: input.title, project_id: input.projectId || null, parts: total },
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      }),
    ),
  )
  on.made?.(made)
  const type = audioType(input.name, input.file.type)
  try {
    for (let n = 0; n < total; n++) {
      await sendChunk(
        host,
        made.id,
        n,
        input.file.slice(n * CHUNK_BYTES, (n + 1) * CHUNK_BYTES, type),
      )
      on.sent?.((n + 1) / total)
    }
    return (await step(host, made.id, "finish")) ?? made
  } catch (error) {
    await removeMeeting(host, made.id).catch(() => {})
    throw error
  }
}

/** Asks the bot about a meeting; the answer arrives on the next reads. */
export async function askMeeting(host: HostConnection, id: string, question: string) {
  return mustBe(
    oneMeeting(
      await pluginCall(host, path(id, "/ask"), {
        body: { question },
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      }),
    ),
  )
}

/** Marks a to-do done or open again, by its place in the notes. */
export async function markDone(host: HostConnection, id: string, item: number, done: boolean) {
  return mustBe(
    oneMeeting(
      await pluginCall(host, path(id, "/done"), {
        body: { item, done },
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      }),
    ),
  )
}

/** The kept recording, read with the key, for a player to take as a local address. */
export async function readAudio(host: HostConnection, id: string, signal?: AbortSignal) {
  return pluginBlob(host, path(id, "/audio"), signal ?? AbortSignal.timeout(CHUNK_TIMEOUT_MS))
}
