import assert from "node:assert/strict"
import test from "node:test"
import { act, useState } from "react"
import { DeviceProvider } from "@/components/responsive"
import { useThreadStart, type ThreadsSend } from "@/components/thread-start"
import { click, find, mount, paste, until } from "./component-kit"

const sent: { text: string; extra?: ThreadsSend }[] = []
const notes: string[] = []
function Starter({
  missing = false,
  blocked,
  repos,
}: {
  missing?: boolean
  blocked?: string
  repos?: { name: string; path: string }[]
}) {
  const [chosen, setChosen] = useState(() => (repos ?? []).map((one) => one.path))
  const [project, setProject] = useState<{ id: string; name: string } | undefined>(
    missing ? undefined : { id: "gots", name: "Gots" },
  )
  const starter = useThreadStart({
    botName: "Hermes",
    fixedCode: true,
    onNew: () => {
      throw new Error("Code must not become a plain thread")
    },
    onStartWith: () => {
      throw new Error("Code mic must retain its project")
    },
    tell: (text) => notes.push(text),
    code: {
      projects: [{ id: "gots", name: "Gots" }],
      project,
      onProject: setProject,
      blocked,
      ...(repos
        ? {
            repos: {
              list: repos,
              selected: chosen,
              onToggle: (path: string) =>
                setChosen((was) =>
                  was.includes(path) ? was.filter((one) => one !== path) : [...was, path],
                ),
            },
          }
        : {}),
      onStart: (text, extra) => sent.push({ text, extra }),
    },
  })
  return (
    <>
      {starter.dock}
      {starter.over}
    </>
  )
}
async function type(words: string) {
  await act(async () => {
    const field = find("textarea")
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(field, words)
    field?.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

test("a fixed code start keeps the draft until a project is picked, then sends in the chosen mode", async () => {
  sent.length = 0
  notes.length = 0
  await mount(
    <DeviceProvider device="phone">
      <Starter missing />
    </DeviceProvider>,
    async () => {
      await type("Build it")
      await click(find('form button[type="submit"]'))
      assert.deepEqual(notes, [])
      assert.match(document.body.textContent ?? "", /Choose a project first/)
      assert.equal(
        find('form button[type="submit"]')?.hasAttribute("disabled"),
        true,
        "send is disabled until a project is picked",
      )
      assert.equal((find("textarea") as HTMLTextAreaElement).value, "Build it")
      assert.equal(sent.length, 0)
      await click(find('button[aria-label="Project: Choose a project"]'))
      await click(find('[role="dialog"][aria-label="Select Project"] button'))
      await until(
        () => !find('[role="dialog"][aria-label="Select Project"]'),
        "the project picker closes",
      )
      await click(find('button[aria-label^="Add a photo"]'))
      await click(find('[role="tab"]'))
      await click(find('button[aria-label^="Add a photo"]'))
      await until(() => !find('[role="dialog"][aria-label="Add to your message"]'), "add closes")
      await click(find('form button[type="submit"]'))
      assert.deepEqual(sent, [{ text: "Build it", extra: { projectName: "Gots", mode: "plan" } }])
      assert.equal((find("textarea") as HTMLTextAreaElement).value, "")
      assert.equal(find('[role="radio"]'), null, "sending cannot reveal the type choice")
    },
  )
})

test("a files-only code start hands the staged file to the session", async () => {
  sent.length = 0
  await mount(
    <DeviceProvider device="phone">
      <Starter />
    </DeviceProvider>,
    async () => {
      await click(find('button[aria-label^="Add a photo"]'))
      const input = find('input[type="file"]')
      assert.ok(input)
      const file = new File(["sidebar change"], "request.txt", { type: "text/plain" })
      await act(async () => {
        Object.defineProperty(input, "files", { configurable: true, value: [file] })
        input.dispatchEvent(new Event("change", { bubbles: true }))
      })
      await until(
        () => Boolean(find('button[aria-label="Remove request.txt"]')),
        "the file is staged",
      )
      await click(find('form button[type="submit"]'))
      assert.equal(sent.length, 1)
      assert.equal(sent[0].text, "")
      assert.deepEqual(sent[0].extra?.files, [file])
      assert.equal(sent[0].extra?.projectName, "Gots")
      assert.equal(sent[0].extra?.mode, "auto")
    },
  )
})

test("a pasted file stages in the code start and sends with the first message", async () => {
  sent.length = 0
  await mount(
    <DeviceProvider device="phone">
      <Starter />
    </DeviceProvider>,
    async () => {
      const file = new File(["sidebar change"], "request.txt", { type: "text/plain" })
      const event = await paste(find("textarea"), [file])
      assert.equal(event.defaultPrevented, true, "the start box takes the pasted file")
      await until(
        () => Boolean(find('button[aria-label="Remove request.txt"]')),
        "the pasted file is staged",
      )
      await type("Build it")
      await click(find('form button[type="submit"]'))
      assert.equal(sent.length, 1)
      assert.equal(sent[0].text, "Build it")
      assert.deepEqual(sent[0].extra?.files, [file])
      assert.equal(sent[0].extra?.projectName, "Gots")
    },
  )
})

test("the Code mic retains the project and default Auto mode", async () => {
  sent.length = 0
  await mount(
    <DeviceProvider device="phone">
      <Starter />
    </DeviceProvider>,
    async () => {
      const mic = find('button[aria-label="Talk"]')
      assert.ok(mic, "the shared start mic")
      await click(mic)
      assert.equal(sent.length, 1)
      assert.equal(sent[0].extra?.projectName, "Gots")
      assert.equal(sent[0].extra?.mode, "auto")
      assert.equal(sent[0].extra?.with, "talk")
    },
  )
})

test("a project with two or more repositories offers them on a second chip beside it", async () => {
  await mount(
    <DeviceProvider device="phone">
      <Starter
        repos={[
          { name: "app", path: "/w/app" },
          { name: "site", path: "/w/site" },
        ]}
      />
    </DeviceProvider>,
    async () => {
      await click(find('button[aria-label="Repositories: All repos"]'))
      const sheet = () => find('[role="dialog"][aria-label="Select Repositories"]')
      await until(() => Boolean(sheet()), "the repository sheet opens")
      const rows = [...(sheet()?.querySelectorAll("button[aria-checked]") ?? [])]
      assert.deepEqual(
        rows.map((row) => [row.textContent, row.getAttribute("aria-checked")]),
        [
          ["app", "true"],
          ["site", "true"],
        ],
      )
      await click(rows[1])
      assert.ok(sheet(), "a toggle leaves the sheet open for another")
      assert.ok(find('button[aria-label="Repositories: app"]'), "the chip names the one left")
    },
  )
})

test("a long repository name in the wider screen's menu sits in a shrinkable wrapper", async () => {
  const long = "hermesagentconfigurationverylongrepositoryname_underscore"
  await mount(
    <DeviceProvider device="tablet">
      <Starter
        repos={[
          { name: long, path: "/w/long" },
          { name: "app", path: "/w/app" },
        ]}
      />
    </DeviceProvider>,
    async () => {
      await click(find('button[aria-label="Repositories: All repos"]'))
      await until(() => Boolean(find('[role="menuitemcheckbox"]')), "the repository menu opens")
      const menu = find('[data-slot="dropdown-menu-content"]')
      assert.match(
        menu?.className ?? "",
        /w-max/,
        "the menu sizes to its names instead of a fixed width",
      )
      assert.match(menu?.className ?? "", /min-w-60/, "a short list keeps the 240px menu")
      assert.match(menu?.className ?? "", /max-w-80/, "a long list stops expanding at 320px")
      const row = [...document.querySelectorAll('[role="menuitemcheckbox"]')].find((one) =>
        one.textContent?.includes(long),
      )
      assert.ok(row, "the long repository has a checked row")
      const name = [...(row?.querySelectorAll("span") ?? [])].find(
        (span) => span.textContent === long,
      )
      assert.ok(name, "the repository name sits in its own element, not a bare text node")
      assert.match(name?.className ?? "", /min-w-0/, "the name can shrink inside the row")
      assert.match(
        name?.className ?? "",
        /wrap-anywhere/,
        "an unbroken name can break inside the row",
      )
    },
  )
})

test("a project with one repository draws no repository chip", async () => {
  await mount(
    <DeviceProvider device="phone">
      <Starter repos={[{ name: "app", path: "/w/app" }]} />
    </DeviceProvider>,
    async () => {
      assert.ok(find('button[aria-label="Project: Gots"]'))
      assert.equal(find('button[aria-label^="Repositories:"]'), null)
    },
  )
})

test("a code start held back for a repository says so and keeps the words", async () => {
  sent.length = 0
  notes.length = 0
  await mount(
    <DeviceProvider device="phone">
      <Starter blocked="Select a repository to start a session." />
    </DeviceProvider>,
    async () => {
      await type("Build it")
      await click(find('form button[type="submit"]'))
      assert.deepEqual(notes, ["Select a repository to start a session."])
      assert.equal((find("textarea") as HTMLTextAreaElement).value, "Build it")
      assert.equal(sent.length, 0, "nothing started")
    },
  )
})

test("the full writer draws the Thinking chip and a disabled Send before typing", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    const body = url.pathname.endsWith("/v1/capabilities")
      ? { features: { run_submission: true, run_events_sse: true, model_options: true } }
      : {}
    return new Response(JSON.stringify(body), {
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch
  try {
    await mount(
      <DeviceProvider device="phone">
        <LinkedStarter />
      </DeviceProvider>,
      async () => {
        const controls = find("[data-slot='composer-controls']")
        if (!controls) throw new Error("no controls row")
        const chipSel = 'button[aria-label^="Effort:"]'
        await until(
          () => Boolean(find(chipSel)) && Boolean(find('button[aria-label="Send"]')),
          "the thinking chip beside + and Send standing in the row",
        )
        const chip = find(chipSel)
        assert.ok(chip && controls.contains(chip), "the thinking chip sits on the controls row")
        const send = find('button[aria-label="Send"]') as HTMLButtonElement | null
        if (!send) throw new Error("Send stands in the row before any words are typed")
        assert.equal(send.disabled, true, "muted while the box is empty")
        const talk = find('button[aria-label="Talk"]')
        if (!talk) throw new Error("no mic")
        assert.ok(
          Boolean(talk.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING),
          "the mic sits before Send",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
  }
})

test("a code start box activates its composer on click or focus", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    const body = url.pathname.endsWith("/v1/capabilities")
      ? { features: { run_submission: true, run_events_sse: true, model_options: true } }
      : {}
    return new Response(JSON.stringify(body), {
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch
  let opened = 0
  try {
    await mount(
      <DeviceProvider device="phone">
        <LinkedStarter onActivate={() => (opened += 1)} />
      </DeviceProvider>,
      async () => {
        await until(() => Boolean(find("textarea")), "the compact field draws")
        assert.equal(
          find('button[aria-label^="Effort:"]'),
          null,
          "the effort meter stays in the full writer",
        )
        assert.equal(
          find("textarea")?.getAttribute("inputmode"),
          "none",
          "a box that only opens the start raises no keyboard: the start's own field does, once the page has moved",
        )
        await click(find("textarea"))
        assert.equal(opened, 1, "clicking the composer calls its opener")
      },
    )
    opened = 0
    await mount(
      <DeviceProvider device="phone">
        <LinkedStarter onActivate={() => (opened += 1)} />
      </DeviceProvider>,
      async () => {
        await until(() => Boolean(find("textarea")), "the composer draws")
        const field = find("textarea") as HTMLTextAreaElement | null
        await act(async () => field?.focus())
        assert.equal(opened, 1, "focusing the composer calls its opener")
      },
    )
  } finally {
    globalThis.fetch = realFetch
  }
})

test("the full Code and Threads writers pull the Thinking chip in against +", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    const body = url.pathname.endsWith("/v1/capabilities")
      ? { features: { run_submission: true, run_events_sse: true, model_options: true } }
      : {}
    return new Response(JSON.stringify(body), {
      headers: { "content-type": "application/json" },
    })
  }) as typeof fetch
  const chipSel = 'button[aria-label^="Effort:"]'
  try {
    for (const fixedCode of [true, false]) {
      await mount(
        <DeviceProvider device="phone">
          <LinkedStarter fixedCode={fixedCode} />
        </DeviceProvider>,
        async () => {
          await until(() => Boolean(find(chipSel)), "the thinking chip draws beside +")
          const chip = find(chipSel)
          if (!chip) throw new Error("no chip")
          const holder = chip.parentElement?.parentElement
          if (!holder) throw new Error("no chip wrapper")
          assert.ok(
            holder.classList.contains("-ml-1.5"),
            "the chip keeps the two-control pull-in against +",
          )
          assert.ok(!holder.classList.contains("-ml-2.5"), "and adds no board-row overlap")
        },
      )
    }
  } finally {
    globalThis.fetch = realFetch
  }
})

/** The same start box with the connection a linked host hands it. */
function LinkedStarter({
  fixedCode = true,
  onActivate,
}: {
  fixedCode?: boolean
  onActivate?: () => void
}) {
  const starter = useThreadStart({
    botName: "Hermes",
    botId: "linked",
    connection: { server: "http://thread-level.test", key: "k" },
    fixedCode,
    onActivate,
    onNew: () => undefined,
    onStartWith: () => undefined,
    tell: () => undefined,
    code: {
      projects: [{ id: "gots", name: "Gots" }],
      project: { id: "gots", name: "Gots" },
      onProject: () => undefined,
      onStart: () => undefined,
    },
  })
  return starter.dock
}
