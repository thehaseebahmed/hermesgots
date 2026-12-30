/**
 * A reply's text blocks, and the two symbols each of them ends on: Copy takes that block's words, Play
 * speaks them on the bot's host in its own voice, and a press that produced no sound says why in a
 * toast. A reply still being written offers neither, and a thread with no bot's host behind it offers
 * Copy alone.
 *
 * The browser is the tier's own DOM, so the sound is a stand-in: what a case reads is the words the app
 * asked the host for, the source it gave the element, and whether a second press stopped it.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { VoiceProvider } from "@/components/chat/block-actions"
import { MessageItem } from "@/components/chat/message-item"
import type { Message, ToolEvent } from "@/lib/db"
import { click, find, findAll, json, mount, until, withToasts } from "./component-kit.tsx"

/** What the app copied, read as the block rather than the clipboard's own absence. */
const copied: string[] = []
Object.defineProperty(globalThis.navigator, "clipboard", {
  configurable: true,
  value: {
    writeText: async (text: string) => {
      copied.push(text)
    },
  },
})

/** The sound the app made: which element it started, and how often it was stopped. */
const played: { src: string; paused: number }[] = []
class Sound {
  src = ""
  onended: (() => void) | null = null
  onerror: (() => void) | null = null
  paused = 0
  async play() {
    played.push(this)
  }
  pause() {
    this.paused += 1
  }
}
Object.defineProperty(globalThis, "Audio", { configurable: true, value: Sound })
URL.createObjectURL = () => "blob:block"
URL.revokeObjectURL = () => {}

const HOST = { baseUrl: "http://host.test", apiKey: "key-1" }

function call(toolCallId: string, offset: number): ToolEvent {
  return {
    toolCallId,
    tool: "read_file",
    label: "Read src/lib/speak.ts",
    status: "completed",
    startedAt: 1,
    endedAt: 2,
    contentOffset: offset,
  }
}

/** A reply of two blocks — the words before a call, and the words after it. */
const CONTENT = "Let me look at the file.\n\nIt reads as one block."
function reply(patch: Partial<Message> = {}): Message {
  return {
    id: "m-1",
    conversationId: "c-1",
    role: "assistant",
    content: CONTENT,
    status: "done",
    createdAt: 2,
    tools: [call("c-read", CONTENT.indexOf("\n\nIt"))],
    ...patch,
  }
}

const copies = () => findAll('[aria-label="Copy this text"]')
const plays = () => findAll('[aria-label="Speak this text"]')

test("a block's copy takes that block's words, and not the one above it", async () => {
  copied.length = 0
  await mount(<MessageItem message={reply()} />, async () => {
    assert.equal(copies().length, 2, "one copy for each block of the reply")
    assert.equal(plays().length, 0, "no host behind the thread, so no play to offer")
    await click(copies()[1])
    assert.deepEqual(copied, ["It reads as one block."], "the block's own words, as the reply holds them")
  })
})

test("a block's play speaks it on the bot's host, and a second press stops it", async () => {
  played.length = 0
  const asked: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    if (!url.endsWith("/api/plugins/gots/speak"))
      return json({ error: { message: "No such route." } }, 404)
    asked.push(String(init?.body))
    return new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { "Content-Type": "audio/wav" },
    })
  }) as typeof fetch
  await mount(
    <VoiceProvider host={HOST}>
      <MessageItem message={reply()} />
    </VoiceProvider>,
    async () => {
      assert.equal(plays().length, 2, "a play for each block")
      await click(plays()[1])
      await until(async () => played.length === 1, "the block to start speaking")
      assert.deepEqual(asked, ["It reads as one block."], "the block's words are what the host speaks")
      assert.equal(played[0].src, "blob:block", "the sound the host answered is what plays")
      await click(find('[aria-label="Stop speaking"]'))
      assert.equal(played[0].paused, 1, "a second press stops the sound")
      assert.ok(find('[aria-label="Speak this text"]'), "and the symbol is a play again")
    },
  )
})

test("a host with no voice says so in a toast, and nothing plays", async () => {
  played.length = 0
  globalThis.fetch = (async () =>
    json({ error: { message: "This host has no voice to answer with.", code: "no_voice" } }, 503)) as
    typeof fetch
  await withToasts(async (said) => {
    await mount(
      <VoiceProvider host={HOST}>
        <MessageItem message={reply()} />
      </VoiceProvider>,
      async () => {
        await click(plays()[0])
        await until(async () => said.length > 0, "the refusal to be said")
        assert.deepEqual(said, ["This bot's host has no voice set up yet."])
        assert.equal(played.length, 0, "no sound is started from a refusal")
      },
    )
  })
})

test("a reply that is only a fence keeps the fence's own copy, and nothing else", async () => {
  await mount(
    <VoiceProvider host={HOST}>
      <MessageItem message={reply({ content: "```js\nconst a = 1\n```", tools: [] })} />
    </VoiceProvider>,
    async () => {
      // The fence draws through the reply's own markdown, which arrives on its own: wait for it, so an
      // empty row is never read as "no symbols".
      await until(async () => Boolean(find('[aria-label="Copy code"]')), "the fence's own copy")
      assert.equal(copies().length, 0, "no block copy over a fence alone")
      assert.equal(plays().length, 0, "and nothing offering to read code aloud")
    },
  )
})

test("a reply still being written offers no symbols yet", async () => {
  await mount(<MessageItem message={reply({ status: "streaming" })} />, async () => {
    assert.equal(copies().length, 0, "a block still moving is not one to take")
  })
})

test("a sound this browser can't play says so, and the press is let go of", async () => {
  played.length = 0
  globalThis.fetch = (async () =>
    new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { "Content-Type": "audio/wav" },
    })) as typeof fetch
  await withToasts(async (said) => {
    await mount(
      <VoiceProvider host={HOST}>
        <MessageItem message={reply()} />
      </VoiceProvider>,
      async () => {
        await click(plays()[0])
        await until(async () => played.length === 1, "the sound to start")
        played[0].onerror?.()
        await until(async () => said.length > 0, "the failure to be said")
        assert.deepEqual(said, ["The sound the host sent couldn't play."])
        assert.equal(played[0].paused, 1, "the press is let go of rather than left spinning")
        assert.ok(find('[aria-label="Speak this text"]'), "and the symbol is a play again")
      },
    )
  })
})
