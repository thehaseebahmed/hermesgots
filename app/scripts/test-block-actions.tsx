/**
 * A reply's copy and read-aloud actions: each prose block ends on Copy and Read it aloud, a code
 * block carries its own Copy, a streaming reply offers none, and one sound plays at a time.
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act } from "react"

import { VoiceProvider } from "@/components/block-actions"
import { BotText } from "@/components/chat-parts"
import { stopSpeaking } from "@/lib/host-speak"
import { click, find, mount, settle } from "./component-kit"

const realClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
const realAudio = (globalThis as { Audio?: unknown }).Audio

afterEach(() => {
  stopSpeaking()
  if (realClipboard) Object.defineProperty(navigator, "clipboard", realClipboard)
  else delete (navigator as { clipboard?: unknown }).clipboard
  ;(globalThis as { Audio?: unknown }).Audio = realAudio
})

function clipboardCapture() {
  const written: string[] = []
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (text: string) => {
        written.push(text)
      },
    },
  })
  return written
}

class FakeAudio {
  static made: FakeAudio[] = []
  src = ""
  onended: (() => void) | null = null
  onerror: (() => void) | null = null
  paused = true
  constructor() {
    FakeAudio.made.push(this)
  }
  async play() {
    this.paused = false
  }
  pause() {
    this.paused = true
  }
}

const button = (name: string) => document.querySelector(`button[aria-label="${name}"]`)

const fence = (...lines: string[]) => lines.join("\n")

test("a reply block copies and reads aloud its words, and one sound plays at a time", async () => {
  const written = clipboardCapture()
  FakeAudio.made = []
  ;(globalThis as { Audio?: unknown }).Audio = FakeAudio
  let asked = ""
  let resolveSpeak: ((blob: Blob) => void) | undefined
  const voice = {
    speak: (text: string) => {
      asked = text
      return new Promise<Blob>((resolve) => {
        resolveSpeak = resolve
      })
    },
  }
  await mount(
    <VoiceProvider host={voice}>
      <BotText text={"  First **block**.\n\nMEDIA:/tmp/a.png\n\nSecond block."} />
    </VoiceProvider>,
    async () => {
      const copies = document.querySelectorAll('button[aria-label="Copy this text"]')
      assert.equal(copies.length, 2, "each prose block offers Copy")
      await click(copies[0])
      assert.deepEqual(written, ["First **block**."], "copy trims only the space around the block")
      assert.equal(button("Copied")?.className.includes("text-muted-foreground"), true)
      assert.ok(
        find('[data-slot="reply-actions"]')?.className.includes("ml-0.5"),
        "the row sits 10 px inside the reply edge",
      )

      const speaks = document.querySelectorAll('button[aria-label="Read it aloud"]')
      assert.equal(speaks.length, 2, "each prose block offers Read it aloud")
      await click(speaks[0])
      assert.equal(asked, "First **block**.")
      assert.equal(speaks[0].getAttribute("aria-pressed"), "true")
      assert.ok(speaks[0].querySelector('[data-slot="spinner"]'), "waiting shows a spinner")

      await click(speaks[1])
      assert.equal(asked, "Second block.", "a second block takes the press")
      assert.equal(speaks[0].getAttribute("aria-pressed"), "false", "the first block lets go")
      assert.equal(speaks[1].getAttribute("aria-pressed"), "true")

      await act(async () => {
        resolveSpeak?.(new Blob(["sound"], { type: "audio/mpeg" }))
      })
      await settle()
      assert.equal(speaks[1].getAttribute("aria-label"), "Stop speaking")
      const audio = FakeAudio.made.at(-1)
      assert.ok(audio, "the press made an audio element")
      assert.match(audio.src, /^blob:/)
      assert.equal(audio.paused, false, "the sound plays")

      await click(speaks[1])
      assert.equal(speaks[1].getAttribute("aria-label"), "Read it aloud")
      assert.equal(audio.paused, true, "a second press stops the sound")
    },
  )
})

test("a fenced code block copies its source and offers no prose actions", async () => {
  const written = clipboardCapture()
  await mount(<BotText text={fence("```sh", "echo hi", "```")} />, async () => {
    assert.equal(find('button[aria-label="Copy this text"]'), null)
    assert.equal(find('button[aria-label="Read it aloud"]'), null)
    assert.equal(find('[data-slot="code-block"] span')?.textContent, "sh")
    assert.equal(document.querySelector("pre code")?.textContent?.trim(), "echo hi")
    await click(button("Copy code"))
    assert.deepEqual(written, ["echo hi"], "the copied source has no trailing newline")
    assert.ok(button("Copied"), "the press shows the check label")
  })
})

test("a fence's language keeps every character its info string carries", async () => {
  const written = clipboardCapture()
  const source = fence("```c++", "int main() {}", "```")
  await mount(<BotText text={source} />, async () => {
    assert.equal(find('[data-slot="code-block"] span')?.textContent, "c++")
    await click(button("Copy code"))
    assert.deepEqual(written, ["int main() {}"])
  })
})

test("a streaming reply offers no block actions while a stopped one does", async () => {
  await mount(<BotText text="Streaming words" caret />, async () => {
    assert.equal(find('[data-slot="reply-actions"]'), null)
  })
  await mount(<BotText text="Stopped words" stopped />, async () => {
    assert.ok(find('button[aria-label="Copy this text"]'))
  })
})

test("a refused read aloud returns the button to its resting state", async () => {
  FakeAudio.made = []
  ;(globalThis as { Audio?: unknown }).Audio = FakeAudio
  const voice = {
    speak: async () => {
      throw { status: 503, body: { error: { code: "no_voice", message: "host words" } } }
    },
  }
  await mount(
    <VoiceProvider host={voice}>
      <BotText text="Hello there" />
    </VoiceProvider>,
    async () => {
      await click(button("Read it aloud"))
      await settle()
      assert.equal(button("Read it aloud")?.getAttribute("aria-pressed"), "false")
      assert.equal(FakeAudio.made.at(-1)?.paused, true, "nothing plays")
    },
  )
})

const HOST_LIMIT = 4000

/** A host that speaks as both real ones do: it refuses more than 4,000 characters at once. */
function limitedVoice() {
  const asked: string[] = []
  return {
    asked,
    speak: async (text: string) => {
      if (Array.from(text).length > HOST_LIMIT)
        throw { status: 413, body: { error: { code: "too_much", message: "host words" } } }
      asked.push(text)
      return new Blob([text], { type: "audio/mpeg" })
    },
  }
}

const longReply = Array.from(
  { length: 150 },
  (_, i) => `Sentence ${i} of a long reply that goes on for a good while before it stops at last.`,
).join(" ")

async function pieceEnds() {
  await act(async () => FakeAudio.made.at(-1)?.onended?.())
  await settle()
}

test("a long block is spoken to its end", async () => {
  FakeAudio.made = []
  ;(globalThis as { Audio?: unknown }).Audio = FakeAudio
  const voice = limitedVoice()
  await mount(
    <VoiceProvider host={voice}>
      <BotText text={longReply} />
    </VoiceProvider>,
    async () => {
      await click(button("Read it aloud"))
      await settle()
      assert.ok(button("Stop speaking"), "the first piece plays")
      const first = FakeAudio.made.at(-1)?.src
      await pieceEnds()
      assert.ok(button("Stop speaking"), "the next piece plays when the first one ends")
      assert.notEqual(FakeAudio.made.at(-1)?.src, first, "it is another sound")
      for (let ends = 0; button("Stop speaking") && ends < 10; ends++) await pieceEnds()
      assert.ok(button("Read it aloud"), "the last piece ends the press")
      assert.equal(voice.asked.join(" "), longReply, "every word was asked for once, in order")
      assert.equal(
        FakeAudio.made.length,
        1,
        "one element, since a phone only trusts the pressed one",
      )
    },
  )
})

test("a later piece the host refuses ends the press", async () => {
  FakeAudio.made = []
  ;(globalThis as { Audio?: unknown }).Audio = FakeAudio
  let asks = 0
  const voice = {
    speak: async () => {
      if (++asks > 1) throw { status: 503, body: { error: { code: "no_voice" } } }
      return new Blob(["sound"], { type: "audio/mpeg" })
    },
  }
  await mount(
    <VoiceProvider host={voice}>
      <BotText text={longReply} />
    </VoiceProvider>,
    async () => {
      await click(button("Read it aloud"))
      await settle()
      assert.ok(button("Stop speaking"), "the first piece still plays")
      await pieceEnds()
      assert.equal(button("Read it aloud")?.getAttribute("aria-pressed"), "false")
      assert.equal(asks, 2, "no piece is asked for past the refused one")
    },
  )
})

test("a stop ends the remaining pieces", async () => {
  FakeAudio.made = []
  ;(globalThis as { Audio?: unknown }).Audio = FakeAudio
  const voice = limitedVoice()
  await mount(
    <VoiceProvider host={voice}>
      <BotText text={longReply} />
    </VoiceProvider>,
    async () => {
      await click(button("Read it aloud"))
      await settle()
      await click(button("Stop speaking"))
      await pieceEnds()
      assert.ok(button("Read it aloud"), "the press is over")
      assert.equal(FakeAudio.made.at(-1)?.paused, true, "nothing plays")
      assert.equal(voice.asked.length, 2, "the playing piece and the one fetched ahead, no more")
    },
  )
})

test("every age on screen is read off one clock, not a timer a message", async () => {
  const real = globalThis.setInterval
  let armed = 0
  globalThis.setInterval = ((fn: () => void, ms?: number) => {
    armed += 1
    return real(fn, ms)
  }) as typeof setInterval
  try {
    const at = Date.now()
    await mount(
      <>
        <BotText text="First." at={at - 60_000} />
        <BotText text="Second." at={at - 120_000} />
        <BotText text="Third." at={at - 120_000} />
        <BotText text="Fourth." at={at - 120_000} />
      </>,
      async () => {
        assert.equal(document.querySelectorAll("time").length, 4, "each message draws its age")
        assert.ok(armed <= 1, `the page arms one clock, not one a message (armed ${armed})`)
        const before = armed
        await mount(<BotText text="Fifth." at={at - 60_000} />, async () => {
          assert.equal(armed - before, 0, "a row joining the screen arms no second clock")
        })
      },
    )
  } finally {
    globalThis.setInterval = real
  }
})
