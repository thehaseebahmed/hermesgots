/**
 * What the composer's `@` menu offers across linked hosts: every enabled bot the device holds,
 * from this bot's host as `bot` mentions and from another linked host as its Hermes peer's
 * mention, in place of the peer's hostname row. A peer with no known bots keeps its row.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { pickToken } from "@/chat-next/pick-token"
import { db, type Profile } from "@/lib/db"
import { saveSettings } from "@/lib/device-settings"
import type { RosterAgent } from "@/lib/host-agents"
import { usePicks } from "@/screens/use-picks"
import { mount, settle } from "./component-kit"

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } })

const alpha = "https://alpha.example.test:8642"
const beta = "https://beta.example.test:8642"

const now = Date.now()

function bot(
  id: string,
  name: string,
  baseUrl: string,
  hostId: string,
  hermesProfile?: string,
): Profile {
  return {
    id,
    name,
    baseUrl,
    apiKey: "k",
    model: "hermes-agent",
    botId: "bubble",
    hostId,
    ...(hermesProfile ? { hermesProfile } : {}),
    createdAt: now,
    updatedAt: now,
  }
}

/** The live roster shape: every peer named by its host, plus one external agent. */
const roster: RosterAgent[] = [
  { id: "alpha.example.test", name: "alpha.example.test", kind: "peer", host: "alpha.example.test" },
  { id: "beta.example.test", name: "beta.example.test", kind: "peer", host: "beta.example.test" },
  { id: "gamma.example.test", name: "gamma.example.test", kind: "peer", host: "gamma.example.test" },
  { id: "claude", name: "Claude", kind: "external", transport: "anthropic" },
]

const bots: Profile[] = [
  bot(`host:${alpha}`, "gotsfather", `${alpha}/v1`, "host-a"),
  bot(`host:${beta}`, "hermes", `${beta}/v1`, "host-b"),
  bot(`host:${beta}/p/lobster`, "lobster", `${beta}/p/lobster/v1`, "host-b"),
  bot(`host:${beta}/p/finance`, "finance", `${beta}/p/finance/v1`, "host-b", "finance"),
  bot(`host:${beta}/p/ops`, "ops", `${beta}/p/ops/v1`, "host-b"),
]

function stubbedFetch() {
  const original = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
    if (url.endsWith("/info")) return json({ features: ["agent_roster"] })
    if (url.endsWith("/agents")) return json({ agents: roster })
    return json({}, 404)
  }) as typeof fetch
  return () => {
    globalThis.fetch = original
  }
}

function Probe({ botId }: { botId: string }) {
  const { picks } = usePicks(botId, { server: "https://h.example", key: "k" }, pickToken("@"))
  return (
    <ul>
      {(picks?.items ?? []).map((item) => (
        <li
          key={item.key}
          role="option"
          data-name={item.name}
          data-sub={item.sub}
          data-kind={item.mention?.kind}
          data-id={item.mention?.id}
        >
          {item.name}
        </li>
      ))}
    </ul>
  )
}

function options() {
  return [...document.querySelectorAll('[role="option"]')].map((row) => ({
    name: row.getAttribute("data-name") ?? "",
    sub: row.getAttribute("data-sub") ?? "",
    kind: row.getAttribute("data-kind") ?? "",
    id: row.getAttribute("data-id") ?? "",
  }))
}

function offered(name: string) {
  return options().find((one) => one.name === name)
}

test("the @ menu offers another host's bots in place of its host row", async () => {
  await db.profiles.clear()
  await saveSettings({ developer: true, openaiAnthropicAgents: true })
  await db.profiles.bulkPut(bots)
  const restore = stubbedFetch()
  try {
    await mount(<Probe botId={`host:${alpha}`} />, async () => {
      await settle()
      assert.equal(offered("gotsfather"), undefined, "the bot you are already in is not offered")
      assert.equal(offered("alpha.example.test"), undefined, "its own host row is not offered")
      assert.equal(offered("beta.example.test"), undefined, "the other host's row yields to its bots")

      assert.deepEqual(offered("hermes"), {
        name: "hermes",
        sub: "Bot · beta.example.test",
        kind: "peer",
        id: "beta.example.test",
      })
      assert.deepEqual(offered("lobster"), {
        name: "lobster",
        sub: "Bot · beta.example.test",
        kind: "peer",
        id: "beta.example.test/lobster",
      })
      assert.deepEqual(offered("finance"), {
        name: "finance",
        sub: "Bot · beta.example.test",
        kind: "peer",
        id: "beta.example.test/finance",
      })
      assert.deepEqual(offered("gamma.example.test"), {
        name: "gamma.example.test",
        sub: "gamma.example.test · Hermes peer",
        kind: "peer",
        id: "gamma.example.test",
      })
      assert.deepEqual(offered("Claude"), {
        name: "Claude",
        sub: "External · Anthropic",
        kind: "external",
        id: "claude",
      })
    })
  } finally {
    restore()
    await db.profiles.clear()
    await db.settings.clear()
  }
})

test("the @ menu offers this host's other bots without hermesProfile", async () => {
  await db.profiles.clear()
  await saveSettings({ developer: true, openaiAnthropicAgents: true })
  await db.profiles.bulkPut(bots)
  const restore = stubbedFetch()
  try {
    await mount(<Probe botId={`host:${beta}`} />, async () => {
      await settle()
      assert.deepEqual(offered("lobster"), {
        name: "lobster",
        sub: "Bot",
        kind: "bot",
        id: "lobster",
      })
      assert.deepEqual(offered("ops"), {
        name: "ops",
        sub: "Bot",
        kind: "bot",
        id: "ops",
      })
      assert.deepEqual(offered("gotsfather"), {
        name: "gotsfather",
        sub: "Bot · alpha.example.test",
        kind: "peer",
        id: "alpha.example.test",
      })
      assert.equal(offered("hermes"), undefined, "the bot you are already in is not offered")
      assert.equal(offered("beta.example.test"), undefined, "its own host row is not offered")
      assert.equal(offered("alpha.example.test"), undefined, "the other host's row yields to its bots")
      assert.ok(offered("gamma.example.test"), "a peer with no known bots keeps its row")
      assert.ok(offered("Claude"), "an external agent stays offered")
    })
  } finally {
    restore()
    await db.profiles.clear()
    await db.settings.clear()
  }
})
