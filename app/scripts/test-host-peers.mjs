/**
 * Host-level Hermes peer mesh rules: URL normalization and deduplicating bots on the same
 * physical host into one LinkedHost entry with unique peer slugs.
 */
import assert from "node:assert/strict"
import test from "node:test"

import { botsLine, distinctHosts, hostGroups, hostOriginUrl } from "../src/lib/host-peers-pure.ts"

test("hostOriginUrl strips /v1, /p/<profile>, query, fragment, and trailing slashes", () => {
  assert.equal(hostOriginUrl("https://mac.tail.ts.net:8642/v1"), "https://mac.tail.ts.net:8642")
  assert.equal(
    hostOriginUrl("https://mac.tail.ts.net:8642/p/reviewer/v1/?x=1#top"),
    "https://mac.tail.ts.net:8642",
  )
  assert.equal(hostOriginUrl("http://127.0.0.1:8642/p/work"), "http://127.0.0.1:8642")
  assert.equal(hostOriginUrl("  https://box.local/// "), "https://box.local")
})

test("distinctHosts deduplicates bots on the same host and prefers the launch profile", () => {
  const hosts = distinctHosts([
    {
      name: "Reviewer",
      baseUrl: "https://mac.tail.ts.net:8642/p/reviewer/v1",
      apiKey: "rev-key",
      hostId: "host-mac",
    },
    {
      name: "Main",
      baseUrl: "https://mac.tail.ts.net:8642/v1",
      apiKey: "main-key",
      hostId: "host-mac",
    },
    {
      name: "Linux Box",
      baseUrl: "https://linux.tail.ts.net:8642/v1",
      apiKey: "linux-key",
      hostId: "host-linux",
    },
    {
      name: "Disabled Bot",
      baseUrl: "https://old.tail.ts.net:8642/v1",
      apiKey: "old-key",
      disabled: true,
    },
  ])

  assert.equal(hosts.length, 2)
  assert.equal(hosts[0].label, "linux.tail.ts.net")
  assert.equal(hosts[0].slug, "linux.tail.ts.net")

  assert.equal(hosts[1].label, "mac.tail.ts.net")
  assert.equal(hosts[1].slug, "mac.tail.ts.net")
  assert.equal(hosts[1].config.apiKey, "main-key")
  assert.equal(hosts[1].url, "https://mac.tail.ts.net:8642")
})

test("distinctHosts disambiguates colliding slugs when two hosts share a hostname on different ports", () => {
  const hosts = distinctHosts([
    { name: "Local A", baseUrl: "http://127.0.0.1:8642/v1", apiKey: "a" },
    { name: "Local B", baseUrl: "http://127.0.0.1:8643/v1", apiKey: "b" },
  ])

  assert.equal(hosts.length, 2)
  const slugs = new Set(hosts.map((h) => h.slug))
  assert.equal(slugs.size, 2)
  assert.ok(slugs.has("127.0.0.1"))
  assert.ok(slugs.has("127.0.0.1-2"))
})

test("hostGroups lists every host, disabled bots included, keyed by hostId or root URL", () => {
  const groups = hostGroups([
    {
      id: "a",
      name: "Main",
      baseUrl: "https://mac.tail.ts.net:8642/v1",
      apiKey: "k",
      hostId: "h1",
    },
    {
      id: "b",
      name: "Coder",
      baseUrl: "https://mac.tail.ts.net:8642/p/coder/v1",
      apiKey: "k2",
      hostId: "h1",
      disabled: true,
    },
    { id: "c", name: "Hand", baseUrl: "https://Box.local/v1", apiKey: "k3" },
    { id: "d", name: "Nowhere", baseUrl: "  ", apiKey: "" },
  ])
  assert.deepEqual(
    groups.map((g) => [g.key, g.label, g.linked, g.bots.map((b) => b.id)]),
    [
      ["box.local", "box.local", false, ["c"]],
      ["h1", "mac.tail.ts.net", true, ["b", "a"]],
    ],
  )
})

test("botsLine counts a host's bots, and says how many are on when some are off", () => {
  assert.equal(botsLine([{}]), "1 bot")
  assert.equal(botsLine([{}, {}]), "2 bots")
  assert.equal(botsLine([{}, { disabled: true }, {}]), "2 of 3 bots on")
})

test("a host's Settings key and its mesh id are one string, and a disconnect can reach a host switched off", () => {
  const profiles = [
    { id: "a", name: "Hand", baseUrl: "https://Box.local:8642/v1", apiKey: "k" },
    { id: "b", name: "Off", baseUrl: "https://off.local/v1", apiKey: "k2", disabled: true },
  ]
  const group = hostGroups(profiles).find((g) => g.label === "box.local")
  assert.ok(group)
  assert.equal(distinctHosts(profiles)[0].id, group.key, "one identity for both")
  assert.deepEqual(
    distinctHosts(profiles).map((h) => h.label),
    ["box.local"],
    "connecting joins the hosts with a bot on",
  )
  assert.deepEqual(
    distinctHosts(profiles, { includeDisabled: true }).map((h) => h.label),
    ["box.local", "off.local"],
    "disconnecting reaches every host",
  )
})
