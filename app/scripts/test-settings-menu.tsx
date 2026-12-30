/** Settings' hosts group, a host's page and Connect all (ADR 0248). */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { db } from "@/lib/db"
import { hostGroups } from "@/lib/host-peers-pure"
import { deleteHost } from "@/lib/hosts"
import { SettingsPage } from "@/routes/settings"

import {
  absent,
  atMode,
  botProfile,
  click,
  find,
  findAll,
  findText,
  json,
  mount,
  seedSettings,
  until,
  withToasts,
  wordsOf,
} from "./component-kit.tsx"

const screen = (entry: string) => (
  <MemoryRouter initialEntries={[entry]}>
    <Routes>
      <Route path="/settings/:section?/:botId?/:tab?" element={<SettingsPage />} />
    </Routes>
  </MemoryRouter>
)

/** Two bots this device holds, and a host that answers nothing of its own. */
async function seed() {
  await seedSettings({ activeProfileId: "bot-1" })
  await db.profiles.clear()
  await db.profiles.bulkPut([
    botProfile("menu", { id: "bot-1", botId: "crumb", name: "Alpha", createdAt: 1 }),
    botProfile("menu", { id: "bot-2", botId: "bubble", name: "Beta", createdAt: 2 }),
  ])
  globalThis.fetch = (async () => json({})) as typeof fetch
}

test("the Settings menu lists hosts, not bots, between the account and Appearance", async () => {
  await seed()
  await atMode(390, false, async () => {
    await mount(screen("/settings"), async () => {
      await until(
        async () => Boolean(find('a[href="/settings/hosts/menu.test"]')),
        "the host's row",
      )
      absent('a[href^="/settings/bots/"]', "no bot's row stands on the menu")
      assert.equal(
        wordsOf(find('a[href="/settings/hosts/menu.test"]')),
        "menu.test2 bots",
        "the host by its name, over how many bots it serves",
      )
      assert.ok(findText("button", "Link a host"), "and a way to link another")
      const groups = findAll("[data-settings-group]")
      const hosts = groups.findIndex((g) => g.querySelector('a[href^="/settings/hosts/"]'))
      const appearance = groups.findIndex((g) => g.querySelector('a[href="/settings/appearance"]'))
      assert.ok(hosts >= 0 && hosts < appearance, "standing above Appearance")
      absent("[data-connect-all]", "one host has nothing to connect")
      absent('a[href="/settings/peers"]', "and the old Hermes peers screen is gone")
    })
  })
})

test("a host's page switches its bots in place and opens each one's profile", async () => {
  await seed()
  const asked: { url: string; method: string; body: string; keepalive?: boolean }[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    asked.push({
      url: String(input),
      method: init?.method ?? "GET",
      body: String(init?.body ?? ""),
      keepalive: init?.keepalive,
    })
    return json({})
  }) as typeof fetch
  await atMode(390, false, async () => {
    await mount(screen("/settings/hosts/menu.test"), async () => {
      await until(async () => findAll('[role="switch"]').length === 2, "a switch per bot")
      assert.ok(findText("h1", "menu.test"), "titled by the host")
      await click(find('button[aria-label="Host options"]'))
      await until(async () => Boolean(find('[data-bar-menu-item="delete"]')), "the host's `…`")
      assert.deepEqual(
        findAll('[role="menuitem"]').map(wordsOf),
        ["Delete host"],
        "a host of bots added by hand has no plugin to sync, so its delete stands alone",
      )
      await click(find('button[aria-label="Host options"]'))
      await until(async () => !find('[data-bar-menu-item="delete"]'), "the menu to close")
      await click(find('[aria-label="Beta enabled"]'))
      await until(async () => Boolean((await db.profiles.get("bot-2"))?.disabled), "Beta off")
      const patch = asked.find((one) => one.method === "PATCH" && one.url.includes("route=bots"))
      assert.ok(patch, "the registry told")
      assert.equal(patch?.body, JSON.stringify({ enabled: false }))
      assert.equal(patch?.keepalive, true, "kept alive, so the app closing loses nothing")
      await click(findText("button", "Alpha"))
      await until(async () => Boolean(find("[data-bot-profile]")), "Alpha's profile")
      assert.ok(find('button[aria-label="Back"]'), "with a back, not a close")
    })
  })
})

test("a host's page names its bots by their own names, since its bar is the host", async () => {
  await seedSettings({ activeProfileId: "bot-1" })
  await db.profiles.clear()
  await db.profiles.bulkPut([
    botProfile("one", {
      id: "bot-1",
      name: "Hermes",
      baseUrl: "https://hermes.one.test/v1",
      hostId: "h-one",
      createdAt: 1,
    }),
    botProfile("two", {
      id: "bot-2",
      name: "Hermes",
      baseUrl: "https://hermes.two.test/v1",
      hostId: "h-two",
      createdAt: 2,
    }),
  ])
  await atMode(390, false, async () => {
    await mount(screen("/settings/hosts/h-one"), async () => {
      await until(async () => Boolean(find('[aria-label="Hermes enabled"]')), "the host's bot")
      assert.ok(findText("button", "Hermes"), "the row reads the name its host gave it")
      absent(
        '[aria-label="Hermes (one) enabled"]',
        "and no host on it: the bar above already says which host this is (ADR 0253)",
      )
    })
  })
})

test("a bot switched off reads as hidden Gots on its host's page", async () => {
  await seed()
  await db.profiles.update("bot-2", { disabled: true })
  await atMode(390, false, async () => {
    await mount(screen("/settings/hosts/menu.test"), async () => {
      await until(async () => Boolean(find('[aria-label="Beta enabled"]')), "Beta's row")
      assert.match(
        wordsOf(findText("button", "Beta")),
        /Hidden in Gots/,
        "the switch that hides it is this row's, and the row says so",
      )
      assert.equal(
        find('[aria-label="Beta enabled"]')?.getAttribute("aria-checked"),
        "false",
        "and the switch is off",
      )
    })
  })
})

test("with two hosts, Connect all hands each host its share and Sync now asks the host", async () => {
  await seedSettings({ activeProfileId: "bot-1" })
  await db.profiles.clear()
  await db.profiles.bulkPut([
    botProfile("one", { id: "bot-1", botId: "crumb", name: "Alpha", hostId: "h-one" }),
    botProfile("two", { id: "bot-2", botId: "bubble", name: "Beta", hostId: "h-two" }),
  ])
  const asked: { url: string; method: string; body: string; keepalive?: boolean }[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    asked.push({
      url,
      method: init?.method ?? "GET",
      body: String(init?.body ?? ""),
      keepalive: init?.keepalive,
    })
    if (url.endsWith("/plugins/gots/info"))
      return json({ name: "gots", features: ["peers_mesh", "link_sync"] })
    if (url.endsWith("/link/sync")) return json({ queued: false }, 202)
    return json({ bots: {} })
  }) as typeof fetch
  await atMode(390, false, async () => {
    await mount(screen("/settings"), async () => {
      await until(async () => Boolean(find("[data-connect-all]")), "Connect all")
      await click(find("#connect-all-hosts"))
      await until(
        async () => asked.filter((one) => one.url.endsWith("/peers/mesh")).length === 2,
        "one request per host",
      )
      const mesh = asked.filter((one) => one.url.endsWith("/peers/mesh"))
      assert.ok(
        mesh.every((one) => one.keepalive),
        "each kept alive",
      )
      assert.deepEqual(
        mesh
          .map((one) => JSON.parse(one.body))
          .sort((a, b) => a.peers[0].name.localeCompare(b.peers[0].name)),
        [
          { connect: true, peers: [{ name: "one.test", url: "http://one.test", key: "test-key" }] },
          { connect: true, peers: [{ name: "two.test", url: "http://two.test", key: "test-key" }] },
        ],
        "each host holding the other",
      )
      assert.equal((await db.settings.get("settings"))?.syncHostPeers, true, "kept on this device")
    })
    await mount(screen("/settings/hosts/h-one"), async () => {
      await until(async () => Boolean(find('[aria-label="Host options"]')), "a linked host's `…`")
      await click(find('button[aria-label="Host options"]'))
      await until(async () => Boolean(find('[data-bar-menu-item="sync"]')), "Sync now, in the menu")
      await click(find('[data-bar-menu-item="sync"]'))
      await until(
        async () => asked.some((one) => one.url.endsWith("/link/sync") && one.method === "POST"),
        "the host asked for its pass",
      )
    })
  })
})

/** Two linked hosts, `one` and `two`, each with one bot; `off` names a bot to switch off. */
async function seedTwoHosts({ on = false, off }: { on?: boolean; off?: string } = {}) {
  await seedSettings({ activeProfileId: "bot-1", syncHostPeers: on })
  await db.profiles.clear()
  await db.profiles.bulkPut([
    botProfile("one", { id: "bot-1", botId: "crumb", name: "Alpha", hostId: "h-one" }),
    botProfile("two", {
      id: "bot-2",
      botId: "bubble",
      name: "Beta",
      hostId: "h-two",
      disabled: off === "bot-2",
    }),
  ])
}

type Ask = { url: string; method: string; body: string }

/** A fetch that records what it was asked and answers each request as `answer` says. */
function serve(answer: (ask: Ask) => Response): Ask[] {
  const asked: Ask[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const ask = {
      url: String(input),
      method: init?.method ?? "GET",
      body: String(init?.body ?? ""),
    }
    asked.push(ask)
    return answer(ask)
  }) as typeof fetch
  return asked
}

test("Connect all stays on the menu while it is on, so it can be turned off after a host leaves", async () => {
  // Beta, the only bot of its host, is off: the mesh has one host to join, but its peers still stand.
  await seedTwoHosts({ on: true, off: "bot-2" })
  const asked = serve(() => json({ bots: {} }, 202))
  await atMode(390, false, async () => {
    await mount(screen("/settings"), async () => {
      await until(async () => Boolean(find("[data-connect-all]")), "Connect all, still drawn")
      await click(find("#connect-all-hosts"))
      await until(
        async () => asked.filter((one) => one.url.endsWith("/peers/mesh")).length === 2,
        "the peers taken off both hosts, the one switched off included",
      )
      assert.ok(
        asked
          .filter((one) => one.url.endsWith("/peers/mesh"))
          .every((one) => JSON.parse(one.body).connect === false),
        "each asked to disconnect",
      )
      await until(
        async () => (await db.settings.get("settings"))?.syncHostPeers === false,
        "the switch off",
      )
    })
  })
})

test("Connect all goes back when every host refuses", async () => {
  await seedTwoHosts()
  serve((ask) =>
    ask.url.endsWith("/peers/mesh") ? json({ error: { message: "nope" } }, 500) : json({}),
  )
  await atMode(390, false, async () => {
    await withToasts(async (said) => {
      await mount(screen("/settings"), async () => {
        await until(async () => Boolean(find("[data-connect-all]")), "Connect all")
        await click(find("#connect-all-hosts"))
        await until(
          async () => said.some((line) => line.includes("Couldn't reach")),
          "the refusal said",
        )
        await until(
          async () => (await db.settings.get("settings"))?.syncHostPeers === false,
          "the switch back where it was, with nothing behind it",
        )
        assert.equal(
          findAll("[data-connect-all] [role='switch'][aria-checked='true']").length,
          0,
          "and drawn off",
        )
      })
    })
  })
})

test("a plugin without the mesh route gets one write per peer, an unreachable host does not", async () => {
  await seedTwoHosts()
  const asked = serve((ask) => {
    if (ask.url.endsWith("/peers/mesh")) return json({ error: { message: "Not found" } }, 404)
    if (ask.url.endsWith("/plugins/gots/info")) return json({ name: "gots", features: [] })
    if (ask.url.endsWith("/peers") && ask.method === "GET") return json({ peers: [] })
    return json({ peer: { name: "x", url: "u", key_set: true } })
  })
  await atMode(390, false, async () => {
    await mount(screen("/settings"), async () => {
      await until(async () => Boolean(find("[data-connect-all]")), "Connect all")
      await click(find("#connect-all-hosts"))
      await until(
        async () =>
          asked.filter((one) => one.url.endsWith("/peers") && one.method === "POST").length === 2,
        "each host written pair by pair",
      )
    })
  })
  // The same press against hosts that answer nothing: one request each, no list and no writes.
  await seedTwoHosts()
  const away = serve(() => {
    throw new TypeError("Failed to fetch")
  })
  await atMode(390, false, async () => {
    await mount(screen("/settings"), async () => {
      await until(async () => Boolean(find("[data-connect-all]")), "Connect all")
      await click(find("#connect-all-hosts"))
      await until(async () => away.length >= 2, "both hosts asked")
      await new Promise((resolve) => setTimeout(resolve, 300))
      assert.equal(
        away.filter((one) => one.url.endsWith("/peers") && one.method === "POST").length,
        0,
        "no write storm against a host that is away",
      )
    })
  })
})

test("Sync now says when the host could not be asked", async () => {
  await seedTwoHosts()
  serve((ask) =>
    ask.url.endsWith("/link/sync") ? json({ queued: false }, 202) : json({ bots: {} }),
  )
  await atMode(390, false, async () => {
    await withToasts(async (said) => {
      await mount(screen("/settings/hosts/h-one"), async () => {
        await until(
          async () => Boolean(find('button[aria-label="Host options"]')),
          "the host's `…`",
        )
        await click(find('button[aria-label="Host options"]'))
        await until(async () => Boolean(find('[data-bar-menu-item="sync"]')), "Sync now")
        await click(find('[data-bar-menu-item="sync"]'))
        await until(
          async () => said.some((line) => line.includes("couldn't be asked to sync")),
          "the toast saying it only read the registry, not that it synced",
        )
        assert.ok(!said.includes("Synced"), "never claims a pass that did not run")
      })
    })
  })
})

test("a linked host's Delete host unlinks it at the registry and takes its bots", async () => {
  await seedTwoHosts()
  const asked = serve(() => json({ bots: {} }))
  await atMode(390, false, async () => {
    await mount(screen("/settings/hosts/h-one"), async () => {
      await until(async () => Boolean(find('button[aria-label="Host options"]')), "the host's `…`")
      await click(find('button[aria-label="Host options"]'))
      await until(async () => Boolean(find('[data-bar-menu-item="delete"]')), "the host's rows")
      assert.deepEqual(
        findAll('[role="menuitem"]').map(wordsOf),
        ["Sync now", "Delete host"],
        "what the host can be asked stands above what takes it away",
      )
      await click(find('[data-bar-menu-item="delete"]'))
      await until(async () => Boolean(find('[role="alertdialog"]')), "the question")
      assert.match(wordsOf(find('[role="alertdialog"]')), /Delete one\.test\?/, "naming the host")
      assert.match(
        wordsOf(find('[role="alertdialog"]')),
        /Their chats stay on your server\./,
        "and saying what the server keeps",
      )
      await click(findText('[role="alertdialog"] button', "Delete"))
      await until(
        async () =>
          asked.some(
            (one) =>
              one.method === "DELETE" &&
              one.url.includes("route=hosts") &&
              one.url.includes("h-one"),
          ),
        "the registry told, so every device drops it",
      )
      await until(async () => !(await db.profiles.get("bot-1")), "the host's bot gone")
      assert.ok(await db.profiles.get("bot-2"), "and the other host's bot left where it was")
      await until(
        async () => Boolean(find('a[href="/settings/hosts/h-two"]')),
        "back on the Settings menu",
      )
      absent('a[href="/settings/hosts/h-one"]', "with the deleted host gone from the group")
    })
  })
})

test("Sync now spins the host's `…` while the pass it asked for is read", async () => {
  await seedTwoHosts()
  // A pass the host queued keeps `syncHostNow` waiting on its two registry re-reads, so the state the
  // page says that with is on screen long enough to read.
  serve((ask) =>
    ask.url.endsWith("/link/sync") ? json({ queued: true }, 202) : json({ bots: {} }),
  )
  await atMode(390, false, async () => {
    await mount(screen("/settings/hosts/h-one"), async () => {
      await until(async () => Boolean(find('button[aria-label="Host options"]')), "the host's `…`")
      await click(find('button[aria-label="Host options"]'))
      await until(async () => Boolean(find('[data-bar-menu-item="sync"]')), "Sync now")
      await click(find('[data-bar-menu-item="sync"]'))
      // The menu closed on the press, so the control it came from is what says the ask is still out.
      await until(
        async () => find('button[aria-label="Host options"]')?.getAttribute("aria-busy") === "true",
        "the `…` spinning while it waits",
      )
      assert.ok(
        find('button[aria-label="Host options"]')?.hasAttribute("disabled"),
        "and taking no second press",
      )
    })
  })
})

test("Keep it closes the host's question and deletes nothing", async () => {
  await seedTwoHosts()
  const asked = serve(() => json({ bots: {} }))
  await atMode(390, false, async () => {
    await mount(screen("/settings/hosts/h-one"), async () => {
      await until(async () => Boolean(find('button[aria-label="Host options"]')), "the host's `…`")
      await click(find('button[aria-label="Host options"]'))
      await until(async () => Boolean(find('[data-bar-menu-item="delete"]')), "Delete host")
      await click(find('[data-bar-menu-item="delete"]'))
      await until(async () => Boolean(find('[role="alertdialog"]')), "the question")
      await click(findText('[role="alertdialog"] button', "Keep it"))
      await until(async () => !find('[role="alertdialog"]'), "the question to close")
      assert.ok(await db.profiles.get("bot-1"), "the host's bot still here")
      assert.equal(
        asked.filter((one) => one.method === "DELETE").length,
        0,
        "and the registry told nothing",
      )
    })
  })
})

test("a host added by hand deletes its bots from its own page", async () => {
  await seed()
  const asked = serve(() => json({}))
  await atMode(390, false, async () => {
    await mount(screen("/settings/hosts/menu.test"), async () => {
      await until(async () => Boolean(find('button[aria-label="Host options"]')), "the host's `…`")
      await click(find('button[aria-label="Host options"]'))
      await until(async () => Boolean(find('[data-bar-menu-item="delete"]')), "Delete host")
      await click(find('[data-bar-menu-item="delete"]'))
      await until(async () => Boolean(find('[role="alertdialog"]')), "the question")
      assert.match(
        wordsOf(find('[role="alertdialog"]')),
        /What they hold on your server stays\./,
        "a host with no link says only what leaves this device",
      )
      await click(findText('[role="alertdialog"] button', "Delete"))
      await until(
        async () => !(await db.profiles.get("bot-1")) && !(await db.profiles.get("bot-2")),
        "both of the host's bots gone",
      )
      await until(
        async () => Boolean(findText("h1", "Settings")),
        "back on the Settings menu, where the host no longer stands",
      )
      absent('a[href="/settings/hosts/menu.test"]', "and the host gone from the group")
      assert.equal(
        asked.filter((one) => one.method === "DELETE").length,
        0,
        "the registry told nothing: there was no link to take away",
      )
    })
  })
})

test("a host added by hand deletes its bots and asks the registry nothing", async () => {
  await seed()
  const asked = serve(() => json({}))
  const group = hostGroups(await db.profiles.toArray()).find((one) => one.key === "menu.test")
  assert.ok(group, "the host the two bots stand on")
  await deleteHost(group)
  const left = await db.profiles.toArray()
  assert.equal(left.length, 1, "the device keeps one bot to open on")
  assert.ok(
    !group.bots.some((bot) => bot.id === left[0].id),
    "and it is the fresh seed, not one of the host's",
  )
  assert.equal(
    asked.filter((one) => one.url.includes("route=hosts")).length,
    0,
    "nothing told: a host added by hand has no link to take away",
  )
})

test("a bot's profile still opens at its own address", async () => {
  await seed()
  await atMode(390, false, async () => {
    await mount(screen("/settings/bots/bot-1"), async () => {
      await until(async () => Boolean(find("[data-bot-profile]")), "the bot's profile")
      assert.ok(findText("h1", "Alpha"), "titled as the bot's own name")
      await mount(screen("/settings/bots/bot-1/advanced"), async () => {
        await until(async () => Boolean(find("[data-bot-settings-list]")), "the pages")
        assert.ok(findText("h1", "Alpha"), "and its settings pages list under Advanced")
      })
    })
  })
})
