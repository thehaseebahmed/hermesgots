import {
  followRun,
  readDictation,
  readRunState,
  speak,
  type Connection,
  type DictationReady,
} from "@/chat-next/api"
import {
  activeWork,
  type TalkJob,
  type TalkLine,
  type TalkRoute,
  type TalkSignal,
  type TalkMeter,
} from "./continuous-talk-types"
import { TALK_WORK_MS, TALK_RUN_RETRY_MS, TALK_RUN_RETRY_MAX_MS, TALK_MAX_MS } from "./freshness"
import {
  holdEarScreen,
  keepRoute,
  keptRoute,
  readCallDevices,
  type CallDevices,
} from "./call-sound"
import { elapsedClock } from "./clock"
import { spoken } from "./words"
import { promptOf } from "./run-prompt"
import { openMicrophone, micError } from "@/chat-next/take"
import { PluginRefused } from "./plugin-info"
import { playSpeech, stopSpeaking } from "./host-speak"
import type { HostConnection } from "./plugin-info"
import { randomId } from "./utils"
import { ContinuousCapture, PcmUtterance } from "./continuous-talk-audio"
import {
  endTalk,
  openTalk,
  talkCapability,
  talkTurn,
  talkWork,
  type TalkSession,
} from "./continuous-talk-api"
import { SocketTalk } from "./continuous-talk-socket"
import { RealtimeTalk } from "./continuous-talk-realtime"

export interface TalkSnapshot {
  signal: TalkSignal
  elapsed: string
  /** The call plays the bot's voice itself, so a tap can stop it; a live provider barges in by voice. */
  interruptible: boolean
  /** Where the phone plays the call; absent where there is no choice, as on a computer or a headset. */
  route?: TalkRoute
  caption: string
  /** Whose words the caption holds: a live partial is yours before it is a line. */
  captionWho: TalkLine["who"]
  lines: TalkLine[]
  jobs: TalkJob[]
  detail?: string
}
const errorText = (error: unknown) => spoken(error, "The call could not continue.")
const terminal = new Set(["completed", "failed", "cancelled", "interrupted"])
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** One call, pinned to one authenticated profile even when the user changes Places or bots.
 * Foreground media is owned here; independent task execution is always owned by the host. */
export class TalkController {
  private snapshot: TalkSnapshot = {
    signal: "connecting",
    elapsed: "00:00",
    interruptible: false,
    caption: "",
    captionWho: "Bot",
    lines: [],
    jobs: [],
  }
  private listeners = new Set<() => void>()
  private levels = Array<number>(35).fill(0)
  private levelListeners = new Set<() => void>()
  readonly meter: TalkMeter = {
    get: () => this.levels,
    subscribe: (listener) => {
      this.levelListeners.add(listener)
      return () => this.levelListeners.delete(listener)
    },
  }
  pushLevel(value: number) {
    if (this.stopped || this.muted || (value === 0 && this.levels.every((level) => level === 0)))
      return
    this.levels = [...this.levels.slice(1), value]
    this.levelListeners.forEach((listener) => listener())
  }
  private workDirty = false
  private onVisible = () => {
    if (!document.hidden && (this.workDirty || this.workRows.some((job) => activeWork(job.status))))
      void this.refreshWork()
  }
  private unmuting = false
  private devices?: CallDevices
  /** A switch of route under way. */
  private moving?: Promise<boolean>
  /** Until the call is up its mic is being handed to the voice, so it can't be swapped. */
  private starting = true
  /** The phone's devices changed while a switch was under way; read again once it lands. */
  private devicesDirty = false
  private onDevices = () => {
    if (this.starting) this.devicesDirty = true
    else void this.fitDevices()
  }
  private aborter = new AbortController()
  private session?: TalkSession
  private stream?: MediaStream
  private capture?: ContinuousCapture
  private realtime?: RealtimeTalk | SocketTalk
  private speech?: PcmUtterance
  private finishing = new Set<PcmUtterance>()
  private processing = false
  private pending: { text: string; delegation: string | null }[] = []
  private muted = false
  private transportReconnecting = false
  private stopped = false
  private clock?: ReturnType<typeof setInterval>
  private workTimer?: ReturnType<typeof setInterval>
  private started = 0
  private playbackGeneration = 0
  private foregroundWait?: TalkJob
  private workRows: TalkJob[] = []
  private workReading = false
  private connection: Connection
  private callId = randomId()
  private openRequested = false
  private host: HostConnection
  private botId: string
  constructor(host: HostConnection, botId: string) {
    this.host = host
    this.botId = botId
    this.connection = { server: host.baseUrl, key: host.apiKey }
  }
  get = () => this.snapshot
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  private patch(patch: Partial<TalkSnapshot>) {
    if (
      Object.entries(patch).every(([key, value]) =>
        Object.is(this.snapshot[key as keyof TalkSnapshot], value),
      )
    )
      return
    this.snapshot = { ...this.snapshot, ...patch }
    this.listeners.forEach((fn) => fn())
  }
  private state(signal: TalkSignal, detail?: string) {
    if (this.stopped) return
    this.patch({
      signal: this.transportReconnecting ? "reconnecting" : this.muted ? "muted" : signal,
      detail,
    })
  }
  private append(who: TalkLine["who"], text: string) {
    this.patch({
      lines: [...this.snapshot.lines, { who, text }].slice(-150),
      caption: text,
      captionWho: who,
    })
  }
  private liveCaption(who: TalkLine["who"], text: string) {
    if (this.stopped || !text.trim()) return
    const lines = [...this.snapshot.lines]
    const last = lines.at(-1)
    if (last?.who === who && text.startsWith(last.text)) lines[lines.length - 1] = { who, text }
    else if (!last || last.who !== who || last.text !== text) lines.push({ who, text })
    this.patch({ lines: lines.slice(-150), caption: text, captionWho: who })
  }
  private jobs() {
    const jobs = [...(this.foregroundWait ? [this.foregroundWait] : []), ...this.workRows]
    if (JSON.stringify(jobs) !== JSON.stringify(this.snapshot.jobs)) this.patch({ jobs })
  }
  async start() {
    try {
      const capability = await talkCapability(this.host)
      if (this.stopped) return
      if (!capability.ready)
        throw new Error(capability.reason || "Calls are unavailable on this host.")
      if (!navigator.mediaDevices?.getUserMedia)
        throw new Error("Microphone access is unavailable on this device.")
      let stream: MediaStream
      try {
        stream = await openMicrophone()
      } catch (error) {
        throw new Error(micError(error))
      }
      if (this.stopped) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      this.stream = stream
      navigator.mediaDevices.addEventListener?.("devicechange", this.onDevices)
      await this.fitDevices()
      if (this.stopped) return
      stream = this.stream
      this.openRequested = true
      const opened = await openTalk(this.host, this.botId, this.callId)
      if (this.stopped) {
        void endTalk(this.host, opened.session_id).catch(() => {})
        return
      }
      this.session = opened
      this.started = Date.now()
      this.clock = setInterval(() => {
        const elapsed = Date.now() - this.started
        if (elapsed >= TALK_MAX_MS) {
          this.close("ended", "Call time limit reached.")
          return
        }
        this.patch({ elapsed: elapsedClock(elapsed, true) })
      }, 1000)
      this.workTimer = setInterval(this.onVisible, TALK_WORK_MS)
      document.addEventListener("visibilitychange", this.onVisible)
      if (opened.mode !== "chained") {
        const hooks = {
          request: (text: string, id: string) => this.submit(text, id),
          caption: (who: "You" | "Bot", text: string) => this.liveCaption(who, text),
          speaking: (yes: boolean) =>
            this.state(yes ? "speaking" : this.processing ? "thinking" : "listening"),
          reconnecting: (yes: boolean) => {
            this.transportReconnecting = yes
            this.state(yes ? "reconnecting" : this.processing ? "thinking" : "listening")
          },
          error: (message: string) => this.fail(message),
          level: (value: number) => this.pushLevel(value),
        }
        const real =
          opened.mode === "gpt-live"
            ? new RealtimeTalk(this.host, opened.session_id, stream, hooks)
            : new SocketTalk(this.host, opened.session_id, opened.mode, stream, hooks)
        this.realtime = real
        await real.start()
      } else {
        const ready = await readDictation(this.connection, this.aborter.signal)
        if (this.stopped) return
        if (!ready.ready) throw new Error(ready.reason || "Speech-to-text is not available.")
        this.patch({ interruptible: true })
        await this.startCapture(stream, ready)
      }
      this.state("listening")
      this.starting = false
      if (this.devicesDirty) this.onDevices()
    } catch (error) {
      if (!this.stopped) this.fail(errorText(error))
    }
  }
  private async startCapture(stream: MediaStream, ready: DictationReady) {
    const capture = new ContinuousCapture(stream, {
      begin: () => {
        if (this.stopped || this.muted) return
        // Barge in on playback; the bot's separately admitted work keeps running.
        this.clearPlayback()
        this.state("listening")
        this.speech = new PcmUtterance(
          this.connection,
          ready,
          (text) => {
            if (!this.stopped && !this.muted) this.patch({ caption: text, captionWho: "You" })
          },
          !this.finishing.size,
        )
      },
      samples: (part) => this.speech?.push(part),
      end: () => {
        const utterance = this.speech
        this.speech = undefined
        if (!utterance) return
        this.finishing.add(utterance)
        this.state("thinking")
        void utterance
          .finish()
          .then((text) => {
            if (!this.stopped && !this.muted && text.trim()) this.submit(text, null)
            else if (!this.processing) this.state("listening")
          })
          .catch((error) => {
            if (!this.stopped) this.state("listening", errorText(error))
          })
          .finally(() => this.finishing.delete(utterance))
      },
      cancel: () => {
        this.cancelSpeech()
      },
      level: (level) => this.pushLevel(level),
    })
    this.capture = capture
    await capture.start()
    if (this.stopped) capture.close()
  }
  private cancelSpeech() {
    const turn = this.speech
    this.speech = undefined
    if (turn) {
      this.finishing.add(turn)
      void turn.cancel().finally(() => this.finishing.delete(turn))
    }
  }
  private async refreshWork() {
    if (!this.session || this.stopped || this.workReading) return
    if (document.hidden) {
      this.workDirty = true
      return
    }
    this.workDirty = false
    this.workReading = true
    try {
      const data = await talkWork(this.host, this.session.session_id)
      if (this.stopped) return
      this.workRows = Array.isArray(data.work) ? data.work : []
      this.jobs()
    } catch {
      if (!this.stopped) {
        this.workDirty = true
        this.workRows = this.workRows.map((job) => ({ ...job, status: "unknown" }))
        this.jobs()
      }
    } finally {
      this.workReading = false
    }
  }
  private submit(text: string, delegation: string | null) {
    if (this.stopped || this.muted || !this.session || !text.trim()) return
    if (this.pending.length >= 6) {
      this.state("listening", "Too many requests are waiting. Try again shortly.")
      return
    }
    if (
      !this.realtime ||
      !this.snapshot.lines
        .slice(-5)
        .some((line) => line.who === "You" && line.text.trim() === text.trim())
    )
      this.append("You", text)
    this.pending.push({ text, delegation })
    void this.drain()
  }
  private async drain() {
    if (this.processing || this.stopped) return
    this.processing = true
    try {
      while (!this.stopped && this.pending.length) {
        const { text, delegation } = this.pending.shift()!
        this.state("thinking")
        try {
          const reply = await this.run(text)
          if (this.stopped) return
          if (reply.trim()) {
            if (this.realtime) this.realtime.say(delegation, reply)
            else {
              this.append("Bot", reply)
              if (!this.muted && !this.speech) await this.play(reply)
            }
          }
        } catch (error) {
          if (!this.stopped) {
            const message = errorText(error)
            if (error instanceof PluginRefused && error.code === "continuous_talk_ended") {
              this.close("ended", message)
              return
            }
            this.append("Bot", message)
            this.realtime?.say(delegation, message)
            this.state("listening", message)
          }
        }
        await this.refreshWork()
      }
    } finally {
      this.processing = false
      if (!this.stopped) this.state("listening")
    }
  }
  private waitJob() {
    if (!this.session) return
    this.foregroundWait = {
      id: this.session.chat_id,
      kind: "chat",
      session_id: this.session.session_id,
      title: "Call",
      status: "needs_you",
    }
    this.jobs()
    this.state("thinking")
  }
  private async run(text: string) {
    const session = this.session!
    const started = await talkTurn(this.host, session.session_id, text, randomId())
    if (!started.run_id) throw new Error("The host did not start your request.")
    let output = "",
      done = false,
      failed = false
    try {
      await followRun(
        this.connection,
        started.run_id,
        (event) => {
          if (event.event === "message.delta") output += event.delta ?? ""
          if (event.event === "approval.request" || event.event === "clarify.request")
            this.waitJob()
          if (event.event.endsWith(".settled")) {
            this.foregroundWait = undefined
            this.jobs()
          }
          if (event.event === "run.completed") {
            done = true
            output = event.output ?? output
          }
          if (["run.failed", "run.cancelled", "run.interrupted"].includes(event.event)) {
            done = true
            failed = true
          }
        },
        this.aborter.signal,
      )
    } catch (error) {
      if (this.stopped) throw error
      this.state("reconnecting", "Checking the ongoing voice turn")
    }
    // Stream loss is not completion. Follow the exact accepted run, never submit the request again.
    let interval = TALK_RUN_RETRY_MS
    let previous = ""
    // A minimized or backgrounded conversation still needs its spoken reply. Only the visual
    // background-work list pauses when hidden; this accepted voice turn continues with backoff.
    while (!done && !this.stopped) {
      let current: Awaited<ReturnType<typeof readRunState>>
      try {
        current = await readRunState(this.connection, started.run_id, this.aborter.signal)
      } catch (error) {
        if (this.stopped) throw error
        await delay(interval)
        interval = Math.min(interval * 2, TALK_RUN_RETRY_MAX_MS)
        continue
      }
      const held = !!promptOf(current, started.run_id) || current.status === "waiting_for_approval"
      if (held) this.waitJob()
      else if (this.foregroundWait) {
        this.foregroundWait = undefined
        this.jobs()
      }
      if (terminal.has(current.status)) {
        done = true
        failed = current.status !== "completed"
        output = current.output ?? output
        break
      }
      const state = `${current.status}:${held}`
      interval = held
        ? TALK_RUN_RETRY_MAX_MS
        : state === previous
          ? Math.min(interval * 2, TALK_RUN_RETRY_MAX_MS)
          : TALK_RUN_RETRY_MS
      previous = state
      await delay(interval)
    }
    this.foregroundWait = undefined
    this.jobs()
    if (failed)
      throw new Error("That request stopped before it finished. Open the conversation for details.")
    return output
  }
  private async play(text: string) {
    if (this.stopped || this.muted) return
    const generation = ++this.playbackGeneration
    try {
      for (let offset = 0; offset < text.length; offset += 3000) {
        if (this.stopped || this.muted || this.speech || generation !== this.playbackGeneration)
          return
        const played = await playSpeech(
          `talk-${this.callId}`,
          () => speak(this.connection, text.slice(offset, offset + 3000), this.aborter.signal),
          () => this.state("speaking"),
        )
        if (!played || generation !== this.playbackGeneration) return
      }
    } catch (error) {
      if (!this.stopped) this.state("listening", errorText(error))
    }
  }
  private clearPlayback() {
    this.playbackGeneration++
    stopSpeaking(`talk-${this.callId}`)
  }
  async mute() {
    if (this.moving) await this.moving
    if (this.stopped || this.unmuting || this.snapshot.signal === "connecting") return
    if (!this.muted) {
      this.muted = true
      this.cancelSpeech()
      for (const turn of this.finishing) void turn.cancel()
      this.capture?.mute(true)
      this.realtime?.mute(true)
      const held = this.holdsMic()
      this.stream?.getTracks().forEach((track) => (held ? (track.enabled = false) : track.stop()))
      this.clearPlayback()
      this.patch({ signal: "muted" })
      return
    }
    this.unmuting = true
    try {
      const stream = await this.openRouted()
      if (this.stopped) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      this.stream?.getTracks().forEach((track) => track.stop())
      this.stream = stream
      if (this.capture) await this.capture.replaceInput(stream)
      if (this.realtime) await this.realtime.replaceInput(stream)
      if (this.stopped) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      this.muted = false
      this.capture?.mute(false)
      this.realtime?.mute(false)
      this.patch({ signal: this.processing ? "thinking" : "listening", detail: undefined })
    } catch (error) {
      this.stream?.getTracks().forEach((track) => track.stop())
      if (!this.stopped) this.patch({ signal: "muted", detail: micError(error) })
    } finally {
      this.unmuting = false
      if (this.devicesDirty) this.onDevices()
    }
  }
  private openRouted(route = this.snapshot.route) {
    return openMicrophone(route && this.devices?.[route])
  }
  /**
   * A muted call lets go of its mic, but the phone moves its sound back to the loudspeaker once no
   * mic is open, and a live provider may still be talking. At the ear that mic stays held, silent.
   */
  private holdsMic(route = this.snapshot.route) {
    return !this.muted || (Boolean(this.realtime) && route === "earpiece")
  }
  /** Reads which devices the phone offers, and moves the call when a headset came or went. */
  private async fitDevices() {
    if (this.stopped) return
    if (this.moving || this.unmuting) {
      this.devicesDirty = true
      return
    }
    this.devicesDirty = false
    const devices = await readCallDevices()
    if (this.stopped) return
    if (this.moving || this.unmuting) {
      this.devicesDirty = true
      return
    }
    this.devices = devices
    const route = devices && keptRoute()
    // The mic a call opens with already plays out loud where no headset is on.
    if (!this.snapshot.route && route === "speaker") this.patch({ route })
    else if (route !== this.snapshot.route) await this.moveTo(route)
  }
  /** Loudspeaker or earpiece, kept for the next call. Answers false where the phone refused. */
  async setRoute(route: TalkRoute): Promise<boolean> {
    if (
      this.stopped ||
      this.starting ||
      this.moving ||
      this.unmuting ||
      !this.devices ||
      route === this.snapshot.route
    )
      return true
    if (!(await this.moveTo(route))) return this.stopped
    keepRoute(route)
    return true
  }
  private moveTo(route?: TalkRoute) {
    const moving = this.move(route).finally(() => {
      this.moving = undefined
      if (this.devicesDirty && !this.starting) this.onDevices()
    })
    this.moving = moving
    return moving
  }
  /** The phone's sound follows the mic the call holds, so a new route is a new mic. */
  private async move(route?: TalkRoute): Promise<boolean> {
    let opened: MediaStream | undefined
    try {
      if (this.holdsMic(route)) {
        opened = await this.openRouted(route)
        if (this.stopped) return false
        if (this.muted) opened.getTracks().forEach((track) => (track.enabled = false))
        else {
          await this.capture?.replaceInput(opened)
          await this.realtime?.replaceInput(opened)
          if (this.stopped) return false
        }
      }
      this.stream?.getTracks().forEach((track) => track.stop())
      this.stream = opened ?? this.stream
      opened = undefined
      this.patch({ route })
      holdEarScreen(route === "earpiece")
      return true
    } catch (error) {
      console.debug("[gots] the call's sound did not move", error)
      return false
    } finally {
      opened?.getTracks().forEach((track) => track.stop())
    }
  }
  /** Stops the bot mid-sentence; what it was saying stays in the transcript. */
  interrupt() {
    if (this.stopped || this.realtime || this.snapshot.signal !== "speaking") return
    this.clearPlayback()
    // The answer it was speaking is finished work, even while `drain` still reads the jobs after it.
    this.state("listening")
  }
  private fail(detail: string) {
    this.close("error", detail)
  }
  end() {
    this.close("ended")
  }
  private close(signal: "ended" | "error", detail?: string) {
    if (this.stopped) return
    this.stopped = true
    holdEarScreen(false)
    navigator.mediaDevices?.removeEventListener?.("devicechange", this.onDevices)
    this.aborter.abort()
    clearInterval(this.clock)
    clearInterval(this.workTimer)
    document.removeEventListener("visibilitychange", this.onVisible)
    this.speech?.cancel()
    for (const turn of this.finishing) turn.cancel()
    this.pending = []
    this.capture?.close()
    this.realtime?.close()
    this.stream?.getTracks().forEach((t) => t.stop())
    this.clearPlayback()
    if (this.session || this.openRequested)
      void endTalk(this.host, this.session?.session_id ?? `gots-${this.callId}`).catch(() => {})
    this.patch({ signal, detail })
  }
}
