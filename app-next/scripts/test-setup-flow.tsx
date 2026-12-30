import assert from "node:assert/strict"
import test from "node:test"
import { act } from "react"
import { MemoryRouter } from "react-router"

import App from "@/App"
import { LinkHostForm } from "@/components/link-host-form"
import { LinkStep, SHOW_GOTS_CLI_LINK } from "@/components/setup/setup"
import { SettingsPage } from "@/screens/settings-place"
import { db, type Profile } from "@/lib/db"
import { defaultFace, READY_FACES, readyFace, sameFace } from "@/lib/face"
import { click, find, mount, settle } from "./component-kit"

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

async function clearDevice() {
  localStorage.clear()
  await db.profiles.clear()
  await db.conversations.clear()
  await db.tombstones.clear()
  await db.settings.clear()
  await db.vault.clear()
}

test("home opens with local bots and no account or vault", async () => {
  await clearDevice()
  await db.profiles.put(profile("p1", "Hermes"))
  const asked: string[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    asked.push(String(input))
    return new Promise(() => undefined)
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
        () => Boolean(find('button[aria-label="Copy hermes gots link"]')),
        "the link step shows hermes gots link",
      )
      assert.equal(
        Boolean(find('button[aria-label="Copy gots link"]')),
        SHOW_GOTS_CLI_LINK,
        "the gots link row shows only once @hermesgots/cli is published",
      )
      assert.ok(
        find('input[aria-label="Host address"]'),
        "the host address is entered inline on the page",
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

test("a bot pulled from sync that already wears a face skips the Make it yours step", async () => {
  await clearDevice()
  localStorage.setItem(
    "gots-next:sync-server",
    JSON.stringify({ url: "https://sync.example", key: "sync-key", group: "group-1" }),
  )
  localStorage.setItem("gots-next:legacy-import-done", "1")
  await db.profiles.put({ ...profile("p1", "Scout"), face: readyFace(4) })
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes("/sync/docs/")) return new Response(null, { status: 404 })
    return new Response("{}", { status: 200 })
  }) as typeof fetch
  try {
    await mount(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
      async () => {
        await until(
          () => (document.body.textContent ?? "").includes("Scout is here"),
          "the synced bot is announced",
        )
        const next = [...document.querySelectorAll("button")].find(
          (button) => button.textContent?.trim() === "Next",
        )
        await click(next ?? null)
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 30))
        })
        await settle()
        assert.equal(
          (await db.settings.get("setupDone"))?.value,
          true,
          "the setup finishes without asking for a face",
        )
        assert.doesNotMatch(
          document.body.textContent ?? "",
          /Make it yours/,
          "Make it yours is skipped",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("a new bot with no face still asks to pick a face and name", async () => {
  await clearDevice()
  localStorage.setItem(
    "gots-next:sync-server",
    JSON.stringify({ url: "https://sync.example", key: "sync-key", group: "group-1" }),
  )
  localStorage.setItem("gots-next:legacy-import-done", "1")
  await db.profiles.put(profile("p1", "Hermes"))
  const realFetch = globalThis.fetch
  globalThis.fetch = (async () => new Response(null, { status: 404 })) as typeof fetch
  try {
    await mount(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
      async () => {
        await until(
          () => (document.body.textContent ?? "").includes("Hermes is here"),
          "the new bot is announced",
        )
        const next = [...document.querySelectorAll("button")].find(
          (button) => button.textContent?.trim() === "Next",
        )
        await click(next ?? null)
        await until(
          () => (document.body.textContent ?? "").includes("Make it yours"),
          "the new bot asks for its face and name",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
  }
})

test("a face that arrives while Make it yours is open ends setup rather than going back to welcome", async () => {
  await clearDevice()
  localStorage.setItem(
    "gots-next:sync-server",
    JSON.stringify({ url: "https://sync.example", key: "sync-key", group: "group-1" }),
  )
  localStorage.setItem("gots-next:legacy-import-done", "1")
  await db.profiles.put(profile("p1", "Hermes"))
  const realFetch = globalThis.fetch
  globalThis.fetch = (async () => new Response(null, { status: 404 })) as typeof fetch
  try {
    await mount(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
      async () => {
        await until(
          () => (document.body.textContent ?? "").includes("Hermes is here"),
          "the bot is announced",
        )
        const next = [...document.querySelectorAll("button")].find(
          (button) => button.textContent?.trim() === "Next",
        )
        await click(next ?? null)
        await until(
          () => (document.body.textContent ?? "").includes("Make it yours"),
          "the bot asks for its face and name",
        )
        await act(async () => {
          await db.profiles.update("p1", { face: readyFace(4) })
        })
        await settle()
        const skip = [...document.querySelectorAll("button")].find(
          (button) => button.textContent?.trim() === "Skip",
        )
        await click(skip ?? null)
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 30))
        })
        await settle()
        assert.equal(
          (await db.settings.get("setupDone"))?.value,
          true,
          "the setup finishes instead of returning to welcome",
        )
        assert.doesNotMatch(
          document.body.textContent ?? "",
          /All your bots/,
          "the welcome step is not drawn again",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    await clearDevice()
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
  localStorage.setItem("gots-next:legacy-import-done", "1")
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


test("onboarding disables ready coins used by visible and hidden bots and picks an unused one", async () => {
  await clearDevice()
  localStorage.setItem("gots-next:sync-server", JSON.stringify({ url: "https://sync.example", key: "sync-key", group: "group-1" }))
  localStorage.setItem("gots-next:legacy-import-done", "1")
  const heldDefault = defaultFace("p1")
  const usedIndex = READY_FACES.findIndex((f) => sameFace(f, heldDefault))
  const visibleIndex = (usedIndex + 1) % READY_FACES.length
  await db.profiles.bulkPut([
    profile("p1", "Hermes"),
    { ...profile("z-hidden", "Hidden"), disabled: true, face: heldDefault },
    { ...profile("z-visible", "Visible"), face: readyFace(visibleIndex), createdAt: 2 },
  ])
  const realFetch = globalThis.fetch
  globalThis.fetch = (async () => new Response(null, { status: 404 })) as typeof fetch
  try {
    await mount(<MemoryRouter initialEntries={["/"]}><App /></MemoryRouter>, async () => {
      await until(() => (document.body.textContent ?? "").includes("Hermes is here"), "first bot announced")
      await click([...document.querySelectorAll("button")].find(b => b.textContent?.trim() === "Next") ?? null)
      await until(() => (document.body.textContent ?? "").includes("Make it yours"), "face picker shown")
      for (const index of [usedIndex, visibleIndex]) {
        const name = READY_FACES[index].name
        const occupied = find(`button[role="radio"][aria-label="${name} (already used)"]`)
        assert.ok(occupied?.hasAttribute("disabled"), `${name} is occupied`)
        assert.equal(occupied?.getAttribute("aria-checked"), "false")
      }
      const selected = find('div[aria-label="Face"] button[aria-checked="true"]')
      assert.ok(selected && !selected.hasAttribute("disabled"), "default is a free face")
      assert.notEqual(selected.getAttribute("aria-label"), READY_FACES[usedIndex].name)
      assert.notEqual(selected.getAttribute("aria-label"), READY_FACES[visibleIndex].name)
    })
  } finally { globalThis.fetch = realFetch; await clearDevice() }
})
