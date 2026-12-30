import assert from "node:assert/strict"
import test from "node:test"
import { act, useState } from "react"
import { useComposerDictationReady } from "@/screens/use-voice-take"
import { localTakeSetup } from "@/chat-next/local-take"
import { noteDevice, noteAnswer } from "@/lib/reach"
import { click, find, mount, settle, until } from "./component-kit"

function Readiness() {
  const [server, setServer] = useState("https://ready-composer.invalid/v1")
  const ready = useComposerDictationReady({ server, key: "mock" }, true)
  return (
    <>
      <output data-ready={String(ready)} />
      <button onClick={() => setServer("https://unready-composer.invalid/v1")}>Switch host</button>
    </>
  )
}

test("the compact microphone requires a positive selected-host reply, does not inherit readiness, and goes offline immediately", async () => {
  const originalFetch = globalThis.fetch
  const recorder = globalThis.MediaRecorder
  const media = navigator.mediaDevices
  let reply!: (result: Response) => void
  const pending = new Promise<Response>((resolve) => {
    reply = resolve
  })
  const response = (ready: boolean) =>
    new Response(JSON.stringify({ dictation: { ready } }), {
      headers: { "content-type": "application/json" },
    })
  let requests = 0
  let laterReady = false
  globalThis.fetch = (async (input) => {
    requests++
    return String(input).includes("unready-composer") ? response(laterReady) : pending
  }) as typeof fetch
  globalThis.MediaRecorder = class {} as typeof MediaRecorder
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: () => {
        throw new Error("readiness must never request the microphone")
      },
    },
  })
  const ready = () => find("output")?.getAttribute("data-ready")
  try {
    noteDevice(true)
    await mount(<Readiness />, async () => {
      await until(() => requests > 0, "the capability check is pending")
      assert.equal(ready(), "false")
      await act(async () => reply(response(true)))
      await until(() => ready() === "true", "affirmative host STT readiness")
      await click(find("button"))
      await settle()
      assert.equal(ready(), "false", "a different host never inherits the prior microphone")
      laterReady = true
      await act(async () => window.dispatchEvent(new Event("focus")))
      await until(() => ready() === "true", "returning from settings checks the current selection")
      await act(async () => noteDevice(false))
      assert.equal(ready(), "false", "a host-only voice route is unavailable offline")
    })
  } finally {
    globalThis.fetch = originalFetch
    globalThis.MediaRecorder = recorder
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: media })
    noteDevice(true)
    noteAnswer({ baseUrl: "https://ready-composer.invalid/v1" })
    noteAnswer({ baseUrl: "https://unready-composer.invalid/v1" })
  }
})

test("an unreadable device transcription choice is never interpreted as permission to use the host", async () => {
  assert.deepEqual(
    await localTakeSetup(undefined, async () => {
      throw new Error("native settings unavailable")
    }),
    { local: true, problem: "Couldn’t read transcription settings." },
  )
})
