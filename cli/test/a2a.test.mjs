import assert from "node:assert/strict"
import { execFile, spawn } from "node:child_process"
import { createServer } from "node:http"
import { createHmac } from "node:crypto"
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"

import { FakeAgent } from "../src/agents/fake.ts"
import { startServer } from "../src/api/serve.ts"
import { addProject, ProjectStore } from "../src/projects/store.ts"
import { runLink } from "../src/link/link.ts"
import { HostStore } from "../src/store/host-store.ts"
import { SYSTEM_CLOCK } from "../src/model/runs.ts"

const execFileAsync = promisify(execFile)
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CLI_MAIN = path.join(__dirname, "..", "src", "main.ts")

async function makeTempHome(prefix = "gots-cli-a2a-") {
  return mkdtemp(path.join(os.tmpdir(), prefix))
}

/** Runs `gots <args>` in a home of its own, as the operator would, and keeps its streams. */
async function gots(home, args) {
  try {
    const { stdout, stderr } = await execFileAsync(
      process.execPath,
      ["--experimental-strip-types", "--no-warnings", CLI_MAIN, ...args],
      { env: { ...process.env, GOTS_HOME: home }, timeout: 30_000 },
    )
    return { code: 0, stdout, stderr }
  } catch (err) {
    return { code: err.code ?? 1, stdout: err.stdout ?? "", stderr: err.stderr ?? "" }
  }
}

async function linkedHome() {
  const home = await makeTempHome()
  await runLink({
    home,
    url: "https://box.example",
    origins: [],
    detectAgents: async () => [{ kind: "claude", path: "/usr/bin/claude", version: "2.1.346" }],
  })
  return home
}

test("A2A 1: one peer token per profile, stored 0600, and a second mint replaces it", async () => {
  const home = await linkedHome()
  try {
    const before = await gots(home, ["a2a", "show"])
    assert.equal(before.code, 1, "a profile with no token is not open")
    assert.match(before.stderr, /gots a2a token/)

    const first = await gots(home, ["a2a", "token"])
    assert.equal(first.code, 0, first.stderr)
    const minted = first.stdout.match(/[A-Za-z0-9_-]{43}/)?.[0]
    assert.ok(minted, `a 43-character url-safe token: ${first.stdout}`)

    const file = path.join(home, "a2a.json")
    assert.equal((await stat(file)).mode & 0o777, 0o600, "the peer file is private")
    const stored = JSON.parse(await readFile(file, "utf8"))
    assert.equal(stored.profiles.default.token, minted)
    assert.equal(typeof stored.profiles.default.tokenCreatedAt, "number")

    const second = await gots(home, ["a2a", "token"])
    const replaced = second.stdout.match(/[A-Za-z0-9_-]{43}/)?.[0]
    assert.notEqual(replaced, minted, "a second mint replaces the first")
    const after = JSON.parse(await readFile(file, "utf8"))
    assert.equal(after.profiles.default.token, replaced)
    assert.equal(
      after.profiles.default.tokenCreatedAt >= stored.profiles.default.tokenCreatedAt,
      true,
    )
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test("A2A 2: use records the project and show names both card paths without the token", async () => {
  const home = await linkedHome()
  const folder = await makeTempHome("gots-cli-a2a-project-")
  try {
    await mkdir(path.join(folder, "src"), { recursive: true })
    const project = await addProject(home, { paths: [folder], name: "demo" })
    await gots(home, ["a2a", "token"])

    const used = await gots(home, ["a2a", "use", "demo"])
    assert.equal(used.code, 0, used.stderr)
    assert.match(used.stdout, new RegExp(project.id))
    const stored = JSON.parse(await readFile(path.join(home, "a2a.json"), "utf8"))
    assert.equal(stored.profiles.default.projectId, project.id)

    const shown = await gots(home, ["a2a", "show"])
    assert.equal(shown.code, 0, shown.stderr)
    assert.match(shown.stdout, /\/p\/default\/\.well-known\/agent-card\.json/)
    assert.match(shown.stdout, /\/\.well-known\/agent-card\.json/)
    assert.match(shown.stdout, /\/p\/default\/a2a/)
    assert.match(shown.stdout, /demo/)
    assert.equal(
      shown.stdout.includes(stored.profiles.default.token),
      false,
      "show never prints the token",
    )

    const unknown = await gots(home, ["a2a", "use", "nope"])
    assert.equal(unknown.code, 1)
    assert.match(unknown.stderr, /No project named nope/)
  } finally {
    await rm(home, { recursive: true, force: true })
    await rm(folder, { recursive: true, force: true })
  }
})

test("A2A 3: a project name answers one project or refuses, never a guess", async () => {
  const home = await linkedHome()
  const one = await makeTempHome("gots-cli-a2a-one-")
  const two = await makeTempHome("gots-cli-a2a-two-")
  try {
    const store = new ProjectStore(home, SYSTEM_CLOCK)
    const first = await addProject(home, { paths: [one], name: "twin" })
    await addProject(home, { paths: [two], name: "twin" })

    await assert.rejects(
      () => store.resolveProject("default", "twin"),
      (err) => err.code === "project_ambiguous" && err.status === 409,
    )
    const byId = await store.resolveProject("default", first.id)
    assert.equal(byId.id, first.id)
    await assert.rejects(
      () => store.resolveProject("default", "absent"),
      (err) => err.code === "project_not_found" && err.status === 404,
    )
    await store.updateProject("default", first.id, { archived: true })
    await assert.rejects(
      () => store.resolveProject("default", first.id),
      (err) => err.code === "project_archived",
    )
  } finally {
    for (const dir of [home, one, two]) await rm(dir, { recursive: true, force: true })
  }
})
test("A2A 4: the card answers at both well-known paths, and 404 without a token", async () => {
  const home = await linkedHome()
  let server
  try {
    const store = await HostStore.open(home)
    server = await startServer({ store, port: 0 })
    const base = `http://127.0.0.1:${server.port}`

    const closed = await fetch(`${base}/.well-known/agent-card.json`)
    assert.equal(closed.status, 404, "a profile with no token serves no card")
    const closedBody = await closed.json()
    assert.match(closedBody.error.message, /gots a2a token/)

    await gots(home, ["a2a", "token"])

    const bare = await fetch(`${base}/.well-known/agent-card.json`)
    assert.equal(bare.status, 200)
    const card = await bare.json()
    assert.equal(card.name, "Claude")
    assert.equal(card.url, `${base}/p/default`)
    assert.equal(card.supportedInterfaces[0].url, `${base}/p/default/a2a`)
    assert.equal(card.supportedInterfaces[0].protocolBinding, "JSONRPC")
    assert.equal(card.supportedInterfaces[0].protocolVersion, "1.0")
    assert.equal(card.capabilities.streaming, true, "message/stream answers")
    assert.equal(card.capabilities.pushNotifications, true, "a push config is honoured")
    assert.deepEqual(card.security, [{ bearer: [] }])
    assert.ok(card.skills.length > 0)

    const viaProfile = await fetch(`${base}/p/default/.well-known/agent-card.json`)
    assert.equal(viaProfile.status, 200, "the card needs no credential")
    assert.deepEqual(await viaProfile.json(), card)

    const ghost = await fetch(`${base}/p/ghost/.well-known/agent-card.json`)
    assert.equal(ghost.status, 404)
  } finally {
    if (server) await server.close()
    await rm(home, { recursive: true, force: true })
  }
})
/** The host key `gots link` minted, which the app's own routes take. */
async function hostKeyOf(home) {
  return JSON.parse(await readFile(path.join(home, "keys.json"), "utf8")).keys.default
}

async function peerTokenOf(home) {
  return JSON.parse(await readFile(path.join(home, "a2a.json"), "utf8")).profiles.default.token
}

/** A project a peer's task can run in: the door cuts a worktree of it, so it is a git repository. */
async function gitRepo(prefix = "gots-cli-a2a-repo-") {
  const folder = await makeTempHome(prefix)
  const git = (...args) => execFileAsync("git", ["-C", folder, ...args])
  await git("init", "-q")
  await git("config", "user.email", "test@example.com")
  await git("config", "user.name", "A2A test")
  await writeFile(path.join(folder, "readme.md"), "# demo\n", "utf8")
  await git("add", "readme.md")
  await git("commit", "-q", "-m", "first")
  return folder
}

/** One host with a token, a project, and a fake agent, as a `gots serve` would leave it. */
async function a2aHost(prefix = "gots-cli-a2a-host-") {
  const home = await linkedHome()
  const folder = await gitRepo(prefix)
  const project = await addProject(home, { paths: [folder], name: "demo" })
  await gots(home, ["a2a", "token"])
  await gots(home, ["a2a", "use", "demo"])
  const store = await HostStore.open(home)
  const server = await startServer({ store, port: 0, agents: { claude: new FakeAgent() } })
  return { home, folder, project, store, server, base: `http://127.0.0.1:${server.port}` }
}

/** The body Hermes's A2A client sends: one text part, one data part, a messageId and a contextId. */
function hermesSend(overrides = {}) {
  return {
    jsonrpc: "2.0",
    id: "task-1",
    method: "SendMessage",
    params: {
      message: {
        role: "ROLE_USER",
        parts: [
          { text: "hello peer", mediaType: "text/plain" },
          { data: { k: 1 }, mediaType: "application/json" },
        ],
        messageId: "m-1",
        contextId: "ctx-one",
        ...overrides,
      },
    },
  }
}

async function postA2a(base, body, token, headers = {}) {
  const response = await fetch(`${base}/a2a`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "A2A-Version": "1.0",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  })
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) : null }
}

test("A2A 5: a send in the Hermes client's shape answers a completed task", async () => {
  const host = await a2aHost()
  try {
    const token = await peerTokenOf(host.home)
    const { status, body } = await postA2a(host.base, hermesSend(), token)
    assert.equal(status, 200, JSON.stringify(body))
    const task = body.result.task
    assert.equal(task.status.state, "TASK_STATE_COMPLETED", JSON.stringify(task))
    assert.equal(task.contextId, "ctx-one")
    const text = task.artifacts[0].parts[0].text
    assert.match(text, /^Echo: hello peer/)
    assert.match(text, /"k":1/, "a data part reaches the prompt as its JSON")

    const key = await hostKeyOf(host.home)
    const rows = await fetch(`${host.base}/p/default/api/sessions/a2a-ctx-one/messages`, {
      headers: { Authorization: `Bearer ${key}` },
    })
    assert.equal(rows.status, 200)
    const transcript = await rows.json()
    const said = JSON.stringify(transcript.data)
    assert.match(said, /hello peer/, "the peer's words are in the transcript")
    assert.match(said, /Echo: hello peer/, "and so is the agent's answer")

    const chats = JSON.parse(
      await readFile(path.join(host.home, "profiles", "default", "chats.json"), "utf8"),
    )
    const row = chats.chats["a2a-ctx-one"]
    assert.ok(row, "the chat row the app's Code list draws")
    assert.equal(row.value.projectId, host.project.id)
    assert.equal(row.value.hermesSessionId, "a2a-ctx-one")
    assert.match(row.value.profileId, /^host:/)

    const again = await postA2a(host.base, { ...hermesSend(), id: "task-2" }, token)
    assert.equal(again.body.result.task.id, task.id, "one messageId makes one run")
  } finally {
    await host.server.close()
    await rm(host.home, { recursive: true, force: true })
    await rm(host.folder, { recursive: true, force: true })
  }
})

test("A2A 6: a message of mixed parts becomes one prompt, and an empty one is refused", async () => {
  const host = await a2aHost()
  try {
    const token = await peerTokenOf(host.home)
    const answered = await postA2a(
      host.base,
      hermesSend({
        parts: [{ text: "first" }, { text: "second" }],
        messageId: "m-2",
        contextId: "ctx-two",
      }),
      token,
    )
    const text = answered.body.result.task.artifacts[0].parts[0].text
    assert.equal(text, "Echo: first\n\nsecond", "text parts keep their order")

    const empty = await postA2a(host.base, hermesSend({ parts: [], messageId: "m-3" }), token)
    assert.equal(empty.body.error.code, -32602)
  } finally {
    await host.server.close()
    await rm(host.home, { recursive: true, force: true })
    await rm(host.folder, { recursive: true, force: true })
  }
})
/** Writes the knobs `gots a2a` and the door read, so a test does not wait a hundred seconds. */
async function setA2a(home, change) {
  const file = path.join(home, "a2a.json")
  const held = JSON.parse(await readFile(file, "utf8"))
  await writeFile(file, JSON.stringify({ ...held, ...change }, null, 2), "utf8")
}

test("A2A 7: a bad context, a busy session and a failed run answer task states", async () => {
  const host = await a2aHost()
  try {
    await setA2a(host.home, { replySeconds: 1 })
    const token = await peerTokenOf(host.home)

    const illegal = await postA2a(
      host.base,
      hermesSend({ contextId: "not a context", messageId: "m-illegal" }),
      token,
    )
    assert.equal(illegal.body.result.task.status.state, "TASK_STATE_REJECTED")
    assert.match(illegal.body.result.task.status.message.parts[0].text, /at most 120 characters/)

    const slow = await postA2a(
      host.base,
      hermesSend({ parts: [{ text: "spawn-slow" }], messageId: "m-slow", contextId: "ctx-slow" }),
      token,
    )
    assert.equal(slow.body.result.task.status.state, "TASK_STATE_WORKING")
    const busy = await postA2a(
      host.base,
      hermesSend({ parts: [{ text: "second" }], messageId: "m-busy", contextId: "ctx-slow" }),
      token,
    )
    assert.equal(busy.body.result.task.status.state, "TASK_STATE_REJECTED")
    assert.match(busy.body.result.task.status.message.parts[0].text, /already running/)

    const failed = await postA2a(
      host.base,
      hermesSend({
        parts: [{ text: "fail: the door is shut" }],
        messageId: "m-fail",
        contextId: "ctx-fail",
      }),
      token,
    )
    assert.equal(failed.body.result.task.status.state, "TASK_STATE_FAILED")
    assert.match(failed.body.result.task.status.message.parts[0].text, /the door is shut/)
  } finally {
    await host.server.close()
    await rm(host.home, { recursive: true, force: true })
    await rm(host.folder, { recursive: true, force: true })
  }
})

test("A2A 8: no project, no token, no version and no method are each refused in their own voice", async () => {
  const host = await a2aHost()
  try {
    const token = await peerTokenOf(host.home)
    await setA2a(host.home, {
      profiles: {
        default: {
          ...JSON.parse(await readFile(path.join(host.home, "a2a.json"), "utf8")).profiles.default,
          projectId: null,
        },
      },
    })
    const noProject = await postA2a(host.base, hermesSend({ messageId: "m-p" }), token)
    assert.equal(noProject.body.result.task.status.state, "TASK_STATE_REJECTED")
    assert.match(noProject.body.result.task.status.message.parts[0].text, /gots a2a use/)

    const wrongToken = await postA2a(host.base, hermesSend(), "not-the-token")
    assert.equal(wrongToken.body.error.code, -32050)

    const badVersion = await postA2a(host.base, hermesSend(), token, { "A2A-Version": "2.0" })
    assert.equal(badVersion.body.error.code, -32602)

    const unknown = await postA2a(host.base, { jsonrpc: "2.0", id: 9, method: "Frobnicate" }, token)
    assert.equal(unknown.body.error.code, -32601)

    const unparseable = await postA2a(host.base, "{not json", token)
    assert.equal(unparseable.body.error.code, -32700)
  } finally {
    await host.server.close()
    await rm(host.home, { recursive: true, force: true })
    await rm(host.folder, { recursive: true, force: true })
  }
})
/** The frames of an SSE body, parsed: each `data: ` line is one JSON-RPC envelope. */
function framesOf(raw) {
  return raw
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => JSON.parse(line.slice("data: ".length)))
}

test("A2A 9: message/stream sends status frames and closes with done", async () => {
  const host = await a2aHost()
  try {
    const token = await peerTokenOf(host.home)
    const response = await fetch(`${host.base}/a2a`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "A2A-Version": "1.0",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        ...hermesSend({ messageId: "m-stream" }),
        method: "SendStreamingMessage",
      }),
    })
    assert.equal(response.status, 200)
    assert.match(response.headers.get("content-type") ?? "", /text\/event-stream/)
    const raw = await response.text()
    const frames = framesOf(raw)
    assert.ok(frames.length >= 2, `at least a status and a finish: ${raw}`)
    const states = frames.map((f) => f.result?.statusUpdate?.status.state).filter(Boolean)
    assert.ok(states.includes("TASK_STATE_COMPLETED"), states.join(","))
    const finished = frames.find((f) => f.result?.artifactUpdate)
    assert.ok(finished, "the answer arrives as an artifact update")
    assert.match(finished.result.artifactUpdate.artifact.parts[0].text, /^Echo: hello peer/)
    assert.ok(raw.trimEnd().endsWith(": done"), `the body marks its end: ${raw}`)
  } finally {
    await host.server.close()
    await rm(host.home, { recursive: true, force: true })
    await rm(host.folder, { recursive: true, force: true })
  }
})

test("A2A 10: subscribe replays a finished task, and refuses an id it does not hold", async () => {
  const host = await a2aHost()
  try {
    const token = await peerTokenOf(host.home)
    const sent = await postA2a(host.base, hermesSend({ messageId: "m-sub" }), token)
    const taskId = sent.body.result.task.id

    const streamed = await fetch(`${host.base}/a2a`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "sub-1",
        method: "SubscribeToTask",
        params: { taskId },
      }),
    })
    assert.equal(streamed.status, 200)
    const raw = await streamed.text()
    assert.ok(raw.trimEnd().endsWith(": done"), raw)
    assert.match(raw, /TASK_STATE_COMPLETED/, raw)

    const missing = await postA2a(
      host.base,
      { jsonrpc: "2.0", id: "sub-2", method: "SubscribeToTask", params: { taskId: "task-nope" } },
      token,
    )
    assert.equal(missing.body.error.code, -32001)
  } finally {
    await host.server.close()
    await rm(host.home, { recursive: true, force: true })
    await rm(host.folder, { recursive: true, force: true })
  }
})
test("A2A 11: get, list and cancel read and stop the run a task stands for", async () => {
  const host = await a2aHost()
  try {
    await setA2a(host.home, { replySeconds: 1 })
    const token = await peerTokenOf(host.home)
    const sent = await postA2a(host.base, hermesSend({ messageId: "m-one" }), token)
    const taskId = sent.body.result.task.id

    const got = await postA2a(
      host.base,
      { jsonrpc: "2.0", id: 2, method: "GetTask", params: { taskId } },
      token,
    )
    assert.ok(got.body.result, JSON.stringify(got.body))
    assert.equal(got.body.result.task.status.state, "TASK_STATE_COMPLETED")
    assert.equal(got.body.result.task.artifacts[0].parts[0].text, 'Echo: hello peer\n\n{"k":1}')

    const listed = await postA2a(
      host.base,
      { jsonrpc: "2.0", id: 3, method: "ListTasks", params: { contextId: "ctx-one" } },
      token,
    )
    assert.equal(listed.body.result.tasks.length, 1)
    assert.equal(listed.body.result.tasks[0].id, taskId)

    const slow = await postA2a(
      host.base,
      hermesSend({ parts: [{ text: "spawn-slow" }], messageId: "m-stop", contextId: "ctx-stop" }),
      token,
    )
    assert.equal(slow.body.result.task.status.state, "TASK_STATE_WORKING")
    const stoppedId = slow.body.result.task.id
    const cancelled = await postA2a(
      host.base,
      { jsonrpc: "2.0", id: 4, method: "CancelTask", params: { taskId: stoppedId } },
      token,
    )
    assert.equal(cancelled.body.result.task.status.state, "TASK_STATE_CANCELED")
    const again = await postA2a(
      host.base,
      { jsonrpc: "2.0", id: 5, method: "CancelTask", params: { taskId: stoppedId } },
      token,
    )
    assert.equal(again.body.error.code, -32002)

    const missing = await postA2a(
      host.base,
      { jsonrpc: "2.0", id: 6, method: "GetTask", params: { taskId: "task-nope" } },
      token,
    )
    assert.equal(missing.body.error.code, -32001)
  } finally {
    await host.server.close()
    await rm(host.home, { recursive: true, force: true })
    await rm(host.folder, { recursive: true, force: true })
  }
})
/** This machine's address that a peer could dial, when it has one. */
function lanAddress() {
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === "IPv4" && !entry.internal) return entry.address
    }
  }
  return null
}

/** A receiver on every interface: one POST, its body and its signature, then closed. */
async function callbackReceiver() {
  const seen = []
  const server = createServer((req, res) => {
    const chunks = []
    req.on("data", (chunk) => chunks.push(chunk))
    req.on("end", () => {
      seen.push({
        body: Buffer.concat(chunks).toString("utf8"),
        signature: req.headers["x-a2a-signature"],
      })
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end("{}")
    })
  })
  await new Promise((resolve) => server.listen(0, "0.0.0.0", resolve))
  const address = lanAddress()
  return {
    address,
    url: address ? `http://${address}:${server.address().port}/hook` : null,
    seen,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

test("A2A 12: a push config is refused on loopback, and one on this machine's address answers once", async () => {
  const host = await a2aHost()
  const receiver = await callbackReceiver()
  try {
    await setA2a(host.home, { replySeconds: 1 })
    const token = await peerTokenOf(host.home)
    const slow = await postA2a(
      host.base,
      hermesSend({ parts: [{ text: "quiet:2500" }], messageId: "m-push", contextId: "ctx-push" }),
      token,
    )
    assert.equal(slow.body.result.task.status.state, "TASK_STATE_WORKING")
    const taskId = slow.body.result.task.id

    const ownDoor = await postA2a(
      host.base,
      {
        jsonrpc: "2.0",
        id: 6,
        method: "CreateTaskPushNotificationConfig",
        params: { taskId, pushNotificationConfig: { url: `${host.base}/p/default/a2a` } },
      },
      token,
    )
    assert.equal(
      ownDoor.body.error.code,
      -32602,
      "a peer cannot aim a task at this host's own door",
    )

    const file = await postA2a(
      host.base,
      {
        jsonrpc: "2.0",
        id: 7,
        method: "CreateTaskPushNotificationConfig",
        params: { taskId, pushNotificationConfig: { url: "file:///etc/passwd" } },
      },
      token,
    )
    assert.equal(file.body.error.code, -32602)

    if (!receiver.url) {
      // A machine with no address but loopback cannot host a callback this host may dial.
      assert.equal(receiver.seen.length, 0)
      return
    }

    const created = await postA2a(
      host.base,
      {
        jsonrpc: "2.0",
        id: 8,
        method: "CreateTaskPushNotificationConfig",
        params: { taskId, pushNotificationConfig: { url: receiver.url } },
      },
      token,
    )
    assert.equal(
      created.body.result.pushNotificationConfig.url,
      receiver.url,
      JSON.stringify(created.body),
    )

    const readBack = await postA2a(
      host.base,
      { jsonrpc: "2.0", id: 9, method: "GetTaskPushNotificationConfig", params: { taskId } },
      token,
    )
    assert.equal(readBack.body.result.pushNotificationConfig.url, receiver.url)

    const deadline = Date.now() + 10_000
    while (receiver.seen.length === 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    assert.equal(receiver.seen.length, 1, "exactly one callback")
    const [call] = receiver.seen
    const expected = createHmac("sha256", token).update(call.body, "utf8").digest("hex")
    assert.equal(call.signature, expected, "the callback is signed with the peer token")
    assert.match(call.body, /"TASK_STATE_COMPLETED"/)

    const gone = await postA2a(
      host.base,
      { jsonrpc: "2.0", id: 10, method: "GetTaskPushNotificationConfig", params: { taskId } },
      token,
    )
    assert.equal(gone.body.error.code, -32001, "the config is deleted after the callback")
  } finally {
    await receiver.close()
    await host.server.close()
    await rm(host.home, { recursive: true, force: true })
    await rm(host.folder, { recursive: true, force: true })
  }
})

test("A2A 13: the app lists, adds and removes an a2a agent with the host key", async () => {
  const host = await a2aHost()
  try {
    const key = await hostKeyOf(host.home)
    const route = `${host.base}/api/plugins/gots/external-agents`

    const refused = await fetch(route)
    assert.equal(refused.status, 401)

    const empty = await fetch(route, { headers: { Authorization: `Bearer ${key}` } })
    assert.deepEqual(await empty.json(), { agents: [] })

    const added = await fetch(route, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        id: "claude-peer",
        name: "claude-peer",
        kind: "a2a",
        url: "http://10.0.0.5:8765",
      }),
    })
    assert.equal(added.status, 200)
    const { agent } = await added.json()
    assert.deepEqual(agent, {
      id: "claude-peer",
      name: "claude-peer",
      kind: "a2a",
      url: "http://10.0.0.5:8765",
      enabled: true,
    })

    const listed = await fetch(route, { headers: { Authorization: `Bearer ${key}` } })
    assert.equal((await listed.json()).agents.length, 1)

    const removed = await fetch(`${route}/claude-peer`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${key}` },
    })
    assert.equal(removed.status, 200)
    const after = await fetch(route, { headers: { Authorization: `Bearer ${key}` } })
    assert.deepEqual(await after.json(), { agents: [] })

    // The app draws the screen on this name, so the host must advertise it.
    const info = await fetch(`${host.base}/api/plugins/gots/info`, {
      headers: { Authorization: `Bearer ${key}` },
    })
    assert.ok((await info.json()).features.includes("external_agents"))
  } finally {
    await host.server.close()
    await rm(host.home, { recursive: true, force: true })
    await rm(host.folder, { recursive: true, force: true })
  }
})
/** One MCP session over stdio: writes a request line, reads the answer with its id. */
async function mcpSession(home, requests) {
  const child = spawn(
    process.execPath,
    ["--experimental-strip-types", "--no-warnings", CLI_MAIN, "a2a", "mcp", "--profile", "default"],
    { env: { ...process.env, GOTS_HOME: home }, stdio: ["pipe", "pipe", "pipe"] },
  )
  let buffer = ""
  const answers = new Map()
  child.stdout.setEncoding("utf8")
  child.stdout.on("data", (chunk) => {
    buffer += chunk
    let index = buffer.indexOf("\n")
    while (index >= 0) {
      const line = buffer.slice(0, index)
      buffer = buffer.slice(index + 1)
      if (line.trim() !== "") {
        const parsed = JSON.parse(line)
        answers.set(String(parsed.id), parsed)
      }
      index = buffer.indexOf("\n")
    }
  })
  const result = []
  for (const request of requests) {
    child.stdin.write(`${JSON.stringify(request)}\n`)
    const deadline = Date.now() + 15_000
    while (!answers.has(String(request.id)) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 30))
    }
    result.push(answers.get(String(request.id)))
  }
  child.stdin.end()
  child.kill()
  return result
}

test("A2A 14: a2a_call over the MCP server answers the peer's artifact text", async () => {
  const peer = await a2aHost()
  const caller = await linkedHome()
  try {
    const peerToken = await peerTokenOf(peer.home)
    await gots(caller, ["a2a", "peer", "add", "peer", peer.base, "--token", peerToken])

    const [initialized, listed, called] = await mcpSession(caller, [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
      { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "a2a_call", arguments: { peer: "peer", text: "hello from the agent" } },
      },
    ])
    assert.equal(initialized.result.serverInfo.name, "gots-a2a")
    assert.deepEqual(listed.result.tools.map((tool) => tool.name).sort(), ["a2a_call", "a2a_list"])
    assert.equal(called.result.content[0].text, "Echo: hello from the agent")
  } finally {
    await peer.server.close()
    await rm(peer.home, { recursive: true, force: true })
    await rm(peer.folder, { recursive: true, force: true })
    await rm(caller, { recursive: true, force: true })
  }
})
