/**
 * A native Android save asks where the file goes through the app's SaveFile plugin, rather than
 * the web anchor click an Android WebView drops.
 */
import assert from "node:assert/strict"
import test from "node:test"
import { MemoryRouter, Route, Routes } from "react-router"

import { click, find, mount, settle, until } from "./component-kit"

// Make the app's own platform check read this webview as Android before its modules load, with
// the save plugin registered as the APK's MainActivity registers it.
;(globalThis as { androidBridge?: Record<string, never> }).androidBridge = {}
const saved: { plugin: string; method: string; options?: Record<string, unknown> }[] = []
let saveAnswer: { saved: boolean } = { saved: true }
;(globalThis as { Capacitor?: unknown }).Capacitor = {
  Plugins: {},
  PluginHeaders: [
    {
      name: "App",
      methods: [
        { name: "addListener", rtype: "promise" },
        { name: "removeListener", rtype: "promise" },
      ],
    },
    { name: "SaveFile", methods: [{ name: "save", rtype: "promise" }] },
    { name: "Toast", methods: [{ name: "show", rtype: "promise" }] },
  ],
  nativePromise: async (plugin: string, method: string, options?: Record<string, unknown>) => {
    saved.push({ plugin, method, options })
    if (plugin === "SaveFile" && method === "save") return saveAnswer
    return {}
  },
}

const PICTURE = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#335"/></svg>`,
)}`

const files = [
  {
    key: "harbor",
    name: "harbor-sunset.png",
    type: "image/png",
    width: 300,
    height: 200,
    size: 1_887_437,
    where: "site/assets",
    src: PICTURE,
  },
]

const toasts = () =>
  saved
    .filter((one) => one.plugin === "Toast" && one.method === "show")
    .map((one) => String(one.options?.text ?? ""))

const saveCalls = () =>
  saved.filter((one) => one.plugin === "SaveFile" && one.method === "save")

test("a native Download hands the bytes to the Android save plugin", async () => {
  const { Previewer } = await import("@/components/previewer")
  const { DeviceProvider } = await import("@/components/responsive")
  const realFetch = globalThis.fetch
  const make = URL.createObjectURL
  const anchorProto = Object.getPrototypeOf(document.createElement("a")) as HTMLAnchorElement
  const wasClick = anchorProto.click
  let clicked = 0
  URL.createObjectURL = (() => "blob:none") as typeof URL.createObjectURL
  anchorProto.click = function () {
    clicked += 1
  }
  globalThis.fetch = (async () =>
    new Response("png bytes", { headers: { "Content-Type": "image/png" } })) as typeof fetch
  try {
    saved.length = 0
    saveAnswer = { saved: false }
    await mount(
      <DeviceProvider device="phone">
        <Previewer files={files} index={0} onIndex={() => {}} onClose={() => {}} />
      </DeviceProvider>,
      async () => {
        await click(find('[role="dialog"] button[aria-label="Download"]'))
        await until(() => saveCalls().length > 0, "the native save asks the Android plugin")
        const call = saveCalls()[0]!
        assert.equal(call.options?.name, "harbor-sunset.png", "the file keeps its own name")
        assert.equal(call.options?.type, "image/png", "the file keeps its picture type")
        assert.equal(call.options?.dataBase64, "cG5nIGJ5dGVz", "the bytes cross as base64")
        assert.equal(clicked, 0, "the browser anchor is not clicked on Android")
        await settle()
        assert.equal(
          toasts().some((text) => text.includes("Saved harbor-sunset.png")),
          false,
          "a cancelled save shows no Saved toast",
        )

        saveAnswer = { saved: true }
        await click(find('[role="dialog"] button[aria-label="Download"]'))
        await until(
          () => toasts().some((text) => text.includes("Saved harbor-sunset.png")),
          "a written file shows its Saved toast",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    URL.createObjectURL = make
    anchorProto.click = wasClick
  }
})

const HOST_FILE = [
  {
    key: "host",
    name: "harbor-sunset.png",
    type: "image/png",
    width: 300,
    height: 200,
    size: 1_887_437,
    where: "site/assets",
    src: "https://host.test/harbor-sunset.png",
  },
]

test("a native Download streams a host file through the Android save plugin", async () => {
  const { Previewer } = await import("@/components/previewer")
  const { DeviceProvider } = await import("@/components/responsive")
  const realFetch = globalThis.fetch
  const make = URL.createObjectURL
  const anchorProto = Object.getPrototypeOf(document.createElement("a")) as HTMLAnchorElement
  const wasClick = anchorProto.click
  let clicked = 0
  let asked = 0
  URL.createObjectURL = (() => "blob:none") as typeof URL.createObjectURL
  anchorProto.click = function () {
    clicked += 1
  }
  globalThis.fetch = (async () => {
    asked += 1
    return new Response("png bytes", { headers: { "Content-Type": "image/png" } })
  }) as typeof fetch
  try {
    saved.length = 0
    saveAnswer = { saved: true }
    await mount(
      <DeviceProvider device="phone">
        <Previewer files={HOST_FILE} index={0} onIndex={() => {}} onClose={() => {}} />
      </DeviceProvider>,
      async () => {
        await click(find('[role="dialog"] button[aria-label="Download"]'))
        await until(() => saveCalls().length > 0, "the native save asks the Android plugin")
        const call = saveCalls()[0]!
        assert.equal(
          call.options?.url,
          "https://host.test/harbor-sunset.png",
          "the plugin streams the signed address",
        )
        assert.equal(call.options?.name, "harbor-sunset.png", "the file keeps its own name")
        assert.equal(call.options?.type, "image/png", "the file keeps its picture type")
        assert.equal(
          call.options?.dataBase64,
          undefined,
          "no bytes cross the bridge from the page",
        )
        assert.equal(asked, 0, "the page does not fetch the host file")
        assert.equal(clicked, 0, "the browser anchor is not clicked on Android")
        await until(
          () => toasts().some((text) => text.includes("Saved harbor-sunset.png")),
          "a written file shows its Saved toast",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    URL.createObjectURL = make
    anchorProto.click = wasClick
  }
})

const CANVAS = {
  id: "c1",
  title: "Plant log",
  session_id: "s1",
  chat_id: "",
  version: 3,
  pinned: true,
  archived: false,
  vault: false,
  mark: "leaf",
  builds: true,
  foreign: false,
  at: Date.now() - 5 * 60_000,
  docs_at: 0,
  has_widget: true,
  widget: { sizes: ["2x2", "4x2"], default_size: "4x2", refresh_minutes: 0 },
}

const PACKAGE = JSON.stringify({ object: "gots.canvas", canvas: { id: "c1", html: "<p>Plants</p>" } })

function canvasHost() {
  return (async (input: RequestInfo | URL) => {
    const url = String(input)
    const at = url.indexOf("/api/plugins/gots")
    const path = at >= 0 ? url.slice(at + "/api/plugins/gots".length) : new URL(url).pathname
    if (path === "/info") return new Response(JSON.stringify({ features: ["canvas", "canvas_transfer"] }))
    if (path === "/canvases") return new Response(JSON.stringify({ canvases: [CANVAS] }))
    if (path.startsWith("/canvases/c1?"))
      return new Response(
        JSON.stringify({ canvas: { ...CANVAS, html: "<p>Plants</p>", tools: [], grants: [] } }),
      )
    if (path === "/canvases/c1/builds") return new Response(JSON.stringify({ builds: [] }))
    if (path.startsWith("/canvases/c1/export"))
      return new Response(PACKAGE, { headers: { "Content-Type": "application/json" } })
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 })
  }) as typeof fetch
}

test("a native Canvas export hands the file to the Android save plugin", async () => {
  const { BotHubScreen } = await import("@/screens/bot-hub")
  const { db } = await import("@/lib/db")
  const realFetch = globalThis.fetch
  const make = URL.createObjectURL
  const anchorProto = Object.getPrototypeOf(document.createElement("a")) as HTMLAnchorElement
  const wasClick = anchorProto.click
  let clicked = 0
  URL.createObjectURL = (() => "blob:none") as typeof URL.createObjectURL
  anchorProto.click = function () {
    clicked += 1
  }
  globalThis.fetch = canvasHost()
  const exportButton = () =>
    [...document.querySelectorAll("button")].find((one) => one.textContent?.trim() === "Export") ??
    null
  try {
    saved.length = 0
    await db.profiles.bulkPut([
      {
        id: "p1",
        name: "Hermes",
        baseUrl: "https://canvas.invalid/v1",
        apiKey: "key-p1",
        model: "",
        botId: "p1",
        createdAt: 1,
        updatedAt: 1,
      },
    ])
    saveAnswer = { saved: false }
    await mount(
      <MemoryRouter initialEntries={["/bot/p1/canvas/c1"]}>
        <Routes>
          <Route path="/bot/:botId/*" element={<BotHubScreen />} />
        </Routes>
      </MemoryRouter>,
      async () => {
        await until(
          () => Boolean(find('button[aria-label="Canvas options"]')),
          "the canvas header draws",
        )
        await click(find('button[aria-label="Canvas options"]'))
        await until(
          () => [...document.querySelectorAll("button")].some((one) => one.textContent?.trim() === "Settings"),
          "the options menu offers Settings",
        )
        await click(
          [...document.querySelectorAll("button")].find((one) => one.textContent?.trim() === "Settings") ??
            null,
        )
        await until(() => Boolean(exportButton()), "the settings sheet offers Export")
        await click(exportButton())
        await until(() => saveCalls().length > 0, "the native export asks the Android plugin")
        const call = saveCalls()[0]!
        assert.equal(
          call.options?.name,
          "plant-log.gots-canvas.json",
          "the canvas file keeps its own name",
        )
        assert.equal(call.options?.type, "application/json", "the package keeps its type")
        assert.equal(
          call.options?.dataBase64,
          Buffer.from(PACKAGE).toString("base64"),
          "the package bytes cross as base64",
        )
        assert.equal(clicked, 0, "the browser anchor is not clicked on Android")
        await settle()
        assert.equal(
          toasts().some((text) => text.includes("Exported")),
          false,
          "a cancelled export shows no Exported toast",
        )

        const saves = saveCalls().length
        saveAnswer = { saved: true }
        await click(exportButton())
        await until(() => saveCalls().length > saves, "a written export asks the plugin to save")
        assert.equal(
          toasts().some((text) => text.includes("Exported")),
          false,
          "a written export says nothing in passing",
        )
      },
    )
  } finally {
    globalThis.fetch = realFetch
    URL.createObjectURL = make
    anchorProto.click = wasClick
    await db.profiles.clear()
    localStorage.clear()
  }
})
