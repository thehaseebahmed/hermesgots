/**
 * Creating, renaming, and deleting Hermes bot profiles through Hermes's built-in profile APIs:
 * - CreateBotSheet posts to `/api/plugins/gots/profiles` and adds the new profile to Dexie
 * - BotProfile's Edit name button posts to `/api/plugins/gots/profiles/rename` for both `default`
 *   (display name) and named profiles (slug + URL update)
 * - Named profile's Delete bot calls `DELETE /api/plugins/gots/p/<name>/profiles/<name>` instead
 *   of unlinking the whole host.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { CreateBotSheet } from "@/components/create-bot"
import { db } from "@/lib/db"
import { SettingsPage } from "@/routes/settings"
import {
  Path,
  botProfile,
  click,
  find,
  findAll,
  findText,
  mediaHost,
  mount,
  path,
  seedSettings,
  type,
  until,
} from "./component-kit.tsx"

const PROFILE_FEATURES = ["profiles_create", "profiles_rename", "profiles_delete"]

const settings = (entry: string) => (
  <MemoryRouter initialEntries={[entry]}>
    <Path />
    <Routes>
      <Route path="/settings/:section?/:botId?/:tab?" element={<SettingsPage />} />
    </Routes>
  </MemoryRouter>
)

function fakeProfileHost(
  handler: (url: URL, init?: RequestInit) => Response | undefined,
) {
  const asked = mediaHost({ features: PROFILE_FEATURES })
  const base = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = String(input)
    const url = new URL(raw.startsWith("/") ? `http://localhost:3000${raw}` : raw)
    if (url.pathname.endsWith("/info")) {
      return new Response(
        JSON.stringify({ name: "gots", version: "0.149.0", features: PROFILE_FEATURES }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )
    }
    const custom = handler(url, init)
    if (custom) return custom
    return base(url.toString(), init)
  }) as typeof fetch
  return asked
}

test("CreateBotSheet creates a new Hermes profile via POST /profiles", async () => {
  const host = botProfile("create-profile", { id: "bot-default", name: "Hermes" })
  await seedSettings({ activeProfileId: host.id })
  await db.profiles.clear()
  await db.profiles.put(host)

  const posted: Array<{ url: string; body: Record<string, unknown> }> = []
  fakeProfileHost((url, init) => {
    if (url.pathname.endsWith("/profiles") && init?.method === "POST") {
      const body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>
      posted.push({ url: url.pathname, body })
      return new Response(
        JSON.stringify({
          object: "gots.profile",
          name: String(body.name).toLowerCase(),
          linked: false,
          api_key: "minted-profile-key",
          base_url: `${url.origin}/p/${String(body.name).toLowerCase()}`,
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      )
    }
    return undefined
  })

  let closed = false
  await mount(
    <CreateBotSheet
      open
      hosts={[host]}
      onOpenChange={(open) => {
        if (!open) closed = true
      }}
    />,
    async () => {
      assert.ok(find("[data-create-bot-host]"), "Host picker is rendered")
      const nameInput = find<HTMLInputElement>("[data-create-bot-name]")
      assert.ok(nameInput, "name input is rendered")
      await type(nameInput, "researcher")
      const descInput = find<HTMLInputElement>("[data-create-bot-description]")
      assert.ok(descInput, "description input is rendered")
      await type(descInput, "Deep research")
      await click(find("[data-create-bot-submit]"))

      await until(async () => closed, "sheet closes after create")
      assert.equal(posted.length, 1)
      assert.deepEqual(posted[0].body, { name: "researcher", description: "Deep research" })
      const profiles = await db.profiles.toArray()
      const created = profiles.find((p) => p.name === "researcher")
      assert.ok(created, "new profile stored in Dexie")
      assert.equal(created.hermesProfile, "researcher")
      assert.equal(created.apiKey, "minted-profile-key")
      assert.ok(created.baseUrl.endsWith("/p/researcher/v1"))
    },
  )
})

test("BotProfile renames a named profile inline via POST /profiles/rename and updates URL and slug", async () => {
  const host = botProfile("rename-named", {
    id: "bot-coder",
    name: "coder",
    baseUrl: "http://rename-named.test/p/coder/v1",
    hermesProfile: "coder",
  })
  await seedSettings({ activeProfileId: host.id })
  await db.profiles.clear()
  await db.profiles.put(host)

  const calls: Array<{ path: string; body: Record<string, unknown> }> = []
  fakeProfileHost((url, init) => {
    if (url.pathname.endsWith("/profiles/rename") && init?.method === "POST") {
      const body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>
      calls.push({ path: url.pathname, body })
      return new Response(
        JSON.stringify({
          object: "gots.profile",
          name: "writer",
          display_name: "",
          renamed_from: "coder",
          base_url: "http://rename-named.test/p/writer",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )
    }
    return undefined
  })

  await mount(settings("/settings/bots/bot-coder/profile"), async () => {
    await until(
      async () => Boolean(find("[data-edit-bot-name]")),
      "Edit name button appears when host supports profiles_rename",
    )
    await click(find("[data-edit-bot-name]"))
    await until(
      async () => Boolean(find<HTMLInputElement>("[data-edit-bot-name-input]")),
      "inline rename input",
    )
    const input = find<HTMLInputElement>("[data-edit-bot-name-input]")!
    assert.equal(input.value, "coder")
    await type(input, "writer")
    await click(find("[data-save-bot-name]"))

    await until(
      async () => (await db.profiles.get("bot-coder"))?.name === "writer",
      "profile name updated in Dexie",
    )
    const updated = await db.profiles.get("bot-coder")
    assert.equal(updated?.baseUrl, "http://rename-named.test/p/writer/v1")
    assert.equal(updated?.hermesProfile, "writer")
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].body, { name: "coder", new_name: "writer" })
  })
})

test("Named profile Delete bot calls Hermes DELETE /profiles/<name> instead of unlinking the host", async () => {
  const defaultBot = botProfile("delete-named", {
    id: "bot-default",
    name: "Hermes",
    hostId: "host-1",
    hermesProfile: "default",
  })
  const namedBot = botProfile("delete-named", {
    id: "bot-coder",
    name: "coder",
    baseUrl: "http://delete-named.test/p/coder/v1",
    hostId: "host-1",
    hermesProfile: "coder",
  })
  await seedSettings({ activeProfileId: namedBot.id })
  await db.profiles.clear()
  await db.profiles.bulkPut([defaultBot, namedBot])

  const deletedPaths: string[] = []
  const asked = fakeProfileHost((url, init) => {
    if (url.pathname.includes("/profiles/") && init?.method === "DELETE") {
      deletedPaths.push(url.pathname)
      return new Response(
        JSON.stringify({
          object: "gots.profile.deleted",
          name: "coder",
          deleted: true,
          settlement_pending: false,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )
    }
    return undefined
  })

  await mount(settings("/settings/bots/bot-coder/profile"), async () => {
    await until(
      async () =>
        findAll("button").some((b) => (b.textContent ?? "").trim() === "Delete bot"),
      "Delete bot button rendered",
    )
    const delBtn = findAll("button").find((b) => (b.textContent ?? "").trim() === "Delete bot")!
    await click(delBtn)
    await until(
      async () =>
        (find('[data-slot="alert-dialog-description"]')?.textContent ?? "").includes(
          "Deletes this profile and its data on your Hermes host",
        ),
      "host delete confirmation copy shown",
    )
    await click(findText('[role="alertdialog"] button', "Delete"))

    await until(async () => !(await db.profiles.get("bot-coder")), "named bot removed locally")
    assert.ok(await db.profiles.get("bot-default"), "default bot on same host stays intact")
    assert.deepEqual(deletedPaths, ["/api/plugins/gots/p/coder/profiles/coder"])
    assert.equal(
      asked.filter((u) => u.search.includes("route=hosts")).length,
      0,
      "host was NOT unlinked",
    )
    await until(async () => path() === "/settings", "navigated back to settings")
  })
})

test("Host-side display_name change reported by /info syncs back into Gots", async () => {
  const host = botProfile("host-rename-sync", {
    id: "bot-sync-name",
    name: "Hermes",
    hermesProfile: "default",
  })
  await seedSettings({ activeProfileId: host.id })
  await db.profiles.clear()
  await db.profiles.put(host)

  const base = globalThis.fetch
  mediaHost({ features: PROFILE_FEATURES })
  const mediaFetch = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = String(input)
    const url = new URL(raw.startsWith("/") ? `http://localhost:3000${raw}` : raw)
    if (url.pathname.endsWith("/info")) {
      return new Response(
        JSON.stringify({
          name: "gots",
          version: "0.149.0",
          profile: "default",
          display_name: "Studio Hermes",
          features: PROFILE_FEATURES,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )
    }
    return mediaFetch(url.toString(), init)
  }) as typeof fetch

  try {
    await mount(settings("/settings/bots/bot-sync-name/profile"), async () => {
      await until(
        async () => (await db.profiles.get("bot-sync-name"))?.name === "Studio Hermes",
        "host-side display_name synced into Dexie",
      )
      await until(
        async () => find("[data-bot-profile-name]")?.textContent?.trim() === "Studio Hermes",
        "synced name rendered in BotProfile heading",
      )
    })
  } finally {
    globalThis.fetch = base
  }
})
