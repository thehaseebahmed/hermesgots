/**
 * The folders a Code session was started in ride every workspace call it makes.
 *
 * `startReposOf` is the rule the call is shaped by, and the wire under it is stubbed so the body the
 * plugin receives is read as it was sent: the chosen paths on the first call and on every one after
 * it — the host answers from its own record once it has one, and a host that lost that record has
 * only this copy to rebuild the set from.
 */
import assert from "node:assert/strict"
import { register } from "node:module"
import test from "node:test"

import { startReposOf } from "../src/lib/session-start.ts"

// The client speaks the app's own aliases (`@/lib/...`): a unit test is given the app's resolver, the
// one the component tier gives a screen, and nothing else of that environment.
register("./component-loader.mjs", import.meta.url)
const { ensureWorkspace } = await import("../src/lib/hermes.ts")

const tree = {
  branch: "gots/one",
  repos: [{ name: "acme/site", branch: "gots/one" }],
  instructions: "",
}

test("the chosen folders are asked for on every turn, whatever the host holds", () => {
  const chosen = ["/work/site", "/work/api"]
  assert.deepEqual(startReposOf({ startRepos: chosen }), chosen, "a session that chose its folders")
  assert.deepEqual(
    startReposOf({ startRepos: chosen, worktree: tree }),
    chosen,
    "and keeps asking after a worktree exists, so a lost record is rebuilt from the choice",
  )
  assert.equal(startReposOf({}), undefined, "a session that never chose asks for nothing")
})

/** The bot's host as this app holds it, and the answer its workspace call gets. */
const HOST = { baseUrl: "https://bot.example:8642/v1", apiKey: "k" }
const ANSWER = {
  workspace: {
    session_id: "gots-1",
    project_id: "proj",
    branch: "gots/one",
    repos: [{ name: "acme/site", branch: "gots/one" }],
    mode: "accept_edits",
  },
}

/** The body one workspace call posted, with the host answering `ANSWER`. */
async function posted(options) {
  const asked = []
  globalThis.fetch = async (input, init) => {
    asked.push(JSON.parse(String(init.body)))
    return new Response(JSON.stringify(ANSWER), { status: 200 })
  }
  await ensureWorkspace(HOST, "gots-1", {
    projectId: "proj",
    task: "go",
    mode: "accept_edits",
    ...options,
  })
  return asked[0]
}

test("the call carries the chosen folders while they are the session's set", async () => {
  const body = await posted({ repos: ["/work/site", "/work/api"] })
  assert.deepEqual(body.repos, ["/work/site", "/work/api"])
})

test("the call carries the set again on a later turn", async () => {
  const body = await posted({ repos: ["/work/site"] })
  assert.deepEqual(body.repos, ["/work/site"], "a turn after the trees were made asks for the same set")
})

test("the call carries no `repos` key when the session never chose", async () => {
  for (const repos of [undefined, []]) {
    const body = await posted({ repos })
    const why = repos === undefined ? "a session with no choice" : "an empty choice"
    assert.ok(!("repos" in body), `${why} sends no repos key`)
  }
})
