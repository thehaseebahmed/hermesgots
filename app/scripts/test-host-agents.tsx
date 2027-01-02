/**
 * Live host-detail wiring (`HostDetailPlace` and `SettingsPage` host routing):
 * - hides Hermes peers and External agents on an older plugin whose `/info` doesn't advertise them,
 * - merges outbound external agents with inbound MCP tokens into one row,
 * - toggles a Hermes peer optimistically and rolls back when the host refuses the write,
 * - revokes both outbound and inbound records when deleting a two-way external agent,
 * - keeps host selection URL-driven in `SettingsPage` so Back and reload agree (ADR 0280).
 */
import assert from "node:assert/strict"
import test, { afterEach } from "node:test"
import { act } from "react"

import { db, type Profile } from "@/lib/db"
import { saveSettings } from "@/lib/device-settings"
import { answerKey } from "@/lib/host-answers"
import { watchHostStream } from "@/lib/host-stream"
import { readSyncServer, writeSyncServer } from "@/lib/link-host"
import type { LinkedHostSummary } from "@/lib/linked-hosts"
import { mediaKey } from "@/lib/media-key"
import { PLUGIN_MANIFEST_URL } from "@/lib/plugin-release"
import { HostDetailPlace } from "@/screens/host-detail-place"
import { SettingsPage } from "@/screens/settings-place"
import { click, find, mount, settle, until } from "./component-kit"

afterEach(async () => {
  await db.settings.clear()
})

function stubFetch(handler: (url: string, init?: RequestInit) => Promise<Response>): () => void {
  const original = globalThis.fetch
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
    return handler(url, init)
  }) as typeof fetch
  return () => {
    globalThis.fetch = original
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })

function makeBot(host: string, id = "b1", name = "Hermes"): Profile {
  const now = Date.now()
  return {
    id,
    name,
    baseUrl: `${host}/v1`,
    apiKey: "test-key",
    hermesProfile: "default",
    createdAt: now,
    updatedAt: now,
  }
}

function makeHost(host: string): LinkedHostSummary {
  return { url: host, bots: [makeBot(host)] }
}

async function clearHostTest() {
  writeSyncServer(null)
  await db.profiles.clear()
  await db.tombstones.clear()
  await db.settings.clear()
  await db.hostAnswers.clear()
  await db.mediaCache.clear()
}

async function untilTrue(check: () => boolean | Promise<boolean>, words: string) {
  for (let i = 0; i < 200; i += 1) {
    if (await check()) return
    await settle()
  }
  assert.ok(await check(), words)
}

async function typeInto(input: Element | null, text: string) {
  assert.ok(input instanceof HTMLInputElement, "the field is on screen")
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

function fakeSyncHost() {
  const docs = new Map<string, { etag: string; data: Record<string, unknown> }>()
  const calls: {
    method: string
    url: string
    doc?: string
    body?: unknown
    authorization?: string
  }[] = []
  let etag = 0
  let tombstonesAtBotsRead: string[] | undefined
  const restore = stubFetch(async (url, init) => {
    const method = (init?.method ?? "GET").toUpperCase()
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined
    const authorization = new Headers(init?.headers).get("Authorization") ?? undefined
    if (url.endsWith("/api/plugins/gots/info")) return json({ features: [] })
    if (url.endsWith("/api/plugins/gots/sync/members") && method === "DELETE") {
      calls.push({ method, url, body, authorization })
      return json({ members: [] })
    }
    const match = /\/api\/plugins\/gots\/sync\/docs\/([^?]+)/.exec(url)
    if (match) {
      const doc = decodeURIComponent(match[1])
      calls.push({ method, url, doc, body, authorization })
      if (doc === "bots" && method === "GET" && tombstonesAtBotsRead === undefined) {
        tombstonesAtBotsRead = (await db.tombstones.toArray()).map((one) => one.id).sort()
      }
      if (method === "GET") {
        const held = docs.get(doc)
        return held ? json(held) : new Response(null, { status: 404 })
      }
      if (method === "POST" || method === "PUT") {
        const next = `e${++etag}`
        docs.set(doc, { etag: next, data: body.data })
        return json({ etag: next })
      }
      if (method === "DELETE") return new Response(null, { status: 204 })
    }
    calls.push({ method, url, body, authorization })
    return json({}, 404)
  })
  return {
    calls,
    docs,
    botTombstones: () => tombstonesAtBotsRead,
    restore,
  }
}

test("an older plugin hides Hermes peers and External agents and never asks their routes", async () => {
  const host = "https://old-host.example.test:8642"
  const calls: string[] = []
  const restore = stubFetch(async (url) => {
    calls.push(url)
    if (url.endsWith("/info")) return json({ features: [] })
    return json({ error: "unexpected" }, 404)
  })
  try {
    await mount(<HostDetailPlace host={makeHost(host)} onBack={() => undefined} />, async () => {
      await settle()
      await settle()
      assert.ok(document.body.textContent?.includes("Bots on this host"))
      assert.ok(!document.body.textContent?.includes("Hermes peers"))
      assert.ok(!document.body.textContent?.includes("External agents"))
      assert.deepEqual(
        calls.filter((u) => !u.endsWith("/info")),
        [],
        "no peer or external-agent routes are called when features are absent",
      )
    })
  } finally {
    restore()
  }
})

test("the host's plugin version shows on one line, with the newer one in brackets", async () => {
  const host = "https://behind-host.example.test:8642"
  const restore = stubFetch(async (url) => {
    if (url.endsWith("/info")) return json({ version: "0.161.0", features: [] })
    if (url === PLUGIN_MANIFEST_URL)
      return new Response('name: gots\nversion: "0.162.0"\n', { status: 200 })
    return json({ error: "unexpected" }, 404)
  })
  try {
    await mount(<HostDetailPlace host={makeHost(host)} onBack={() => undefined} />, async () => {
      await until(
        () => document.body.textContent?.includes("0.161.0 · Update available (0.162.0)") === true,
        "the newer version is drawn",
      )
      const text = document.body.textContent ?? ""
      assert.ok(text.includes("Plugin version"))
    })
  } finally {
    restore()
  }
})

test("the host page names a Gots CLI host's own version, not the plugin's", async () => {
  const host = "http://100.64.0.2:8443"
  const asked: string[] = []
  const restore = stubFetch(async (url) => {
    asked.push(url)
    if (url.endsWith("/info")) return json({ version: "0.1.0", runtime: "claude", features: [] })
    if (url.endsWith("cli/package.json")) return json({ name: "@hermesgots/cli", version: "0.2.0" })
    if (url === PLUGIN_MANIFEST_URL)
      return new Response('name: gots\nversion: "0.180.1"\n', { status: 200 })
    return json({ error: "unexpected" }, 404)
  })
  const cliBot: Profile = { ...makeBot(host), runtime: "claude" }
  try {
    await mount(
      <HostDetailPlace host={{ url: host, bots: [cliBot] }} onBack={() => undefined} />,
      async () => {
        await until(
          () => document.body.textContent?.includes("0.1.0 · Update available (0.2.0)") === true,
          "the CLI's own newer version is drawn",
        )
        const text = document.body.textContent ?? ""
        assert.ok(text.includes("Gots version"), "the row names the CLI's version")
        assert.ok(!text.includes("Plugin version"), "the plugin's row is not drawn")
        assert.ok(!asked.includes(PLUGIN_MANIFEST_URL), "the plugin's manifest is never read")
      },
    )
  } finally {
    restore()
  }
})

test("a full plugin merges outbound and inbound agents, toggles peers with rollback, and revokes on delete", async () => {
  await saveSettings({ developer: true, openaiAnthropicAgents: true })
  const host = "https://full-host.example.test:8642"
  const calls: { method: string; url: string; body?: string }[] = []
  let failPeerToggle = true
  let peerEnabled = true

  const restore = stubFetch(async (url, init) => {
    const method = (init?.method ?? "GET").toUpperCase()
    const body = typeof init?.body === "string" ? init.body : undefined
    calls.push({ method, url, body })

    if (url.endsWith("/info")) {
      return json({ features: ["hermes_peers", "external_agents", "mcp_bridge", "agent_roster"] })
    }
    if (url.endsWith("/peers") && method === "GET") {
      return json({
        peers: [
          {
            name: "mac-mini",
            url: "https://mac-mini.ts.net:8642",
            key_set: true,
            enabled: peerEnabled,
            ...(peerEnabled ? { profiles: ["default", "ops"] } : {}),
          },
        ],
      })
    }
    if (url.endsWith("/peers") && method === "POST") {
      if (failPeerToggle) return json({ error: { message: "disk full" } }, 500)
      const parsed = JSON.parse(body ?? "{}") as { name: string; url: string; enabled?: boolean }
      peerEnabled = parsed.enabled !== false
      return json({
        peer: { name: parsed.name, url: parsed.url, key_set: true, enabled: peerEnabled },
      })
    }
    if (url.endsWith("/external-agents") && method === "GET") {
      return json({
        agents: [
          {
            id: "claude",
            name: "Claude",
            kind: "anthropic",
            url: "https://api.anthropic.com/v1/messages",
            api_key_env: "ANTHROPIC_API_KEY",
            model: "claude-sonnet-4-5",
            enabled: true,
          },
        ],
      })
    }
    if (url.endsWith("/peers/mcp/tokens") && method === "GET") {
      return json({ peers: [{ id: "claude", name: "Claude", created_at: 1 }] })
    }
    if (url.endsWith("/external-agents/claude") && method === "DELETE") {
      return json({ object: "gots.external_agent.deleted", id: "claude" })
    }
    if (url.endsWith("/peers/mcp/tokens/claude") && method === "DELETE") {
      return json({ object: "gots.mcp_bridge.peer.revoked", id: "claude" })
    }
    return json({}, 404)
  })

  try {
    await mount(<HostDetailPlace host={makeHost(host)} onBack={() => undefined} />, async () => {
      await settle()
      await settle()
      assert.ok(document.body.textContent?.includes("mac-mini"))
      assert.ok(document.body.textContent?.includes("Claude"))
      assert.ok(document.body.textContent?.includes("Two-way"))

      // Toggle peer off while host refuses -> rolls back to checked.
      const toggle = find('[role="switch"][aria-label="Enable mac-mini"]')
      assert.ok(toggle, "peer switch is rendered")
      assert.equal(toggle.getAttribute("aria-checked"), "true")
      await click(toggle)
      await settle()
      assert.equal(
        toggle.getAttribute("aria-checked"),
        "true",
        "failed toggle rolls back to true",
      )

      // Retry toggle when host accepts -> stays off, and a disabled row drops its Reaches line.
      failPeerToggle = false
      await click(toggle)
      await settle()
      assert.equal(toggle.getAttribute("aria-checked"), "false")
      assert.ok(
        !document.body.textContent?.includes("Reaches default, ops"),
        "a disabled peer row shows no Reaches line",
      )

      // Toggle back on -> the row reloads and shows the profiles its key reaches again.
      await click(toggle)
      await settle()
      assert.equal(toggle.getAttribute("aria-checked"), "true")
      assert.ok(
        document.body.textContent?.includes("Reaches default, ops"),
        "toggling a peer back on reloads its Reaches line",
      )

      // Open Claude -> Delete -> AskOnce Delete revokes both outbound and inbound.
      const claudeBtn = [...document.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Claude"),
      )
      assert.ok(claudeBtn, "Claude row is clickable")
      await click(claudeBtn)
      await settle()

      const delBtn = find('button[aria-label="Delete Claude"]')
      assert.ok(delBtn, "header Delete button is rendered")
      await click(delBtn)
      await settle()

      const confirmDel = [...document.querySelectorAll("button")].find(
        (b) => b.textContent?.trim() === "Delete",
      )
      assert.ok(confirmDel, "AskOnce Delete button is rendered")
      await click(confirmDel)
      await settle()

      assert.ok(
        calls.some((c) => c.method === "DELETE" && c.url.endsWith("/external-agents/claude")),
        "deleted outbound agent",
      )
      assert.ok(
        calls.some((c) => c.method === "DELETE" && c.url.endsWith("/peers/mcp/tokens/claude")),
        "revoked inbound MCP token",
      )
    })
  } finally {
    restore()
  }
})

test("the peer row lists the profiles its key reaches", async () => {
  const host = "https://profiles-host.example.test:8642"
  const restore = stubFetch(async (url, init) => {
    const method = (init?.method ?? "GET").toUpperCase()
    if (url.endsWith("/info")) return json({ features: ["hermes_peers"] })
    if (url.endsWith("/peers") && method === "GET") {
      return json({
        peers: [
          {
            name: "mac-mini",
            url: "https://mac-mini.ts.net:8642",
            key_set: true,
            enabled: true,
            profiles: ["default", "finance"],
          },
          { name: "bare-peer", url: "https://bare.ts.net:8642", key_set: true, enabled: true },
          {
            name: "empty-peer",
            url: "https://empty.ts.net:8642",
            key_set: true,
            enabled: true,
            profiles: [],
          },
        ],
      })
    }
    return json({}, 404)
  })

  try {
    await mount(<HostDetailPlace host={makeHost(host)} onBack={() => undefined} />, async () => {
      await settle()
      await settle()
      assert.ok(document.body.textContent?.includes("Reaches default, finance"))

      const bare = [...document.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("bare-peer"),
      )
      assert.ok(bare, "the peer row without a profiles answer is drawn")
      assert.ok(
        !bare.textContent?.includes("Reaches"),
        "a peer row with no profiles field draws no Reaches line",
      )

      const empty = [...document.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("empty-peer"),
      )
      assert.ok(empty, "the peer row with an empty profiles answer is drawn")
      assert.ok(empty.textContent?.includes("Reaches no profiles"))
    })
  } finally {
    restore()
  }
})

test("saving a peer refreshes its row and Reachable profiles from the host", async () => {
  const host = "https://save-peer-host.example.test:8642"
  let peerList = [
    {
      name: "mac-mini",
      url: "https://mac-mini.ts.net:8642",
      key_set: true,
      enabled: true,
      profiles: ["default", "ops"],
    },
  ]
  let peerListReads = 0
  const restore = stubFetch(async (url, init) => {
    const method = (init?.method ?? "GET").toUpperCase()
    if (url.endsWith("/info")) return json({ features: ["hermes_peers"] })
    if (url.endsWith("/peers") && method === "GET") {
      peerListReads += 1
      return json({ peers: peerList })
    }
    if (url.endsWith("/peers") && method === "POST") {
      const parsed = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as {
        name: string
        url: string
        key?: string
        enabled?: boolean
      }
      const profiles =
        parsed.name === "new-peer"
          ? ["new-profile"]
          : parsed.url.includes("new")
            ? ["finance"]
            : ["default", "ops"]
      peerList = [
        ...peerList.filter((peer) => peer.name !== parsed.name),
        {
          name: parsed.name,
          url: parsed.url,
          key_set: true,
          enabled: parsed.enabled !== false,
          profiles,
        },
      ]
      return json({
        peer: { name: parsed.name, url: parsed.url, key_set: true, enabled: parsed.enabled !== false },
      })
    }
    return json({}, 404)
  })

  try {
    await mount(<HostDetailPlace host={makeHost(host)} onBack={() => undefined} />, async () => {
      await until(
        () => Boolean(document.body.textContent?.includes("Reaches default, ops")),
        "the peer row loads its profiles",
      )

      const peerRow = [...document.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("mac-mini"),
      )
      assert.ok(peerRow, "the peer row is drawn")
      await click(peerRow)
      await until(() => Boolean(find("#peer-url")), "the peer editor opens")
      await typeInto(find("#peer-url"), "https://mac-mini-new.ts.net:8642")
      await typeInto(find("#peer-key"), "new-key-test")
      const readsBefore = peerListReads
      const save = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Save")
      await click(save ?? null)
      await until(
        () => document.body.textContent?.includes("Reaches finance") === true,
        "an edited peer's row shows the fresh Reachable profiles",
      )
      assert.ok(peerListReads > readsBefore, "saving a peer refreshes the peer list from the host")
      assert.ok(
        !document.body.textContent?.includes("Reaches default, ops"),
        "the old peer's stale Reachable text is gone",
      )

      const add = [...document.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Add Hermes peer"),
      )
      assert.ok(add, "Add Hermes peer is drawn")
      await click(add)
      await until(() => Boolean(find("#peer-name")), "the new peer editor opens")
      await typeInto(find("#peer-name"), "new-peer")
      await typeInto(find("#peer-url"), "https://new-peer.ts.net:8642")
      const saveNew = [...document.querySelectorAll("button")].find(
        (b) => b.textContent?.trim() === "Save",
      )
      await click(saveNew ?? null)
      await until(
        () => document.body.textContent?.includes("Reaches new-profile") === true,
        "a new peer draws its fresh Reachable profiles line",
      )
    })
  } finally {
    restore()
  }
})

const KIND_MENU_ROWS = '[role="menuitemradio"]'

function readHostStub(
  agents: unknown[],
  tokens: unknown[] = [],
): (url: string) => Promise<Response> {
  return async (url) => {
    if (url.endsWith("/info")) {
      return json({
        features: ["hermes_peers", "external_agents", "mcp_bridge", "agent_roster"],
      })
    }
    if (url.endsWith("/peers")) return json({ peers: [] })
    if (url.endsWith("/external-agents")) return json({ agents })
    if (url.endsWith("/peers/mcp/tokens")) return json({ peers: tokens })
    return json({}, 404)
  }
}

const API_AGENTS = [
  {
    id: "claude",
    name: "Claude",
    kind: "anthropic",
    url: "https://api.anthropic.com/v1/messages",
    enabled: true,
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    kind: "openai",
    url: "https://api.openai.com/v1/chat/completions",
    enabled: true,
  },
  { id: "relay", name: "Relay", kind: "a2a", url: "https://relay.example/a2a", enabled: true },
  { id: "docs", name: "Docs", kind: "mcp", url: "https://docs.example/mcp", enabled: true },
]

test("the host page hides OpenAI and Anthropic agents and offers only A2A and MCP while the switch is off", async () => {
  const host = "https://off-host.example.test:8642"
  const restore = stubFetch(readHostStub(API_AGENTS, [{ id: "inbound", name: "Inbound" }]))
  try {
    await mount(<HostDetailPlace host={makeHost(host)} onBack={() => undefined} />, async () => {
      await until(
        () => Boolean(document.body.textContent?.includes("External agents")),
        "the host page loads",
      )
      const text = document.body.textContent ?? ""
      assert.ok(text.includes("Relay"), "an A2A agent stays listed")
      assert.ok(text.includes("Docs"), "an MCP agent stays listed")
      assert.ok(text.includes("Inbound"), "an inbound MCP token stays listed")
      assert.ok(!text.includes("Claude"), "an OpenAI or Anthropic agent is hidden")
      assert.ok(!text.includes("ChatGPT"), "an OpenAI or Anthropic agent is hidden")

      const docs = [...document.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Docs"),
      )
      await click(docs ?? null)
      await until(
        () => Boolean(find('button[aria-label="Kind"]')?.textContent?.includes("MCP")),
        "an existing MCP agent opens its editor",
      )
      await click(find('button[aria-label="Back"]'))
      await until(
        () =>
          [...document.querySelectorAll("button")].some((b) =>
            b.textContent?.includes("Add external agent"),
          ),
        "Back returns to the host page",
      )

      const add = [...document.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Add external agent"),
      )
      await click(add ?? null)
      await until(() => Boolean(find('button[aria-label="Kind"]')), "the editor opens")
      assert.ok(
        find('button[aria-label="Kind"]')?.textContent?.includes("A2A"),
        "a new agent defaults to A2A",
      )
      assert.equal(
        find("#agent-name")?.getAttribute("placeholder"),
        "A2A agent",
        "the Name placeholder names A2A, not Claude",
      )
      assert.equal(
        find("#agent-url")?.getAttribute("placeholder"),
        "https://agent.example.com/.well-known/agent.json",
        "the URL placeholder names the A2A endpoint",
      )
      assert.equal(
        find("#agent-env")?.getAttribute("placeholder"),
        "AGENT_API_KEY",
        "the env placeholder names the generic key",
      )
      assert.equal(find("#agent-model"), null, "an A2A editor draws no Model field")
      await click(find('button[aria-label="Kind"]'))
      await until(() => document.querySelectorAll(KIND_MENU_ROWS).length > 0, "the Kind menu opens")
      const rows = [...document.querySelectorAll(KIND_MENU_ROWS)].map((row) =>
        row.textContent?.trim(),
      )
      assert.deepEqual(rows, ["A2A", "MCP"], "only A2A and MCP are offered")
    })
  } finally {
    restore()
  }
})

test("the host page shows OpenAI and Anthropic agents and all four kinds when the switch is on", async () => {
  await saveSettings({ developer: true, openaiAnthropicAgents: true })
  const host = "https://on-host.example.test:8642"
  const restore = stubFetch(readHostStub(API_AGENTS))
  try {
    await mount(<HostDetailPlace host={makeHost(host)} onBack={() => undefined} />, async () => {
      await until(
        () => Boolean(document.body.textContent?.includes("External agents")),
        "the host page loads",
      )
      const text = document.body.textContent ?? ""
      assert.ok(text.includes("Claude"), "an OpenAI or Anthropic agent returns")
      assert.ok(text.includes("ChatGPT"), "an OpenAI or Anthropic agent returns")
      assert.ok(text.includes("Relay"), "A2A stays listed")

      const add = [...document.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Add external agent"),
      )
      await click(add ?? null)
      await until(() => Boolean(find('button[aria-label="Kind"]')), "the editor opens")
      assert.ok(
        find('button[aria-label="Kind"]')?.textContent?.includes("Anthropic"),
        "a new agent defaults to Anthropic",
      )
      await click(find('button[aria-label="Kind"]'))
      await until(() => document.querySelectorAll(KIND_MENU_ROWS).length > 0, "the Kind menu opens")
      const rows = [...document.querySelectorAll(KIND_MENU_ROWS)].map((row) =>
        row.textContent?.trim(),
      )
      assert.deepEqual(rows, ["Anthropic", "OpenAI", "A2A", "MCP"], "all four kinds are offered")
    })
  } finally {
    restore()
  }
})

test("SettingsPage renders HostDetailPlace from hostUrl and delegates Back to the router", async () => {
  const host = "https://routed-host.example.test:8642"
  await db.profiles.clear()
  await db.profiles.put(makeBot(host, "routed-1", "Hermes"))
  const restore = stubFetch(async (url) => {
    if (url.endsWith("/info")) return json({ features: [] })
    return json({}, 404)
  })
  let backed = 0
  try {
    await mount(
      <SettingsPage
        section="hosts"
        hostUrl={host}
        onOpen={() => undefined}
        onBack={() => {
          backed += 1
        }}
      />,
      async () => {
        await settle()
        await settle()
        assert.ok(document.body.textContent?.includes("routed-host.example.test"))
        const backBtn = find('button[aria-label="Back"]')
        assert.ok(backBtn, "host page Back button is drawn")
        await click(backBtn)
        assert.equal(backed, 1, "Back delegates to router onBack instead of mutating local state")
      },
    )
  } finally {
    restore()
    await db.profiles.clear()
  }
})

test("the host page removes a host from the sync server", async () => {
  const host = "https://remove-host.example.test:8642"
  const label = "remove-host.example.test"
  const hostId = "host-remove"
  const removed: Profile[] = [
    {
      ...makeBot(host, "remove-default", "Hermes"),
      baseUrl: `${host}/v1`,
      hermesProfile: "default",
      hostId,
    },
    {
      ...makeBot(host, "remove-chef", "Chef"),
      baseUrl: `${host}/p/chef/v1`,
      hermesProfile: "chef",
      hostId,
    },
  ]
  const kept: Profile = {
    ...makeBot("https://keep-host.example.test:8642", "keep-other", "Other"),
    hostId: "host-other",
  }
  await clearHostTest()
  await db.profiles.bulkPut([...removed, kept])
  writeSyncServer({ url: host, key: "sync-key", group: "group-1" })
  const fake = fakeSyncHost()
  try {
    let backs = 0
    await mount(
      <HostDetailPlace
        host={{ url: host, bots: removed }}
        onBack={() => {
          backs += 1
        }}
      />,
      async () => {
        const menuButton = find('button[aria-label="Host options"]')
        assert.ok(menuButton, "the host page has a Host options button")
        await click(menuButton)
        await until(
          () =>
            [...document.querySelectorAll('[role="menuitem"]')].some(
              (row) => row.textContent?.trim() === "Delete host",
            ),
          "the host page menu holds Delete host",
        )
        const deleteHostRow = [...document.querySelectorAll('[role="menuitem"]')].find(
          (row) => row.textContent?.trim() === "Delete host",
        )
        await click(deleteHostRow ?? null)
        await until(() => Boolean(find('[role="alertdialog"]')), "Delete host asks once")
        const ask = find('[role="alertdialog"]')
        assert.equal(
          ask?.getAttribute("aria-label"),
          `Delete ${label}?`,
          "the question names the host",
        )
        assert.equal(
          document.querySelectorAll('[role="alertdialog"]').length,
          1,
          "the removal asks once",
        )
        assert.equal(
          await db.profiles.where("hostId").equals(hostId).count(),
          2,
          "nothing leaves before the answer",
        )
        const confirm = [...document.querySelectorAll('[role="alertdialog"] button')].find(
          (button) => button.textContent?.trim() === "Delete",
        )
        await click(confirm ?? null)
        await untilTrue(() => backs === 1, "the page returns to Hosts")
        await untilTrue(
          async () => (await db.profiles.where("hostId").equals(hostId).count()) === 0,
          "every bot row of the group is removed",
        )
        await untilTrue(() => {
          const remote = fake.docs.get("bots")?.data as
            | Record<string, { deleted?: boolean }>
            | undefined
          return remote?.["remove-default"]?.deleted === true && remote?.["remove-chef"]?.deleted === true
        }, "the sync pass writes both tombstones as deleted entries into the bots document")
        await untilTrue(
          () => readSyncServer() === null,
          "the sync-server record clears when it names this host",
        )

        assert.equal(await db.profiles.get(removed[0].id), undefined, "the default bot row is gone")
        assert.equal(await db.profiles.get(removed[1].id), undefined, "the named bot row is gone")
        assert.equal((await db.profiles.get(kept.id))?.name, "Other", "another host's bot stays")
        assert.deepEqual(
          fake.botTombstones(),
          ["bot:remove-chef", "bot:remove-default"],
          "the sync pass reads a bot:<id> tombstone for every row of the host",
        )
        const remote = fake.docs.get("bots")?.data as
          | Record<string, { deleted?: boolean; value?: { name?: string } }>
          | undefined
        assert.equal(remote?.["remove-default"]?.deleted, true)
        assert.equal(remote?.["remove-chef"]?.deleted, true)
        assert.equal(remote?.[kept.id]?.value?.name, "Other", "another host's bot stays in the document")
        assert.ok(
          fake.calls.some(
            (call) => call.method === "POST" && call.doc === "bots" && call.url.startsWith(host),
          ),
          "the tombstones are written to the sync server's bots document",
        )
        assert.equal(
          localStorage.getItem("gots-next:sync-server"),
          null,
          "the stored sync-server record is gone",
        )
        assert.ok(
          !fake.calls.some((call) => call.url.endsWith("/api/plugins/gots/sync/members")),
          "a sync-server host is not removed from a member route",
        )
        assert.equal(backs, 1, "the page returns to Hosts once")
      },
    )
  } finally {
    fake.restore()
    await clearHostTest()
  }
})

test("removing a member host deletes its sync member", async () => {
  const host = "https://member-host.example:8642"
  const syncUrl = "https://sync-server.example:8642"
  const hostId = "host-member"
  const removed: Profile[] = [
    {
      ...makeBot(host, "member-default", "Hermes"),
      baseUrl: `${host}/v1`,
      hermesProfile: "default",
      hostId,
    },
    {
      ...makeBot(host, "member-chef", "Chef"),
      baseUrl: `${host}/p/chef/v1`,
      hermesProfile: "chef",
      hostId,
    },
  ]
  const kept: Profile = {
    ...makeBot("https://keep-host.example.test:8642", "keep-other", "Other"),
    hostId: "host-other",
  }
  await clearHostTest()
  await db.profiles.bulkPut([...removed, kept])
  writeSyncServer({ url: syncUrl, key: "sync-key", group: "group-1" })
  const fake = fakeSyncHost()
  try {
    let backs = 0
    await mount(
      <HostDetailPlace
        host={{ url: host, bots: removed }}
        onBack={() => {
          backs += 1
        }}
      />,
      async () => {
        const menuButton = find('button[aria-label="Host options"]')
        assert.ok(menuButton, "the host page has a Host options button")
        await click(menuButton)
        await until(
          () =>
            [...document.querySelectorAll('[role="menuitem"]')].some(
              (row) => row.textContent?.trim() === "Delete host",
            ),
          "the host page menu holds Delete host",
        )
        const deleteHostRow = [...document.querySelectorAll('[role="menuitem"]')].find(
          (row) => row.textContent?.trim() === "Delete host",
        )
        await click(deleteHostRow ?? null)
        await until(() => Boolean(find('[role="alertdialog"]')), "Delete host asks once")
        const confirm = [...document.querySelectorAll('[role="alertdialog"] button')].find(
          (button) => button.textContent?.trim() === "Delete",
        )
        await click(confirm ?? null)
        await untilTrue(() => backs === 1, "the page returns to Hosts")
        await untilTrue(
          async () => (await db.profiles.where("hostId").equals(hostId).count()) === 0,
          "every bot row of the member host is removed",
        )
        await untilTrue(() => {
          const remote = fake.docs.get("bots")?.data as
            Record<string, { deleted?: boolean }> | undefined
          return (
            remote?.["member-default"]?.deleted === true &&
            remote?.["member-chef"]?.deleted === true
          )
        }, "the sync pass writes both tombstones as deleted entries into the bots document")

        assert.equal(await db.profiles.get(removed[0].id), undefined, "the default bot row is gone")
        assert.equal(await db.profiles.get(removed[1].id), undefined, "the named bot row is gone")
        assert.equal((await db.profiles.get(kept.id))?.name, "Other", "another host's bot stays")
        assert.deepEqual(
          fake.botTombstones(),
          ["bot:member-chef", "bot:member-default"],
          "the sync pass reads a bot:<id> tombstone for every row of the host",
        )
        const remote = fake.docs.get("bots")?.data as
          Record<string, { deleted?: boolean; value?: { name?: string } }> | undefined
        assert.equal(remote?.["member-default"]?.deleted, true)
        assert.equal(remote?.["member-chef"]?.deleted, true)
        assert.equal(
          remote?.[kept.id]?.value?.name,
          "Other",
          "another host's bot stays in the document",
        )
        assert.ok(
          fake.calls.some(
            (call) => call.method === "POST" && call.doc === "bots" && call.url.startsWith(syncUrl),
          ),
          "the tombstones are written to the sync server's bots document",
        )
        const memberCalls = fake.calls.filter(
          (call) => call.method === "DELETE" && call.url.endsWith("/api/plugins/gots/sync/members"),
        )
        assert.equal(memberCalls.length, 1, "one member removal call is sent for the host")
        assert.equal(
          memberCalls[0].url,
          `${syncUrl}/api/plugins/gots/sync/members`,
          "the member route is on the sync server",
        )
        assert.equal(
          memberCalls[0].authorization,
          "Bearer sync-key",
          "the call carries the sync server's Bearer key",
        )
        assert.deepEqual(
          memberCalls[0].body,
          { group: "group-1", hostId },
          "the call carries the sync group and host id",
        )
        assert.deepEqual(
          readSyncServer(),
          { url: syncUrl, key: "sync-key", group: "group-1" },
          "another host's sync-server record stays",
        )
        assert.equal(backs, 1, "the page returns to Hosts once")
      },
    )
  } finally {
    fake.restore()
    await clearHostTest()
  }
})

test("the host address editor writes every row", async () => {
  const host = "https://old.example"
  const newHost = "https://new.example"
  const hostId = "host-address"
  const defaultId = "host:https://old.example"
  const chefId = "host:https://old.example/p/chef"
  const defaultBot: Profile = {
    ...makeBot(host, defaultId, "Hermes"),
    baseUrl: `${host}/v1`,
    apiKey: "default-key",
    hermesProfile: "default",
    hostId,
  }
  const chefBot: Profile = {
    ...makeBot(host, chefId, "Chef"),
    baseUrl: `${host}/p/chef/v1`,
    apiKey: "chef-key",
    hermesProfile: "chef",
    hostId,
  }
  await clearHostTest()
  await db.profiles.bulkPut([defaultBot, chefBot])
  const otherHost = "https://other.example"
  const at = Date.now()
  const oldAnswerRow = (host: string, item: string) => ({
    key: answerKey(host, "meetings", item),
    host,
    kind: "meetings",
    item,
    body: { item },
    size: 12,
    at,
    usedAt: at,
  })
  const oldMediaRow = (server: string, path: string) => ({
    key: mediaKey(server, path),
    blob: new Blob(["old"], { type: "image/png" }),
    type: "image/png",
    size: 3,
    at,
  })
  await db.hostAnswers.bulkPut([
    oldAnswerRow(`${host}/v1`, "default"),
    oldAnswerRow(`${host}/p/chef/v1`, "chef"),
    oldAnswerRow(`${otherHost}/v1`, "other"),
  ])
  await db.mediaCache.bulkPut([
    oldMediaRow(`${host}/v1`, "face/hermes"),
    oldMediaRow(`${host}/p/chef/v1`, "face/chef"),
    oldMediaRow(`${otherHost}/v1`, "face/other"),
  ])
  writeSyncServer({ url: host, key: "sync-key", group: "group-1" })
  const restore = stubFetch(async (url) => {
    if (url.endsWith("/api/plugins/gots/info")) return json({ features: [] })
    return json({}, 404)
  })
  try {
    await mount(
      <SettingsPage
        section="hosts"
        hostUrl={host}
        onOpen={() => undefined}
        onBack={() => undefined}
      />,
      async () => {
        await until(
          () => Boolean(document.body.textContent?.includes("Bots on this host")),
          "the host page loads",
        )
        const addressRow = [...document.querySelectorAll("button")].find((button) =>
          button.textContent?.includes("Address"),
        )
        assert.ok(addressRow, "the host page has an Address row")
        await click(addressRow)
        await until(
          () => [...document.querySelectorAll("input")].some((input) => input.value === host),
          "the address editor opens with the current address",
        )
        const field = [...document.querySelectorAll("input")].find((input) => input.value === host)
        await typeInto(field ?? null, newHost)
        const save = [...document.querySelectorAll("button")].find(
          (button) => button.textContent?.trim() === "Save",
        )
        await click(save ?? null)
        await untilTrue(
          async () =>
            (await db.profiles.get(defaultId))?.baseUrl === `${newHost}/v1` &&
            (await db.profiles.get(chefId))?.baseUrl === `${newHost}/p/chef/v1`,
          "every row of the host moves to the new address",
        )

        const rows = await db.profiles.toArray()
        assert.deepEqual(
          rows.map((row) => row.id).sort(),
          [chefId, defaultId].sort(),
          "the row ids stay the same",
        )
        const movedDefault = await db.profiles.get(defaultId)
        const movedChef = await db.profiles.get(chefId)
        assert.equal(movedDefault?.baseUrl, `${newHost}/v1`, "the default profile keeps /v1")
        assert.equal(
          movedChef?.baseUrl,
          `${newHost}/p/chef/v1`,
          "the named profile keeps its /p/chef/v1 path",
        )
        assert.equal(movedDefault?.apiKey, "default-key", "the default row keeps its key")
        assert.equal(movedChef?.apiKey, "chef-key", "the named row keeps its key")
        await untilTrue(
          () => readSyncServer()?.url === newHost,
          "the sync-server record moves to the new address",
        )
        assert.deepEqual(
          readSyncServer(),
          { url: newHost, key: "sync-key", group: "group-1" },
          "the sync-server record keeps its key and group",
        )
        await untilTrue(
          async () =>
            (await db.hostAnswers.toArray()).every((row) => !row.host.startsWith(host)),
          "host answers under the old addresses are forgotten",
        )
        await untilTrue(
          async () => (await db.mediaCache.toArray()).every((row) => !row.key.startsWith(host)),
          "media under the old addresses is forgotten",
        )
        assert.deepEqual(
          (await db.hostAnswers.toArray()).map((row) => row.host),
          [`${otherHost}/v1`],
          "another host's cached answers stay",
        )
        assert.deepEqual(
          (await db.mediaCache.toArray()).map((row) => row.key),
          [mediaKey(`${otherHost}/v1`, "face/other")],
          "another host's cached media stays",
        )
        await untilTrue(
          () => Boolean(find(`[data-host="${newHost}"]`)),
          "the page lands on the Hosts list at the new address",
        )
        assert.ok(document.body.textContent?.includes("Linked hosts"), "the Hosts list is drawn")
      },
    )
  } finally {
    restore()
    await clearHostTest()
  }
})

test("the host page names its connection", async () => {
  const host = "https://connection-host.example.test:8642"
  const bot = makeBot(host)
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  const encoder = new TextEncoder()
  const restore = stubFetch(async (url) => {
    const path = new URL(url).pathname
    if (path === "/api/plugins/gots/info") return json({ features: ["host_events"] })
    if (path === "/api/plugins/gots/host/events") {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          streams.push(controller)
          controller.enqueue(
            encoder.encode(
              `event: hello\ndata: ${JSON.stringify({
                profiles: ["default"],
                cursors: { default: 1 },
                since: "first-token",
              })}\n\n`,
            ),
          )
        },
      })
      return new Response(body, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      })
    }
    return json({}, 404)
  })
  const release = watchHostStream([bot])
  try {
    await mount(
      <HostDetailPlace host={{ url: host, bots: [bot] }} onBack={() => undefined} />,
      async () => {
        await until(
          () => document.body.textContent?.includes("Stream (Stream open)") === true,
          "the Connection row names the open stream",
        )
        const gots = [...document.querySelectorAll("section")].find(
          (section) => section.querySelector("h3")?.textContent === "Gots",
        )
        assert.ok(gots?.textContent?.includes("Connection"), "the Gots card has a Connection row")
        assert.ok(
          gots?.textContent?.includes("Stream (Stream open)"),
          "the Connection row says Stream with Stream open",
        )
        await act(async () => {
          window.dispatchEvent(new Event("offline"))
        })
        await until(
          () => document.body.textContent?.includes("Polling (Device is offline)") === true,
          "the Connection row names why it polls",
        )
      },
    )
  } finally {
    await act(async () => {
      window.dispatchEvent(new Event("online"))
    })
    release()
    restore()
    for (const controller of streams) {
      try {
        controller.close()
      } catch {
        // Already closed by the aborted reader.
      }
    }
  }
})

test("the host API key editor writes the rows that share the key", async () => {
  const host = "https://key-host.example"
  const hostId = "host-key"
  const defaultId = "host:https://key-host.example"
  const chefId = "host:https://key-host.example/p/chef"
  const scoutId = "host:https://key-host.example/p/scout"
  const defaultBot: Profile = {
    ...makeBot(host, defaultId, "Hermes"),
    baseUrl: `${host}/v1`,
    apiKey: "shared-key",
    hermesProfile: "default",
    hostId,
  }
  const chefBot: Profile = {
    ...makeBot(host, chefId, "Chef"),
    baseUrl: `${host}/p/chef/v1`,
    apiKey: "chef-key",
    hermesProfile: "chef",
    hostId,
  }
  const scoutBot: Profile = {
    ...makeBot(host, scoutId, "Scout"),
    baseUrl: `${host}/p/scout/v1`,
    apiKey: "shared-key",
    hermesProfile: "scout",
    hostId,
  }
  await clearHostTest()
  await db.profiles.bulkPut([defaultBot, chefBot, scoutBot])
  writeSyncServer({ url: host, key: "shared-key", group: "group-key" })
  const restore = stubFetch(async (url) => {
    if (url.endsWith("/api/plugins/gots/info")) return json({ features: [] })
    return json({}, 404)
  })
  try {
    await mount(
      <SettingsPage
        section="hosts"
        hostUrl={host}
        onOpen={() => undefined}
        onBack={() => undefined}
      />,
      async () => {
        await until(
          () => Boolean(document.body.textContent?.includes("Bots on this host")),
          "the host page loads",
        )
        const keyRow = [...document.querySelectorAll("button")].find((button) =>
          button.textContent?.includes("API key"),
        )
        assert.ok(keyRow, "the host page has an API key row")
        assert.ok(keyRow.textContent?.includes("••••••••"), "a set key reads as masked")
        await click(keyRow)
        await until(
          () =>
            Boolean(document.body.textContent?.includes("Host connection")) &&
            Boolean(find("#host-api-key")),
          "the host connection editor opens with an API key field",
        )
        const addressField = find("#host-address")
        assert.equal(
          addressField instanceof HTMLInputElement ? addressField.value : undefined,
          host,
          "the connection editor opens with the current address",
        )
        await typeInto(find("#host-api-key"), "rotated-key")
        const save = [...document.querySelectorAll("button")].find(
          (button) => button.textContent?.trim() === "Save",
        )
        await click(save ?? null)
        await untilTrue(
          async () =>
            (await db.profiles.get(defaultId))?.apiKey === "rotated-key" &&
            (await db.profiles.get(scoutId))?.apiKey === "rotated-key",
          "rows sharing the host key move to the new key",
        )
        assert.equal(
          (await db.profiles.get(chefId))?.apiKey,
          "chef-key",
          "the named profile keeps its own key",
        )
        assert.equal(
          (await db.profiles.get(defaultId))?.baseUrl,
          `${host}/v1`,
          "the address stays the same",
        )
        assert.equal(
          (await db.profiles.get(chefId))?.baseUrl,
          `${host}/p/chef/v1`,
          "the named profile's address stays the same",
        )
        assert.deepEqual(
          readSyncServer(),
          { url: host, key: "rotated-key", group: "group-key" },
          "the sync-server record keeps its url and group and moves its key",
        )
      },
    )
  } finally {
    restore()
    await clearHostTest()
  }
})
