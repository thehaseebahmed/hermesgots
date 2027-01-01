import assert from "node:assert/strict"
import test from "node:test"

import { buildBoard, cleanDays, cleanProviders, handleCommunity, modelName } from "../netlify/lib/community.ts"
import { stampGithubIdOnSignup, verifiedGithubIdFromMetadata } from "../netlify/lib/identity-events.ts"
import {
  CATALOG_RETRY_MS,
  CATALOG_TTL_MS,
  MODELS_DEV_URL,
  catalogFrom,
  fetchModelsDev,
  knownCatalog,
  modelKey,
  modelKeys,
} from "../netlify/lib/models-dev.ts"
import { memoryStore } from "./netlify-store.mjs"

const NOW = Date.UTC(2026, 9, 15, 12)
const counts = (n) => ({ input: n, output: n, cacheWrite: 0, cacheRead: 0, calls: 1 })

function setup() {
  const store = memoryStore()
  const registry = memoryStore()
  return { store, registry }
}

async function call(env, caller, method, route, body, github = async () => "octocat", githubHas = async () => false) {
  const req = new Request(`https://x.test/api?route=${route}`, {
    method,
    body: body ? JSON.stringify(body) : undefined,
  })
  const res = await handleCommunity(req, {
    ...env,
    caller,
    github,
    githubHas,
    now: NOW,
  })
  return { status: res.status, body: await res.json() }
}

const user = {
  kind: "user",
  userId: "u1",
  provider: "github",
  githubId: "583231",
}
/** A Google sign-in: a picture from Google, which names no account the board may show. */
const google = {
  kind: "user",
  userId: "g2",
  provider: "google",
}
/**
 * The same account reached by its other sign-in: Netlify keeps a user per provider, and
 * `netlify/lib/accounts.ts` is what hands the function the one account id, so a GitHub sign-in lands
 * here as the Google account's id with GitHub's provider and server-managed githubId (ADR 0207).
 */
const githubSame = { ...user, userId: "g2" }

async function hostToken(env) {
  const token = "mh_abc"
  const hash = Buffer.from(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
  ).toString("hex")
  env.registry.data.set(`host_credentials/${hash}`, { userId: "u1", hostId: "h1" })
  env.registry.data.set("users/u1/hosts/h1", { tokenHash: hash, createdAt: NOW })
  return { kind: "host", token }
}

test("model names are normalised and junk is refused", () => {
  assert.equal(modelName("Anthropic/Claude-Opus-5-5"), "claude-opus-5-5")
  assert.equal(modelName("../../etc"), "etc")
  assert.equal(modelName("bad name!"), null)
  assert.equal(modelName(5), null)
})

test("cleanDays drops old, future and absurd days", () => {
  const out = cleanDays(
    {
      "2026-10-15": { "claude-x": { auto: counts(10) } },
      "2026-10-20": { "claude-x": { auto: counts(10) } },
      "2025-01-01": { "claude-x": { auto: counts(10) } },
      "2026-10-14": { "claude-x": { auto: counts(3_000_000_000) } },
    },
    NOW,
  )
  assert.deepEqual(Object.keys(out.days), ["2026-10-15"])
  assert.deepEqual(out.heldBack, ["2026-10-14"])
  assert.equal(cleanDays("nope", NOW), null)
})

test("join derives the username, report needs a joined account, leave deletes everything", async () => {
  const env = setup()
  const host = await hostToken(env)
  assert.equal((await call(env, host, "GET", "community")).body.enabled, false)
  assert.equal(
    (await call(env, host, "POST", "report", { days: { "2026-10-15": {} } })).status,
    403,
  )

  const joined = await call(env, user, "POST", "join")
  assert.deepEqual(joined.body, {
    joined: true,
    login: "octocat",
    via: "github",
    // The login GitHub proved is kept, so the name could be shown as it again (ADR 0208).
    github: "octocat",
    totals: { today: 0, week: 0, month: 0 },
  })
  assert.equal((await call(env, host, "GET", "community")).body.enabled, true)

  const report = await call(env, host, "POST", "report", {
    days: { "2026-10-15": { "Anthropic/Claude-Opus-5-5": { plan: counts(100), auto: counts(300) } } },
    providers: { "2026-10-15": { openrouter: { "Anthropic/Claude-Opus-5-5": 800 } } },
  })
  assert.equal(report.status, 200)
  const again = await call(env, host, "POST", "report", { days: {} })
  assert.equal(again.status, 429)
  // The gap is the report row's own `at`: no separate key writes or reads it.
  assert.equal(env.registry.data.get("community/reports/u1/h1").at, NOW)
  assert.equal(env.registry.data.has("community/gap/h1"), false)

  const board = await call(env, null, "GET", "board")
  assert.equal(board.status, 200)
  assert.equal(board.body.periods.today.tokens[0].login, "octocat")
  assert.equal(board.body.periods.today.tokens[0].total, 800)
  assert.equal(board.body.periods.today.models[0].model, "claude-opus-5-5")
  assert.equal(board.body.periods.today.models[0].modes.plan, 200)
  assert.deepEqual(board.body.periods.today.providers, [
    { provider: "openrouter", tokens: 800, users: 1, models: [{ model: "claude-opus-5-5", tokens: 800 }], others: 0 },
  ])

  // Only the username and counts are in the public store.
  const publicDump = JSON.stringify([...env.store.data.values()])
  assert.ok(!/u1|h1|avatars|mh_/.test(publicDump))

  await call(env, user, "POST", "leave")
  assert.equal(env.store.data.has("users/octocat"), false)
  assert.equal([...env.registry.data.keys()].filter((k) => k.startsWith("community/")).length, 0)
  assert.equal((await call(env, null, "GET", "board")).body.periods.week.tokens.length, 0)
})

test("a Google sign-in joins under a minted name, and can take a free one", async () => {
  const env = setup()
  const joined = await call(env, google, "POST", "join")
  assert.equal(joined.status, 200)
  assert.equal(joined.body.joined, true)
  assert.equal(joined.body.via, "google")
  assert.match(joined.body.login, /^gots-[0-9a-z]{6}$/)
  const minted = joined.body.login

  // The name is the account's on the next read, and the private record says who named it.
  assert.deepEqual(await call(env, google, "GET", "me").then((one) => one.body.login), minted)
  assert.equal(env.registry.data.get("users/g2/community").via, "google")

  const renamed = await call(env, google, "POST", "name", { login: "Tj" })
  assert.equal(renamed.status, 200)
  assert.deepEqual(renamed.body.login, "tj")
  assert.equal(renamed.body.via, "google")
  // The name moves with the account: the old keys are gone and the new one is the board's.
  assert.equal(env.registry.data.get("users/g2/community").login, "tj")
  assert.equal(env.registry.data.has(`community/owners/${minted}`), false)
  assert.deepEqual(env.registry.data.get("community/owners/tj"), { userId: "g2" })
})

test("a minted name lost to another account is drawn again", async () => {
  const env = setup()
  // Someone else wins the name between the mint's read that found it free and the write that claims
  // it. The account joining never asked for that name, so it is drawn again rather than refused.
  const write = env.registry.setJSON.bind(env.registry)
  let lost = false
  env.registry.setJSON = async (key, value, options) => {
    if (!lost && key.startsWith("community/owners/gots-") && options?.onlyIfNew) {
      lost = true
      await write(key, { userId: "someone-else" })
      return { modified: false }
    }
    return write(key, value, options)
  }
  const joined = await call(env, google, "POST", "join")
  assert.equal(joined.status, 200)
  assert.equal(joined.body.via, "google")
  assert.match(joined.body.login, /^gots-[0-9a-z]{6}$/)
  // The name the join settled on is this account's, and the one it lost stayed the other's.
  assert.deepEqual(env.registry.data.get(`community/owners/${joined.body.login}`), { userId: "g2" })
})

test("a GitHub sign-in teaches the account its login, and the name switches to it and back", async () => {
  const env = setup()
  const joined = await call(env, google, "POST", "join")
  assert.equal(joined.status, 200)
  assert.match(joined.body.login, /^gots-[0-9a-z]{6}$/)
  // The board has never heard from this person's GitHub identity, so it offers no login yet.
  assert.equal(joined.body.minted, true)
  assert.equal(joined.body.github, undefined)

  // The same account, reached by its GitHub sign-in: the login GitHub itself knows is kept, once.
  const me = await call(env, githubSame, "GET", "me")
  assert.equal(me.status, 200)
  assert.equal(me.body.login, joined.body.login)
  assert.equal(me.body.github, "octocat")
  assert.equal(env.registry.data.get("users/g2/community").github, "octocat")

  // So the name may be the login GitHub proved, though a GitHub account holds it.
  const switched = await call(env, githubSame, "POST", "name", { login: "octocat" }, undefined, async () => true)
  assert.equal(switched.status, 200)
  assert.equal(switched.body.login, "octocat")
  assert.equal(switched.body.via, "github")
  const shown = env.registry.data.get("users/g2/community")
  assert.deepEqual(
    { login: shown.login, via: shown.via, minted: shown.minted },
    { login: "octocat", via: "github", minted: true },
  )
  // The name it claimed is handed over with it: the minted name's owner key goes, the login's stands.
  assert.equal(env.registry.data.has(`community/owners/${joined.body.login}`), false)
  assert.deepEqual(env.registry.data.get("community/owners/octocat"), { userId: "g2" })

  // And back to a name of its own, because Gots is what named this account.
  const back = await call(env, githubSame, "POST", "name", { login: "Tj" })
  assert.equal(back.status, 200)
  assert.deepEqual({ login: back.body.login, via: back.body.via }, { login: "tj", via: "google" })
  assert.equal(env.registry.data.get("users/g2/community").minted, true)
})

test("another account's GitHub login is still refused, and a GitHub-named account stays", async () => {
  const env = setup()
  // A GitHub account that Gots never named: its login is GitHub's, and it has no name row.
  const joined = await call(env, user, "POST", "join")
  assert.equal(joined.body.login, "octocat")
  const renamed = await call(env, user, "POST", "name", { login: "tj" })
  assert.equal(renamed.status, 409)
  assert.deepEqual(renamed.body, { error: "This account is shown by its GitHub username." })

  // A Gots-named account asked for a login GitHub holds that isn't its own: still refused.
  const env2 = setup()
  await call(env2, google, "POST", "join")
  await call(env2, githubSame, "GET", "me")
  const held = await call(env2, google, "POST", "name", { login: "somebodyelse" }, undefined, async () => true)
  assert.equal(held.status, 409)
  assert.deepEqual(held.body, { error: "That name belongs to a GitHub account." })
})

test("a rename that loses the name to another account is refused", async () => {
  const env = setup()
  await call(env, google, "POST", "join")
  // Another account takes the name between this one's read of it and its write: the write is
  // create-only, so exactly one of the two lands.
  const write = env.registry.setJSON.bind(env.registry)
  env.registry.setJSON = async (key, value, options) => {
    if (key === "community/owners/tj" && options?.onlyIfNew) {
      await write(key, { userId: "someone-else" })
      return { modified: false }
    }
    return write(key, value, options)
  }
  const raced = await call(env, google, "POST", "name", { login: "tj" })
  assert.equal(raced.status, 409)
  assert.deepEqual(env.registry.data.get("community/owners/tj"), { userId: "someone-else" })
  // The account keeps the name it had rather than losing one to a write that didn't land.
  assert.match(env.registry.data.get("users/g2/community").login, /^gots-[0-9a-z]{6}$/)
})

test("a name a GitHub account holds is not a minted account's to take", async () => {
  const env = setup()
  await call(env, google, "POST", "join")
  const held = await call(
    env,
    google,
    "POST",
    "name",
    { login: "octocat" },
    undefined,
    async (login) => login === "octocat",
  )
  assert.equal(held.status, 409)
  assert.deepEqual(held.body, { error: "That name belongs to a GitHub account." })

  // GitHub unable to answer is a refusal, not a name taken unverified.
  const down = await call(
    env,
    google,
    "POST",
    "name",
    { login: "someoneelse" },
    undefined,
    async () => {
      throw new Error("GitHub answered 500")
    },
  )
  assert.equal(down.status, 502)
})

test("a GitHub account's name is its own, and a stranger renames nothing", async () => {
  const env = setup()
  await call(env, user, "POST", "join")
  const changed = await call(env, user, "POST", "name", { login: "someoneelse" })
  assert.equal(changed.status, 409)

  const stranger = { kind: "user", userId: "g9", provider: "google" }
  assert.equal((await call(env, stranger, "POST", "name", { login: "tj" })).status, 403)
})

test("a minted name reaches the board with the provider that named it", async () => {
  const env = setup()
  env.store.data.set("users/gots-abc123", {
    login: "gots-abc123",
    via: "google",
    days: { "2026-10-15": { "claude-opus-5-5": { chat: counts(10) } } },
    updatedAt: NOW,
  })
  const board = await call(env, null, "GET", "board")
  assert.equal(board.body.version, 5)
  assert.deepEqual(board.body.periods.today.tokens[0], {
    login: "gots-abc123",
    via: "google",
    total: 20,
    models: { "claude-opus-5-5": 20 },
    others: 0,
  })
})

test("a stored report row inside the half minute is the whole gap", async () => {
  const env = setup()
  const host = await hostToken(env)
  await call(env, user, "POST", "join")
  // A host that reported ten seconds ago, and no key of its own to agree with it.
  env.registry.data.set("community/reports/u1/h1", { days: {}, at: NOW - 10_000 })

  const tooSoon = await call(env, host, "POST", "report", {
    days: { "2026-10-15": { "claude-x": { auto: counts(10) } } },
  })

  assert.equal(tooSoon.status, 429)
  assert.deepEqual(tooSoon.body, { error: "Slow down" })
  assert.equal(env.registry.data.get("community/reports/u1/h1").at, NOW - 10_000)
})

test("a report the rules refuse costs no gap", async () => {
  const env = setup()
  const host = await hostToken(env)
  await call(env, user, "POST", "join")

  const bad = await call(env, host, "POST", "report", { days: "nope" })
  assert.equal(bad.status, 400)
  const good = await call(env, host, "POST", "report", {
    days: { "2026-10-15": { "claude-x": { auto: counts(10) } } },
  })
  assert.equal(good.status, 200)
})

test("a GitHub account can't be claimed by a second sign-in; failures are reported", async () => {
  const env = setup()
  await call(env, user, "POST", "join")
  const other = { ...user, userId: "u2" }
  assert.equal((await call(env, other, "POST", "join")).status, 409)
  assert.equal(
    (await call(env, { ...user, userId: "u3", githubId: undefined }, "POST", "join")).status,
    422,
  )
  const failing = async () => {
    throw new Error("down")
  }
  assert.equal((await call(env, { ...user, userId: "u4" }, "POST", "join", null, failing)).status, 502)
})

test("buildBoard ranks by total", () => {
  const day = (n) => ({ "2026-10-15": { m: { auto: counts(n) } } })
  const board = buildBoard(
    [
      { login: "a", days: day(1), updatedAt: NOW },
      { login: "b", days: day(9), updatedAt: NOW },
    ],
    NOW,
  )
  assert.deepEqual(board.periods.today.tokens.map((r) => r.login), ["b", "a"])
  assert.equal(board.periods.today.models[0].users, 2)
})

test("rows are split by the top five models and the rest", () => {
  const models = { a: 60, b: 50, c: 40, d: 30, e: 20, f: 10, g: 5 }
  const day = Object.fromEntries(Object.entries(models).map(([m, n]) => [m, { chat: counts(n) }]))
  const board = buildBoard([{ login: "x", days: { "2026-10-15": day }, updatedAt: NOW }], NOW)
  const { topModels, tokens } = board.periods.today
  assert.deepEqual(topModels, ["a", "b", "c", "d", "e"])
  assert.deepEqual(tokens[0].models, { a: 120, b: 100, c: 80, d: 60, e: 40 })
  assert.equal(tokens[0].others, 30)
  assert.equal(tokens[0].total, 430)
  assert.equal(board.version, 5)
})

test("Theseus and Goal count as Auto", () => {
  const out = cleanDays(
    { "2026-10-15": { m: { theseus: counts(5), auto: counts(1), goal: counts(2) } } },
    NOW,
  )
  assert.deepEqual(Object.keys(out.days["2026-10-15"].m), ["auto"])
  assert.equal(out.days["2026-10-15"].m.auto.input, 8)
  // A record stored before the change.
  const board = buildBoard(
    [{ login: "x", days: { "2026-10-15": { m: { theseus: counts(5), goal: counts(2) } } }, updatedAt: NOW }],
    NOW,
  )
  assert.equal(board.periods.today.models[0].modes.auto, 14)
  assert.equal("goal" in board.periods.today.models[0].modes, false)
  assert.equal("theseus" in board.periods.today.models[0].modes, false)
})

test("a cached board of an older shape is built again", async () => {
  const env = setup()
  env.store.data.set("board", { updatedAt: NOW, periods: {} })
  const board = await call(env, null, "GET", "board")
  assert.equal(board.body.version, 5)
  assert.ok(Array.isArray(board.body.periods.today.topModels))
})

test("providers are split by their own top five models; bad input is dropped, not the report", () => {
  const models = { a: 60, b: 50, c: 40, d: 30, e: 20, f: 10 }
  const board = buildBoard(
    [
      { login: "x", days: { "2026-10-15": { a: { chat: counts(1) } } }, providers: { "2026-10-15": { anthropic: models, openai: { g: 5 } } }, updatedAt: NOW },
      { login: "y", days: {}, providers: { "2026-10-15": { openai: { g: 7 } } }, updatedAt: NOW },
      { login: "z", days: {}, updatedAt: NOW },
    ],
    NOW,
  )
  const [anthropic, openai] = board.periods.today.providers
  assert.equal(anthropic.provider, "anthropic")
  assert.deepEqual(anthropic.models.map((m) => m.model), ["a", "b", "c", "d", "e"])
  assert.equal(anthropic.others, 10)
  assert.equal(anthropic.tokens, 210)
  assert.deepEqual(openai, { provider: "openai", tokens: 12, users: 2, models: [{ model: "g", tokens: 12 }], others: 0 })

  assert.deepEqual(cleanProviders("nope", NOW), {})
  assert.deepEqual(
    cleanProviders({ "2026-10-15": { "Bad Name!": { m: 5 }, ok: { m: -1, n: 3 } }, "2020-01-01": { ok: { m: 1 } } }, NOW),
    { "2026-10-15": { ok: { n: 3 } } },
  )
})

test("a model id is looked up by its bare, lower-case spelling", () => {
  assert.equal(modelKey("deepseek-v4-pro"), "deepseek-v4-pro")
  assert.equal(modelKey("deepseek/deepseek-v4-pro"), "deepseek-v4-pro")
  assert.equal(modelKey("deepseek/deepseek-v4.1-flash"), "deepseek-v4-1-flash")
  assert.equal(modelKey("DeepSeek-V4.1-Flash"), "deepseek-v4-1-flash")
})

test("the catalogue is read as its models and the providers it names", () => {
  const payload = {
    anthropic: { models: { "claude-opus-5-5": {}, "claude-sonnet-4.5": {} } },
    deepseek: { models: { "deepseek/deepseek-v4-pro": {}, "deepseek-v4.1-flash": {} } },
    "  Acme  ": { models: { "acme-1": {} } },
  }
  const catalog = catalogFrom(payload)
  // Models keyed by the lookup spelling, holding the name the catalogue serves — dots and all.
  assert.deepEqual([...catalog.models].sort(), [
    ["acme-1", "acme-1"],
    ["claude-opus-5-5", "claude-opus-5-5"],
    ["claude-sonnet-4-5", "claude-sonnet-4.5"],
    ["deepseek-v4-1-flash", "deepseek-v4.1-flash"],
    ["deepseek-v4-pro", "deepseek-v4-pro"],
  ])
  // Every provider the payload names, lower-cased, is one the board can vouch for.
  assert.deepEqual([...catalog.providers].sort(), ["acme", "anthropic", "deepseek"])
  // Anything that isn't the registry, or holds no id, is no answer at all.
  for (const junk of ["nope", [], {}, { a: {} }, { a: { models: {} } }, { a: "nope" }]) {
    assert.equal(catalogFrom(junk), null)
  }
})

test("a fresh catalogue row answers without fetching", async () => {
  const store = memoryStore()
  store.data.set("models-dev", { models: ["claude-opus-5-5", "gpt-5"], providers: ["anthropic"], at: NOW })
  const load = async () => {
    throw new Error("a fresh row is not fetched")
  }
  assert.deepEqual(await knownCatalog(store, NOW, load), {
    models: new Map([
      ["claude-opus-5-5", "claude-opus-5-5"],
      ["gpt-5", "gpt-5"],
    ]),
    providers: new Set(["anthropic"]),
  })
})

test("a stale catalogue row is refreshed and written back", async () => {
  const store = memoryStore()
  store.data.set("models-dev", { models: ["gone-model"], providers: ["gone"], at: NOW - CATALOG_TTL_MS - 1 })
  const load = async () => ({
    anthropic: { models: { "claude-opus-5-5": {}, "claude-sonnet-4.5": {} } },
  })
  assert.deepEqual(await knownCatalog(store, NOW, load), {
    models: new Map([
      ["claude-opus-5-5", "claude-opus-5-5"],
      ["claude-sonnet-4-5", "claude-sonnet-4.5"],
    ]),
    providers: new Set(["anthropic"]),
  })
  assert.deepEqual(store.data.get("models-dev"), {
    models: ["claude-opus-5-5", "claude-sonnet-4.5"],
    providers: ["anthropic"],
    at: NOW,
  })
})

test("a failed refresh keeps the stale ids and is not retried for every visitor", async () => {
  const store = memoryStore()
  store.data.set("models-dev", { models: ["claude-opus-5-5"], providers: ["anthropic"], at: NOW - CATALOG_TTL_MS - 1 })
  const down = async () => {
    throw new Error("models.dev is down")
  }
  const stale = { models: new Map([["claude-opus-5-5", "claude-opus-5-5"]]), providers: new Set(["anthropic"]) }
  assert.deepEqual(await knownCatalog(store, NOW, down), stale)
  // The failure is on file for its own, shorter window: a second request inside it fetches nothing.
  let fetches = 0
  const counted = async () => {
    fetches += 1
    throw new Error("models.dev is down")
  }
  assert.deepEqual(await knownCatalog(store, NOW + 60_000, counted), stale)
  assert.equal(fetches, 0)
  // A payload that isn't the registry is no better an answer than an error.
  assert.deepEqual(await knownCatalog(store, NOW + CATALOG_RETRY_MS + 1, async () => "nope"), stale)
  assert.equal(await knownCatalog(memoryStore(), NOW, down), null)
})

test("an empty catalogue row is read again rather than emptying the board", async () => {
  const store = memoryStore()
  store.data.set("models-dev", { models: [], providers: [], at: NOW })
  const load = async () => ({ anthropic: { models: { "claude-opus-5-5": {} } } })
  assert.deepEqual(await knownCatalog(store, NOW, load), {
    models: new Map([["claude-opus-5-5", "claude-opus-5-5"]]),
    providers: new Set(["anthropic"]),
  })
})

test("a store that can't be read is a catalogue nobody knows", async () => {
  const store = memoryStore()
  store.getWithMetadata = async () => {
    throw new Error("the blob read was refused")
  }
  store.setJSON = async () => {
    throw new Error("the blob write was refused")
  }
  const down = async () => {
    throw new Error("models.dev is down")
  }
  // A store that won't answer is no reason to fail the request that asked.
  assert.equal(await knownCatalog(store, NOW, down), null)
})

test("fetchModelsDev reads the registry and refuses an error", async () => {
  const real = globalThis.fetch
  try {
    globalThis.fetch = async (url, init) => {
      assert.equal(url, MODELS_DEV_URL)
      // A read inside a request has to be able to give up; see CATALOG_TIMEOUT_MS.
      assert.ok(init?.signal instanceof AbortSignal)
      return Response.json({ anthropic: { models: { m: {} } } })
    }
    assert.deepEqual(await fetchModelsDev(), { anthropic: { models: { m: {} } } })
    globalThis.fetch = async () => new Response("down", { status: 503 })
    await assert.rejects(fetchModelsDev, /503/)
  } finally {
    globalThis.fetch = real
  }
})

test("a catalogue the store can't cache still answers", async () => {
  const store = memoryStore()
  store.setJSON = async () => {
    throw new Error("the blob write was refused")
  }
  const load = async () => ({ anthropic: { models: { "claude-opus-5-5": {} } } })
  assert.deepEqual(await knownCatalog(store, NOW, load), {
    models: new Map([["claude-opus-5-5", "claude-opus-5-5"]]),
    providers: new Set(["anthropic"]),
  })
})

test("a cached board asks the catalogue nothing", async () => {
  const env = { ...setup(), catalog: async () => LISTED }
  env.store.data.set("users/octocat", {
    login: "octocat",
    days: { "2026-10-15": { "claude-opus-5-5": { chat: counts(1) } } },
    updatedAt: NOW,
  })
  const first = await call(env, null, "GET", "board")
  assert.equal(first.status, 200)
  // Within the TTL the board is served as built, so an unreachable catalogue can't fail it.
  env.catalog = async () => {
    throw new Error("models.dev is down")
  }
  const again = await call(env, null, "GET", "board")
  assert.equal(again.status, 200)
  assert.equal(again.body.periods.today.tokens[0].total, 2)
})

// The catalogue, as the community function hands it to the rules: only these models and providers
// exist, under these names.
const LISTED = {
  models: new Map([["claude-opus-5-5", "claude-opus-5-5"]]),
  providers: new Set(["anthropic", "openrouter"]),
}

test("a report's unlisted models and custom providers are not stored", async () => {
  const env = { ...setup(), catalog: async () => LISTED }
  const host = await hostToken(env)
  await call(env, user, "POST", "join")
  const report = await call(env, host, "POST", "report", {
    days: {
      "2026-10-15": {
        "claude-opus-5-5": { chat: counts(100) },
        "totally-fake-model": { chat: counts(900) },
      },
    },
    providers: {
      "2026-10-15": {
        anthropic: { "claude-opus-5-5": 200 },
        "custom:acme": { "totally-fake-model": 1800 },
        custom: { "totally-fake-model": 1800 },
      },
    },
  })
  assert.equal(report.status, 200)

  const kept = env.registry.data.get("community/reports/u1/h1")
  assert.deepEqual(Object.keys(kept.days["2026-10-15"]), ["claude-opus-5-5"])
  assert.deepEqual(kept.providers, { "2026-10-15": { anthropic: { "claude-opus-5-5": 200 } } })

  // The member record is folded from the same rules, so the standing counts only real models.
  const member = env.store.data.get("users/octocat")
  assert.deepEqual(Object.keys(member.days["2026-10-15"]), ["claude-opus-5-5"])
  assert.deepEqual(member.providers, { "2026-10-15": { anthropic: { "claude-opus-5-5": 200 } } })
  assert.deepEqual((await call(env, user, "GET", "me")).body.totals, { today: 200, week: 200, month: 200 })
})

test("a member stored before the rules serves no custom provider or unlisted model", async () => {
  const env = { ...setup(), catalog: async () => LISTED }
  // A record written when a custom endpoint was a provider and no model was checked. The fake model
  // sits under a real provider too, so every panel has to know what the catalogue lists.
  env.store.data.set("users/octocat", {
    login: "octocat",
    days: {
      "2026-10-15": {
        "claude-opus-5-5": { chat: counts(100) },
        "totally-fake-model": { chat: counts(900) },
      },
    },
    providers: {
      "2026-10-15": {
        custom: { "totally-fake-model": 1800 },
        "buy-followers-here": { "claude-opus-5-5": 100 },
        anthropic: { "claude-opus-5-5": 200, "totally-fake-model": 800 },
      },
    },
    updatedAt: NOW,
  })
  // The account is on the leaderboard; only its record is older than the rules.
  await call(env, user, "POST", "join")
  const board = await call(env, null, "GET", "board")
  const today = board.body.periods.today
  assert.deepEqual(today.models.map((row) => row.model), ["claude-opus-5-5"])
  assert.deepEqual(today.providers, [
    {
      provider: "anthropic",
      tokens: 200,
      users: 1,
      models: [{ model: "claude-opus-5-5", tokens: 200 }],
      others: 0,
    },
  ])
  assert.deepEqual(today.tokens, [{ login: "octocat", total: 200, models: { "claude-opus-5-5": 200 }, others: 0 }])
  // The standing is the same record under the same rules, so it can't disagree with the board.
  assert.deepEqual((await call(env, user, "GET", "me")).body.totals, { today: 200, week: 200, month: 200 })
})

test("a model counts under the catalogue's own name, however it is spelled", () => {
  // The catalogue spells one model two ways and a host may spell it a third: all three meet, and the
  // board serves the catalogue's own name.
  const known = {
    models: new Map([
      ["claude-opus-5-5", "claude-opus-5-5"],
      ["claude-sonnet-4-5", "claude-sonnet-4.5"],
    ]),
    providers: new Set(["anthropic"]),
  }
  const day = cleanDays(
    {
      "2026-10-15": {
        "Claude.opus-5-5": { chat: counts(3) },
        "claude-opus-5-5-20250929": { chat: counts(5) },
        "Claude-Sonnet-4.5": { chat: counts(9) },
        "my-fake-model": { chat: counts(2) },
      },
    },
    NOW,
    known,
  )
  // Two spellings of one model are one row, and the snapshot counts as its family.
  assert.deepEqual(Object.keys(day.days["2026-10-15"]), ["claude-opus-5-5", "claude-sonnet-4.5"])
  assert.equal(day.days["2026-10-15"]["claude-opus-5-5"].chat.input, 8)

  // Without a catalogue nothing can be checked, so the host's own spelling is what the board keeps.
  const unfiltered = cleanDays(
    { "2026-10-15": { "Claude.opus-5-5": { chat: counts(3) }, "my-fake-model": { chat: counts(2) } } },
    NOW,
  )
  assert.deepEqual(Object.keys(unfiltered.days["2026-10-15"]), ["claude.opus-5-5", "my-fake-model"])

  assert.deepEqual(
    cleanProviders(
      {
        "2026-10-15": {
          custom: { m: 5 },
          "custom:acme": { n: 7 },
          anthropic: { "claude-opus-5-5": 3, "totally-fake-model": 4 },
        },
      },
      NOW,
      known,
    ),
    { "2026-10-15": { anthropic: { "claude-opus-5-5": 3 } } },
  )
})

test("a provider bar is only for a provider the board can vouch for", () => {
  const catalog = {
    models: new Map([["claude-opus-5-5", "claude-opus-5-5"]]),
    providers: new Set(["anthropic", "openrouter"]),
  }
  const day = {
    "2026-10-15": {
      anthropic: { "claude-opus-5-5": 5 },
      "buy-followers-here": { "claude-opus-5-5": 900 },
      custom: { "claude-opus-5-5": 50 },
      "custom:acme": { "claude-opus-5-5": 50 },
      // Neither is in the catalogue, and both are names Hermes really reports.
      nous: { "claude-opus-5-5": 3 },
      "openai-codex": { "claude-opus-5-5": 4 },
      together: { "claude-opus-5-5": 2 },
      unknown: { "claude-opus-5-5": 1 },
      "openrouter:beta": { "claude-opus-5-5": 6 },
    },
  }
  assert.deepEqual(Object.keys(cleanProviders(day, NOW, catalog)["2026-10-15"]).sort(), [
    "anthropic",
    "nous",
    "openai-codex",
    "together",
    "unknown",
  ])
  // No catalogue is no check, which is what an unreachable models.dev means: the host's slug stands.
  assert.deepEqual(Object.keys(cleanProviders(day, NOW)["2026-10-15"]).sort(), [
    "anthropic",
    "buy-followers-here",
    "nous",
    "openai-codex",
    "openrouter:beta",
    "together",
    "unknown",
  ])
})

test("a custom provider's model path lands on the provider it names", () => {
  // What a host sends when a gateway fronts its custom endpoint, after `plugin/community.py` reads
  // the provider out of the id: `litellm/opencode-go/deepseek-v4-1-flash` is opencode-go's
  // deepseek-v4-1-flash, drawn with the catalogue's own spelling of the model.
  const catalog = {
    models: new Map([["claude-opus-5-5", "claude-opus-5-5"], ["deepseek-v4-1-flash", "deepseek-v4.1-flash"]]),
    providers: new Set(["anthropic", "opencode-go"]),
  }
  const day = cleanProviders(
    { "2026-10-15": { "opencode-go": { "litellm/opencode-go/deepseek-v4-1-flash": 900 } } },
    NOW,
    catalog,
  )
  assert.deepEqual(day, { "2026-10-15": { "opencode-go": { "deepseek-v4.1-flash": 900 } } })
})

test("an id is looked up under its own spelling, then without a snapshot date", () => {
  assert.deepEqual(modelKeys("Claude-Opus-5-5-20250929"), ["claude-opus-5-5-20250929", "claude-opus-5-5"])
  assert.deepEqual(modelKeys("gpt-5-2025-08-07"), ["gpt-5-2025-08-07", "gpt-5"])
  assert.deepEqual(modelKeys("claude-sonnet-4-5-latest"), ["claude-sonnet-4-5-latest", "claude-sonnet-4-5"])
  assert.deepEqual(modelKeys("claude-opus-5-5"), ["claude-opus-5-5"])
})

test("a device token cannot bind a GitHub identity via join, me, or name", async () => {
  const env = setup()
  const deviceGithub = {
    kind: "device",
    userId: "u-spoof",
    provider: "github",
    pictureUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
  }
  const joinRes = await call(env, deviceGithub, "POST", "join", {}, async () => "octocat")
  assert.equal(joinRes.status, 403)
  assert.equal(env.registry.data.has("community/accounts/u-spoof"), false)
  assert.equal(env.registry.data.has("community/owners/octocat"), false)

  // Even after joining via Google, a device token carrying GitHub metadata must not bind account.github.
  const deviceGoogle = {
    kind: "device",
    userId: "g-dev",
    provider: "google",
    pictureUrl: "https://lh3.googleusercontent.com/a/abc",
  }
  const googleJoin = await call(env, deviceGoogle, "POST", "join", {})
  assert.equal(googleJoin.status, 200)
  assert.equal(googleJoin.body.via, "google")
  assert.equal(googleJoin.body.github, undefined)

  const deviceEscalated = { ...deviceGithub, userId: "g-dev" }
  let githubLookups = 0
  const lookup = async () => {
    githubLookups += 1
    return "octocat"
  }
  const meRes = await call(env, deviceEscalated, "GET", "me", undefined, lookup)
  assert.equal(meRes.status, 200)
  assert.equal(meRes.body.github, undefined)
  const nameRes = await call(
    env,
    deviceEscalated,
    "POST",
    "name",
    { login: "octocat" },
    lookup,
    async (login) => login === "octocat",
  )
  assert.equal(nameRes.status, 409)
  assert.equal(githubLookups, 0)
  assert.equal(env.registry.data.get("community/accounts/g-dev")?.github, undefined)

  // Leaving still works for a device token.
  const leaveRes = await call(env, deviceGoogle, "POST", "leave", {})
  assert.equal(leaveRes.status, 200)
  assert.equal(env.registry.data.has("community/accounts/g-dev"), false)

  // Real Identity callers still bind GitHub normally.
  const realJoin = await call(env, user, "POST", "join", {}, async () => "octocat")
  assert.equal(realJoin.status, 200)
  assert.equal(realJoin.body.login, "octocat")
  assert.equal(realJoin.body.via, "github")
})

test("stampGithubIdOnSignup and verifiedGithubIdFromMetadata require provider=github and ignore editable avatars", () => {
  const stamped = stampGithubIdOnSignup({
    provider: "github",
    pictureUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
    appMetadata: { provider: "github", roles: ["member"] },
  })
  assert.deepEqual(stamped?.user.appMetadata, {
    provider: "github",
    roles: ["member"],
    github_id: "583231",
  })
  assert.equal(verifiedGithubIdFromMetadata(stamped?.user.appMetadata), "583231")

  // Falls back to userMetadata.avatar_url during signup when pictureUrl is absent.
  const fromMeta = stampGithubIdOnSignup({
    appMetadata: { provider: "github" },
    userMetadata: { avatar_url: "https://avatars.githubusercontent.com/u/42?v=4" },
  })
  assert.equal(verifiedGithubIdFromMetadata(fromMeta?.user.appMetadata), "42")

  // Google or missing/bad avatar URLs are never stamped.
  assert.equal(
    stampGithubIdOnSignup({
      provider: "google",
      pictureUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
      appMetadata: { provider: "google" },
    }),
    undefined,
  )
  assert.equal(
    stampGithubIdOnSignup({
      provider: "github",
      pictureUrl: "https://example.com/avatar.png",
      appMetadata: { provider: "github" },
    }),
    undefined,
  )

  // Reading ignores non-github providers and malformed ids.
  assert.equal(verifiedGithubIdFromMetadata({ provider: "google", github_id: "583231" }), undefined)
  assert.equal(verifiedGithubIdFromMetadata({ provider: "github", github_id: "abc" }), undefined)
  assert.equal(verifiedGithubIdFromMetadata({ provider: "github" }), undefined)
})

test("direct sign-ins cannot prove GitHub via editable pictureUrl or non-GitHub providers", async () => {
  const env = setup()
  let lookups = 0
  const lookup = async () => {
    lookups += 1
    return "octocat"
  }

  // A direct GitHub user with only a user-editable pictureUrl and no server-managed githubId is refused.
  const editableOnly = {
    kind: "user",
    userId: "u-editable",
    provider: "github",
    pictureUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
  }
  assert.equal((await call(env, editableOnly, "POST", "join", {}, lookup)).status, 422)
  assert.equal(lookups, 0)

  // Even after joining via Google, a direct GitHub sign-in without githubId learns nothing.
  assert.equal((await call(env, google, "POST", "join", {})).status, 200)
  const sameEditable = { ...editableOnly, userId: "g2" }
  assert.equal((await call(env, sameEditable, "GET", "me", undefined, lookup)).body.github, undefined)
  assert.equal(
    (await call(env, sameEditable, "POST", "name", { login: "octocat" }, lookup, async (l) => l === "octocat")).status,
    409,
  )
  assert.equal(lookups, 0)

  // A non-GitHub/non-Google provider is refused with 403 even if githubId is populated.
  for (const provider of ["email", undefined]) {
    const res = await call(
      env,
      { kind: "user", userId: `u-${provider ?? "none"}`, provider, githubId: "583231" },
      "POST",
      "join",
      {},
      lookup,
    )
    assert.equal(res.status, 403)
  }
  assert.equal(lookups, 0)
})


