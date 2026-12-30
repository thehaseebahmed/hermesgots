/**
 * Records a meeting in the app: one `MediaRecorder` on a mono microphone at 24 kbps, so the host
 * decodes one whole file, never pieces. What is recorded is kept on the device as it records
 * (`db.meetingRecordings`, its sound a chunk a row in `db.meetingChunks`), so a page closed mid-meeting can still send it from the unfinished
 * card. The screen is kept awake where the browser allows it, and 3 hours ends it.
 */
import { useCallback, useEffect, useRef, useState } from "react"

import { canRecord, micError, RECORD_TYPES } from "@/chat-next/take"
import { db, dropRecordings, recordingChunks, type MeetingRecording } from "@/lib/db"
import { randomId } from "@/lib/utils"
import { dateWords, timeWords } from "./format.ts"
import { useMicSounds } from "@/lib/sounds"

/** The host's limit on one meeting. */
export const MAX_RECORDING_MS = 3 * 60 * 60 * 1000

/** A chunk every few seconds, so a long recording never waits in the recorder's own buffer. */
const SLICE_MS = 5000
const TICK_MS = 250

export type RecorderState = "idle" | "recording" | "paused"

interface Live {
  id: string
  profileId: string
  projectId?: string
  startedAt: number
  recorder: MediaRecorder
  stream: MediaStream
  chunks: Blob[]
  since: number
  banked: number
  lock?: WakeLockSentinel
}

export interface Recorded {
  /** The saved recording the file came from; `forgetRecording` drops it once the host has the file. */
  id: string
  file: File
  ms: number
}

export interface RecordingTarget {
  profileId: string
  projectId?: string
}

const extensionOf = (type: string) =>
  type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm"

/** The recordings this page is making now, which the unfinished-recording prompt leaves alone. */
const running = new Set<string>()
export const isRecording = (id: string) => running.has(id)

const typeOf = (recorder: MediaRecorder) =>
  (recorder.mimeType || "audio/webm").split(";")[0] || "audio/webm"

export const recordingFile = (recording: { type: string; chunks: Blob[]; startedAt: number }) =>
  new File(
    recording.chunks,
    `${recordingTitle(new Date(recording.startedAt))}.${extensionOf(recording.type)}`,
    {
      type: recording.type,
    },
  )

/**
 * Keeps what has been recorded so far on the device: the newest chunk, if one came, and the
 * recording's length. A failed write only loses that safety net.
 */
function keep(current: Live, chunk?: { index: number; blob: Blob }) {
  void db
    .transaction("rw", [db.meetingRecordings, db.meetingChunks], async () => {
      if (chunk) await db.meetingChunks.put({ recordingId: current.id, ...chunk })
      await db.meetingRecordings.put({
        id: current.id,
        profileId: current.profileId,
        projectId: current.projectId,
        type: typeOf(current.recorder),
        ms: spentOf(current),
        startedAt: current.startedAt,
        at: Date.now(),
      })
    })
    .catch(() => {})
}

export const forgetRecording = (id: string) => dropRecordings([id]).catch(() => {})

/** A recording kept on the device, as the file to send. */
export async function savedRecordingFile(recording: MeetingRecording) {
  return recordingFile({ ...recording, chunks: await recordingChunks(recording.id) })
}

/** How long a recording has run, its pauses left out. */
const spentOf = (current: Live | undefined) =>
  current ? current.banked + (current.since ? Date.now() - current.since : 0) : 0

const stopTracks = (stream: MediaStream) => stream.getTracks().forEach((track) => track.stop())

/** Writes the clock a recording is titled with, like `Meeting 22 Oct, 09:30`. */
export function recordingTitle(at = new Date()) {
  const day = dateWords(at, undefined, { day: "numeric", month: "short" })
  const time = timeWords(at, undefined, { hour: "2-digit", minute: "2-digit" })
  return `Meeting ${day}, ${time}`
}

/**
 * Records the room as one continuous file with a single `MediaRecorder`, so what the host decodes
 * is a whole recording and not pieces to stitch (24 kbps Opus is about 11 MB an hour).
 */
export function useMeetingRecorder(onScreen: boolean, onEnded?: (recorded: Recorded) => void) {
  const [state, setState] = useState<RecorderState>("idle")
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState<string>()
  useMicSounds(state === "recording")
  const live = useRef<Live>(undefined)
  const ended = useRef(onEnded)
  useEffect(() => {
    ended.current = onEnded
  })

  // A start waiting on the microphone, so a second press doesn't open a second one.
  const starting = useRef(false)
  // Whether Meetings is still on screen: a microphone granted after leaving is closed again.
  const shown = useRef(onScreen)
  useEffect(() => {
    shown.current = onScreen
  })

  const release = useCallback(() => {
    const current = live.current
    if (!current) return
    live.current = undefined
    running.delete(current.id)
    stopTracks(current.stream)
    void current.lock?.release().catch(() => {})
    setState("idle")
  }, [])

  /**
   * `keep` hands the file on (its saved copy stays until the host has it), `leave` ends without
   * handing it on (the saved copy stays, for the unfinished-recording prompt) and `discard` drops
   * the saved copy too.
   */
  const finish = useCallback(
    (mode: "keep" | "leave" | "discard") => {
      const current = live.current
      if (!current) return
      const ms = spentOf(current)
      const type = typeOf(current.recorder)
      const done = () => {
        const chunks = current.chunks
        release()
        if (mode === "discard") void forgetRecording(current.id)
        else if (chunks.length) keep(current)
        if (mode === "keep" && chunks.length) {
          const file = recordingFile({ type, chunks, startedAt: current.startedAt })
          ended.current?.({ id: current.id, file, ms })
        }
      }
      if (current.recorder.state === "inactive") done()
      else {
        current.recorder.addEventListener("stop", done, { once: true })
        current.recorder.stop()
      }
    },
    [release],
  )

  useEffect(() => {
    if (state === "idle") return
    const timer = window.setInterval(() => {
      const ms = spentOf(live.current)
      setElapsed(ms)
      if (ms >= MAX_RECORDING_MS) finish("keep")
    }, TICK_MS)
    return () => window.clearInterval(timer)
  }, [state, finish])

  // Leaving Meetings, for another place or the app, ends the recording so no microphone stays open;
  // what was recorded stays on the device for the unfinished-recording prompt.
  useEffect(() => {
    if (!onScreen) finish("leave")
  }, [onScreen, finish])
  useEffect(
    () => () => {
      shown.current = false
      finish("leave")
    },
    [finish],
  )

  const start = useCallback(
    async (target: RecordingTarget) => {
      if (live.current || starting.current) return false
      setError(undefined)
      if (!canRecord()) {
        setError("This device can’t record sound.")
        return false
      }
      starting.current = true
      let stream: MediaStream
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
        })
      } catch (failure) {
        setError(micError(failure))
        return false
      } finally {
        starting.current = false
      }
      if (!shown.current) {
        stopTracks(stream)
        return false
      }
      const mimeType = RECORD_TYPES.find((type) => MediaRecorder.isTypeSupported?.(type))
      let recorder: MediaRecorder
      try {
        recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 24_000 })
      } catch (failure) {
        stopTracks(stream)
        setError(micError(failure))
        return false
      }
      const current: Live = {
        id: randomId(),
        ...target,
        startedAt: Date.now(),
        recorder,
        stream,
        chunks: [],
        since: Date.now(),
        banked: 0,
      }
      live.current = current
      running.add(current.id)
      recorder.addEventListener("dataavailable", (event) => {
        if (!event.data.size) return
        current.chunks.push(event.data)
        keep(current, { index: current.chunks.length - 1, blob: event.data })
      })
      // The microphone going away (another app takes it, the device revokes it) ends the meeting
      // with what was heard, rather than leaving a recording that is no longer recording.
      stream.getAudioTracks().forEach((track) =>
        track.addEventListener("ended", () => {
          setError("The recording stopped.")
          finish("keep")
        }),
      )
      try {
        recorder.start(SLICE_MS)
      } catch (failure) {
        release()
        void forgetRecording(current.id)
        setError(micError(failure))
        return false
      }
      setElapsed(0)
      setState("recording")
      try {
        current.lock = await navigator.wakeLock?.request("screen")
      } catch {
        // The screen may sleep; the recording carries on.
      }
      return true
    },
    [finish, release],
  )

  const pause = useCallback(() => {
    const current = live.current
    if (!current || current.recorder.state !== "recording") return
    current.banked = spentOf(current)
    current.since = 0
    current.recorder.pause()
    setState("paused")
  }, [])

  const resume = useCallback(() => {
    const current = live.current
    if (!current || current.recorder.state !== "paused") return
    current.since = Date.now()
    current.recorder.resume()
    setState("recording")
  }, [])

  return {
    state,
    elapsed,
    error,
    start,
    pause,
    resume,
    end: useCallback(() => finish("keep"), [finish]),
    discard: useCallback(() => finish("discard"), [finish]),
  }
}
