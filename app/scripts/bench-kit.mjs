/**
 * What every bench in `bench/` shares: building its page, serving it, and driving Chromium over the
 * DevTools protocol with nothing installed (Node's own `fetch` and `WebSocket`). Each bench script
 * (`bench-motion.mjs`, `bench-perf.mjs`) holds only its own scenarios and checks.
 */
import { spawn, execFileSync } from "node:child_process"
import { createServer } from "node:http"
import { existsSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, extname, join, normalize, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..")
export const distOf = (name) => join(ROOT, `bench/${name}/dist`)

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    "/opt/hermes/tools/chromium-1254/chrome-linux64/chrome",
    // Where a cloud development container keeps Playwright's Chromium.
    "/opt/pw-browsers/chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean)
  return candidates.find((one) => existsSync(one))
}

/**
 * Builds one bench page (`bench/<name>.html`) into `bench/<name>/dist`, and refuses a build that
 * is not that page: under Vite 8 a config that names its page in the wrong option builds the app's
 * own `index.html` instead, and a bench measuring that measures nothing it says it does.
 */
export function build(name) {
  console.log(`building the ${name} bench fixture…`)
  execFileSync(
    "pnpm",
    ["exec", "vite", "build", "--config", "vite.bench.config.ts", "--mode", "native"],
    {
      cwd: ROOT,
      stdio: "inherit",
      env: { ...process.env, GOTS_BENCH: name },
    },
  )
  const dist = distOf(name)
  if (!existsSync(join(dist, `bench/${name}.html`)) || existsSync(join(dist, "index.html")))
    throw new Error(`the build is not bench/${name}.html: check vite.bench.config.ts`)
}

/** Serves a bench's build on a free local port, answering any unknown path with its page. */
export function serve(name) {
  const dist = distOf(name)
  const types = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".woff2": "font/woff2",
  }
  return new Promise((resolveServer, reject) => {
    const server = createServer((req, res) => {
      try {
        const pathname = decodeURIComponent(new URL(req.url, "http://bench").pathname)
        let file = normalize(join(dist, pathname))
        if (!file.startsWith(dist)) throw new Error("outside dist")
        if (!existsSync(file) || !statSync(file).isFile()) file = join(dist, `bench/${name}.html`)
        res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" })
        res.end(readFileSync(file))
      } catch {
        res.writeHead(404).end("not found")
      }
    })
    server.on("error", reject)
    server.listen(0, "127.0.0.1", () => resolveServer({ server, port: server.address().port }))
  })
}

export class CDP {
  constructor(ws) {
    this.ws = ws
    this.id = 0
    this.pending = new Map()
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data)
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(msg.error.message))
        else resolve(msg.result)
      }
    })
  }
  send(method, params = {}) {
    const id = ++this.id
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
  async evaluate(expression) {
    const out = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    if (out.exceptionDetails) throw new Error(out.exceptionDetails.text ?? "evaluate failed")
    return out.result?.value
  }
}

export async function launchChrome(viewport) {
  const chrome = chromePath()
  if (!chrome) {
    throw new Error(
      "No Chromium found. Set CHROME_PATH to a Chrome/Chromium binary, or install one, then rerun.",
    )
  }
  const port = 9400 + Math.floor(Math.random() * 400)
  const profile = join(tmpdir(), `gots-bench-${process.pid}-${port}`)
  rmSync(profile, { recursive: true, force: true })
  const child = spawn(
    chrome,
    [
      "--headless=new",
      `--remote-debugging-port=${port}`,
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--hide-scrollbars",
      "--force-color-profile=srgb",
      `--window-size=${viewport.width},${viewport.height}`,
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  )
  for (let i = 0; i < 120; i += 1) {
    try {
      const version = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json())
      const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json())
      const page = targets.find((one) => one.type === "page")
      if (page) return { child, profile, port, browser: version.Browser, page }
    } catch {}
    await sleep(100)
  }
  child.kill()
  throw new Error("Chromium did not open its debug port")
}

export async function openPage(page) {
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolveOpen, reject) => {
    ws.addEventListener("open", resolveOpen, { once: true })
    ws.addEventListener("error", reject, { once: true })
  })
  const cdp = new CDP(ws)
  await cdp.send("Page.enable")
  await cdp.send("Runtime.enable")
  await cdp.send("Performance.enable")
  await cdp.send("HeapProfiler.enable")
  await cdp.send("Page.bringToFront")
  return cdp
}

export async function until(cdp, expression, words, timeout = 15000) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (await cdp.evaluate(`Boolean(${expression})`)) return
    await sleep(100)
  }
  throw new Error(`timed out waiting for ${words}`)
}

/** The JS heap in use after a full collection, in bytes. */
export async function heap(cdp) {
  await cdp.send("HeapProfiler.collectGarbage")
  await sleep(80)
  const out = await cdp.send("Runtime.getHeapUsage")
  return out.usedSize
}
