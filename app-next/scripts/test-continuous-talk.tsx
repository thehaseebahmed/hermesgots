import assert from "node:assert/strict"
import test from "node:test"
import { TalkController } from "@/lib/continuous-talk-controller"
import { activeWork, statusText } from "@/lib/continuous-talk-types"
import { VoiceBoundary } from "@/lib/continuous-talk-audio"
import { RealtimeTalk, wireCommentary } from "@/lib/continuous-talk-realtime"
import { SocketTalk, socketUrl } from "@/lib/continuous-talk-socket"
import { ContinuousTalkSurface, type TalkJob } from "@/components/continuous-talk"
import { BOTS } from "@/components/bots"
import { callDevices } from "@/lib/call-sound"
import { click, mount } from "./component-kit"

test("silent PCM never opens a speech session; pre-roll preserves speech before the VAD trigger", () => {
  const events: string[] = []
  const parts: Float32Array[] = []
  const vad = new VoiceBoundary({
    begin: () => events.push("begin"),
    samples: (part) => parts.push(part),
    end: () => events.push("end"),
    cancel: () => events.push("cancel"),
    level: () => {},
  })
  const quiet = new Float32Array(1600)
  const loud = new Float32Array(1600).fill(0.06)
  for (let i = 0; i < 30; i++) vad.push(quiet)
  assert.deepEqual(events, [])
  for (let i = 0; i < 5; i++) vad.push(loud)
  for (let i = 0; i < 9; i++) vad.push(quiet)
  assert.deepEqual(events, ["begin", "end"])
  assert.ok(parts[0].length >= 3200)
  vad.push(loud)
  vad.reset()
  assert.equal(events.at(-1), "cancel")
})

test("live voice credential stays on its approved secure vendor endpoint", () => {
  assert.equal(
    socketUrl("grok-live", { token: "ephemeral", url: "wss://api.x.ai/v1/realtime" }),
    "wss://api.x.ai/v1/realtime",
  )
  assert.match(
    socketUrl("gemini-live", {
      token: "ephemeral",
      ws_url: "wss://generativelanguage.googleapis.com/ws/example",
    }),
    /access_token=ephemeral/,
  )
  assert.throws(() =>
    socketUrl("elevenlabs-live", { token: "ephemeral", url: "wss://untrusted.invalid/" }),
  )
  assert.throws(() => socketUrl("grok-live", { token: "ephemeral", url: "ws://api.x.ai/" }))
  const text = "hello 😀".repeat(150),
    messages = wireCommentary("frameless_bidi", "d1", text)
  assert.ok(messages.length > 1)
  assert.ok(
    messages.every(
      (frame) => frame.type === "delegation.context.append" && frame.delegation_item_id === "d1",
    ),
  )
  assert.equal(
    messages.map((frame) => (frame.content as { text: string }[])[0].text).join(""),
    text,
  )
  assert.equal(wireCommentary("live", "d1", "Hello")[0].type, "session.commentary.append")
})

test("a real call surface never approves a waiting session; tapping opens the work", async () => {
  const job: TalkJob = { id: "owned", title: "Code task", kind: "code", status: "needs_you" }
  let picked: TalkJob | undefined,
    compact = false
  await mount(
    <ContinuousTalkSurface
      bot={BOTS[0]}
      signal="listening"
      elapsed="00:04"
      compact={false}
      onCompact={(v) => {
        compact = v
      }}
      onMute={() => {}}
      onEnd={() => {}}
      onRetry={() => {}}
      onClose={() => {}}
      onWork={(v) => {
        picked = v
      }}
      jobs={[job]}
      lines={[]}
    />,
    async () => {
      const row = [...document.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Code task needs you"),
      )
      assert.ok(row)
      await click(row)
      assert.equal(picked, job)
      assert.equal(compact, true)
      assert.ok(!document.querySelector('[aria-label="Allow once"]'))
    },
  )
})

test("research stages are human-readable and accurately counted", () => {
  for (const status of ["drafting", "reviewing"]) assert.ok(activeWork(status))
  assert.equal(statusText("delivered"), "Done")
  assert.equal(activeWork("delivered"), false)
})

test("idle and hidden calls make no background-work reads; identical job rows do not redraw", async () => {
  const controller = new TalkController(
    { baseUrl: "https://example.invalid/v1", apiKey: "" },
    "bot",
  )
  const test = controller as unknown as {
    session: { session_id: string }
    workRows: TalkJob[]
    onVisible(): void
    refreshWork(): Promise<void>
    jobs(): void
  }
  test.session = { session_id: "gots-call" }
  let requests = 0,
    changes = 0
  const original = globalThis.fetch
  const hidden = Object.getOwnPropertyDescriptor(document, "hidden")
  const rows: TalkJob[] = [{ id: "one", kind: "research", status: "drafting", title: "Read" }]
  const unsubscribe = controller.subscribe(() => changes++)
  try {
    globalThis.fetch = async () => {
      requests++
      return new Response(JSON.stringify({ work: rows }), {
        headers: { "Content-Type": "application/json" },
      })
    }
    Object.defineProperty(document, "hidden", { configurable: true, value: false })
    test.onVisible()
    assert.equal(requests, 0)
    await test.refreshWork()
    assert.equal(requests, 1)
    assert.equal(changes, 1)
    await test.refreshWork()
    assert.equal(requests, 2)
    assert.equal(changes, 1)
    Object.defineProperty(document, "hidden", { configurable: true, value: true })
    test.onVisible()
    await test.refreshWork()
    assert.equal(requests, 2)
  } finally {
    unsubscribe()
    globalThis.fetch = original
    if (hidden) Object.defineProperty(document, "hidden", hidden)
    else delete (document as unknown as Record<string, unknown>).hidden
  }
})

test("mute releases the actual microphone and unmute obtains a new stream", async () => {
  const controller = new TalkController(
    { baseUrl: "https://example.invalid/v1", apiKey: "" },
    "bot",
  )
  let stopped = 0,
    replaced = 0,
    obtained = 0
  const stream = { getTracks: () => [{ stop: () => stopped++ }] } as unknown as MediaStream
  const next = { getTracks: () => [{ stop: () => stopped++ }] } as unknown as MediaStream
  const own = controller as unknown as {
    stream: MediaStream
    capture: { mute(muted: boolean): void; replaceInput(stream: MediaStream): Promise<void> }
    state(signal: string): void
  }
  own.state("listening")
  own.stream = stream
  own.capture = {
    mute: () => {},
    replaceInput: async (value) => {
      assert.equal(value, next)
      replaced++
    },
  }
  const previous = Object.getOwnPropertyDescriptor(navigator, "mediaDevices")
  try {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => {
          obtained++
          return next
        },
      },
    })
    await controller.mute()
    assert.equal(stopped, 1)
    assert.equal(controller.get().signal, "muted")
    await controller.mute()
    assert.equal(obtained, 1)
    assert.equal(replaced, 1)
    assert.equal(controller.get().signal, "listening")
  } finally {
    if (previous) Object.defineProperty(navigator, "mediaDevices", previous)
    else delete (navigator as unknown as Record<string, unknown>).mediaDevices
  }
})

test("realtime vendor handoffs dispatch exactly once and only after completion", async () => {
  const host = { baseUrl: "https://example.invalid/v1", apiKey: "" }
  const input = { getTracks: () => [] } as unknown as MediaStream
  const requests: string[] = []
  const hooks = {
    request: (text: string) => requests.push(text),
    caption: () => {},
    speaking: () => {},
    error: () => {},
  }
  for (const mode of ["grok-live", "elevenlabs-live"] as const) {
    const socket = new SocketTalk(host, "gots-test", mode, input, hooks)
    const wire = socket as unknown as { event(frame: Record<string, unknown>): void }
    const call_id = mode
    const item = {
      call_id,
      type: "function_call",
      status: "completed",
      name: "ask_hermes",
      arguments: JSON.stringify({ request: mode }),
    }
    wire.event({
      type: "response.function_call_arguments.done",
      call_id,
      arguments: item.arguments,
    })
    assert.equal(requests.includes(mode), false)
    wire.event({ type: "response.output_item.done", item })
    wire.event({ type: "response.done", response: { status: "completed", output: [item] } })
    assert.equal(requests.filter((x) => x === mode).length, 1)
    socket.close()
  }
  const gemini = new SocketTalk(host, "gots-test", "gemini-live", input, hooks)
  const wire = gemini as unknown as { event(frame: Record<string, unknown>): void }
  wire.event({
    toolCall: {
      functionCalls: [
        { id: "cancel", name: "ask_hermes", args: { request: "cancelled" } },
        { id: "good", name: "ask_hermes", args: { request: "gemini" } },
      ],
    },
  })
  wire.event({ toolCallCancellation: { ids: ["cancel"] } })
  await new Promise((resolve) => setTimeout(resolve, 400))
  assert.equal(requests.includes("cancelled"), false)
  assert.equal(requests.filter((x) => x === "gemini").length, 1)
  gemini.close()
  const previousAudio = globalThis.Audio
  globalThis.Audio = window.Audio
  try {
    const gpt = new RealtimeTalk(host, "gots-test", input, hooks)
    const rtc = gpt as unknown as { event(raw: string): void }
    rtc.event(JSON.stringify({ type: "input_transcript.added", item: { text: "gpt" } }))
    rtc.event(JSON.stringify({ type: "delegation.created", item: { id: "d", target: "client" } }))
    await new Promise((resolve) => setTimeout(resolve, 1550))
    assert.equal(requests.filter((x) => x === "gpt").length, 1)
    // The fake MediaStream has no live tracks or peer. No real provider or microphone is accessed.
  } finally {
    globalThis.Audio = previousAudio
  }
})

test("all socket voices retain a 40-second burst in order until the user interrupts", () => {
  const host = { baseUrl: "https://example.invalid/v1", apiKey: "" }
  const input = { getTracks: () => [] } as unknown as MediaStream
  // Silent fixture PCM; the fake audio context records scheduling without creating sound.
  const pcm = btoa("\0".repeat(24_000)) // 0.5 s of mono 24 kHz PCM16
  for (const mode of ["grok-live", "gemini-live", "elevenlabs-live"] as const) {
    const starts: number[] = [],
      stopped: number[] = []
    const context = {
      currentTime: 0,
      destination: {},
      createBuffer: (_channels: number, n: number, rate: number) => ({
        duration: n / rate,
        getChannelData: () => new Float32Array(n),
      }),
      createBufferSource: () => ({
        buffer: null,
        connect: () => {},
        start: (at: number) => {
          starts.push(at)
        },
        stop: () => {
          stopped.push(1)
        },
      }),
      close: async () => {},
    }
    const socket = new SocketTalk(host, "gots-test", mode, input, {
      request: () => {},
      caption: () => {},
      speaking: () => {},
      error: () => {},
    })
    const fake = socket as unknown as {
      context: typeof context
      event(frame: Record<string, unknown>): void
      playHead: number
      audio: Set<unknown>
    }
    fake.context = context
    for (let i = 0; i < 80; i++)
      fake.event(
        mode === "gemini-live"
          ? {
              serverContent: {
                modelTurn: {
                  parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: pcm } }],
                },
              },
            }
          : { type: "response.audio.delta", delta: pcm },
      )
    assert.equal(starts.length, 80, mode)
    assert.equal(stopped.length, 0, mode)
    assert.equal(fake.audio.size, 80, mode)
    assert.ok(Math.abs(fake.playHead - 40.02) < 0.001, mode)
    starts.forEach((start, i) => assert.ok(Math.abs(start - (0.02 + i * 0.5)) < 0.001, mode))
    fake.event(
      mode === "gemini-live"
        ? { serverContent: { interrupted: true } }
        : { type: "input_audio_buffer.speech_started" },
    )
    assert.equal(stopped.length, 80, mode)
    assert.equal(fake.audio.size, 0, mode)
    socket.close()
  }
})

test("GPT-Live preserves replies across a brief disconnect, but a permanent failure ends the call", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const previousAudio = globalThis.Audio
  globalThis.Audio = window.Audio
  try {
    const transitions: boolean[] = [],
      errors: string[] = [],
      frames: unknown[] = []
    const input = { getTracks: () => [] } as unknown as MediaStream
    const gpt = new RealtimeTalk(
      { baseUrl: "https://example.invalid/v1", apiKey: "" },
      "gots-test",
      input,
      {
        request: () => {},
        caption: () => {},
        speaking: () => {},
        error: (err) => errors.push(err),
        reconnecting: (value) => transitions.push(value),
      },
    )
    const wire = gpt as unknown as {
      connectionChanged(state: RTCPeerConnectionState): void
      channel: { readyState: string; send(frame: string): void }
    }
    wire.channel = { readyState: "open", send: (frame) => frames.push(JSON.parse(frame)) }
    wire.connectionChanged("connected")
    wire.connectionChanged("disconnected")
    gpt.say("d", "Finished while reconnecting")
    assert.deepEqual(transitions, [true])
    assert.equal(frames.length, 0)
    t.mock.timers.tick(5000)
    assert.equal(errors.length, 0)
    wire.connectionChanged("connected")
    assert.deepEqual(transitions, [true, false])
    assert.equal(frames.length, 1)
    t.mock.timers.tick(10000)
    assert.equal(errors.length, 0, "recovery cancels the grace timer")
    wire.connectionChanged("disconnected")
    t.mock.timers.tick(5000)
    wire.connectionChanged("disconnected") // no extension of the original grace period
    t.mock.timers.tick(5000)
    assert.equal(errors.length, 1, "persistent disconnect expires")
    wire.connectionChanged("failed")
    assert.equal(errors.length, 2, "failed ends immediately")
  } finally {
    globalThis.Audio = previousAudio
    t.mock.timers.reset()
  }
})

test("a dropped foreground run finishes and delivers its reply even while the document is hidden", async () => {
  const controller = new TalkController(
    { baseUrl: "https://example.invalid/v1", apiKey: "" },
    "bot",
  )
  const own = controller as unknown as {
    session: { session_id: string; chat_id: string }
    run(text: string): Promise<string>
  }
  own.session = { session_id: "gots-call", chat_id: "call" }
  const original = globalThis.fetch
  const hidden = Object.getOwnPropertyDescriptor(document, "hidden")
  let turns = 0,
    events = 0,
    reads = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    Object.defineProperty(document, "hidden", { configurable: true, value: true })
    globalThis.fetch = async (request) => {
      const address = String(request)
      if (address.endsWith("/turn")) {
        turns++
        return new Response(JSON.stringify({ run_id: "accepted-run" }), {
          headers: { "Content-Type": "application/json" },
        })
      }
      if (address.endsWith("/v1/runs/accepted-run/events")) {
        events++
        throw new Error("stream lost")
      }
      if (address.endsWith("/v1/runs/accepted-run")) {
        reads++
        return new Response(
          JSON.stringify({ status: "completed", output: "The work is finished." }),
          { headers: { "Content-Type": "application/json" } },
        )
      }
      return new Response(JSON.stringify({ ended: true }), {
        headers: { "Content-Type": "application/json" },
      })
    }
    const reply = await Promise.race([
      own.run("Check work"),
      new Promise<string>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Hidden voice turn stalled")), 1500)
      }),
    ])
    assert.equal(reply, "The work is finished.")
    assert.deepEqual([turns, events, reads], [1, 1, 1])
  } finally {
    clearTimeout(timer)
    controller.end()
    globalThis.fetch = original
    if (hidden) Object.defineProperty(document, "hidden", hidden)
    else delete (document as unknown as Record<string, unknown>).hidden
  }
})

const input = (label: string) => ({ kind: "audioinput" as const, label, deviceId: `id:${label}` })
const PHONE = [input("Speakerphone"), input("Headset earpiece")]

test("a speaker choice is offered only where a phone lists both routes and no headset", () => {
  assert.deepEqual(callDevices(PHONE), {
    speaker: "id:Speakerphone",
    earpiece: "id:Headset earpiece",
  })
  assert.equal(callDevices([...PHONE, input("Bluetooth headset")]), undefined)
  assert.equal(callDevices([input("Default"), input("MacBook Pro Microphone")]), undefined)
})

/** A phone whose mics can be counted, and a call that is already up on it. */
async function phoneCall(
  run: (phone: {
    call: TalkController
    opened: { device?: string; track: { stopped: boolean; enabled: boolean } }[]
    list: ReturnType<typeof input>[]
    change: () => void
    refuse: (yes: boolean) => void
    heard: unknown[]
  }) => Promise<void>,
  live = false,
) {
  const had = Object.getOwnPropertyDescriptor(navigator, "mediaDevices")
  const opened: { device?: string; track: { stopped: boolean; enabled: boolean } }[] = []
  const list = [...PHONE]
  let refusing = false
  let change = () => {}
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      enumerateDevices: async () => list,
      addEventListener: () => {},
      removeEventListener: () => {},
      getUserMedia: async ({ audio }: { audio: { deviceId?: { exact: string } } }) => {
        if (refusing) throw new DOMException("busy", "NotReadableError")
        const track = {
          stopped: false,
          enabled: true,
          stop() {
            track.stopped = true
          },
        }
        opened.push({ device: audio.deviceId?.exact, track })
        return { getTracks: () => [track], getAudioTracks: () => [track] }
      },
    },
  })
  const call = new TalkController({ baseUrl: "https://example.invalid/v1", apiKey: "" }, "bot")
  const inside = call as unknown as {
    starting: boolean
    stream: unknown
    realtime?: unknown
    fitDevices(): Promise<void>
    onDevices(): void
    state(signal: string): void
  }
  const heard: unknown[] = []
  try {
    inside.stream = await navigator.mediaDevices.getUserMedia({ audio: {} })
    await inside.fitDevices()
    if (live)
      inside.realtime = {
        mute: () => {},
        close: () => {},
        replaceInput: async (stream: unknown) => heard.push(stream),
      }
    inside.starting = false
    inside.state("listening")
    change = () => inside.onDevices()
    await run({ call, opened, list, change, refuse: (yes) => (refusing = yes), heard })
  } finally {
    call.end()
    localStorage.removeItem("gots-next:talk-route")
    if (had) Object.defineProperty(navigator, "mediaDevices", had)
    else Reflect.deleteProperty(navigator, "mediaDevices")
  }
  assert.ok(
    opened.every(({ track }) => track.stopped),
    "the call lets go of every mic it opened",
  )
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 10))

test("a call starts out loud, moves to the ear with a new mic, and keeps the choice", async () => {
  await phoneCall(async ({ call, opened, heard }) => {
    assert.equal(call.get().route, "speaker")
    assert.equal(opened.length, 1, "starting out loud opens no second mic")
    assert.equal(await call.setRoute("earpiece"), true)
    assert.equal(call.get().route, "earpiece")
    assert.equal(opened[1].device, "id:Headset earpiece")
    assert.ok(opened[0].track.stopped)
    assert.equal(heard.length, 1, "the voice hears the new mic")
    assert.equal(localStorage.getItem("gots-next:talk-route"), "earpiece")
  }, true)
})

test("a refused switch keeps the call on the route and mic it had", async () => {
  await phoneCall(async ({ call, opened, refuse }) => {
    refuse(true)
    assert.equal(await call.setRoute("earpiece"), false)
    assert.equal(call.get().route, "speaker")
    assert.ok(!opened[0].track.stopped)
    assert.equal(localStorage.getItem("gots-next:talk-route"), null)
  })
})

test("a headset takes the call and hides the choice, and the kept one returns after it", async () => {
  await phoneCall(async ({ call, opened, list, change }) => {
    await call.setRoute("earpiece")
    list.push(input("Bluetooth headset"))
    change()
    await settled()
    assert.equal(call.get().route, undefined)
    assert.equal(opened.at(-1)?.device, undefined, "the phone picks the headset itself")
    list.pop()
    change()
    await settled()
    assert.equal(call.get().route, "earpiece")
    assert.equal(opened.at(-1)?.device, "id:Headset earpiece")
  })
})

test("muting a live call at the ear silences the mic but keeps it, so the bot stays private", async () => {
  await phoneCall(async ({ call, opened }) => {
    await call.setRoute("earpiece")
    await call.mute()
    assert.deepEqual([opened[1].track.stopped, opened[1].track.enabled], [false, false])
    await call.setRoute("speaker")
    assert.equal(call.get().signal, "muted")
    assert.ok(opened[1].track.stopped, "out loud, a muted call lets go of its mic")
    assert.equal(opened.length, 2)
    await call.setRoute("earpiece")
    assert.deepEqual([opened[2].track.stopped, opened[2].track.enabled], [false, false])
    await call.mute()
    assert.equal(call.get().signal, "listening")
    assert.ok(opened[2].track.stopped)
    assert.ok(opened[3].track.enabled)
  }, true)
})

test("muting while the sound is moving still mutes", async () => {
  await phoneCall(async ({ call, opened }) => {
    const moving = call.setRoute("earpiece")
    await Promise.all([moving, call.mute()])
    assert.equal(call.get().signal, "muted")
    assert.ok(opened.every(({ track }) => track.stopped))
  })
})

test("stopping the bot goes back to listening while the host is still being read", async () => {
  const call = new TalkController({ baseUrl: "https://example.invalid/v1", apiKey: "" }, "bot")
  const inside = call as unknown as {
    session: { session_id: string }
    playbackGeneration: number
    state(signal: string): void
    submit(text: string, id: null): void
    run(): Promise<string>
    play(): Promise<void>
    refreshWork(): Promise<void>
  }
  inside.session = { session_id: "gots-call" }
  inside.run = async () => "A long answer."
  inside.play = async () => {
    const playing = inside.playbackGeneration
    inside.state("speaking")
    while (playing === inside.playbackGeneration) await settled()
  }
  let reading = false
  let read = () => {}
  inside.refreshWork = () => {
    reading = true
    return new Promise((resolve) => (read = resolve))
  }
  inside.submit("Hello", null)
  await settled()
  assert.equal(call.get().signal, "speaking")
  call.interrupt()
  assert.equal(call.get().signal, "listening")
  await settled()
  await settled()
  assert.ok(reading, "the playback was let go of and the turn moved on")
  assert.equal(call.get().signal, "listening")
  read()
  await settled()
  inside.session = undefined as never
  call.end()
})

test("the caption is muted while your own words are heard, before they are a line", async () => {
  await mount(
    <ContinuousTalkSurface
      bot={BOTS[0]}
      signal="listening"
      elapsed="00:04"
      compact={false}
      onCompact={() => {}}
      onMute={() => {}}
      onEnd={() => {}}
      onRetry={() => {}}
      onClose={() => {}}
      onWork={() => {}}
      jobs={[]}
      lines={[{ who: "Bot", text: "Anything else?" }]}
      caption="How is the"
      captionWho="You"
    />,
    async () => {
      const caption = document.querySelector("[data-talk-caption]")!
      assert.equal(caption.textContent, "How is the")
      assert.ok(caption.classList.contains("text-muted-foreground"))
    },
  )
})
