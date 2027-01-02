import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter } from "react-router"

import App from "@/App"
import { LinkHostForm } from "@/components/link-host-form"
import { LinkStep, SHOW_GOTS_CLI_LINK } from "@/components/link-step"
import { SettingsPage } from "@/screens/settings-place"
import { db, type Profile } from "@/lib/db"
import { defaultFace, READY_FACES, readyFace, sameFace } from "@/lib/face"
import { click, find, mount, settle } from "./component-kit"
import { offerKeySide } from "./hermes-sign-in-kit"

const profile = (id: string, name: string): Profile => ({
  id,
  name,
  baseUrl: `https://${id}.invalid/v1`,
  apiKey: "k",
  model: "hermes-agent",
  botId: "bubble",
  createdAt: 1,
  updatedAt: 1,
})

async function until(check: () => boolean, message: string, ms = 1500) {
  const started = Date.now()
  while (Date.now() - started < ms) {
    if (check()) return
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }
  assert.ok(check(), message)
}

const words = () => document.body.textContent ?? ""
const button = (name: string) =>
  [...document.querySelectorAll("button")].find((one) => one.textContent?.trim() === name) ?? null

async function type(selector: string, value: string) {
  const field = find(selector) as HTMLInputElement | null
  assert.ok(field, `${selector} is drawn`)
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value)
    field.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

/** First run on a device that has a sync server and these bots, with every host answering `answer`. */
async function firstRun(
  bots: Profile[],
  run: () => Promise<void>,
  // Hosts answer their health check and nothing else, so nothing here can be renamed.
  answer: (url: string, init?: RequestInit) => Response = (url) =>
    /\/health$/.test(url)
      ? new Response('{"status":"ok"}', { status: 200 })
      : new Response(null, { status: 404 }),
) {
  await clearDevice()
  localStorage.setItem(
    "gots-next:sync-server",
    JSON.stringify({ url: "https://sync.example", key: "sync-key", group: "group-1" }),
  )
  await db.profiles.bulkPut(bots)
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
    answer(String(input), init)) as typeof fetch
  try {
    await mount(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
      run,
    )
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
}

/** Settings are read rather than the page, since the chat that opens draws words of its own. */
const isDone = async (message: string) => {
  let done = false
  for (let i = 0; i < 100 && !done; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    done = (await db.settings.get("setupDone"))?.value === true
  }
  assert.ok(done, message)
}

async function clearDevice() {
  localStorage.clear()
  await db.profiles.clear()
  await db.conversations.clear()
  await db.tombstones.clear()
  await db.settings.clear()
  await db.vault.clear()
}

/** From the form's first side to the one that takes a key. */
const useKey = async () => {
  await offerKeySide()
  await click(button("Sign in with API key instead"))
}

test("home opens with local bots and no account or vault", async () => {
  await clearDevice()
  await db.profiles.put(profile("p1", "Hermes"))
  const asked: string[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    asked.push(String(input))
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
  try {
    await mount(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
      async () => {
        await until(
          () => Boolean(find('textarea[aria-label="Message Hermes"]')),
          "the local bot's chat opens with no account or vault",
        )
        await settle()
        assert.equal(await db.vault.count(), 0, "no vault key is needed")
        assert.equal(
          localStorage.getItem("gots-next:sync-server"),
          null,
          "no sync server is needed",
        )
        assert.equal(
          asked.some((url) => /\.netlify\/|sync\/docs|sync\/group|identity/.test(url)),
          false,
          "no account or sync call is needed",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("setup links a host without identity buttons, vault steps or a leaderboard", async () => {
  await clearDevice()
  await mount(
    <MemoryRouter initialEntries={["/"]}>
      <App />
    </MemoryRouter>,
    async () => {
      await until(
        () => (document.body.textContent ?? "").includes("All your bots"),
        "welcome draws first",
      )
      const buttons = () => [...document.querySelectorAll("button")]
      assert.equal(
        buttons().some((button) =>
          /Google|GitHub|passkey|recovery|leaderboard|Sign out/i.test(button.textContent ?? ""),
        ),
        false,
        "no Identity, passkey, recovery or leaderboard controls",
      )
      const start = buttons().find((button) => button.textContent?.trim() === "Link a host")
      await click(start ?? null)
      await until(
        () => Boolean(find('input[aria-label="Host address"]')),
        "the host address is entered inline on the page",
      )
      await useKey()
      assert.equal(
        Boolean(find('button[aria-label="Copy gots link"]')),
        SHOW_GOTS_CLI_LINK,
        "the gots link row shows only once @hermesgots/cli is published",
      )
      assert.ok(find('input[aria-label="API key"]'), "the API key is entered inline on the page")
      assert.equal(
        buttons().some((button) => button.textContent?.trim() === "Enter address and key"),
        false,
        "manual entry opens no sheet of its own",
      )
      assert.equal(
        /vault|recovery code|leaderboard|Continue with/i.test(document.body.textContent ?? ""),
        false,
        "no old setup step is drawn",
      )
    },
  )
  await clearDevice()
})

test("the link step shows gots link with its copy button only when the CLI row is on", async () => {
  for (const showGotsCli of [false, true]) {
    await mount(<LinkStep showGotsCli={showGotsCli} />, async () => {
      await useKey()
      assert.ok(find('button[aria-label="Copy hermes gots link"]'), "the Hermes row always shows")
      assert.equal(
        Boolean(find('button[aria-label="Copy gots link"]')),
        showGotsCli,
        `the gots link row ${showGotsCli ? "shows" : "is hidden"}`,
      )
      assert.equal(
        (document.body.textContent ?? "").includes("$ gots link"),
        showGotsCli,
        "the gots link command follows its row",
      )
    })
  }
})

test("a bot that already wears a face is shown with nothing to pick", async () => {
  await firstRun([{ ...profile("p1", "Scout"), face: readyFace(4) }], async () => {
    await until(() => words().includes("Your bot is here"), "the synced bot is announced")
    assert.equal(find('div[aria-label="Face"]'), null, "no face is asked for")
    await click(button("Open Gots"))
    await isDone("the setup finishes without asking for a face")
    const kept = (await db.profiles.get("p1"))?.face
    assert.ok(kept && sameFace(kept, readyFace(4)), "it keeps the face it came with")
  })
})

test("a new bot gets a free face to start from, kept when Gots opens", async () => {
  await firstRun([profile("p1", "Hermes")], async () => {
    await until(() => words().includes("Make it yours"), "the new bot asks for its face")
    const picked = find('div[aria-label="Face"] [aria-checked="true"]')?.getAttribute("aria-label")
    assert.ok(picked, "one face is worn from the start")
    await click(button("Open Gots"))
    await isDone("the setup finishes")
    const kept = (await db.profiles.get("p1"))?.face
    const at = READY_FACES.findIndex(({ name }) => name === picked)
    assert.ok(kept && sameFace(kept, readyFace(at)), "the face on screen is the one saved")
  })
})

test("the first bot's coin grows in once, and only a new look turns it over", async () => {
  await firstRun([profile("p1", "Hermes")], async () => {
    await until(() => words().includes("Make it yours"), "the bot is shown")
    const coin = find('[data-threads="coin"]')
    assert.ok(coin?.classList.contains("setup-grow"), "it grows out of the cable")
    await type('input[aria-label="Name"]', "Ada")
    await settle()
    assert.equal(find('[data-threads="coin"]') === coin, true, "a new name leaves the coin be")
    const other = find('div[aria-label="Face"] [role="radio"][aria-checked="false"]')
    await click(other)
    assert.ok(
      find('[data-threads="coin"]')?.classList.contains("setup-turn"),
      "a new face turns it",
    )
  })
})

test("coins inside a control that names its bot say nothing of their own", async () => {
  await firstRun([profile("p1", "Hermes")], async () => {
    await until(() => words().includes("Make it yours"), "the bot is shown")
    const coins = [...document.querySelectorAll('[role="radio"] svg.bc')]
    assert.equal(coins.length, READY_FACES.length)
    assert.ok(
      coins.every((one) => one.getAttribute("aria-hidden") === "true" && !one.hasAttribute("role")),
    )
  })
})

test("a touch screen is told to scan the code, however wide it is", async () => {
  await mount(<LinkStep />, async () => {
    await useKey()
    assert.match(words(), /scan the code/)
  })
  const wide = Object.getOwnPropertyDescriptor(window, "innerWidth")
  Object.defineProperty(window, "innerWidth", { value: 1366, configurable: true })
  try {
    await mount(<LinkStep />, async () => {
      await useKey()
      assert.match(words(), /scan the code/, "a tablet on its side still has a camera")
    })
  } finally {
    if (wide) Object.defineProperty(window, "innerWidth", wide)
  }
})

test("a face picked for one bot and then another saves both", async () => {
  await firstRun(
    [profile("p1", "Hermes"), { ...profile("p2", "Scout"), createdAt: 2, face: readyFace(4) }],
    async () => {
      await until(() => words().includes("Make it yours"), "the first bot is in the middle")
      await click(find(`div[aria-label="Face"] [aria-label="${READY_FACES[2].name}"]`))
      await click(find('button[aria-label^="Scout"]'))
      assert.equal((find('input[aria-label="Name"]') as HTMLInputElement).value, "Scout")
      assert.ok(
        find(`[aria-label="${READY_FACES[2].name} (already used)"]`)?.hasAttribute("disabled"),
        "a face picked a moment ago is taken",
      )
      await click(find(`div[aria-label="Face"] [aria-label="${READY_FACES[7].name}"]`))
      await click(button("Open Gots"))
      await isDone("the setup finishes")
      const [hermes, scout] = await db.profiles.bulkGet(["p1", "p2"])
      assert.ok(hermes?.face && sameFace(hermes.face, readyFace(2)))
      assert.ok(scout?.face && sameFace(scout.face, readyFace(7)))
    },
  )
})

test("a bot whose host is away sleeps under a name that can't be typed over", async () => {
  await firstRun(
    [profile("p1", "Hermes")],
    async () => {
      await until(() => words().includes("p1.invalid is offline."), "its host is named")
      assert.equal(find('input[aria-label="Name"]'), null, "its name is its host's to change")
      await click(button("Open Gots"))
      await isDone("a host that is away holds nobody here")
    },
    () => new Response(null, { status: 503 }),
  )
})

test("a name that can't be saved says so and offers a way on", async () => {
  await firstRun([profile("p1", "Hermes")], async () => {
    await until(() => words().includes("Make it yours"), "the bot is shown")
    await type('input[aria-label="Name"]', "Ada")
    assert.equal(button("Skip"), null, "nothing to skip before anything failed")
    await click(button("Open Gots"))
    await until(() => Boolean(find('[role="alert"]')), "the reason is shown")
    assert.equal(await db.settings.get("setupDone"), undefined, "the setup stays open")
    await click(button("Skip"))
    await isDone("Skip opens Gots")
    assert.equal((await db.profiles.get("p1"))?.name, "Hermes", "the name is as it was")
  })
})

test("a face that arrives while a bot is being dressed leaves the reader where they are", async () => {
  await firstRun([profile("p1", "Hermes")], async () => {
    await until(() => words().includes("Make it yours"), "the bot asks for its face")
    await act(async () => {
      await db.profiles.update("p1", { face: readyFace(4) })
    })
    await settle()
    assert.match(words(), /Make it yours/, "the picker stays")
    assert.equal(
      find('div[aria-label="Face"] [aria-checked="true"]')?.getAttribute("aria-label"),
      READY_FACES[4].name,
      "and shows the face that came",
    )
    await click(button("Open Gots"))
    await isDone("the setup finishes instead of returning to welcome")
  })
})

test("the whole link pasted in either field fills both", async () => {
  await mount(<LinkHostForm />, async () => {
    await useKey()
    const link = "gots://link?url=https%3A%2F%2Fhost.example&key=secret"
    for (const field of ["Host address", "API key"]) {
      await type(`input[aria-label="${field}"]`, link)
      const value = (name: string) =>
        (find(`input[aria-label="${name}"]`) as HTMLInputElement).value
      assert.equal(value("Host address"), "https://host.example")
      assert.equal(value("API key"), "secret")
      await type('input[aria-label="Host address"]', "")
      await type('input[aria-label="API key"]', "")
    }
  })
})

test("an address typed with no scheme is linked, not held back by the browser", async () => {
  const realFetch = globalThis.fetch
  const asked: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    asked.push(String(input))
    throw new TypeError("Failed to fetch")
  }) as typeof fetch
  try {
    await mount(<LinkHostForm />, async () => {
      await useKey()
      await type('input[aria-label="Host address"]', "127.0.0.1:8642")
      await type('input[aria-label="API key"]', "key-1")
      await click(button("Link"))
      await until(() => Boolean(find('[role="alert"]')), "the host was asked")
    })
    assert.ok(asked.includes("http://127.0.0.1:8642/health"), asked.join())
  } finally {
    globalThis.fetch = realFetch
  }
})

test("a host in another sync group names its sync server in the alert", async () => {
  await clearDevice()
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/info")) {
      return new Response(
        JSON.stringify({ profile: "default", display_name: "Other", features: ["sync_host"] }),
      )
    }
    if (url.endsWith("/sync/group") && init?.method === "POST") {
      return new Response(
        JSON.stringify({
          error: { message: "This host belongs to another sync group.", code: "another_group" },
          syncServer: "https://elsewhere.example",
        }),
        { status: 409, headers: { "content-type": "application/json" } },
      )
    }
    if (url.endsWith("/sync/group")) {
      return new Response(JSON.stringify({ hostId: "host-1", group: null }))
    }
    return new Response("{}", { status: 404 })
  }) as typeof fetch
  try {
    await mount(<LinkHostForm />, async () => {
      await useKey()
      const type = async (selector: string, text: string) => {
        const field = find(selector) as HTMLInputElement
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
            field,
            text,
          )
          field.dispatchEvent(new Event("input", { bubbles: true }))
        })
      }
      await type('input[aria-label="Host address"]', "https://other.example")
      await type('input[aria-label="API key"]', "other-key")
      const link = [...document.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Link",
      )
      await click(link ?? null)
      await until(
        () => (find('[role="alert"]')?.textContent ?? "").includes("https://elsewhere.example"),
        "the alert names the host's sync server",
      )
    })
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("settings has a hosts page listing every linked host and marking the sync server", async () => {
  await clearDevice()
  await db.profiles.put({ ...profile("p1", "Hermes"), baseUrl: "https://sync.example/v1" })
  await db.profiles.put({ ...profile("p2", "Other"), baseUrl: "https://other.example/v1" })
  await db.conversations.put({
    id: "c1",
    profileId: "p1",
    hermesSessionId: "s1",
    title: "One",
    createdAt: 1,
    updatedAt: 1,
    changedAt: 1,
  })
  await db.tombstones.put({ id: "bot:p9", profileId: "p9", deletedAt: 2 })
  localStorage.setItem(
    "gots-next:sync-server",
    JSON.stringify({ url: "https://sync.example", key: "sync-key", group: "group-1" }),
  )
  const asked: string[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    asked.push(String(input))
    return new Response("{}", { status: 200 })
  }) as typeof fetch
  try {
    await mount(
      <SettingsPage section="hosts" onOpen={() => undefined} onBack={() => undefined} />,
      async () => {
        await until(
          () => (document.body.textContent ?? "").includes("sync.example"),
          "the hosts page lists the linked hosts",
        )
        assert.match(document.body.textContent ?? "", /other\.example/, "every host is listed")
        const sync = find('[data-host="https://sync.example"]')
        const other = find('[data-host="https://other.example"]')
        if (!sync || !other) throw new Error("expected one row a host")
        assert.match(sync.textContent ?? "", /Sync server/, "the sync server is marked")
        assert.doesNotMatch(other.textContent ?? "", /Sync server/, "other hosts are not")
        const forget = [...document.querySelectorAll("button")].find(
          (button) => button.textContent?.trim() === "Forget this device",
        )
        await click(forget ?? null)
        const confirm = [...document.querySelectorAll("button")].find(
          (button) => button.textContent?.trim() === "Forget",
        )
        await click(confirm ?? null)
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 10))
        })
        assert.equal(await db.profiles.count(), 0, "local bots are cleared")
        assert.equal(await db.conversations.count(), 0, "local threads are cleared")
        assert.equal(await db.tombstones.count(), 0, "local tombstones are cleared")
        assert.equal(await db.settings.count(), 0, "local settings are cleared")
        assert.equal(
          localStorage.getItem("gots-next:sync-server"),
          null,
          "the sync server is cleared",
        )
        assert.equal(
          localStorage.getItem("gots-next:legacy-import-done"),
          null,
          "the legacy import flag is cleared so the next first link imports once",
        )
        assert.equal(
          asked.some((url) => url.includes("/sync/docs")),
          false,
          "the host keeps its documents",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("a face another bot wears, seen or hidden, can't be picked", async () => {
  const heldDefault = defaultFace("p1")
  const usedIndex = READY_FACES.findIndex((f) => sameFace(f, heldDefault))
  const visibleIndex = (usedIndex + 1) % READY_FACES.length
  await firstRun(
    [
      profile("p1", "Hermes"),
      { ...profile("z-hidden", "Hidden"), disabled: true, face: heldDefault },
      { ...profile("z-visible", "Visible"), face: readyFace(visibleIndex), createdAt: 2 },
    ],
    async () => {
      await until(() => words().includes("Make it yours"), "face picker shown")
      assert.doesNotMatch(words(), /Hidden/, "a hidden bot isn't shown")
      for (const index of [usedIndex, visibleIndex]) {
        const name = READY_FACES[index].name
        const occupied = find(`button[role="radio"][aria-label="${name} (already used)"]`)
        assert.ok(occupied?.hasAttribute("disabled"), `${name} is occupied`)
        assert.equal(occupied?.getAttribute("aria-checked"), "false")
      }
      const selected = find('div[aria-label="Face"] button[aria-checked="true"]')
      assert.ok(selected && !selected.hasAttribute("disabled"), "default is a free face")
    },
  )
})

test("a host that cannot be reached is named in the product's words", async () => {
  await clearDevice()
  const realFetch = globalThis.fetch
  globalThis.fetch = (async () => {
    throw new TypeError("Failed to fetch")
  }) as typeof fetch
  try {
    await mount(<LinkHostForm />, async () => {
      await useKey()
      await type('input[aria-label="Host address"]', "https://offline.example")
      await type('input[aria-label="API key"]', "key-1")
      const link = [...document.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Link",
      )
      await click(link ?? null)
      await until(() => Boolean(find('[role="alert"]')), "the alert appears")
      assert.equal(
        find('[role="alert"]')?.textContent,
        "Couldn’t reach the host. Check the address, and that Gots is installed on it.",
        "the alert says what failed and what to check",
      )
      assert.equal(/Failed to fetch/.test(words()), false, "not the browser's own message")
    })
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})
