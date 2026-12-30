import assert from "node:assert/strict"
import test from "node:test"

import {
  modifyHostKey,
  orphanHostAddresses,
  rewriteHostAddress,
} from "../src/lib/host-rules.ts"

const oldHost = "https://old.example"
const newHost = "https://new.example"
const group = {
  url: oldHost,
  bots: [
    { id: "host:https://old.example", baseUrl: `${oldHost}/v1` },
    { id: "host:https://old.example/p/chef", baseUrl: `${oldHost}/p/chef/v1` },
  ],
}

test("a host rewrite moves every row to the new origin and keeps its path and id", () => {
  const rewritten = rewriteHostAddress(group, newHost, null)
  assert.equal(rewritten?.url, newHost, "the host address is the normalised new one")
  assert.deepEqual(
    rewritten?.rows,
    [
      { id: "host:https://old.example", baseUrl: `${newHost}/v1` },
      { id: "host:https://old.example/p/chef", baseUrl: `${newHost}/p/chef/v1` },
    ],
    "each row keeps its id and /v1 or /p/<slug>/v1 path under the new origin",
  )
})

test("a sync-server record naming the old host moves and keeps its key and group", () => {
  const rewritten = rewriteHostAddress(group, newHost, {
    url: oldHost,
    key: "sync-key",
    group: "group-1",
  })
  assert.deepEqual(
    rewritten?.server,
    { url: newHost, key: "sync-key", group: "group-1" },
    "the sync-server record follows the host and keeps its key and group",
  )
})

test("a sync-server record naming another host stays put", () => {
  const server = { url: "https://other.example", key: "other-key", group: "group-1" }
  const rewritten = rewriteHostAddress(group, newHost, server)
  assert.deepEqual(rewritten?.server, server, "another host's sync-server record is untouched")
})

test("an invalid address rewrites nothing", () => {
  assert.equal(rewriteHostAddress(group, "ftp://bad.example", null), undefined)
})

const keyGroup = {
  url: oldHost,
  bots: [
    { id: "host:https://old.example", apiKey: "shared-key" },
    { id: "host:https://old.example/p/chef", apiKey: "chef-key" },
    { id: "host:https://old.example/p/scout", apiKey: "shared-key" },
  ],
}

test("a key rewrite changes the rows sharing the host key and leaves a named profile's own key", () => {
  assert.deepEqual(
    modifyHostKey(keyGroup, "rotated-key", "shared-key"),
    [
      { id: "host:https://old.example", apiKey: "rotated-key" },
      { id: "host:https://old.example/p/scout", apiKey: "rotated-key" },
    ],
    "rows holding the shared key take the new key while the named row keeps its own",
  )
})

test("a key rewrite with no old key writes every row", () => {
  assert.deepEqual(
    modifyHostKey(keyGroup, "rotated-key", ""),
    [
      { id: "host:https://old.example", apiKey: "rotated-key" },
      { id: "host:https://old.example/p/chef", apiKey: "rotated-key" },
      { id: "host:https://old.example/p/scout", apiKey: "rotated-key" },
    ],
    "every row takes the new key when no row holds an old key",
  )
})

test("a blank new key changes no row", () => {
  assert.deepEqual(modifyHostKey(keyGroup, "   ", "shared-key"), [])
})

test("orphan addresses exclude one a remaining row still uses", () => {
  assert.deepEqual(
    orphanHostAddresses(
      [`${oldHost}/v1`, `${oldHost}/p/chef/v1`, `${oldHost}/p/chef/v1`],
      [`${newHost}/v1`, `${oldHost}/p/chef/v1`],
    ),
    [`${oldHost}/v1`],
    "an old address another row still uses is not forgotten",
  )
})
