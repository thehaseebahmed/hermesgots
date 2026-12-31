/**
 * The composer's own layout: always two rows, the words on top and the controls under them, the
 * same field from the first key to the last; a coding session's mode sits on + as its badge for
 * Plan and Accept edits.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { act, useEffect, useState } from "react"
import { BotIcon, SparklesIcon } from "lucide-react"

import { BOTS } from "@/components/bots"
import { Composer, PromptForm } from "@/components/composer"
import { HubScope } from "@/components/hub-scope"
import { PickMenu } from "@/components/pick-menu"
import { pickMarks, pickToken } from "@/chat-next/pick-token"
import { db } from "@/lib/db"
import { saveSettings } from "@/lib/device-settings"
import { usePicks } from "@/screens/use-picks"
import { morphBox } from "@/lib/motion"
import { click, find, installViewTransitions, mount, settle, until } from "./component-kit"

async function type(text: string) {
  const input = find("form textarea") as HTMLTextAreaElement
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
    set?.call(input, text)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
  await settle()
}

function Box({ start = "" }: { start?: string }) {
  const [value, setValue] = useState(start)
  return (
    <HubScope bot={BOTS[0]} className="flex w-[390px] flex-col gap-4">
      <Composer botName="Hermes" value={value} onChange={setValue} mode="auto" />
    </HubScope>
  )
}

function ToolsBox({ start }: { start: string }) {
  const [value, setValue] = useState(start)
  const [wide, setWide] = useState(true)
  return (
    <HubScope bot={BOTS[0]} className="flex w-[390px] flex-col gap-4">
      <Composer
        botName="Hermes"
        value={value}
        onChange={setValue}
        tools={
          <span className="inline-flex h-9 items-center px-2.5 text-xs">
            {wide ? "Accept edits" : "Auto"}
          </span>
        }
      />
      <button type="button" onClick={() => setWide((was) => !was)}>
        switch width
      </button>
    </HubScope>
  )
}

test("the box is two rows from the start: the words above, the controls below", async () => {
  await mount(<Box />, async () => {
    const field = find("form textarea") as HTMLTextAreaElement
    const line = find('[data-slot="composer-field"]') as HTMLElement
    const controls = find('[data-slot="composer-controls"]') as HTMLElement
    assert.ok(line.contains(field), "the words have the top row, before anything is typed")
    assert.equal(line.nextElementSibling, controls, "the controls have the row under them")
    const end = controls.lastElementChild as HTMLElement
    assert.ok(end.classList.contains("ml-auto"), "Send is pushed to the row's end")
    assert.ok(
      controls.classList.contains("flex-wrap"),
      "the controls wrap when the row is too narrow",
    )
    assert.ok(end.querySelector('[aria-label="Send"]'), "Send stays below")
    assert.ok(
      controls.querySelector('[aria-label="Add a photo, file or skill. Mode: Auto"]'),
      "the + badge stays below",
    )
  })
})

test("the composer box shows a focus ring when the field has keyboard focus", async () => {
  await mount(<Box />, async () => {
    const box = find('[data-slot="composer-box"]') as HTMLElement
    assert.ok(box, "the composer box is on screen")
    for (const tag of ["textarea", "input"])
      for (const token of [
        `has-[${tag}:focus-visible]:ring-[3px]`,
        `has-[${tag}:focus-visible]:ring-ring/60`,
      ])
        assert.ok(
          box.classList.contains(token),
          `the box turns its focus ring on for the field (${token})`,
        )
  })
})

test("typing, wrapping and clearing keep the same field, its focus and its two rows", async () => {
  await mount(<Box />, async () => {
    const field = find("form textarea") as HTMLTextAreaElement
    await act(async () => field.focus())
    await settle()
    for (const words of ["x".repeat(60), "a\nb", "short", ""]) {
      await type(words)
      assert.equal(find("form textarea"), field, `the textarea is not remounted (${words.length})`)
      assert.equal(document.activeElement, field, "and keeps focus")
      assert.ok(find('[data-slot="composer-field"]')?.contains(field), "on the top row")
      assert.ok(find('[data-slot="composer-controls"]'), "over the controls' row")
    }
  })
})

test("a control that changes width leaves the words where they are", async () => {
  await mount(<ToolsBox start={"x".repeat(20)} />, async () => {
    const field = find("form textarea") as HTMLTextAreaElement
    await act(async () => field.focus())
    await settle()
    await click(
      [...document.querySelectorAll("button")].find((b) => b.textContent === "switch width") ??
        null,
    )
    assert.equal(find("form textarea"), field)
    assert.ok(find('[data-slot="composer-controls"]')?.textContent?.includes("Auto"))
    assert.equal(document.activeElement, field)
  })
})

test("a coding session's box names the mode in +'s label and wears a badge only for Plan and Accept edits", async () => {
  await mount(
    <HubScope bot={BOTS[0]} className="flex w-[390px] flex-col gap-4">
      <Composer botName="Hermes" value="" mode="auto" />
    </HubScope>,
    async () => {
      const plus = find('[aria-label="Add a photo, file or skill. Mode: Auto"]')
      assert.ok(plus, "the + label names Auto")
      assert.equal(plus?.querySelector("span"), null, "no badge sits on + while the mode is Auto")
    },
  )
  for (const [mode, word, look] of [
    ["plan", "Plan", "bg-merged"],
    ["accept_edits", "Accept edits", "bg-background"],
  ] as const) {
    await mount(
      <HubScope bot={BOTS[0]} className="flex w-[390px] flex-col gap-4">
        <Composer botName="Hermes" value="" mode={mode} />
      </HubScope>,
      async () => {
        const plus = find(`[aria-label="Add a photo, file or skill. Mode: ${word}"]`)
        assert.ok(plus, `the + label names ${word}`)
        const badge = plus?.querySelector("span")
        assert.equal(badge?.getAttribute("aria-hidden"), "true", "the badge is not read twice")
        assert.ok(badge?.classList.contains("size-[18px]"), "an 18px badge")
        assert.ok(badge?.classList.contains(look), `the ${word} badge colour`)
        assert.ok(badge?.querySelector("svg"), "with the mode's icon")
      },
    )
  }
  await mount(
    <HubScope bot={BOTS[0]} className="flex w-[390px] flex-col gap-4">
      <Composer botName="Hermes" value="" />
    </HubScope>,
    async () => {
      const plus = find('[aria-label="Add a photo, file or skill"]')
      assert.ok(plus, "without a mode the label is plain")
      assert.equal(plus?.querySelector("span"), null, "and no badge sits on +")
    },
  )
})

test("a call uses a live waveform separate from dictation and launches on tap", async () => {
  let calls = 0
  let takes = 0
  await mount(
    <HubScope bot={BOTS[0]} className="flex w-[390px] flex-col gap-4">
      <Composer botName="Hermes" value="" onContinuousTalk={() => calls++} onTalk={() => takes++} />
    </HubScope>,
    async () => {
      const live = find('[aria-label="Start a call"]')
      const mic = find('[aria-label="Talk"]')
      assert.ok(live?.querySelector("svg.lucide-audio-lines"))
      assert.ok(mic?.querySelector("svg.lucide-mic"))
      assert.equal(live?.nextElementSibling, mic)
      await click(live)
      assert.equal(calls, 1)
      assert.equal(takes, 0)
      await click(mic)
      assert.equal(takes, 1)
      assert.equal(calls, 1)
    },
  )
})

test("the mic stays beside the send or stop button", async () => {
  await mount(
    <HubScope bot={BOTS[0]} className="flex w-[390px] flex-col gap-4">
      <Composer botName="Hermes" value="hello" />
    </HubScope>,
    async () => {
      const talk = find('[aria-label="Talk"]')
      const send = find('[aria-label="Send"]')
      assert.ok(talk, "the mic stays once words are typed")
      assert.ok(send, "and Send is beside it")
      assert.equal(talk?.nextElementSibling, send, "the mic sits left of Send")
    },
  )
  await mount(
    <HubScope bot={BOTS[0]} className="flex w-[390px] flex-col gap-4">
      <Composer botName="Hermes" value="" busy />
    </HubScope>,
    async () => {
      assert.ok(find('[aria-label="Talk"]'), "the mic stays while the bot works")
      assert.ok(find('[aria-label="Stop Hermes"]'), "and Stop is beside it")
    },
  )
  await mount(
    <HubScope bot={BOTS[0]} className="flex w-[390px] flex-col gap-4">
      <Composer botName="Hermes" value="next please" busy />
    </HubScope>,
    async () => {
      assert.ok(find('[aria-label="Talk"]'), "and while a message is queued")
      assert.ok(find('[aria-label="Send next"]'), "the mic sits beside Send next")
    },
  )
})

test("the picker's rows stay plain while a matched token is accented in the field", async () => {
  await mount(
    <HubScope bot={BOTS[0]}>
      <PickMenu
        label="Point at a thread or a bot"
        items={[
          { key: "skill:plan", name: "plan", sub: "Plans the work first", icon: SparklesIcon },
          { key: "bot:scout", name: "Scout", sub: "Bot", icon: BotIcon },
        ]}
        onPick={() => {}}
      />
    </HubScope>,
    async () => {
      const rows = [...document.querySelectorAll('[role="option"]')]
      assert.equal(rows.length, 2)
      for (const row of rows) {
        const name = row.querySelector(".font-medium")
        assert.ok(name, "a row's name is plain")
        assert.ok(!name.classList.contains("text-(--hub-fg)"), "and carries no accent")
      }
    },
  )
})

test("matched tokens are accented in the field while normal words stay plain", async () => {
  const value = "run /plan and ask @Scout now"
  const marks = [
    { start: value.indexOf("/plan"), end: value.indexOf("/plan") + "/plan".length },
    { start: value.indexOf("@Scout"), end: value.indexOf("@Scout") + "@Scout".length },
  ]
  await mount(
    <HubScope bot={BOTS[0]} className="flex w-[390px] flex-col gap-4">
      <Composer botName="Hermes" value={value} marks={marks} />
    </HubScope>,
    async () => {
      const field = find("form textarea") as HTMLTextAreaElement
      assert.ok(field.classList.contains("text-transparent"), "the typed words sit under the mirror")
      assert.ok(field.classList.contains("caret-foreground"), "the caret stays visible")
      const mirror = find('[data-slot="composer-marks"]')
      assert.equal(mirror?.getAttribute("aria-hidden"), "true", "the mirror is not read twice")
      assert.equal(mirror?.textContent, value, "the mirror holds every typed word")
      const picks = [...mirror!.querySelectorAll("[data-pick]")]
      assert.deepEqual(
        picks.map((one) => one.textContent),
        ["/plan", "@Scout"],
        "only the matched token is marked",
      )
      for (const one of picks)
        assert.ok(one.classList.contains("text-(--hub-fg)"), "and wears the bot's accent")
    },
  )
  await mount(
    <HubScope bot={BOTS[0]} className="flex w-[390px] flex-col gap-4">
      <Composer botName="Hermes" value="just words" />
    </HubScope>,
    async () => {
      const field = find("form textarea") as HTMLTextAreaElement
      assert.equal(find('[data-slot="composer-marks"]'), null, "plain words need no mirror")
      assert.ok(!field.classList.contains("text-transparent"), "and keep the field's own text")
    },
  )
})

test("the mirror opens at the field's scroll when its marks arrive late", async () => {
  function LateMarks() {
    const [marked, setMarked] = useState(false)
    return (
      <div>
        <button type="button" id="mark" onClick={() => setMarked(true)}>
          mark
        </button>
        <Composer
          botName="Hermes"
          value={"line\n".repeat(12)}
          marks={marked ? [{ start: 0, end: 4 }] : []}
        />
      </div>
    )
  }
  await mount(<LateMarks />, async () => {
    const field = find("form textarea") as HTMLTextAreaElement
    field.scrollTop = 60
    field.dispatchEvent(new Event("scroll", { bubbles: true }))
    await settle()
    assert.equal(find('[data-slot="composer-marks"]'), null)
    await click(find("#mark"))
    const mirror = find('[data-slot="composer-marks"]') as HTMLElement | null
    assert.ok(mirror, "the mirror mounts once marks arrive")
    assert.equal(mirror?.scrollTop, 60, "and starts where the field is scrolled to")
  })
})

test("a switched bot's skills replace the ones read for the first bot", async () => {
  const realFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/skills")) {
      calls += 1
      const name = calls === 1 ? "alpha" : "beta"
      return new Response(
        JSON.stringify({ data: [{ name, description: "done", enabled: true }] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )
    }
    return new Response(JSON.stringify({}), { status: 200 })
  }) as typeof fetch
  function Probe() {
    const [botId, setBotId] = useState("p1")
    const [text, setText] = useState("/")
    const { skillNames } = usePicks(botId, { server: "https://h.invalid", key: "k" }, pickToken(text))
    const marks = pickMarks(text, skillNames, [])
    return (
      <div>
        <button type="button" id="switch" onClick={() => setBotId("p2")}>
          switch
        </button>
        <button type="button" id="type" onClick={() => setText("/beta now")}>
          type
        </button>
        <span id="names">{skillNames.join(",")}</span>
        <span id="marks">{JSON.stringify(marks)}</span>
      </div>
    )
  }
  try {
    await mount(<Probe />, async () => {
      await settle()
      assert.equal(find("#names")?.textContent, "alpha")
      await click(find("#switch"))
      await settle()
      assert.equal(find("#names")?.textContent, "beta", "the new bot's skills replace the old")
      assert.equal(calls, 2, "the new bot's skills are read once")
      await click(find("#type"))
      await settle()
      assert.match(find("#marks")?.textContent ?? "", /"start":0,"end":5/)
      assert.match(find("#marks")?.textContent ?? "", /"kind":"skill"/)
    })
  } finally {
    globalThis.fetch = realFetch
  }
})

const ROSTER = [
  { id: "peer", name: "Peer", kind: "peer", host: "mac-mini" },
  { id: "claude", name: "Claude", kind: "external", transport: "anthropic" },
  { id: "chatgpt", name: "ChatGPT", kind: "external", transport: "openai" },
  { id: "relay", name: "Relay", kind: "external", transport: "a2a" },
  { id: "docs", name: "Docs", kind: "external", transport: "mcp" },
  { id: "remote", name: "Remote", kind: "a2a", host: "box" },
]

function MentionProbe({ host }: { host: string }) {
  const { picks } = usePicks("mention-bot", { server: host, key: "k" }, pickToken("@"))
  return (
    <ul id="mentions">
      {picks?.items.map((item) => (
        <li key={item.key}>{item.name}</li>
      ))}
    </ul>
  )
}

async function mountMentions(host: string): Promise<string[]> {
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith("/info")) {
      return new Response(JSON.stringify({ features: ["agent_roster"] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    }
    if (url.endsWith("/agents")) {
      return new Response(JSON.stringify({ agents: ROSTER }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    }
    return new Response(JSON.stringify({}), { status: 200 })
  }) as typeof fetch
  let found: string[] = []
  try {
    await mount(<MentionProbe host={host} />, async () => {
      await until(
        () =>
          [...document.querySelectorAll("#mentions li")].some((one) => one.textContent === "Peer"),
        "the mention roster loads",
      )
      found = [...document.querySelectorAll("#mentions li")].map((one) => one.textContent ?? "")
    })
  } finally {
    globalThis.fetch = realFetch
  }
  return found
}

test("the @ menu hides OpenAI and Anthropic external agents while the switch is off", async () => {
  await db.settings.clear()
  try {
    assert.deepEqual(
      await mountMentions("https://mentions-off.example.test"),
      ["Peer", "Relay", "Docs", "Remote"],
      "A2A, MCP and peers stay",
    )
    await saveSettings({ developer: true, openaiAnthropicAgents: true })
    assert.deepEqual(
      await mountMentions("https://mentions-on.example.test"),
      ["Peer", "Claude", "ChatGPT", "Relay", "Docs", "Remote"],
      "OpenAI and Anthropic external agents return with the switch on",
    )
  } finally {
    await db.settings.clear()
  }
})

test("the empty field keeps one line when its placeholder wraps", async () => {
  const wasScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight")
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
    configurable: true,
    get(this: HTMLElement) {
      return this.tagName === "TEXTAREA" && (this as HTMLTextAreaElement).value === "" ? 48 : 24
    },
  })
  try {
    await mount(
      <HubScope bot={BOTS[0]} className="flex w-[390px] flex-col gap-4">
        <Composer botName="Hermes" value="" />
      </HubScope>,
      async () => {
        const field = find("form textarea") as HTMLTextAreaElement
        assert.notEqual(field.style.height, "48px", "the empty field keeps its one line")
      },
    )
  } finally {
    if (wasScroll) Object.defineProperty(HTMLElement.prototype, "scrollHeight", wasScroll)
    else delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight
  }
})

test("Send stands in the row before there is anything to send, and does nothing until there is", async () => {
  await mount(
    <HubScope bot={BOTS[0]} className="flex w-[390px] flex-col gap-4">
      <Composer botName="Hermes" value="" />
    </HubScope>,
    async () => {
      const send = find('[aria-label="Send"]') as HTMLButtonElement
      assert.ok(send, "the empty box still shows Send, so the control never appears from nowhere")
      assert.equal(send.disabled, true, "and it takes no press while the box is empty")
      assert.ok(
        !send.className.includes("bg-(--hub)"),
        "it is not the bot's colour until there is something to send",
      )
    },
  )
  await mount(
    <HubScope bot={BOTS[0]} className="flex w-[390px] flex-col gap-4">
      <Composer botName="Hermes" value="hello" />
    </HubScope>,
    async () => {
      const send = find('[aria-label="Send"]') as HTMLButtonElement
      assert.equal(send.disabled, false, "typed words hand it the press")
      assert.ok(send.className.includes("bg-(--hub)"), "and the bot's colour")
    },
  )
})

function CompactBox() {
  const [value, setValue] = useState("")
  return (
    <HubScope bot={BOTS[0]} className="flex w-[390px] flex-col gap-4">
      <PromptForm
        multiline
        value={value}
        onChange={setValue}
        label="Ask something"
        after={(typed) => (
          <button type="submit" aria-label="Send" disabled={!typed}>
            Send
          </button>
        )}
      />
    </HubScope>
  )
}

test("a box with only a trailing button stays single-row until the words become multiline", async () => {
  await mount(<CompactBox />, async () => {
    const form = () => find("form") as HTMLFormElement
    const field = find("form textarea") as HTMLTextAreaElement
    await act(async () => field.focus())
    await settle()
    assert.equal(form().getAttribute("data-layout"), "single-row", "starts on one row")
    await type("short question")
    assert.equal(form().getAttribute("data-layout"), "single-row", "single-line text stays on one row")
    assert.equal(find("form textarea"), field, "same textarea")
    assert.equal(document.activeElement, field, "keeps focus")
    await type("first line\nsecond line")
    assert.equal(form().getAttribute("data-layout"), "two-row", "multiline expands to two rows")
    assert.equal(find("form textarea"), field, "textarea is not remounted")
    assert.equal(document.activeElement, field, "and keeps focus")
    await type("")
    assert.equal(form().getAttribute("data-layout"), "single-row", "folds back to one row when cleared")
    assert.equal(document.activeElement, field, "and still keeps focus")
  })
})

test("a compact box expands on word wrap and folds back only past the hysteresis slack", async () => {
  const was = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight")
  // Single-row wraps past 32 chars; the wider two-row field holds up to 37 chars on one line.
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
    configurable: true,
    get(this: HTMLElement) {
      if (this.tagName !== "TEXTAREA") return 0
      const len = (this as HTMLTextAreaElement).value.length
      const twoRow = this.closest("form")?.getAttribute("data-layout") === "two-row"
      const perLine = twoRow ? 37 : 32
      return Math.max(1, Math.ceil(len / perLine)) * 24
    },
  })
  try {
    await mount(<CompactBox />, async () => {
      const form = () => find("form") as HTMLFormElement
      const field = find("form textarea") as HTMLTextAreaElement
      await act(async () => field.focus())
      await settle()
      await type("a".repeat(30))
      assert.equal(form().getAttribute("data-layout"), "single-row", "fits on one row")
      await type("a".repeat(33))
      assert.equal(form().getAttribute("data-layout"), "two-row", "long line wraps to two rows")
      assert.equal(find("form textarea"), field, "same textarea")
      assert.equal(document.activeElement, field, "keeps focus")
      await type("a".repeat(30))
      assert.equal(
        form().getAttribute("data-layout"),
        "two-row",
        "stays two-row inside the 6-char slack so it does not oscillate",
      )
      await type("a".repeat(26))
      assert.equal(
        form().getAttribute("data-layout"),
        "single-row",
        "folds back to single-row once past the slack",
      )
      assert.equal(document.activeElement, field, "and keeps focus")
    })
  } finally {
    if (was) Object.defineProperty(HTMLElement.prototype, "scrollHeight", was)
    else delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight
  }
})

test("a start's field takes focus only once the box has landed, so the keyboard never cuts the glide", async () => {
  const vt = installViewTransitions()
  const opener: { open?: () => void } = {}
  function Start() {
    const [shown, setShown] = useState(false)
    useEffect(() => {
      opener.open = () => setShown(true)
    }, [])
    return shown ? (
      <PromptForm multiline autoFocus value="" label="Message Hermes" after={() => null} />
    ) : null
  }
  try {
    await mount(<Start />, async () => {
      await act(async () => morphBox(() => opener.open?.()))
      await settle()
      const field = find('textarea[aria-label="Message Hermes"]')
      assert.ok(field, "the start draws inside the transition")
      assert.notEqual(document.activeElement, field, "the field waits while the box glides")
      await act(async () => vt.endAll())
      assert.equal(document.activeElement, field, "the field takes focus once it has landed")
    })
  } finally {
    vt.restore()
    delete document.documentElement.dataset.morph
  }
})
