import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import http from "node:http"
import { mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test from "node:test"

import { startServer } from "../src/api/serve.ts"
import { HostStore } from "../src/store/host-store.ts"
import {
  BindError,
  DEFAULT_BIND_HOST,
  hostsForBind,
  isLoopbackHost,
  isWildcardHost,
  probeHost,
  resolveBindHost,
  statusHost,
  urlHost,
} from "../src/model/bind.ts"

const INTERFACES = {
  lo: [{ address: "127.0.0.1", family: "IPv4", internal: true }],
  eth0: [
    { address: "192.168.1.5", family: "IPv4", internal: false },
    // A link-local address carries the interface's zone, which no Host header ever does.
    { address: "fe80::1%eth0", family: "IPv6", internal: false },
  ],
  docker0: [{ address: "192.168.1.5", family: "IPv4", internal: false }],
}

test("GOTS_SERVE_HOST keeps the loopback default when it is unset or blank", () => {
  assert.equal(DEFAULT_BIND_HOST, "127.0.0.1")
  assert.equal(resolveBindHost({}), "127.0.0.1")
  assert.equal(resolveBindHost({ GOTS_SERVE_HOST: "   " }), "127.0.0.1")
  assert.equal(resolveBindHost({ GOTS_SERVE_HOST: " 0.0.0.0 " }), "0.0.0.0")
})

test("GOTS_SERVE_HOST takes an address, and refuses anything that is not one", () => {
  assert.equal(resolveBindHost({ GOTS_SERVE_HOST: "192.168.1.5" }), "192.168.1.5")
  assert.equal(resolveBindHost({ GOTS_SERVE_HOST: "::" }), "::")
  for (const bad of ["localhost", "0.0.0.0:8765", "http://0.0.0.0", "my-machine.ts.net", "[::1]"]) {
    assert.throws(() => resolveBindHost({ GOTS_SERVE_HOST: bad }), BindError, bad)
  }
})

test("a loopback bind admits no extra Host names, and every 127/8 address is loopback", () => {
  assert.equal(isLoopbackHost("127.0.0.1"), true)
  assert.equal(isLoopbackHost("127.0.0.2"), true)
  assert.equal(isLoopbackHost("::1"), true)
  assert.equal(isLoopbackHost("0.0.0.0"), false)
  assert.deepEqual(hostsForBind("127.0.0.1"), [])
  // The guard admits 127.0.0.1, ::1 and `localhost` already, and nothing else in 127/8: a bind on
  // another one has to name itself or every request would answer `forbidden_host`.
  assert.deepEqual(hostsForBind("::1"), [])
  assert.deepEqual(hostsForBind("127.0.0.2"), ["127.0.0.2"])
  assert.equal(probeHost("127.0.0.1"), "127.0.0.1")
})

test("a wildcard bind admits this machine's own addresses, once each, without zones", () => {
  assert.equal(isWildcardHost("0.0.0.0"), true)
  assert.equal(isWildcardHost("::"), true)
  assert.equal(isWildcardHost("192.168.1.5"), false)
  assert.deepEqual(hostsForBind("0.0.0.0", INTERFACES), ["192.168.1.5", "fe80::1"])
  assert.equal(probeHost("0.0.0.0"), "127.0.0.1")
  assert.equal(probeHost("::"), "::1")
})

test("a single address bind admits only itself, and is probed there", () => {
  assert.deepEqual(hostsForBind("192.168.1.5"), ["192.168.1.5"])
  assert.equal(probeHost("192.168.1.5"), "192.168.1.5")
})

test("status and doctor read the variable, else the bind the installed service carries", () => {
  // A shell that names nothing still has to find a service installed with a widened bind.
  assert.equal(statusHost({}, "0.0.0.0"), "0.0.0.0")
  assert.equal(statusHost({}, undefined), DEFAULT_BIND_HOST)
  // What this shell names wins, since it is what a foreground `gots serve` would bind.
  assert.equal(statusHost({ GOTS_SERVE_HOST: "192.168.1.5" }, "0.0.0.0"), "192.168.1.5")
  assert.equal(statusHost({ GOTS_SERVE_HOST: "  " }, "127.0.0.2"), "127.0.0.2")
  assert.throws(() => statusHost({}, "my-machine.ts.net"), BindError)
})

test("an IPv6 address is bracketed where it is written into a URL", () => {
  assert.equal(urlHost("127.0.0.1"), "127.0.0.1")
  assert.equal(urlHost("::1"), "[::1]")
  assert.equal(urlHost("[::1]"), "[::1]")
})

// A `Host` header is a forbidden header name to fetch, so the guard is asked the way a browser asks it.
async function ask(port, pathname, hostHeader) {
  return await new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, path: pathname, headers: { Host: hostHeader } },
      (res) => {
        res.resume()
        res.on("end", () => resolve(res.statusCode))
      },
    )
    req.on("error", reject)
    req.end()
  })
}

async function withServer(hostname, run) {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-bind-"))
  let server
  try {
    const options = { store: await HostStore.open(home), port: 0, accessLog: false }
    server = await startServer(hostname ? { ...options, hostname } : options)
    await run(server)
  } finally {
    await server?.close()
    await rm(home, { recursive: true, force: true })
  }
}

test("a server with no address named still listens on loopback alone", async () => {
  await withServer(null, async (server) => {
    assert.equal(server.hostname, DEFAULT_BIND_HOST)
    assert.equal(await ask(server.port, "/health", `127.0.0.1:${server.port}`), 200)
    assert.equal(await ask(server.port, "/health", `attacker.example:${server.port}`), 403)
  })
})

test("a wildcard bind answers on loopback and on this machine's own address, never on a rebound name", async (t) => {
  const own = hostsForBind("0.0.0.0")[0]
  if (!own) {
    t.skip("this host has no non-loopback address to ask by")
    return
  }
  await withServer("0.0.0.0", async (server) => {
    assert.equal(server.hostname, "0.0.0.0")
    assert.equal(await ask(server.port, "/health", `127.0.0.1:${server.port}`), 200)
    assert.equal(await ask(server.port, "/health", `${urlHost(own)}:${server.port}`), 200)
    assert.equal(await ask(server.port, "/health", `attacker.example:${server.port}`), 403)
  })
})

const CLI_MAIN = path.join(import.meta.dirname, "..", "src", "main.ts")

// `gots serve` itself, with the variable the user actually sets, so the wiring below the rule is proved.
async function startCliServe(env) {
  const home = await mkdtemp(path.join(os.tmpdir(), "gots-bind-home-"))
  const child = spawn(
    process.execPath,
    ["--experimental-strip-types", "--no-warnings", CLI_MAIN, "serve", "--port", "0"],
    {
      env: { ...process.env, GOTS_HOME: home, GOTS_FAKE_AGENTS: "1", ...env },
      stdio: ["ignore", "pipe", "pipe"],
    },
  )
  let out = ""
  let err = ""
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`gots serve did not start: ${err || out}`)),
      15_000,
    )
    timer.unref()
    child.stdout.on("data", (chunk) => {
      out += String(chunk)
      const match = /gots listening on (http:\/\/\S+)/.exec(out)
      if (match) {
        clearTimeout(timer)
        resolve(match[1])
      }
    })
    child.stderr.on("data", (chunk) => {
      err += String(chunk)
    })
    child.once("error", reject)
    // An address the CLI refuses ends the process before it binds, and its reason is on stderr.
    child.once("exit", (code) => reject(new Error(`gots serve exited ${code}: ${err || out}`)))
  })
  return {
    child,
    ready,
    output: () => out,
    errors: () => err,
    async stop() {
      if (child.exitCode === null) {
        child.kill("SIGTERM")
        await new Promise((resolve) => child.once("exit", resolve))
      }
      await rm(home, { recursive: true, force: true })
    },
  }
}

// The warning is written after the line the address comes on, so it may land in a later chunk.
async function waitForOutput(running, pattern, ms = 5000) {
  const deadline = Date.now() + ms
  while (!pattern.test(running.output())) {
    if (Date.now() > deadline) return false
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  return true
}

test("gots serve takes the address from GOTS_SERVE_HOST, says so, and warns that it is not loopback", async () => {
  const running = await startCliServe({ GOTS_SERVE_HOST: "0.0.0.0" })
  try {
    const url = await running.ready
    assert.match(url, /^http:\/\/0\.0\.0\.0:\d+$/)
    assert.ok(await waitForOutput(running, /Warning: GOTS_SERVE_HOST=0\.0\.0\.0/), running.output())
    // The two routes that answer without a key are named, since they answer at the widened address too.
    assert.match(running.output(), /health check and the A2A agent card/)
    assert.equal((await fetch(`${url.replace("0.0.0.0", "127.0.0.1")}/health`)).status, 200)
  } finally {
    await running.stop()
  }
})

test("gots serve with no GOTS_SERVE_HOST still listens on loopback, and says nothing extra", async () => {
  const running = await startCliServe({})
  try {
    const url = await running.ready
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
    // Long enough for a warning to have been written had the bind warranted one.
    await new Promise((resolve) => setTimeout(resolve, 200))
    assert.doesNotMatch(running.output(), /Warning:/)
  } finally {
    await running.stop()
  }
})

test("gots serve refuses a GOTS_SERVE_HOST that is not an address, and says which", async () => {
  await assert.rejects(
    async () => {
      const running = await startCliServe({ GOTS_SERVE_HOST: "my-machine.ts.net" })
      try {
        await running.ready
      } finally {
        await running.stop()
      }
    },
    (err) => /GOTS_SERVE_HOST must be an IP address/.test(err.message),
  )
})
