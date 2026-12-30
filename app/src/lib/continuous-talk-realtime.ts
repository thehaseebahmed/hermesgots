/** Hermes's GPT-Live WebRTC session. Upstream's native and ChatGPT frameless event dialects
 * both delegate the actual user's utterance to the selected Hermes profile.
 */
import type { HostConnection } from "@/lib/plugin-info"
import { openRealtime } from "./continuous-talk-api"
import { meterLevel, pcmRms } from "@/chat-next/mic-pump"
import { randomId } from "./utils"
import { TALK_RECONNECT_GRACE_MS } from "./freshness"

import { recordOf as rec, textOf as string, type WireFrame as Event } from "./continuous-talk-wire"
export interface RealtimeHooks {
  request(text: string, id: string): void
  caption(who: "You" | "Bot", text: string): void
  speaking(speaking: boolean): void
  reconnecting?(reconnecting: boolean): void
  level?(value: number): void
  error(message: string): void
}

/** Frameless append chunks are capped at 500 UTF-8 bytes. */
export function wireCommentary(protocol: string, id: string | null, text: string): Event[] {
  const chunks: string[] = []
  let chunk = "",
    bytes = 0
  for (const char of text) {
    const n = new TextEncoder().encode(char).length
    if (bytes + n > 480 && chunk) {
      chunks.push(chunk)
      chunk = ""
      bytes = 0
    }
    chunk += char
    bytes += n
  }
  if (chunk) chunks.push(chunk)
  return chunks.map((content) =>
    protocol === "frameless_bidi"
      ? {
          type: id ? "delegation.context.append" : "session.context.append",
          ...(id ? { delegation_item_id: id } : {}),
          channel: "speakable",
          content: [{ type: "input_text", text: content }],
        }
      : {
          type: "session.commentary.append",
          event_id: randomId(),
          ...(id ? { delegation_id: id } : {}),
          content,
        },
  )
}

export class RealtimeTalk {
  private peer?: RTCPeerConnection
  private sender?: RTCRtpSender
  private channel?: RTCDataChannel
  private audio = new Audio()
  private context?: AudioContext
  private monitor?: ReturnType<typeof setInterval>
  private reconnectTimer?: ReturnType<typeof setTimeout>
  private reconnecting = false
  private pendingCommentary: Event[] = []
  private protocol = "live"
  private closed = false
  private user = ""
  private lastUser = ""
  private lastUserAt = 0
  private assistant = ""
  private delegation: string | null = null
  private seen = new Set<string>()
  private settle?: ReturnType<typeof setTimeout>
  private greeting = ""
  private greeted = false
  private host: HostConnection
  private session: string
  private stream: MediaStream
  private hooks: RealtimeHooks
  constructor(host: HostConnection, session: string, stream: MediaStream, hooks: RealtimeHooks) {
    this.host = host
    this.session = session
    this.stream = stream
    this.hooks = hooks
    this.audio.autoplay = true
  }
  async start() {
    const peer = new RTCPeerConnection()
    this.peer = peer
    peer.addEventListener("track", (event) => {
      if (this.closed) return
      const stream = new MediaStream([event.track])
      this.audio.srcObject = stream
      void this.audio
        .play()
        .catch(() => this.hooks.error("The device could not play the call audio."))
      this.probe(stream)
    })
    peer.addEventListener("connectionstatechange", () => {
      this.connectionChanged(peer.connectionState)
    })
    for (const track of this.stream.getAudioTracks())
      this.sender = peer.addTrack(track, this.stream)
    const channel = peer.createDataChannel("oai-events")
    this.channel = channel
    channel.onopen = () => this.flushCommentary()
    channel.onmessage = (event) => this.event(String(event.data))
    channel.onclose = () => {
      if (!this.closed) this.hooks.error("The live voice connection closed.")
    }
    await peer.setLocalDescription(await peer.createOffer())
    if (peer.iceGatheringState !== "complete")
      await new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(timer)
          peer.removeEventListener("icegatheringstatechange", change)
          resolve()
        }
        const change = () => {
          if (peer.iceGatheringState === "complete") finish()
        }
        const timer = setTimeout(finish, 1800)
        peer.addEventListener("icegatheringstatechange", change)
      })
    if (this.closed) return
    const sdp = peer.localDescription?.sdp
    if (!sdp) throw new Error("The audio connection has no local offer.")
    const answer = await openRealtime(this.host, this.session, sdp)
    if (this.closed) return
    if (!answer.sdp) throw new Error("The live voice provider did not return an answer.")
    this.protocol = answer.protocol ?? "live"
    this.greeting = answer.greeting ?? ""
    await peer.setRemoteDescription({ type: "answer", sdp: answer.sdp })
  }
  private connectionChanged(state: RTCPeerConnectionState) {
    if (this.closed) return
    if (state === "disconnected") {
      if (this.reconnecting) return
      this.reconnecting = true
      this.hooks.reconnecting?.(true)
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = undefined
        if (!this.closed && this.reconnecting)
          this.hooks.error("The live voice connection could not reconnect.")
      }, TALK_RECONNECT_GRACE_MS)
      return
    }
    if (state === "connected") {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = undefined
      if (this.reconnecting) {
        this.reconnecting = false
        this.hooks.reconnecting?.(false)
      }
      this.flushCommentary()
    } else if (state === "failed" || state === "closed") {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = undefined
      this.hooks.error("The live voice connection ended.")
    }
  }
  private flushCommentary() {
    if (this.closed || this.reconnecting || this.channel?.readyState !== "open") return
    while (this.pendingCommentary.length) {
      try {
        this.channel.send(JSON.stringify(this.pendingCommentary[0]))
        this.pendingCommentary.shift()
      } catch {
        // A send during a transport transition must not silently lose a completed host reply.
        this.connectionChanged("disconnected")
        return
      }
    }
  }
  private probe(stream: MediaStream) {
    try {
      const context = new AudioContext()
      this.context = context
      const analyser = context.createAnalyser()
      analyser.fftSize = 512
      context.createMediaStreamSource(stream).connect(analyser)
      const samples = new Uint8Array(analyser.fftSize)
      let silent = 0
      this.monitor = setInterval(() => {
        analyser.getByteTimeDomainData(samples)
        const loud = samples.some((v) => Math.abs(v - 128) > 6)
        this.hooks.level?.(meterLevel(pcmRms(samples, (v) => (v - 128) / 128)))
        silent = loud ? 0 : silent + 1
        this.hooks.speaking(silent < 4)
      }, 100)
      void context.resume()
    } catch {
      /* Audio continues without the meter. */
    }
  }
  private event(raw: string) {
    if (this.closed) return
    let event: Event
    try {
      event = rec(JSON.parse(raw))
    } catch {
      return
    }
    const type = string(event.type)
    if (type === "session.started" && !this.greeted) {
      this.greeted = true
      if (this.greeting) this.say(null, this.greeting)
      return
    }
    if (type === "session.input_transcript.delta" || type === "input_transcript.added") {
      const delta = string(event.delta) || string(rec(event.item).text)
      this.user += delta
      this.assistant = ""
      this.hooks.caption("You", this.user)
      this.hold()
      return
    }
    if (type === "session.output_transcript.delta" || type === "output_transcript.added") {
      this.assistant += string(event.delta) || string(rec(event.item).text)
      this.hooks.caption("Bot", this.assistant)
      return
    }
    if (type === "session.delegation.created" || type === "delegation.created") {
      const d = rec(event.delegation ?? event.item)
      if (d.target && d.target !== "client") return
      const id = string(d.id)
      if (id && !this.seen.has(id)) {
        this.delegation = id
        this.hold()
      }
      return
    }
    if (type === "session.closed") this.hooks.error("The live voice session ended.")
    if (type === "error" && rec(event.error).code !== "context_injection_incomplete")
      this.hooks.error("The live voice provider reported an error.")
  }
  private hold() {
    clearTimeout(this.settle)
    // Hermes' own desktop holds partial utterances until speech has settled, so a pause mid-sentence
    // cannot submit a half-command. A handoff without any heard words cannot perform actions.
    this.settle = setTimeout(() => {
      if (this.closed) return
      const text = this.user.trim()
      if (text) {
        this.lastUser = text
        this.lastUserAt = Date.now()
      }
      const id = this.delegation
      this.user = ""
      this.delegation = null
      const request = text || (Date.now() - this.lastUserAt < 8000 ? this.lastUser : "")
      if (id && request && !this.seen.has(id)) {
        this.seen.add(id)
        this.lastUser = ""
        this.hooks.request(request, id)
      }
    }, 1500)
  }
  say(id: string | null, text: string) {
    if (this.closed) return
    const frames = wireCommentary(this.protocol, id, text.slice(0, 6000))
    if (this.pendingCommentary.length + frames.length > 512) {
      this.hooks.error("The live voice connection could not keep up with replies.")
      return
    }
    this.pendingCommentary.push(...frames)
    this.flushCommentary()
  }
  mute(muted: boolean) {
    if (muted) void this.sender?.replaceTrack(null).catch(() => {})
    if (this.channel?.readyState === "open")
      this.channel.send(
        JSON.stringify({
          event_id: randomId(),
          type:
            this.protocol === "frameless_bidi"
              ? muted
                ? "input_audio.pause"
                : "input_audio.resume"
              : muted
                ? "session.input_audio.mute"
                : "session.input_audio.unmute",
        }),
      )
  }
  async replaceInput(stream: MediaStream) {
    this.stream = stream
    if (!this.sender) throw new Error("The live microphone is not connected.")
    await this.sender.replaceTrack(stream.getAudioTracks()[0] ?? null)
  }
  close() {
    this.closed = true
    clearTimeout(this.settle)
    clearTimeout(this.reconnectTimer)
    this.pendingCommentary = []
    clearInterval(this.monitor)
    this.audio.pause()
    this.audio.srcObject = null
    if (this.channel?.readyState === "open") {
      try {
        this.channel.send(JSON.stringify({ type: "session.close" }))
      } catch {
        /* Already closed. */
      }
    }
    const channel = this.channel,
      peer = this.peer
    setTimeout(() => {
      channel?.close()
      peer?.close()
    }, 150)
    this.stream.getTracks().forEach((t) => t.stop())
    void this.context?.close().catch(() => {})
  }
}
