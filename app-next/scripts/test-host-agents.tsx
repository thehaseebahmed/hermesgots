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

import { db, type Profile } from "@/lib/db"
import { saveSettings } from "@/lib/device-settings"
import type { LinkedHostSummary } from "@/lib/linked-hosts"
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

  const restore = stubFetch(async (url, init) => {
    const method = (init?.method ?? "GET").toUpperCase()
    const body = typeof init?.body === "string" ? init.body : undefined
    calls.push({ method, url, body })

    if (url.endsWith("/info")) {
      return json({ features: ["hermes_peers", "external_agents", "mcp_bridge", "agent_roster"] })
    }
    if (url.endsWith("/peers") && method === "GET") {
      return json({
        peers: [{ name: "mac-mini", url: "https://mac-mini.ts.net:8642", key_set: true, enabled: true }],
      })
    }
    if (url.endsWith("/peers") && method === "POST") {
      if (failPeerToggle) return json({ error: { message: "disk full" } }, 500)
      const parsed = JSON.parse(body ?? "{}") as { name: string; url: string; enabled?: boolean }
      return json({
        peer: { name: parsed.name, url: parsed.url, key_set: true, enabled: parsed.enabled !== false },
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

      // Retry toggle when host accepts -> stays off.
      failPeerToggle = false
      await click(toggle)
      await settle()
      assert.equal(toggle.getAttribute("aria-checked"), "false")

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
