/**
 * The app's sounds: a result plays with its toast, a copy only once it is copied, and nothing plays
 * while a microphone is open or once Interface sounds is off. A fake Web Audio counts what starts.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { setMuted } from "tonette"

import { SoundSettings } from "@/components/appearance-settings"
import { PromptForm } from "@/components/composer"
import { AskOnce } from "@/components/sheets"
import { copyText } from "@/lib/copied"
import { hush, play, useMicSounds } from "@/lib/sounds"
import { tell } from "@/lib/tell"
import { click, find, mount, settle } from "./component-kit"

let started = 0
/** Stands in for every node and parameter: anything read is itself, and a source's start counts. */
const node: unknown = new Proxy(function () {}, {
  get: (_, key) => {
    if (key === Symbol.toPrimitive) return () => 0
    if (key === "then") return undefined
    if (key === "state") return "running"
    if (key === "sampleRate") return 48_000
    if (key === "currentTime" || key === "length") return 0
    if (key === "getChannelData") return () => new Float32Array(48_000)
    if (key === "start")
      return () => {
        started += 1
      }
    return node
  },
  set: () => true,
  apply: () => node,
  construct: () => node as object,
})
for (const at of [globalThis, window] as unknown as Record<string, unknown>[])
  for (const name of ["AudioContext", "OfflineAudioContext", "AudioBuffer"]) at[name] = node

const sounded = async (work: () => unknown) => {
  const before = started
  await act(async () => {
    await work()
  })
  await settle()
  return started > before
}
const clipboard = (writeText: () => Promise<void>) =>
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } })

test("a told result and a named one both sound", async () => {
  assert.ok(await sounded(() => play("success")))
  assert.ok(await sounded(() => tell("Saved", "success")))
  assert.ok(await sounded(() => tell.error("Couldn’t reach it.")))
  assert.ok(!(await sounded(() => tell(" "))), "words that say nothing stay silent")
})

test("nothing sounds while a microphone is open, whichever hush ends first", async () => {
  const first = hush()
  const second = hush()
  first()
  first()
  assert.ok(!(await sounded(() => tell.error("Couldn’t reach it."))))
  second()
  assert.ok(await sounded(() => play("info")))
})

test("a device without Web Audio still gets the work's own answer", async () => {
  const kept = globalThis.AudioContext
  Reflect.deleteProperty(globalThis, "AudioContext")
  let marked = 0
  clipboard(async () => undefined)
  try {
    play("success")
    await copyText("words", () => (marked += 1))
  } finally {
    globalThis.AudioContext = kept
  }
  assert.equal(marked, 1)
})

test("a microphone sounds as it opens and as it closes, and hushes between", async () => {
  function Mic({ on }: { on: boolean }) {
    useMicSounds(on)
    return null
  }
  const before = started
  await mount(<Mic on />, async () => {
    await settle()
    assert.ok(started > before, "it opened")
    assert.ok(!(await sounded(() => play("success"))))
  })
  assert.ok(await sounded(() => play("success")), "and lets go when it is gone")
})

test("a copy marks itself only once it is copied", async () => {
  let marked = 0
  clipboard(async () => undefined)
  assert.ok(await sounded(() => copyText("words", () => (marked += 1))))
  clipboard(() => Promise.reject(new Error("no")))
  assert.ok(await sounded(() => copyText("words", () => (marked += 1))))
  assert.equal(marked, 1)
})

test("a message sounds as sent, and one the caller kept doesn't", async () => {
  let kept = false
  await mount(
    <PromptForm
      value="Hello"
      label="Message"
      onSend={() => (kept ? false : undefined)}
      after={() => (
        <button type="submit" data-sound="none">
          Send
        </button>
      )}
    />,
    async () => {
      assert.ok(await sounded(() => click(find("button"))))
      kept = true
      assert.ok(!(await sounded(() => click(find("button")))))
    },
  )
})

test("only a question whose yes deletes has the delete sound", async () => {
  const ask = (danger: boolean) => (
    <AskOnce
      title="Sure?"
      body="It goes."
      yes="Yes"
      no="No"
      danger={danger}
      onYes={() => undefined}
      onNo={() => undefined}
    />
  )
  const yes = () =>
    [...document.querySelectorAll("button")].find((one) => one.textContent === "Yes")
  await mount(ask(true), async () => {
    await settle()
    assert.equal(yes()?.dataset.sound, "delete")
  })
  await mount(ask(false), async () => {
    await settle()
    assert.equal(yes()?.dataset.sound, undefined)
  })
})

test("Interface sounds is on at first, and off keeps this device silent", async () => {
  setMuted(false)
  await mount(<SoundSettings />, async () => {
    const control = find('[role="switch"]')
    assert.equal(control?.getAttribute("aria-checked"), "true")
    const input = find('input[type="checkbox"]') as HTMLInputElement | null
    assert.equal(input?.dataset.sound, "toggle", "a switch isn't heard as a tick box")
    await click(control)
    assert.equal(control?.getAttribute("aria-checked"), "false")
    assert.ok(!(await sounded(() => play("success"))))
    await click(control)
    assert.ok(await sounded(() => play("success")))
  })
})
