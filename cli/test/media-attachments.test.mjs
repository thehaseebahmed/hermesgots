import assert from "node:assert/strict"
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"

import { attachmentsText, splitAttachments } from "../../app/src/lib/attachment-text.ts"
import { followRun, postRun, readTranscript } from "../../app/src/chat-next/api.ts"

import { FakeAgent } from "../src/agents/fake.ts"
import { startServer } from "../src/api/serve.ts"
import { runLink } from "../src/link/link.ts"
import { cleanAttachmentName } from "../src/media/attachments.ts"
import { covers, mint, signingKey, URL_LIFETIME_S } from "../src/media/media.ts"
import { HostStore } from "../src/store/host-store.ts"

const PREFIX = "/api/plugins/gots"

async function createRuntime() {
  // The project folder holds `~/.gots`, the way a home folder added whole would.
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "gots-cli-media-")))
  const home = path.join(root, ".gots")
  const project = root
  const outside = await realpath(await mkdtemp(path.join(os.tmpdir(), "gots-cli-outside-")))
  const linked = await runLink({
    home,
    url: "https://box.example",
    origins: [],
    detectAgents: async () => [
      { kind: "claude", path: "/usr/bin/claude", version: "2.1.346" },
      { kind: "codex", path: "/usr/bin/codex", version: "0.160.0" },
    ],
  })
  const store = await HostStore.open(home)
  const keys = (await store.readKeys()).keys
  const fake = new FakeAgent()
  const server = await startServer({ store, port: 0, agents: { claude: fake, codex: fake } })
  const url = `http://127.0.0.1:${server.port}`
  return {
    root,
    home,
    project,
    outside,
    url,
    key: linked.defaultKey,
    codexKey: keys.codex,
    connection: { server: `${url}/v1`, key: linked.defaultKey },
    fake,
    async cleanup() {
      await server.close()
      await rm(root, { recursive: true, force: true })
      await rm(outside, { recursive: true, force: true })
    },
  }
}

const authed = (key, extra = {}) => ({
  ...extra,
  headers: { Authorization: `Bearer ${key}`, ...extra.headers },
})

async function upload(rt, session, name, body, key = rt.key, profile = "") {
  const at = `${rt.url}${PREFIX}${profile ? `/p/${profile}` : ""}/sessions/${session}/attachments`
  return fetch(`${at}?name=${encodeURIComponent(name)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/octet-stream" },
    body,
  })
}

async function sign(rt, filePath, key = rt.key, profile = "") {
  return fetch(`${rt.url}${PREFIX}${profile ? `/p/${profile}` : ""}/media/url`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ path: filePath }),
  })
}

// The signed address names the linked host; the test reaches the same path on loopback.
const local = (rt, signedUrl) => {
  const parsed = new URL(signedUrl)
  return `${rt.url}${parsed.pathname}${parsed.search}`
}

async function addProject(rt, folder) {
  const res = await fetch(
    `${rt.url}${PREFIX}/projects`,
    authed(rt.key, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "home", paths: [folder] }),
    }),
  )
  assert.equal(res.status, 201)
}

test("info advertises the upload and media routes on every profile", async () => {
  const rt = await createRuntime()
  try {
    for (const [route, key] of [
      [`${PREFIX}/info`, rt.key],
      [`${PREFIX}/p/codex/info`, rt.codexKey],
    ]) {
      const info = await (await fetch(`${rt.url}${route}`, authed(key))).json()
      for (const feature of ["attachments", "media", "media_url"]) {
        assert.ok(info.features.includes(feature), `${route} advertises ${feature}`)
      }
    }
  } finally {
    await rt.cleanup()
  }
})

test("an attachment is saved privately under the session, never over another file", async () => {
  const rt = await createRuntime()
  try {
    const first = await upload(rt, "gots-a1", "Report final.pdf", "%PDF-1.4 one")
    assert.equal(first.status, 200)
    const saved = await first.json()
    const folder = path.join(rt.home, "profiles", "default", "attachments", "gots-a1")
    assert.equal(saved.object, "gots.attachment")
    assert.equal(saved.name, "Report final.pdf")
    assert.equal(saved.path, path.join(folder, "Report final.pdf"))
    assert.equal(saved.size, 12)
    assert.equal(await readFile(saved.path, "utf8"), "%PDF-1.4 one")
    assert.equal((await stat(saved.path)).mode & 0o777, 0o600)
    assert.equal((await stat(folder)).mode & 0o777, 0o700)

    const second = await (await upload(rt, "gots-a1", "Report final.pdf", "two")).json()
    assert.equal(second.name, "Report final-2.pdf")
    assert.equal(await readFile(saved.path, "utf8"), "%PDF-1.4 one")

    // A name can't climb out of the folder; it keeps only its last part.
    const climbing = await (await upload(rt, "gots-a1", "../../../keys.json", "x")).json()
    assert.equal(path.dirname(climbing.path), folder)
    assert.equal(climbing.name, "keys.json")
    assert.equal(cleanAttachmentName(".."), "file")
    assert.equal(cleanAttachmentName("a\\b\\c.txt"), "c.txt")

    // A second profile keeps its own folder.
    const codex = await (await upload(rt, "gots-a1", "note.txt", "hi", rt.codexKey, "codex")).json()
    assert.equal(
      path.dirname(codex.path),
      path.join(rt.home, "profiles", "codex", "attachments", "gots-a1"),
    )
  } finally {
    await rt.cleanup()
  }
})

test("an upload is refused without the key, too large or for a bad session id", async () => {
  const rt = await createRuntime()
  try {
    assert.equal((await upload(rt, "gots-a2", "a.txt", "x", "wrong")).status, 401)
    // The Codex profile's key doesn't open the default profile's route.
    assert.equal((await upload(rt, "gots-a2", "a.txt", "x", rt.codexKey)).status, 401)
    // An empty file saves, as it does on a Hermes host.
    const empty = await upload(rt, "gots-a2", "empty.md", "")
    assert.equal(empty.status, 200)
    assert.equal((await empty.json()).size, 0)
    const big = await upload(rt, "gots-a2", "big.bin", new Uint8Array(9 * 1024 * 1024 + 1))
    assert.equal(big.status, 413)
    assert.equal((await big.json()).error.code, "too_large")
    assert.equal((await upload(rt, "bad%20id", "a.txt", "x")).status, 400)
  } finally {
    await rt.cleanup()
  }
})

test("a message names its file, the agent can read the folder, and the transcript draws the chip", async () => {
  const rt = await createRuntime()
  try {
    const saved = await (await upload(rt, "gots-a3", "shot.png", "PNGDATA")).json()
    const content = attachmentsText("What's in this?", [
      {
        id: "1",
        name: "shot.png",
        type: "image/png",
        size: saved.size,
        image: true,
        path: saved.path,
      },
      { id: "2", name: "notes.txt", type: "text/plain", size: 3, image: false, path: saved.path },
    ])
    const run = await postRun(
      rt.connection,
      { session_id: "gots-a3", input: [{ role: "user", content }] },
      "idem-a3",
    )
    await followRun(rt.connection, run, () => {})
    assert.match(rt.fake.lastRequest.prompt, /<attachment name="shot.png"/)
    assert.ok(rt.fake.lastRequest.additionalDirectories.includes(path.dirname(saved.path)))

    // The chat is titled by the words, not the marker lines under them.
    const titled = await (await fetch(`${rt.url}/api/sessions/gots-a3`, authed(rt.key))).json()
    assert.equal(titled.session.title, "What's in this?")

    const rows = await readTranscript(rt.connection, "gots-a3")
    const mine = rows.find((row) => row.role === "user")
    const split = splitAttachments(mine.content)
    assert.equal(split.text, "What's in this?")
    assert.deepEqual(
      split.attachments.map((a) => [a.name, a.path]),
      [
        ["shot.png", saved.path],
        ["notes.txt", saved.path],
      ],
    )
  } finally {
    await rt.cleanup()
  }
})

test("a chat opened by files alone is titled by the first file's name", async () => {
  const rt = await createRuntime()
  try {
    const saved = await (await upload(rt, "gots-t1", "IMG_4021.png", "PNGDATA")).json()
    const files = [
      { id: "1", name: "IMG_4021.png", type: "image/png", size: 7, image: true, path: saved.path },
      { id: "2", name: "b.txt", type: "text/plain", size: 1, image: false, path: saved.path },
    ]
    const run = await postRun(
      rt.connection,
      { session_id: "gots-t1", input: [{ role: "user", content: attachmentsText("", files) }] },
      "idem-t1",
    )
    await followRun(rt.connection, run, () => {})
    const info = await (await fetch(`${rt.url}/api/sessions/gots-t1`, authed(rt.key))).json()
    assert.equal(info.session.title, "IMG_4021.png")
  } finally {
    await rt.cleanup()
  }
})

test("a queued message keeps its files and runs with their lines", async () => {
  const rt = await createRuntime()
  try {
    const saved = await (await upload(rt, "gots-a4", "plan.md", "# plan")).json()
    const file = { name: "plan.md", type: "text/markdown", size: 6, path: saved.path }
    const content = attachmentsText("Use this", [{ id: "1", image: false, ...file }])
    const res = await fetch(
      `${rt.url}${PREFIX}/sessions/gots-a4/queue`,
      authed(rt.key, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: "Use this",
          attachments: [{ ...file, extra: "dropped" }],
          body: { session_id: "gots-a4", input: [{ role: "user", content }] },
        }),
      }),
    )
    assert.equal(res.status, 200)
    const { item } = await res.json()
    assert.deepEqual(item.attachments, [file])
    // Nothing else is running, so it goes at once, with its `<attachment>` line.
    const deadline = Date.now() + 5000
    while (!rt.fake.lastRequest && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 20))
    assert.match(rt.fake.lastRequest.prompt, /<attachment name="plan.md"/)
    const queue = `${rt.url}${PREFIX}/sessions/gots-a4/queue`
    let runId
    while (!runId && Date.now() < deadline) {
      const state = await (await fetch(queue, authed(rt.key))).json()
      runId = [...state.items, ...(state.sent ?? [])].find((one) => one.run_id)?.run_id
      if (!runId) await new Promise((r) => setTimeout(r, 20))
    }
    assert.ok(runId)
    await followRun(rt.connection, runId, () => {})

    const bad = await fetch(
      `${rt.url}${PREFIX}/sessions/gots-a4/queue`,
      authed(rt.key, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "x", attachments: ["nope"], body: { input: "x" } }),
      }),
    )
    assert.equal(bad.status, 400)
  } finally {
    await rt.cleanup()
  }
})

test("a signed address serves a project's file without the key, and seeks", async () => {
  const rt = await createRuntime()
  try {
    await addProject(rt, rt.project)
    const file = path.join(rt.project, "app", "shots", "home.png")
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, "0123456789")

    const res = await sign(rt, file)
    assert.equal(res.status, 200)
    const signed = await res.json()
    assert.equal(signed.object, "gots.media_url")
    assert.equal(signed.type, "image/png")
    assert.equal(signed.size, 10)
    const now = Math.floor(Date.now() / 1000)
    assert.ok(signed.expires > now && signed.expires <= now + URL_LIFETIME_S)
    const address = new URL(signed.url)
    assert.equal(address.origin, "https://box.example")
    assert.equal(address.pathname, `${PREFIX}/media`)
    assert.equal(address.searchParams.get("path"), file)

    const whole = await fetch(local(rt, signed.url))
    assert.equal(whole.status, 200)
    assert.equal(whole.headers.get("content-type"), "image/png")
    assert.equal(whole.headers.get("x-content-type-options"), "nosniff")
    assert.equal(await whole.text(), "0123456789")

    const part = await fetch(local(rt, signed.url), { headers: { Range: "bytes=2-5" } })
    assert.equal(part.status, 206)
    assert.equal(part.headers.get("content-range"), "bytes 2-5/10")
    assert.equal(await part.text(), "2345")
    const tail = await fetch(local(rt, signed.url), { headers: { Range: "bytes=-3" } })
    assert.equal(await tail.text(), "789")
    const past = await fetch(local(rt, signed.url), { headers: { Range: "bytes=20-" } })
    assert.equal(past.status, 416)

    // The key alone opens it too, as the plugin's route does.
    const keyed = await fetch(
      `${rt.url}${PREFIX}/media?path=${encodeURIComponent(file)}`,
      authed(rt.key),
    )
    assert.equal(keyed.status, 200)

    // A page runs nothing on the host's origin; a file that isn't shown downloads by its name.
    const page = path.join(rt.project, "app", "index.html")
    await writeFile(page, "<script>alert(1)</script>")
    const pageRes = await fetch(local(rt, (await (await sign(rt, page)).json()).url))
    assert.equal(pageRes.headers.get("content-security-policy"), "sandbox")
    const zip = path.join(rt.project, "app", "build é.zip")
    await writeFile(zip, "PK")
    const zipRes = await fetch(local(rt, (await (await sign(rt, zip)).json()).url))
    assert.match(
      zipRes.headers.get("content-disposition"),
      /^attachment; filename="build _.zip"; filename\*=UTF-8''build%20%C3%A9.zip$/,
    )

    // The user's own attachment opens from its chip.
    const saved = await (await upload(rt, "gots-m1", "photo.jpg", "JPEG")).json()
    const mine = await sign(rt, saved.path)
    assert.equal(mine.status, 200)
    assert.equal(await (await fetch(local(rt, (await mine.json()).url))).text(), "JPEG")
  } finally {
    await rt.cleanup()
  }
})

test("a signed address only opens the file, profile and minutes it was signed for", async () => {
  const rt = await createRuntime()
  try {
    await addProject(rt, rt.project)
    const a = path.join(rt.project, "a.txt")
    const b = path.join(rt.project, "b.txt")
    await writeFile(a, "A")
    await writeFile(b, "B")
    const signed = new URL((await (await sign(rt, a)).json()).url)
    const token = signed.searchParams.get("token")

    const at = (filePath, tok, profile = "") =>
      `${rt.url}${PREFIX}${profile}/media?path=${encodeURIComponent(filePath)}&token=${encodeURIComponent(tok)}`
    assert.equal((await fetch(at(a, token))).status, 200)
    assert.equal((await fetch(at(b, token))).status, 401, "another file")
    assert.equal((await fetch(at(a, token, "/p/codex"))).status, 401, "another profile")
    // Always a different last digit, so the signature really changes.
    const changed = `${token.slice(0, -1)}${token.endsWith("0") ? "1" : "0"}`
    assert.equal((await fetch(at(a, changed))).status, 401, "a changed signature")
    assert.equal((await fetch(at(a, "garbage"))).status, 401)
    assert.equal(
      (await fetch(`${rt.url}${PREFIX}/media?path=${encodeURIComponent(a)}`)).status,
      401,
    )

    const key = await signingKey(rt.home)
    const old = mint(key, a, "default", Date.now() - (URL_LIFETIME_S + 1) * 1000)
    assert.equal(covers(key, old.token, a, "default"), false, "an expired address")
    assert.equal((await fetch(at(a, old.token))).status, 401)
    const fresh = mint(key, a, "default")
    assert.equal(covers(key, fresh.token, a, "default"), true)
    assert.equal(covers(key, fresh.token, a, "codex"), false)
    // The key is kept privately and survives a restart of the process's memory.
    assert.equal((await stat(path.join(rt.home, "media-key"))).mode & 0o777, 0o600)
  } finally {
    await rt.cleanup()
  }
})

test("nothing outside the project folders, worktrees, chats and attachments is served", async () => {
  const rt = await createRuntime()
  try {
    const refused = async (filePath, why, key = rt.key, profile = "") => {
      const res = await sign(rt, filePath, key, profile)
      assert.equal(res.status, 404, why)
      assert.equal((await res.json()).error.message, "No such file.", why)
      const direct = await fetch(
        `${rt.url}${PREFIX}${profile}/media?path=${encodeURIComponent(filePath)}`,
        authed(key),
      )
      assert.equal(direct.status, 404, `${why} (direct)`)
    }

    const loose = path.join(rt.project, "loose.txt")
    await writeFile(loose, "loose")
    // Before the folder is added, it isn't in scope.
    await refused(loose, "a folder nobody added")
    await addProject(rt, rt.project)

    const secret = path.join(rt.outside, "secret.txt")
    await writeFile(secret, "secret")
    await refused(secret, "a file outside every folder")
    await refused(`${rt.project}/../${path.basename(rt.outside)}/secret.txt`, "a ../ climb")
    await refused("loose.txt", "a relative path")
    await refused(`${loose}\0.png`, "a NUL byte")
    await refused(rt.project, "a folder, not a file")
    await refused(path.join(rt.project, "missing.txt"), "a missing file")

    await symlink(secret, path.join(rt.project, "link.txt"))
    await refused(path.join(rt.project, "link.txt"), "a symlink out of the project")
    await symlink(rt.outside, path.join(rt.project, "linked-dir"))
    await refused(path.join(rt.project, "linked-dir", "secret.txt"), "a linked folder")

    for (const name of [".env", ".env.local", "id_ed25519", "server.pem", ".npmrc"]) {
      await writeFile(path.join(rt.project, name), "x")
      await refused(path.join(rt.project, name), `credentials: ${name}`)
    }
    // The agents' own sign-ins, as a home folder added whole holds them.
    for (const rel of [
      ".claude/.credentials.json",
      ".claude/projects/x/session.jsonl",
      ".claude.json",
      ".codex/auth.json",
      ".config/gh/hosts.yml",
      ".config/gcloud/access_tokens.db",
      "app/auth.json",
      "app/aws-credentials.txt",
    ]) {
      const file = path.join(rt.project, rel)
      await mkdir(path.dirname(file), { recursive: true })
      await writeFile(file, "token")
      await refused(file, `credentials: ${rel}`)
    }
    await mkdir(path.join(rt.project, ".git"), { recursive: true })
    await writeFile(path.join(rt.project, ".git", "config"), "x")
    await refused(path.join(rt.project, ".git", "config"), "inside .git")

    // The project folder holds ~/.gots, whose settings and keys stay out.
    await refused(path.join(rt.home, "keys.json"), "the host's keys")
    await refused(path.join(rt.home, "config.json"), "the host's config")
    await refused(path.join(rt.home, "media-key"), "the signing key")
    await refused(path.join(rt.home, "profiles", "default", "chats.json"), "a profile's records")

    // A profile reads its own attachments, never another's.
    const codex = await (await upload(rt, "gots-s1", "c.txt", "codex", rt.codexKey, "codex")).json()
    await refused(codex.path, "another profile's attachment")
    assert.equal((await sign(rt, codex.path, rt.codexKey, "codex")).status, 200)

    // A chat's own folder, where its agent writes, is in scope.
    const chatFile = path.join(rt.home, "chats", "gots-s1", "out.md")
    await mkdir(path.dirname(chatFile), { recursive: true })
    await writeFile(chatFile, "# out")
    assert.equal((await sign(rt, chatFile)).status, 200)

    // A session's files folder is in scope for its profile alone.
    const sessionFile = path.join(rt.home, "profiles", "default", "files", "gots-s1", "report.md")
    await mkdir(path.dirname(sessionFile), { recursive: true })
    await writeFile(sessionFile, "# report")
    assert.equal((await sign(rt, sessionFile)).status, 200)
    await refused(
      path.join(rt.home, "profiles", "codex", "files", "gots-s1", "report.md"),
      "another profile's session files",
    )

    // A file past what its kind may carry is refused by name.
    const huge = path.join(rt.project, "huge.zip")
    await writeFile(huge, "")
    await truncate(huge, 25 * 1024 * 1024 + 1)
    const tooBig = await sign(rt, huge)
    assert.equal(tooBig.status, 413)
    assert.match((await tooBig.json()).error.message, /huge\.zip is larger than the 25 MB limit/)
  } finally {
    await rt.cleanup()
  }
})

test("removing a project takes its files out of an address already signed", async () => {
  const rt = await createRuntime()
  try {
    const folder = path.join(rt.outside, "proj")
    await mkdir(folder, { recursive: true })
    const file = path.join(folder, "r.txt")
    await writeFile(file, "r")
    const res = await fetch(
      `${rt.url}${PREFIX}/projects`,
      authed(rt.key, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "p", paths: [folder] }),
      }),
    )
    const project = await res.json()
    const signed = (await (await sign(rt, file)).json()).url
    assert.equal((await fetch(local(rt, signed))).status, 200)
    const { removeProject } = await import("../src/projects/store.ts")
    await removeProject(rt.home, project.id)
    assert.equal((await fetch(local(rt, signed))).status, 404)
  } finally {
    await rt.cleanup()
  }
})
