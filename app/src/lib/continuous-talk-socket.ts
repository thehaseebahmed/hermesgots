/** Ephemeral-token realtime audio transports for the configured Hermes live voice engine.
 * No vendor API key is read by this client. Only completed, unique handoffs reach Hermes.
 */
import type { HostConnection } from "./plugin-info"
import { openRealtime, type LiveGrant, type TalkMode } from "./continuous-talk-api"
import type { RealtimeHooks } from "./continuous-talk-realtime"
import { base64Of, LOCAL_RATE, wavBytes } from "@/chat-next/local-audio"

import { MicPump, meterLevel, pcmRms } from "@/chat-next/mic-pump"

// Live providers generate faster than playback. Preserve queued speech even for long answers.
// A generous ten-minute pending-audio limit bounds memory without discarding earlier chunks.
const MAX_QUEUED_AUDIO_SECONDS = 600
const PLAYBACK_RATE = 24000
type SocketMode = Exclude<TalkMode, "gpt-live" | "chained">
import { recordOf as rec, textOf as str, type WireFrame as Frame } from "./continuous-talk-wire"
const objects = (v: unknown) => (Array.isArray(v) ? v.map(rec) : [])
export function socketUrl(mode: SocketMode, grant: LiveGrant): string {
  const dialect = DIALECTS[mode]
  const url = new URL(grant[dialect.url] ?? "")
  if (url.protocol !== "wss:" || url.hostname !== dialect.host || url.username || url.password)
    throw new Error("The live voice endpoint is not a supported secure vendor address.")
  if (!grant.token) throw new Error("No short-lived live voice credential was issued.")
  if (dialect.queryToken) url.searchParams.set("access_token", grant.token)
  return url.toString()
}
const message = (role: string, text: string) => ({
  type: "conversation.item.create",
  item: { type: "message", role, content: [{ type: "input_text", text }] },
})
const tag = (text: string) =>
  `<system>${text.replace(/<(\/?)(system)>/gi, "<$1system\u200b>")}</system>`

type Dialect = {
  host: string
  url: "url" | "ws_url"
  queryToken?: boolean
  format: "gemini" | "openai"
  rate: number
  keepalive?: boolean
  protocols: (token: string) => string[] | undefined
  setup: (grant: LiveGrant) => Frame
  audio: (data: string) => Frame
  result: (id: string, name: string, result: Frame) => Frame
  say: (text: string) => Frame[]
  endInput?: Frame
}
const openAi = {
  url: "url" as const,
  format: "openai" as const,
  rate: LOCAL_RATE,
  setup: (grant: LiveGrant) => grant.session_update ?? {},
  audio: (data: string) => ({ type: "input_audio_buffer.append", audio: data }),
  result: (id: string, _name: string, result: Frame) => ({
    type: "conversation.item.create",
    item: { call_id: id, output: JSON.stringify(result), type: "function_call_output" },
  }),
}
const DIALECTS: Record<SocketMode, Dialect> = {
  "grok-live": {
    ...openAi,
    host: "api.x.ai",
    protocols: (token) => [`xai-client-secret.${token}`],
    say: (said) => [
      {
        type: "conversation.item.create",
        item: {
          type: "force_message",
          role: "assistant",
          interruptible: true,
          content: [{ type: "output_text", text: said }],
        },
      },
    ],
  },
  "elevenlabs-live": {
    ...openAi,
    host: "api.elevenlabs.io",
    rate: 24000,
    keepalive: true,
    protocols: (token) => ["realtime", `openai-insecure-api-key.${token}`],
    say: (said) => [
      message("user", tag(`Say this to the user now, word for word, then stop: ${said}`)),
      { type: "response.create" },
    ],
  },
  "gemini-live": {
    host: "generativelanguage.googleapis.com",
    url: "ws_url",
    format: "gemini",
    queryToken: true,
    rate: LOCAL_RATE,
    protocols: () => undefined,
    setup: (grant) => ({
      setup: { model: grant.model?.startsWith("models/") ? grant.model : `models/${grant.model}` },
    }),
    audio: (data) => ({
      realtimeInput: { audio: { data, mimeType: `audio/pcm;rate=${LOCAL_RATE}` } },
    }),
    result: (id, name, response) => ({
      toolResponse: { functionResponses: [{ id, name, response, scheduling: "SILENT" }] },
    }),
    say: (said) => [
      { realtimeInput: { text: `Say this to the user, word for word, then stop: ${said}` } },
    ],
    endInput: { realtimeInput: { audioStreamEnd: true } },
  },
}

export class SocketTalk {
  private socket?: WebSocket
  private context?: AudioContext
  private pump?: MicPump
  private audio = new Set<AudioBufferSourceNode>()
  private playHead = 0
  private muted = false
  private closed = false
  private ready = false
  private seen = new Set<string>()
  private pendingCalls = new Map<string, Frame>()
  private cancelled = new Set<string>()
  private held = new Map<string, ReturnType<typeof setTimeout>>()
  private keepalive?: ReturnType<typeof setInterval>
  private user = ""
  private assistant = ""
  private host: HostConnection
  private session: string
  private mode: SocketMode
  private dialect: Dialect
  private stream: MediaStream
  private hooks: RealtimeHooks
  constructor(
    host: HostConnection,
    session: string,
    mode: SocketMode,
    stream: MediaStream,
    hooks: RealtimeHooks,
  ) {
    this.host = host
    this.session = session
    this.mode = mode
    this.dialect = DIALECTS[mode]
    this.stream = stream
    this.hooks = hooks
  }
  async start() {
    const grant = await openRealtime(this.host, this.session, "")
    if (this.closed) return
    if (grant.engine !== this.mode) throw new Error("The voice provider changed during call setup.")
    const url = socketUrl(this.mode, grant),
      token = grant.token!
    const socket = new WebSocket(url, this.dialect.protocols(token))
    this.socket = socket
    socket.binaryType = "arraybuffer"
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The live voice setup timed out.")), 15000)
      socket.onopen = () => {
        if (this.closed) return
        this.send(this.dialect.setup(grant))
      }
      socket.onmessage = (event) => {
        let frame: Frame
        try {
          frame = rec(
            JSON.parse(
              typeof event.data === "string" ? event.data : new TextDecoder().decode(event.data),
            ),
          )
        } catch {
          return
        }
        if (!this.ready && (frame.setupComplete || frame.type === "session.updated")) {
          this.ready = true
          clearTimeout(timer)
          resolve()
          return
        }
        if (frame.error || frame.type === "error") {
          clearTimeout(timer)
          const message = "The live voice provider reported an error."
          if (!this.ready) reject(new Error(message))
          else this.hooks.error(message)
          return
        }
        if (this.ready) this.event(frame)
      }
      socket.onerror = () => {
        clearTimeout(timer)
        if (!this.ready) reject(new Error("The live voice could not connect."))
        else if (!this.closed) this.hooks.error("The live connection was lost.")
      }
      socket.onclose = () => {
        clearTimeout(timer)
        if (!this.ready) reject(new Error("The live voice closed during setup."))
        else if (!this.closed) this.hooks.error("The live voice connection ended.")
      }
    })
    if (this.closed) return
    const context = new AudioContext()
    this.context = context
    const rate = this.dialect.rate
    this.pump = new MicPump(context, rate, (part) => {
      if (this.closed || this.muted || !this.ready) return
      if (socket.bufferedAmount > 1024 * 1024) {
        this.hooks.error("The live voice connection could not keep up.")
        return
      }
      this.hooks.level?.(meterLevel(pcmRms(part)))
      const data = base64Of(wavBytes(part, rate).subarray(44))
      this.send(this.dialect.audio(data))
    })
    this.pump.connect(this.stream)
    await context.resume()
    if (this.dialect.keepalive)
      this.keepalive = setInterval(
        () => this.send({ type: "input_audio_buffer.append", audio: "" }),
        45000,
      )
    if (grant.greeting) this.say(null, grant.greeting)
  }
  private send(frame: Frame) {
    if (!this.closed && this.socket?.readyState === WebSocket.OPEN)
      this.socket.send(JSON.stringify(frame))
  }
  private event(frame: Frame) {
    const type = str(frame.type)
    if (this.dialect.format === "gemini") {
      const cancellation = rec(frame.toolCallCancellation)
      for (const id of Array.isArray(cancellation.ids) ? cancellation.ids : []) {
        const key = str(id)
        this.cancelled.add(key)
        clearTimeout(this.held.get(key))
        this.held.delete(key)
      }
      for (const call of objects(rec(frame.toolCall).functionCalls)) {
        const id = str(call.id)
        if (!id || this.seen.has(id) || this.cancelled.has(id)) continue
        this.held.set(
          id,
          setTimeout(() => {
            this.held.delete(id)
            if (!this.cancelled.has(id)) this.handoff(call, id)
          }, 350),
        )
      }
      const c = rec(frame.serverContent)
      if (c.interrupted) this.flushAudio()
      const input = str(rec(c.inputTranscription).text)
      if (input) {
        this.user += input
        this.assistant = ""
        this.hooks.caption("You", this.user)
      }
      const output = str(rec(c.outputTranscription).text)
      if (output) {
        this.assistant += output
        this.hooks.caption("Bot", this.assistant)
      }
      for (const part of objects(rec(c.modelTurn).parts)) {
        const data = rec(part.inlineData)
        if (str(data.mimeType).startsWith("audio/pcm")) this.play(str(data.data))
      }
      if (c.turnComplete) {
        this.user = ""
        this.assistant = ""
      }
      return
    }
    if (type === "input_audio_buffer.speech_started") {
      this.flushAudio()
      this.user = ""
      this.assistant = ""
    }
    if (type === "response.audio.delta" || type === "response.output_audio.delta")
      this.play(str(frame.delta))
    if (type === "conversation.item.input_audio_transcription.completed") {
      this.user = str(frame.transcript)
      this.hooks.caption("You", this.user)
    }
    if (
      type === "response.audio_transcript.delta" ||
      type === "response.output_audio_transcript.delta"
    ) {
      this.assistant += str(frame.delta)
      this.hooks.caption("Bot", this.assistant)
    }
    if (type === "response.function_call_arguments.done" && str(frame.call_id)) {
      if (this.pendingCalls.size >= 64)
        this.pendingCalls.delete(this.pendingCalls.keys().next().value!)
      this.pendingCalls.set(str(frame.call_id), frame)
    }
    // Never dispatch an arguments-done event alone: the response may subsequently be interrupted.
    const item = rec(frame.item)
    if (
      type === "response.output_item.done" &&
      item.type === "function_call" &&
      item.status === "completed"
    )
      this.handoff({ ...this.pendingCalls.get(str(item.call_id)), ...item }, str(item.call_id))
    if (type === "response.done") {
      const response = rec(frame.response)
      if (response.status === "completed")
        for (const output of objects(response.output)) {
          if (output.type === "function_call" && ["completed", ""].includes(str(output.status)))
            this.handoff(
              { ...this.pendingCalls.get(str(output.call_id)), ...output },
              str(output.call_id),
            )
        }
    }
  }
  private handoff(call: Frame, id: string) {
    if (!id || this.closed || this.seen.has(id) || this.cancelled.has(id)) return
    this.seen.add(id)
    this.pendingCalls.delete(id)
    let args: Frame
    try {
      args = rec(typeof call.arguments === "string" ? JSON.parse(call.arguments) : call.args)
    } catch {
      args = {}
    }
    const name = str(call.name)
    const request =
      name === "ask_hermes" ? str(args.request) : name === "steer_hermes" ? str(args.message) : ""
    // A vendor cancellation must not cancel unrelated sessions. Direct users to the existing session control.
    const text = request.trim()
    const result = text
      ? { status: "submitted_to_conversation" }
      : {
          error:
            "Open the specific background session to stop it; other work is not cancelled by the call.",
        }
    this.send(this.dialect.result(id, name, result))
    if (text) this.hooks.request(text, id)
  }
  private play(data: string) {
    if (!data || this.closed || !this.context || data.length > 4_000_000) return
    const raw = atob(data),
      n = Math.floor(raw.length / 2)
    if (!n) return
    const ctx = this.context
    if (Math.max(0, this.playHead - ctx.currentTime) + n / PLAYBACK_RATE > MAX_QUEUED_AUDIO_SECONDS)
      return
    const buffer = ctx.createBuffer(1, n, PLAYBACK_RATE),
      samples = buffer.getChannelData(0)
    for (let i = 0; i < n; i++) {
      let sample = raw.charCodeAt(2 * i) | (raw.charCodeAt(2 * i + 1) << 8)
      if (sample & 0x8000) sample -= 65536
      samples[i] = sample / 32768
    }
    this.hooks.level?.(meterLevel(pcmRms(samples)))
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(ctx.destination)
    const at = Math.max(ctx.currentTime + 0.02, this.playHead)
    this.playHead = at + buffer.duration
    this.audio.add(source)
    this.hooks.speaking(true)
    source.onended = () => {
      this.audio.delete(source)
      if (!this.audio.size) this.hooks.speaking(false)
    }
    source.start(at)
  }
  private flushAudio() {
    for (const source of this.audio) {
      source.onended = null
      try {
        source.stop()
      } catch {}
    }
    this.audio.clear()
    this.playHead = 0
    this.hooks.speaking(false)
  }
  say(_id: string | null, text: string) {
    this.assistant = ""
    const said = text.slice(0, 6000)
    for (const frame of this.dialect.say(said)) this.send(frame)
  }
  mute(muted: boolean) {
    this.muted = muted
    if (muted) this.pump?.disconnect()
    if (muted && this.dialect.endInput) this.send(this.dialect.endInput)
  }
  async replaceInput(stream: MediaStream) {
    this.stream = stream
    this.pump?.connect(stream)
    await this.context?.resume()
  }
  close() {
    this.closed = true
    clearInterval(this.keepalive)
    for (const timer of this.held.values()) clearTimeout(timer)
    this.held.clear()
    this.pump?.disconnect()
    this.socket?.close()
    this.flushAudio()
    void this.context?.close().catch(() => {})
    this.stream.getTracks().forEach((t) => t.stop())
  }
}
